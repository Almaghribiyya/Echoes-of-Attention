"""Illustrative fixed-origin forecasting with an observed persistence baseline."""

import csv
from pathlib import Path
import json
import numpy as np

from .analysis import expand
from scipy.optimize import least_squares

ROOT = Path(__file__).resolve().parents[1]


FORMS = {
        "exponential": (lambda x, b: np.exp(-b[0] * x), [0.2], [0.001], [5.0]),
        "power": (
            lambda x, b: (1 + x / b[0]) ** (-b[1]),
            [1.0, 1.0],
            [0.05, 0.05],
            [120, 8],
        ),
        "stretched": (
            lambda x, b: np.exp(-((x / b[0]) ** b[1])),
            [2.0, 1.0],
            [0.05, 0.1],
            [180, 3],
        ),
}


def fit_decays(observed, baseline, days):
    """Fit baseline-adjusted curves from a fixed positive starting amplitude."""
    values = np.asarray(observed, dtype=float)
    amplitude = values[0] - baseline
    t = np.arange(len(values))
    norm = (values - baseline) / amplitude
    for name, (func, x0, lower, upper) in FORMS.items():
        fit = least_squares(
            lambda pars: func(t, pars) - norm, x0, bounds=(lower, upper), max_nfev=2000
        )
        yield name, fit, baseline + amplitude * func(days, fit.x)


def forecast(train, baseline):
    """Only days 0..6 are allowed. Origin is the last observed daily count."""
    a = np.asarray(train, dtype=float)
    if a.shape != (7,) or not np.isfinite(a).all() or np.any(a < 0):
        raise ValueError("Need seven known, non-negative days")
    p = int(np.argmax(a))
    future = np.arange(7, 14) - p
    out = {"persistence": np.repeat(a[-1], 7)}
    if p > 2 or a[p] <= baseline:
        return out
    for name, fit, prediction in fit_decays(a[p:], baseline, future):
        if fit.success:
            out[name] = prediction
    return out


def evaluate(
    source=ROOT / "data/astronomy-v1/snapshot.json", out=ROOT / "research/work/astronomy-backtest.csv"
):
    rows = []
    snapshot = json.loads(source.read_text(encoding="utf-8"))
    for r in snapshot["series"]:
        _, observed = expand(r, snapshot["cutoff"])
        values = [observed.get(day) for day in range(-90, 366)]
        pre_event = [value for value in values[:83] if value is not None]
        if len(pre_event) < 67 or None in values[90:104]:
            continue
        predicted = forecast(values[90:97], np.median(pre_event))
        truth = np.array(values[97:104])
        for name, pred in predicted.items():
            diff = pred - truth
            rows.append(
                [
                    r["event"]["id"],
                    r["lang"],
                    name,
                    round(abs(diff).mean(), 3),
                    round(np.sqrt(np.mean(diff**2)), 3),
                ]
            )
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["event", "edition", "model", "mae", "rmse"])
        w.writerows(rows)
    return rows


if __name__ == "__main__":
    print("Evaluation rows:", len(evaluate()))
