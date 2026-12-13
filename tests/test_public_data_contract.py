from hashlib import sha256
from pathlib import Path
import json

from research.astronomy import export, PUBLIC, SNAPSHOT


def read_json(path):
    return json.loads(path.read_bytes())


def test_astronomy_export_is_reproducible(tmp_path):
    first, second = tmp_path / "first", tmp_path / "second"
    manifest = export(SNAPSHOT, first)
    assert manifest == export(SNAPSHOT, second) == read_json(PUBLIC / "manifest.json")
    assert manifest["snapshot_sha256"] == sha256(SNAPSHOT.read_bytes()).hexdigest()
    for name in (*manifest["files"], "manifest.json"):
        assert (first / name).read_bytes() == (second / name).read_bytes() == (PUBLIC / name).read_bytes()


def test_public_catalog_matches_selected_series():
    index = read_json(PUBLIC / "index.json")
    keys = {(row["event"]["id"], row["lang"]) for row in index["series"]}
    ids = {"eclipse", "m87-image", "webb-first-images", "artemis-ii-launch", "apollo-50"}
    assert keys == {(identifier, lang) for identifier in ids for lang in ("en", "id")}
    assert len(keys) == len(index["series"]) == 10
    assert not (PUBLIC.parent / "pilot.json").exists()
    assert not (PUBLIC.parent / "extension-v1").exists()
    for row in index["series"]:
        assert row["event"]["category"] in {"sky-events", "observations", "missions"}
        name = f"series/{row['event']['id']}-{row['lang']}.json"
        assert row["series_path"] == name
        series = read_json(PUBLIC / name)
        views = series.pop("views")
        assert series == row
        assert len(views) == 456
        assert sum(value is not None for value in views) == row["n"]
        assert all(value is None or type(value) is int and value >= 0 for value in views)
