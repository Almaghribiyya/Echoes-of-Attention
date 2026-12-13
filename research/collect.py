"""Manually collect an auditable, resumable Wikipedia page-view snapshot."""

import argparse
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
import json
import os
from pathlib import Path
import time
from urllib.parse import quote, unquote

import httpx

if __package__:
    from .curation import EDITIONS, EVENT_COLUMNS, read_rows, validate_events
else:
    from curation import EDITIONS, EVENT_COLUMNS, read_rows, validate_events

ROOT = Path(__file__).resolve().parents[1]
API = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/"


class AcquisitionError(ValueError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def request(client, url):
    for attempt in range(4):
        time.sleep(1.1)
        wait = 2 ** (attempt + 1)
        try:
            response = client.get(url)
        except httpx.TransportError as error:
            if attempt == 3:
                raise AcquisitionError("transport", type(error).__name__) from error
            time.sleep(wait)
            continue
        if response.status_code == 404:
            return None
        if response.is_redirect:
            raise AcquisitionError("unexpected_redirect", f"HTTP {response.status_code}: {url}")
        if response.status_code == 429 or response.status_code >= 500:
            code = "rate_limited" if response.status_code == 429 else "upstream"
            retry = response.headers.get("Retry-After")
            if retry:
                try:
                    seconds = int(retry) if retry.isdecimal() else (
                        parsedate_to_datetime(retry) - datetime.now(timezone.utc)
                    ).total_seconds()
                    wait = max(wait, seconds)
                except (TypeError, ValueError) as error:
                    raise AcquisitionError(code, "Unsupported Retry-After value") from error
            if attempt == 3 or wait > 60:
                raise AcquisitionError(code, f"HTTP {response.status_code}: {url}")
            time.sleep(wait)
            continue
        response.raise_for_status()
        try:
            payload = response.json()
        except ValueError as error:
            raise AcquisitionError("invalid_response", f"Invalid JSON: {url}") from error
        if not isinstance(payload, dict):
            raise AcquisitionError("invalid_response", f"Expected an object: {url}")
        return payload


def parse_items(data, title, edition, start, end):
    if not isinstance(data.get("items"), list):
        raise AcquisitionError("invalid_response", "Expected a daily items array")
    article = title.replace(" ", "_")
    days = {}
    for item in data["items"]:
        try:
            reported = item["article"].replace(" ", "_")
            valid_scope = (
                item["project"] == edition + ".wikipedia"
                and item["access"] == "all-access" and item["agent"] == "user"
                and item["granularity"] == "daily"
                and (reported == article or unquote(reported) == article)
            )
            timestamp = item["timestamp"]
            day = datetime.strptime(timestamp, "%Y%m%d00").date()
            count = item["views"]
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise AcquisitionError("invalid_day", f"Malformed daily item for {title}") from error
        if not valid_scope:
            raise AcquisitionError("series_mismatch", f"Unexpected article or scope for {title}")
        if timestamp != day.strftime("%Y%m%d00") or day in days or not start <= day <= end or type(count) is not int or count < 0:
            raise AcquisitionError("invalid_day", f"Duplicate or invalid record for {title}: {timestamp}")
        days[day] = count
    return [[str(day), days[day]] for day in sorted(days)]


def acquire_series(client, event, edition, entity, cutoff):
    title = entity["sitelinks"].get(edition + "wiki", {}).get("title")
    reviewed_title = event.get(edition + "_title", title or "")
    row = dict(event=event, lang=edition, title=title, revision=entity["lastrevid"],
               api=None, items=[], status="no_title")
    if not reviewed_title:
        if title:
            row.update(title=None, status="excluded_edition")
        return row
    if title != reviewed_title:
        raise AcquisitionError("title_changed", f"Reviewed title changed: {event['id']}/{edition}")
    anchor = date.fromisoformat(event["date"])
    start = anchor - timedelta(days=90)
    end = min(anchor + timedelta(days=365), cutoff)
    encoded = quote(title.replace(" ", "_"), safe="")
    url = f"{API}{edition}.wikipedia.org/all-access/user/{encoded}/daily/{start:%Y%m%d}00/{end:%Y%m%d}00"
    data = request(client, url)
    row["api"] = url
    if data is None:
        row["status"] = "http_404"
        return row
    row["items"] = parse_items(data, title, edition, start, end)
    row["status"] = "ok" if len(row["items"]) == (end - start).days + 1 else "incomplete"
    return row


def save_checkpoint(path, data):
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                       encoding="utf-8", newline="\n")
    pending.replace(path)


def collect(out, cutoff, events, resume=False):
    agent = os.environ.get("EOA_USER_AGENT", "")
    if not agent or not ("https://" in agent or "@" in agent):
        raise SystemExit("Set EOA_USER_AGENT with a public contact URL or email.")
    if cutoff >= datetime.now(timezone.utc).date():
        raise ValueError("Use a complete UTC day")
    listed = read_rows(events, EVENT_COLUMNS)
    validate_events(listed, cutoff)
    if not listed:
        raise ValueError("Empty collection register")
    if not resume:
        out.mkdir(parents=True, exist_ok=False)
    checkpoint = out / "partial.json"
    snapshot = out / "snapshot.json"
    lock_path = out / ".collect.lock"
    source_hash = sha256(events.read_bytes()).hexdigest()
    with lock_path.open("x", encoding="ascii") as lock:
        lock.write(str(os.getpid()))
    try:
        if snapshot.exists():
            raise ValueError(f"Snapshot already frozen: {snapshot}")
        if checkpoint.exists():
            state = json.loads(checkpoint.read_bytes())
            if (state["cutoff"], state["source_sha256"]) != (str(cutoff), source_hash):
                raise ValueError("Cutoff or register differs from the checkpoint")
        else:
            state = {
                "schema": 2, "version": out.name, "cutoff": str(cutoff),
                "collected": datetime.now(timezone.utc).isoformat(),
                "source_sha256": source_hash, "series": [], "failures": {},
            }
            save_checkpoint(checkpoint, state)
        completed = {(row["event"]["id"], row["lang"]) for row in state["series"]}
        entities = {}
        with httpx.Client(headers={"User-Agent": agent}, timeout=35, follow_redirects=False) as client:
            for event in listed:
                qid = event["qid"]
                for edition in EDITIONS:
                    if (event["id"], edition) in completed:
                        continue
                    key = f"{event['id']}/{edition}"
                    try:
                        if qid not in entities:
                            data = request(client, f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json")
                            entities[qid] = (data or {}).get("entities", {}).get(qid)
                        if not entities[qid]:
                            raise AcquisitionError("entity_missing", f"Missing Wikidata entity {qid}")
                        row = acquire_series(client, event, edition, entities[qid], cutoff)
                    except (AcquisitionError, httpx.HTTPError, KeyError) as error:
                        state["failures"][key] = {
                            "code": getattr(error, "code", type(error).__name__), "detail": str(error),
                        }
                        save_checkpoint(checkpoint, state)
                        raise
                    state["series"].append(row)
                    state["failures"].pop(key, None)
                    save_checkpoint(checkpoint, state)
                    print(key, row["status"], len(row["items"]), flush=True)
        checkpoint.rename(snapshot)
        print("SHA256", sha256(snapshot.read_bytes()).hexdigest())
    finally:
        lock_path.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--cutoff", type=date.fromisoformat, required=True)
    parser.add_argument("--events", type=Path, default=ROOT / "data/events.csv")
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    collect(args.directory, args.cutoff, args.events, args.resume)
