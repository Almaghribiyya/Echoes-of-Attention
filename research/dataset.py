"""Build deterministic public assets from a frozen canonical-title snapshot."""

import argparse
from collections import Counter
import csv
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import platform
import re

from .analysis import expand, metric
from .curation import EDITIONS, validate_events

ROOT = Path(__file__).resolve().parents[1]
DAYS = range(-90, 366)
OBSERVATION_COLUMNS = ("event", "edition", "title", "date", "relative_day", "views", "availability")


def safe_cell(value):
    if isinstance(value, str) and (value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(("=", "+", "-", "@"))):
        return "'" + value
    return value


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                    encoding="utf-8", newline="\n")


def validate_snapshot(data):
    if not data.get("series") or data.get("failures"):
        raise ValueError("Snapshot is empty or has unresolved acquisition failures")
    cutoff = date.fromisoformat(data["cutoff"])
    seen = set()
    events = {}
    canonical_daily = {}
    for row in data["series"]:
        event, edition = row["event"], row["lang"]
        key = event["id"], edition
        if edition not in EDITIONS or key in seen:
            raise ValueError(f"Duplicate or invalid series: {key}")
        if event["id"] in events and events[event["id"]] != event:
            raise ValueError(f"Inconsistent event metadata: {key}")
        events[event["id"]] = event
        seen.add(key)
        anchor, views = expand(row, data["cutoff"])
        if views and (not row.get("title") or not row.get("api")):
            raise ValueError(f"Observed series lacks provenance: {key}")
        for offset, value in views.items():
            calendar = anchor + timedelta(days=offset)
            article_key = edition, row["title"], calendar
            if article_key in canonical_daily and canonical_daily[article_key] != value:
                raise ValueError(f"Inconsistent shared article count: {article_key}")
            canonical_daily[article_key] = value
    validate_events(events.values(), cutoff)
    if seen != {(identifier, edition) for identifier in events for edition in EDITIONS}:
        raise ValueError("Every event needs an explicit row for each edition")
    return cutoff


def export_version(snapshot, directory, previous=None):
    raw = snapshot.read_bytes()
    data = json.loads(raw)
    cutoff = validate_snapshot(data)
    version = data.get("version", snapshot.parent.name)
    if not re.fullmatch("[a-z0-9]+(?:-[a-z0-9]+)*", version):
        raise ValueError("Invalid dataset version")
    directory.mkdir(parents=True, exist_ok=False)
    (directory / "series").mkdir()
    manifest = {
        "schema": 2, "version": version, "cutoff": str(cutoff), "collected": data["collected"],
        "sha256": sha256(raw).hexdigest(), "source_sha256": data.get("source_sha256"),
        "generator": "research.dataset/1", "python": platform.python_version(),
        "scope": "canonical_titles_without_redirect_aggregation", "failures": {},
    }
    index = {key: manifest[key] for key in ("schema", "version", "cutoff", "collected", "sha256")}
    index["series"] = []
    all_series = []
    totals = Counter()
    metrics = metric({})
    with (
        (directory / "daily.csv").open("w", encoding="utf-8", newline="") as daily,
        (directory / "metrics.csv").open("w", encoding="utf-8", newline="") as output,
    ):
        date_writer = csv.writer(daily, lineterminator="\n")
        metric_writer = csv.writer(output, lineterminator="\n")
        date_writer.writerow(OBSERVATION_COLUMNS)
        metric_writer.writerow(("event", "edition", "n", *metrics))
        for row in data["series"]:
            anchor, values = expand(row, data["cutoff"])
            event, edition = row["event"], row["lang"]
            coverage = Counter({"observed": 0, "missing": 0, "future": 0})
            for day in DAYS:
                calendar = anchor + timedelta(days=day)
                state = "observed" if day in values else ("future" if calendar > cutoff else "missing")
                coverage[state] += 1
                date_writer.writerow(map(safe_cell, (event["id"], edition, row["title"], calendar, day, values.get(day), state)))
            result = metric(values)
            filename = f"series/{event['id']}-{edition}.json"
            record = {key: value for key, value in row.items() if key != "items"}
            record.update(n=len(values), metric=result, coverage=dict(coverage), series_path=filename)
            index["series"].append(record)
            all_series.append({**record, "views": [values.get(day) for day in DAYS]})
            write_json(directory / filename, all_series[-1])
            metric_writer.writerow((event["id"], edition, len(values), *result.values()))
            totals.update(coverage)
            if row["status"] != "ok":
                manifest["failures"][f"{event['id']}/{edition}"] = row["status"]
    write_json(directory / "index.json", index)
    write_json(directory / "dataset.json", {**index, "series": all_series})
    if previous:
        old = json.loads(previous.read_bytes())
        old_ids = {r["event"]["id"] for r in old["series"]}
        new_ids = {r["event"]["id"] for r in index["series"]}
        write_json(directory / "diff.json", {
            "previous": old.get("version"), "current": version,
            "added": sorted(new_ids - old_ids), "removed": sorted(old_ids - new_ids),
            "shared": sorted(old_ids & new_ids),
            "previous_observed": sum(r["n"] for r in old["series"]),
            "current_observed": totals["observed"],
        })
    manifest["counts"] = {
        "event": len({row["event"]["id"] for row in index["series"]}),
        "series": len(index["series"]), **totals,
    }
    manifest["files"] = {
        path.relative_to(directory).as_posix(): sha256(path.read_bytes()).hexdigest()
        for path in sorted(directory.rglob("*")) if path.is_file()
    }
    write_json(directory / "manifest.json", manifest)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--previous", type=Path, default=ROOT / "web/public/data/pilot.json")
    args = parser.parse_args()
    result = export_version(args.snapshot, args.directory, args.previous)
    print(result["version"], result["sha256"], result["counts"], result["failures"])
