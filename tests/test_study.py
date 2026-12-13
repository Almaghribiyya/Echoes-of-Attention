from research.analysis import metric
from research.study import forecast_folds, survival


def test_holdout_changes_scores_without_changing_forecasts():
    baseline = [20] * 90
    early = [820, 400, 210, 120, 70, 50, 40]
    row = {
        "event": {"id": "fixture"},
        "lang": "en",
        "views": baseline + early + [30] * 7 + [20] * 352,
    }
    before = next(forecast_folds(row))
    row["views"][97:104] = [300] * 7
    after = next(forecast_folds(row))
    assert before["predictions"] == after["predictions"]
    assert before["scores"] != after["scores"]
    row["views"][97] = None
    missing = next(forecast_folds(row))
    assert missing["predictions"] == after["predictions"]
    assert missing["scores"] == {}


def test_censoring_and_confirmation_sensitivity():
    values = dict.fromkeys(range(-90, 14), 100)
    values.update({0: 900, 1: 400, 2: 700, 3: 710, 4: 600})
    assert metric(values, confirmation=1)["half_days"] == 1
    assert metric(values, confirmation=7)["half_days"] == 5
    curves = survival([
        {"status": "observed", "half_days": 1},
        {"status": "right_censored", "last_evaluable": 5},
        {"status": "gap", "last_evaluable": 4},
    ])
    assert [(point["day"], point["n_at_risk"], point["survival"]) for point in curves] == [(1, 2, .5), (5, 1, .5)]
