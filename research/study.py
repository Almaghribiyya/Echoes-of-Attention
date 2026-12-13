"""Run the preregistered exploratory extension analysis from a derived dataset."""

import argparse
from collections import Counter, defaultdict
from datetime import date, timedelta
import json
from pathlib import Path
from statistics import median

import numpy as np

from .analysis import metric
from .dataset import write_json
from .models import FORMS, fit_decays

SEED = 42
METHODS = ("persistence", "seasonal_naive", *FORMS)
ORIGINS = (6, 13, 20)
ROOT = Path(__file__).resolve().parents[1]


def observed(row):
    return {day: value for day, value in enumerate(row["views"], -90) if value is not None}


def group(row):
    return row["event"].get("entity_group") or row["event"]["qid"]


def forecast_data(baseline_values, early):
    """Produce forecasts from provided training data only."""
    if len(baseline_values) < 67 or len(early) < 7 or any(value is None for value in early):
        return {}
    values = np.asarray(early)
    baseline = median(baseline_values)
    peak = int(np.argmax(values))
    prediction = {"persistence": np.repeat(values[-1], 7), "seasonal_naive": values[-7:]}
    if len(values) - peak >= 5 and values[peak] > baseline:
        days = np.arange(len(values), len(values) + 7) - peak
        prediction.update(
            (name, projected) for name, fit, projected in fit_decays(values[peak:], baseline, days)
            if fit.success
        )
    return prediction


def errors(truth, prediction):
    residuals = np.asarray(truth) - prediction
    return float(abs(residuals).mean()), float(np.sqrt(np.mean(residuals**2)))


def forecast_folds(row):
    values = row["views"]
    baseline = [value for value in values[:83] if value is not None]
    for origin in ORIGINS:
        train = values[90:91 + origin]
        prediction = forecast_data(baseline, train)
        actual = values[91 + origin:98 + origin]
        scores = {
            name: dict(zip(("mae", "rmse"), errors(actual, model)))
            for name, model in prediction.items()
            if len(actual) == 7 and all(value is not None for value in actual)
        }
        yield {
            "event": row["event"]["id"], "edition": row["lang"], "origin": origin,
            "train": train, "actual": actual, "scores": scores,
            "predictions": {name: model.tolist() for name, model in prediction.items()},
        }


def retrospective(row, stop_before_echo):
    data = observed(row)
    m = row["metric"]
    peak, base = m["peak_day"], m["baseline"]
    if m["threshold"] is None:
        return {"status": "no_qualified_peak", "models": {}}
    stop = peak + 31
    if stop_before_echo and m["echo_day"] is not None:
        stop = min(stop, m["echo_day"])
    values = []
    for day in range(peak, stop):
        if day not in data:
            break
        values.append(data[day])
    if len(values) < 7:
        return {"status": "insufficient_consecutive_days", "n": len(values), "models": {}}
    models = {}
    for name, fit, predicted in fit_decays(values, base, np.arange(len(values))):
        mae, rmse = errors(values, predicted)
        params = fit.x.tolist()
        scale, *shape = params
        if name == "exponential":
            duration = np.log(2) / scale
        elif name == "power":
            duration = scale * np.expm1(np.log(2) / shape[0])
        else:
            duration = scale * np.log(2) ** (1 / shape[0])
        models[name] = {
            "converged": fit.success, "boundary": bool(np.any(fit.active_mask)),
            "parameters": params, "half_days": float(duration) if fit.success else None,
            "mae": mae if fit.success else None, "rmse": rmse if fit.success else None,
            "fitted": predicted.tolist() if fit.success else None,
        }
    return {"status": "evaluated", "start": peak, "n": len(values), "actual": values, "models": models}


def describe(metrics):
    values = [row["half_days"] for row in metrics if row["half_days"] is not None]
    return {"status": dict(Counter(row["status"] for row in metrics)),
            "observed_median": median(values) if values else None,
            "echo_count": sum(row["echo_day"] is not None for row in metrics)}


def survival(metrics):
    times = defaultdict(lambda: [0, 0])
    for m in metrics:
        if m["status"] == "observed":
            times[m["half_days"]][0] += 1
        elif m["status"] == "right_censored" and m["last_evaluable"] is not None:
            times[m["last_evaluable"]][1] += 1
    risk = sum(sum(count) for count in times.values())
    probability = 1.0
    curve = []
    for day, (crossings, censored) in sorted(times.items()):
        probability *= 1 - crossings / risk
        curve.append({"day": day, "survival": probability, "n_at_risk": risk, "events": crossings, "censored": censored})
        risk -= crossings + censored
    return curve


def bootstrap(series):
    groups = defaultdict(list)
    for row in series:
        value = row["metric"]["half_days"]
        if value is not None:
            groups[group(row)].append(value)
    eligible = list(groups.values())
    result = {"groups": len(eligible), "seed": SEED, "replicates": 1000, "interval": None}
    if len(eligible) >= 20:
        random = np.random.default_rng(SEED)
        draws = (
            median([value for index in indexes for value in eligible[index]])
            for indexes in random.integers(0, len(eligible), size=(1000, len(eligible)))
        )
        result["interval"] = np.quantile(list(draws), [.025, .975]).tolist()
    return result


def clusters(series):
    features = defaultdict(list)
    for row in series:
        m = row["metric"]
        if m["half_days"] is not None:
            features[group(row)].append([
                np.log1p(m["baseline"]), np.log1p(m["peak"] - m["baseline"]),
                m["peak_day"], m["half_days"],
            ])
    if len(features) < 40:
        return {"status": "insufficient_groups", "groups": len(features), "minimum": 40, "points": []}
    from sklearn.cluster import AgglomerativeClustering, KMeans
    from sklearn.decomposition import PCA
    from sklearn.metrics import adjusted_rand_score, silhouette_score
    from sklearn.preprocessing import StandardScaler

    values = StandardScaler().fit_transform([np.median(rows, axis=0) for rows in features.values()])
    choices = []
    random = np.random.default_rng(SEED)
    for algorithm in ("kmeans", "ward"):
        for count in (2, 3, 4):
            def classify(sample):
                estimator = KMeans(n_clusters=count, n_init=10, random_state=SEED) if algorithm == "kmeans" else AgglomerativeClustering(n_clusters=count)
                return estimator.fit_predict(sample)
            labels = classify(values)
            if len(set(labels)) < 2:
                continue
            stability = []
            for _ in range(20):
                indexes = random.choice(len(values), size=int(.8 * len(values)), replace=False)
                stability.append(adjusted_rand_score(labels[indexes], classify(values[indexes])))
            choices.append((silhouette_score(values, labels), median(stability), algorithm, count, labels))
    if not choices:
        return {"status": "no_distinct_clusters", "groups": len(features), "points": []}
    score, stability, algorithm, count, labels = max(choices, key=lambda item: item[:2])
    pca = PCA(n_components=2)
    points = pca.fit_transform(values)
    return {
        "status": "descriptive" if stability >= .65 else "unstable", "groups": len(features),
        "algorithm": algorithm, "k": count, "silhouette": score, "stability": stability,
        "variance": pca.explained_variance_ratio_.tolist(),
        "comparisons": [dict(silhouette=s, stability=t, algorithm=a, k=k) for s, t, a, k, _ in choices],
        "points": [dict(group=key, x=float(x), y=float(y), cluster=int(label))
                   for key, (x, y), label in zip(features, points, labels)],
    }


def regression(series):
    from sklearn.linear_model import Ridge
    from sklearn.metrics import r2_score
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    examples = []
    for row in series:
        values, m = row["views"], row["metric"]
        base = [value for value in values[:83] if value is not None]
        early = values[90:97]
        if len(base) < 67 or None in early or m["half_days"] is None:
            continue
        crossing = m["peak_day"] + m["half_days"]
        if crossing <= 6:
            continue
        anchor = date.fromisoformat(row["event"]["date"])
        baseline = median(base)
        examples.append((
            anchor, group(row), [np.log1p(baseline), np.log1p(max(0, max(early) - baseline)),
                                np.log1p(early[-1]), np.log1p(early[-1]) - np.log1p(early[-4])],
            crossing - 6, anchor + timedelta(days=crossing + 2),
        ))
    anchors = sorted({value[0] for value in examples})
    folds = []
    boundaries = [anchors[int(len(anchors) * fraction)] for fraction in (.6, .8)] if anchors else []
    latest_groups = {row[1] for row in examples if row[0] >= boundaries[-1]} if boundaries else set()
    for index, boundary in enumerate(boundaries):
        final = index == len(boundaries) - 1
        test = [
            row for row in examples if row[0] >= boundary
            and (final or (row[0] < boundaries[-1] and row[1] not in latest_groups))
        ]
        test_groups = {row[1] for row in test}
        train = [row for row in examples if row[1] not in test_groups | latest_groups
                 and row[0] + timedelta(days=365) < boundary - timedelta(days=90)
                 and row[4] < boundary + timedelta(days=6)]
        train_count = len({row[1] for row in train})
        outcome = {"start": str(boundary), "training_groups": train_count,
                   "evaluation_groups": len(test_groups), "score": None}
        if train_count >= 20 and len(test_groups) >= 8:
            training, target = [row[2] for row in train], [row[3] for row in train]
            y = [row[3] for row in test]
            model = make_pipeline(StandardScaler(), Ridge(alpha=1)).fit(training, target)
            prediction = model.predict([row[2] for row in test])
            outcome["score"] = {
                name: {"mae": errors(y, estimate)[0], "rmse": errors(y, estimate)[1],
                       "r2": float(r2_score(y, estimate)) if len(set(y)) > 1 else None}
                for name, estimate in (("median", np.repeat(median(target), len(y))), ("ridge", prediction))
            }
        folds.append(outcome)
    return {"status": "evaluated" if any(fold["score"] for fold in folds) else "insufficient_groups",
            "eligible_groups": len({row[1] for row in examples}), "folds": folds}


def study(data):
    series = data["series"]
    outcomes = []
    sensitivity = defaultdict(list)
    for row in series:
        values = observed(row)
        primary = metric(values)
        if primary != row["metric"]:
            raise ValueError("Published dataset metric and estimator differ")
        variants = {
            "primary": primary, "one_day": metric(values, confirmation=1),
            "seven_days": metric(values, confirmation=7),
            "recent_baseline": metric(values, baseline_window=(-60, -8)),
        }
        if row["event"].get("anchor_precision") == "date":
            variants.update(
                anchor_minus_one=metric({day + 1: value for day, value in values.items()}),
                anchor_plus_one=metric({day - 1: value for day, value in values.items()}),
            )
        for name, value in variants.items():
            sensitivity[name].append(value)
        outcomes.append({"event": row["event"]["id"], "edition": row["lang"],
                         "primary": retrospective(row, False),
                         "before_echo": retrospective(row, True)})
    folds = [fold for row in series for fold in forecast_folds(row)]
    matched = [row["scores"] for row in folds if len(row["scores"]) == len(METHODS)]
    forecast_summary = {}
    for name in METHODS:
        row_scores = [row["scores"][name] for row in folds if name in row["scores"]]
        forecast_summary[name] = {
            "scored": len(row_scores), "matched": len(matched),
            **{f"median_{key}": median(row[name][key] for row in matched) if matched else None
               for key in ("mae", "rmse")},
        }
    return {
        "version": data["version"], "sha256": data["sha256"], "cutoff": data["cutoff"],
        "events": len({row["event"]["id"] for row in series}), "series": len(series),
        "observed": sum(row["n"] for row in series), "summary": describe(sensitivity["primary"]),
        "sensitivity": {name: describe(rows) for name, rows in sensitivity.items()},
        "without_proxies": describe([row["metric"] for row in series if row["event"].get("link_type") != "proxy"]),
        "survival": survival(sensitivity["primary"]), "bootstrap": bootstrap(series),
        "fits": outcomes, "forecasts": folds, "forecast_summary": forecast_summary,
        "clustering": clusters(series), "regression": regression(series),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = study(json.loads(args.dataset.read_bytes()))
    write_json(args.output, result)
    print(result["version"], result["summary"], result["forecast_summary"])
