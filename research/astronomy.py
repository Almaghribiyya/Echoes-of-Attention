"""Export the versioned astronomy snapshot for the static atlas."""

import argparse
from hashlib import sha256
import json
from pathlib import Path

from .analysis import expand, metric
from .dataset import validate_snapshot, write_json

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "data/astronomy-v1/snapshot.json"
PUBLIC = ROOT / "web/public/data/astronomy-v1"
CATEGORIES = {"sky-events", "observations", "cosmology", "missions"}


def export(snapshot: Path, output: Path):
    raw = snapshot.read_bytes()
    data = json.loads(raw)
    validate_snapshot(data)
    records = []
    for row in data["series"]:
        event = row["event"]
        category = event["atlas_category"]
        if category not in CATEGORIES:
            raise ValueError(f"Unknown astronomy category: {category}")
        _, observations = expand(row, data["cutoff"])
        result = metric(observations)
        if result != row["original_metric"]:
            raise ValueError(f"Frozen metric mismatch for {event['id']}/{row['lang']}")
        records.append({
            **{key: value for key, value in row.items() if key not in ("items", "original_metric", "event")},
            "event": {**event, "category": category},
            "n": len(observations),
            "metric": result,
            "series_path": f"series/{event['id']}-{row['lang']}.json",
            "views": [observations.get(day) for day in range(-90, 366)],
        })

    output.mkdir(parents=True, exist_ok=False)
    (output / "series").mkdir()
    index = {"version": data["version"], "cutoff": data["cutoff"], "series": []}
    for record in records:
        write_json(output / record["series_path"], record)
        index["series"].append({key: value for key, value in record.items() if key != "views"})
    write_json(output / "index.json", index)
    manifest = {
        "version": data["version"], "cutoff": data["cutoff"],
        "snapshot_sha256": sha256(raw).hexdigest(), "sources": data["sources"],
        "events": len({record["event"]["id"] for record in records}),
        "series": len(records),
        "files": {
            path.relative_to(output).as_posix(): sha256(path.read_bytes()).hexdigest()
            for path in sorted(output.rglob("*.json"))
        },
    }
    write_json(output / "manifest.json", manifest)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="A new output directory")
    parser.add_argument("--snapshot", type=Path, default=SNAPSHOT)
    args = parser.parse_args()
    print(export(args.snapshot, args.output)["snapshot_sha256"])
