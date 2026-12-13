"""Validate a candidate frame and audit Wikipedia metadata before collection."""

import argparse
from collections import Counter
import csv
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit

import httpx

ROOT = Path(__file__).resolve().parents[1]
CATEGORIES = ("technology", "science", "history", "internet", "politics", "gaming")
SCOPES = ("indonesia", "international")
EDITIONS = ("en", "id")
TARGET = 25
EVENT_COLUMNS = ("id", "date", "category", "scope", "qid", "en", "id_label", "source")
FRAME_COLUMNS = (
    *EVENT_COLUMNS, "local_date", "anchor_precision", "source_accessed_utc",
    "evidence_summary", "proposed_article", "link_type", "sample", "replacement_for",
)
LOG_COLUMNS = (
    "id", "decision", "reason", "reviewer", "reviewed_utc", "qid", "entity_group",
    "wikidata_revision", "en_title", "id_title", "en_history", "id_history",
)
FROZEN_COLUMNS = (
    *EVENT_COLUMNS, "entity_group", "link_type", "anchor_precision",
    "source_accessed_utc", "en_title", "id_title",
)


def read_rows(path, required):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        if not set(required).issubset(rows.fieldnames or ()):
            raise ValueError(f"Missing columns in {path}")
        result = list(rows)
    if any(None in row or any(value is None for value in row.values()) for row in result):
        raise ValueError(f"Malformed rows in {path}")
    return result


def write_rows(path, columns, rows):
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, columns, extrasaction="ignore", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def https_url(value):
    parsed = urlsplit(value)
    return parsed.scheme == "https" and bool(parsed.hostname) and parsed.username is None


def validate_events(rows, cutoff, require_qid=True):
    ids = set()
    for event in rows:
        identifier = event["id"]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", identifier) or identifier in ids:
            raise ValueError(f"Invalid or duplicate event ID: {identifier}")
        ids.add(identifier)
        anchor = date.fromisoformat(event["date"])
        if not 2016 <= anchor.year <= 2026 or anchor > cutoff:
            raise ValueError(f"Event date outside scope: {identifier}")
        if event["category"] not in CATEGORIES or event["scope"] not in SCOPES:
            raise ValueError(f"Unknown stratum: {identifier}")
        if (require_qid or event["qid"]) and not re.fullmatch(r"Q[1-9][0-9]*", event["qid"]):
            raise ValueError(f"Invalid article entity: {identifier}")
        if not https_url(event["source"]) or not event["en"].strip() or not event["id_label"].strip():
            raise ValueError(f"Missing source or labels: {identifier}")


def read_frame(path, cutoff):
    rows = read_rows(path, FRAME_COLUMNS)
    validate_events(rows, cutoff, require_qid=False)
    by_id = {row["id"]: row for row in rows}
    for row in rows:
        local = date.fromisoformat(row["local_date"])
        accessed = date.fromisoformat(row["source_accessed_utc"])
        if (
            row["sample"] not in ("pilot", "candidate")
            or row["link_type"] not in ("direct", "subject", "proxy")
            or row["anchor_precision"] not in ("date", "utc")
            or abs((local - date.fromisoformat(row["date"])).days) > 1
            or accessed < local
            or not row["evidence_summary"].strip()
            or not row["proposed_article"].strip()
        ):
            raise ValueError(f"Unusable candidate: {row['id']}")
        if row["replacement_for"]:
            old = by_id.get(row["replacement_for"])
            if old is None or old is row or cell(old) != cell(row):
                raise ValueError(f"Invalid replacement: {row['id']}")
    return rows


def cell(row):
    return row["category"], row["scope"]


class Metadata:
    def __init__(self, client):
        self.client = client

    def query(self, host, **params):
        for attempt in range(3):
            time.sleep(1.1)
            response = self.client.get(
                f"https://{host}/w/api.php",
                params={**params, "format": "json", "formatversion": 2, "maxlag": 5},
            )
            if response.is_success:
                payload = response.json()
                code = payload.get("error", {}).get("code")
                if code is None:
                    return payload
                if code != "maxlag":
                    raise ValueError(code)
            else:
                code = str(response.status_code)
                if response.status_code not in (429, 503):
                    response.raise_for_status()
            delay = response.headers.get("Retry-After", "5")
            if attempt == 2 or not delay.isdecimal() or int(delay) > 30:
                raise ValueError(f"{host}: {code}")
            time.sleep(max(int(delay), 5))

    def resolve(self, rows):
        titles = sorted({row["proposed_article"] for row in rows if not row["qid"]})
        if not titles:
            return {}
        result = {}
        for start in range(0, len(titles), 30):
            payload = self.query(
                "en.wikipedia.org", action="query", prop="pageprops",
                ppprop="wikibase_item", redirects=1, titles="|".join(titles[start:start + 30]),
            )["query"]
            remap = {
                item["from"]: item["to"]
                for key in ("normalized", "redirects")
                for item in payload.get(key, [])
            }
            canonical = {
                page["title"]: page.get("pageprops", {}).get("wikibase_item", "")
                for page in payload["pages"]
            }
            for original in titles[start:start + 30]:
                title = original
                visited = set()
                while title in remap and title not in visited:
                    visited.add(title)
                    title = remap[title]
                result[original] = canonical.get(title, "")
        return result

    def entities(self, ids):
        entities = {}
        for identifier in ids:
            time.sleep(1.1)
            response = self.client.get(
                f"https://www.wikidata.org/wiki/Special:EntityData/{identifier}.json"
            )
            if response.status_code == 404:
                continue
            response.raise_for_status()
            entities[identifier] = response.json()["entities"].get(identifier, {})
        return entities

    def history(self, edition, title, anchor, cutoff):
        day_start = anchor - timedelta(days=90)
        day_end = min(anchor + timedelta(days=365), cutoff)
        host = f"{edition}.wikipedia.org"
        payload = self.query(
            host, action="query", prop="revisions|redirects",
            rvdir="newer", rvlimit=1, rvprop="ids|timestamp",
            rdnamespace=0, rdlimit=5, titles=title,
            list="logevents", letype="move", letitle=title,
            leprop="title|timestamp|details", lestart=f"{day_end}T23:59:59Z",
            leend=f"{day_start}T00:00:00Z", lelimit=10,
        )
        page = payload["query"]["pages"][0]
        revisions = page.get("revisions", [])
        if not revisions:
            return {"status": "missing_revision", "title": title}
        if "redirect" in page:
            return {"status": "sitelink_is_redirect", "title": title}
        aliases = [row["title"] for row in page.get("redirects", [])]
        moves = payload["query"].get("logevents", [])
        created = date.fromisoformat(revisions[0]["timestamp"][:10])
        status = "reviewed"
        if created > anchor - timedelta(days=74):
            status = "baseline_too_short"
        elif moves:
            status = "title_move_in_window"
        return {
            "status": status, "title": page["title"], "page_id": page.get("pageid"),
            "first_revision": revisions[0], "listed_moves": moves,
            "current_alias_sample": aliases, "aliases_truncated": bool(payload.get("continue", {}).get("rdcontinue")),
            "window": [str(day_start), str(day_end)], "policy": "canonical_only",
        }


def audit(frame, client, cutoff):
    service = Metadata(client)
    resolved = service.resolve(frame)
    ids = sorted({row["qid"] or resolved.get(row["proposed_article"], "") for row in frame} - {""})
    entities = service.entities(ids)
    counts = Counter()
    now = datetime.now(timezone.utc).isoformat()
    ordered = sorted(frame, key=lambda row: (*cell(row), row["date"], row["id"]))
    for row in ordered:
        qid = row["qid"] or resolved.get(row["proposed_article"], "")
        entity = entities.get(qid, {})
        anchor = date.fromisoformat(row["date"])
        log = {
            "id": row["id"], "reviewer": "codex", "reviewed_utc": now,
            "qid": qid, "entity_group": qid, "wikidata_revision": entity.get("lastrevid", ""),
        }
        usable = []
        histories = {}
        for edition in EDITIONS:
            title = entity.get("sitelinks", {}).get(edition + "wiki", {}).get("title", "")
            log[edition + "_title"] = title
            history = {"status": "no_sitelink"}
            if title:
                try:
                    history = service.history(edition, title, anchor, cutoff)
                except (httpx.HTTPError, ValueError, KeyError, IndexError) as error:
                    history = {"status": "metadata_unavailable", "error": type(error).__name__}
            log[edition + "_history"] = json.dumps(history, ensure_ascii=False, separators=(",", ":"))
            histories[edition] = history["status"]
            if history["status"] == "reviewed":
                usable.append(edition)
        if row["sample"] == "pilot":
            decision, reason = "pilot", "exploratory_frozen_snapshot"
        elif not qid or not log["wikidata_revision"]:
            decision, reason = "pending", "article_entity_unresolved"
        elif usable and set(histories.values()) <= {"reviewed", "no_sitelink", "baseline_too_short"}:
            decision = "selected" if counts[cell(row)] < TARGET else "reserve"
            reason = "canonical_pair" if len(usable) == 2 else "single_eligible_edition"
            if decision == "selected":
                counts[cell(row)] += 1
        elif set(histories.values()) <= {"baseline_too_short", "no_sitelink"}:
            decision, reason = "excluded", "no_eligible_baseline"
        else:
            decision, reason = "pending", "historical_evidence_incomplete"
        log.update(decision=decision, reason=reason)
        print(row["id"], decision, histories, flush=True)
        yield log


def summarize(frame, log):
    state = {row["id"]: row for row in log}
    if len(state) != len(log) or state.keys() != {row["id"] for row in frame}:
        raise ValueError("Review log must contain one row per candidate")
    counts = Counter((*cell(row), state[row["id"]]["decision"]) for row in frame)
    for category in CATEGORIES:
        for scope in SCOPES:
            print(category, scope, {code: counts[category, scope, code] for code in ("selected", "reserve", "pending", "excluded", "pilot")}, "target", TARGET)


def frozen_rows(frame, log):
    reviewed = {item["id"]: item for item in log if item["decision"] == "selected"}
    for row in sorted(frame, key=lambda item: (*cell(item), item["date"], item["id"])):
        if row["id"] not in reviewed:
            continue
        item = reviewed[row["id"]]
        titles = {
            edition + "_title": item[edition + "_title"]
            if json.loads(item[edition + "_history"])["status"] == "reviewed" else ""
            for edition in EDITIONS
        }
        yield {**row, "qid": item["qid"], "entity_group": item["entity_group"], **titles}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frame", type=Path, default=ROOT / "data/candidates.csv")
    parser.add_argument("--log", type=Path, default=ROOT / "data/curation-log.csv")
    parser.add_argument("--cutoff", type=date.fromisoformat, required=True)
    parser.add_argument("--audit", action="store_true")
    parser.add_argument("--only", action="append", default=[], help="Review just these IDs and retain the other records.")
    parser.add_argument("--freeze", type=Path)
    args = parser.parse_args()
    frame = read_frame(args.frame, args.cutoff)
    if args.audit:
        import os
        agent = os.environ.get("EOA_USER_AGENT", "")
        if not agent or not ("https://" in agent or "@" in agent):
            parser.error("Set EOA_USER_AGENT with public contact before auditing.")
        review_ids = set(args.only)
        if review_ids - {row["id"] for row in frame}:
            parser.error("An --only value was not found in the candidate frame.")
        retained = [
            row for row in read_rows(args.log, LOG_COLUMNS) if row["id"] not in review_ids
        ] if review_ids else []
        subset = [row for row in frame if not review_ids or row["id"] in review_ids]
        with httpx.Client(headers={"User-Agent": agent}, timeout=30, follow_redirects=False) as client:
            updates = {row["id"]: row for row in [*retained, *audit(subset, client, args.cutoff)]}
        log = []
        counts = Counter()
        for candidate in sorted(frame, key=lambda row: (*cell(row), row["date"], row["id"])):
            entry = updates[candidate["id"]]
            if entry["decision"] in ("selected", "reserve"):
                slot = cell(candidate)
                entry["decision"] = "selected" if counts[slot] < TARGET else "reserve"
                counts[slot] += 1
            log.append(entry)
        write_rows(args.log, LOG_COLUMNS, log)
    else:
        log = read_rows(args.log, LOG_COLUMNS)
    summarize(frame, log)
    if args.freeze:
        rows = list(frozen_rows(frame, log))
        validate_events(rows, args.cutoff)
        if not rows or args.freeze.exists():
            parser.error("A freeze needs selected rows and a new output path.")
        write_rows(args.freeze, FROZEN_COLUMNS, rows)


if __name__ == "__main__":
    main()
