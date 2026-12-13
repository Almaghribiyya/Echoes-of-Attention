from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "web" / "public" / "data"


def _read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_pilot_dataset_contract() -> None:
    pilot = _read_json(PUBLIC / "pilot.json")
    assert pilot["version"] == "pilot-v1"
    assert isinstance(pilot["series"], list)
    assert len(pilot["series"]) == 12
    assert all(len(row["views"]) == 456 for row in pilot["series"])


def test_extension_index_contract() -> None:
    index = _read_json(PUBLIC / "extension-v1" / "index.json")
    manifest = _read_json(PUBLIC / "extension-v1" / "manifest.json")
    assert index["schema"] == 2
    assert index["version"] == "extension-v1"
    assert isinstance(index["series"], list)
    series_files = [name for name in manifest["files"] if name.startswith("series/") and name.endswith(".json")]
    assert len(index["series"]) == len(series_files)
    for row in index["series"]:
        assert row["series_path"].startswith("series/")
        assert (PUBLIC / "extension-v1" / row["series_path"]).exists()


def test_extension_manifest_hashes_match_files() -> None:
    manifest = _read_json(PUBLIC / "extension-v1" / "manifest.json")
    files = manifest["files"]
    assert isinstance(files, dict) and files
    for relative, digest in files.items():
        target = PUBLIC / "extension-v1" / relative
        assert target.exists(), f"Missing manifest file: {relative}"
        assert _sha256(target) == digest, f"Digest mismatch for: {relative}"


def test_pilot_analysis_schema_minimum() -> None:
    analysis = _read_json(ROOT / "research/artifacts/pilot-analysis.json")
    assert analysis["version"] == "pilot-v1"
    assert analysis["events"] == 6
    assert analysis["series"] == 12
    assert "summary" in analysis and "fits" in analysis and "forecasts" in analysis
    assert isinstance(analysis["fits"], list) and analysis["fits"]
    assert isinstance(analysis["forecasts"], list) and analysis["forecasts"]
