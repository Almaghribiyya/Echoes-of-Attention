from research.analysis import ROOT, metric, export, expand
import pytest


def series():
    v = dict.fromkeys(range(-90, 12), 100)
    v.update({0: 1100, 1: 730, 2: 600})
    return v


def test_baseline_corrected():
    m = metric(series())
    assert (m["baseline"], m["threshold"], m["half_days"]) == (100, 600, 2)


def test_transient_crossing():
    v = series()
    v[3] = 900
    assert metric(v)["half_days"] == 4


def test_gap_not_zero():
    v = series()
    del v[8]
    v.update(dict.fromkeys(range(2, 8), 800))
    assert metric(v)["status"] == "gap"


def test_censoring():
    v = series()
    v.update(dict.fromkeys(range(2, 12), 800))
    assert metric(v)["status"] == "right_censored"


def test_flat():
    assert metric(dict.fromkeys(range(-90, 366), 42))["status"] == "weak_signal"


def test_no_baseline():
    assert metric({})["status"] == "insufficient"


def test_second_peak():
    v = series()
    v[10] = 890
    assert metric(v)["echo_day"] == 10


@pytest.mark.parametrize(
    "items", [[["2024-01-01", -1]], [["2024-01-01", 1]] * 2, [["2024-01-02", 2]]]
)
def test_invalid(items):
    with pytest.raises(ValueError):
        expand(
            {"event": {"date": "2024-01-01", "id": "x"}, "items": items}, "2024-01-01"
        )


def test_astronomy_metric_roundtrip(tmp_path):
    report = export(ROOT / "data/astronomy-v1/snapshot.json", tmp_path)
    eclipse = next(row for row in report["series"] if row["event"]["id"] == "eclipse" and row["lang"] == "en")
    assert len(eclipse["views"]) == 456
    assert eclipse["metric"]["half_days"] == 1
    assert len(report["series"]) == 10
