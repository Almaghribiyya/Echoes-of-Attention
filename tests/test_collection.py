from datetime import date
import json

import httpx
import pytest

from research import collect, dataset


def item(timestamp="2020010100", views=0):
    return {
        "project": "en.wikipedia", "article": "Article", "access": "all-access",
        "agent": "user", "granularity": "daily", "timestamp": timestamp, "views": views,
    }


def test_daily_calendar_preserves_zero_and_rejects_duplicate():
    anchor = date(2020, 1, 1)
    assert collect.parse_items({"items": [item()]}, "Article", "en", anchor, anchor) == [["2020-01-01", 0]]
    with pytest.raises(collect.AcquisitionError, match="Duplicate"):
        collect.parse_items({"items": [item(), item()]}, "Article", "en", anchor, anchor)


def test_resume_skips_completed_edition(tmp_path, monkeypatch):
    events = tmp_path / "events.csv"
    events.write_text(
        "id,date,category,scope,qid,en,id_label,source\n"
        "sample,2020-01-01,science,international,Q1,Subject,Subjek,https://example.org\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("EOA_USER_AGENT", "EchoesTests (https://example.org)")
    failed = True
    editions = []

    def request(client, url):
        if "EntityData" in url:
            return {"entities": {"Q1": {"sitelinks": {
                "enwiki": {"title": "Article"}, "idwiki": {"title": "Article"},
            }, "lastrevid": 1}}}
        edition = "en" if "en.wikipedia" in url else "id"
        editions.append(edition)
        if edition == "id" and failed:
            raise collect.AcquisitionError("transport", "Simulated outage")
        return {"items": [{**item(), "project": edition + ".wikipedia"}]}

    monkeypatch.setattr(collect, "request", request)
    out = tmp_path / "study-test"
    cutoff = date(2020, 1, 2)
    with pytest.raises(collect.AcquisitionError, match="Simulated outage"):
        collect.collect(out, cutoff, events)
    partial = json.loads((out / "partial.json").read_bytes())
    assert len(partial["series"]) == 1
    assert partial["failures"]["sample/id"]["code"] == "transport"
    failed = False
    collect.collect(out, cutoff, events, resume=True)
    assert editions == ["en", "id", "id"]
    snapshot = out / "snapshot.json"
    original = snapshot.read_bytes()
    manifest = dataset.export_version(snapshot, tmp_path / "public")
    assert manifest["counts"] == {"event": 1, "series": 2, "observed": 2, "missing": 182, "future": 728}
    assert snapshot.read_bytes() == original
    with pytest.raises(ValueError, match="frozen"):
        collect.collect(out, cutoff, events, resume=True)


def test_retry_after_and_redirect(monkeypatch):
    delays = []
    monkeypatch.setattr(collect.time, "sleep", delays.append)
    codes = iter([429, 200, 301])

    def handle(request):
        return httpx.Response(next(codes), headers={"Retry-After": "9"}, json={"items": []})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        assert collect.request(client, "https://example.org") == {"items": []}
        assert 9 in delays
        with pytest.raises(collect.AcquisitionError, match="301"):
            collect.request(client, "https://example.org")
