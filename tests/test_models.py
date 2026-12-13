from research.models import forecast, evaluate
from research.analysis import ROOT
import numpy as np
import pytest


def test_exact_decay():
    arr = 50 + 100 * np.exp(-0.2 * np.arange(14))
    pred = forecast(arr[:7], 50)
    assert np.allclose(pred["exponential"], arr[7:], atol=0.001)
    assert all(len(y) == 7 and np.isfinite(y).all() for y in pred.values())


def test_late():
    assert list(forecast([1, 2, 3, 4, 5, 6, 7], 1)) == ["persistence"]


def test_no_future():
    with pytest.raises(ValueError):
        forecast(list(range(14)), 0)


def test_baselines(tmp_path):
    rows = evaluate(out=tmp_path / "results.csv")
    assert sum(r[2] == "persistence" for r in rows) == 12
    assert all(r[3] >= 0 and r[4] >= 0 for r in rows)
