"""Deterministic offline export. The input is the compact immutable API snapshot."""

import argparse, csv, hashlib, json
from datetime import date, timedelta
from math import ceil
from statistics import median
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def metric(v, *, baseline_window=(-90, -8), confirmation=3):
    """v maps day relative to the anchor to a non-negative observed count."""
    first, last = baseline_window
    base = [x for k, x in v.items() if first <= k <= last]
    result = dict(
        baseline=None,
        peak_day=None,
        peak=None,
        threshold=None,
        half_days=None,
        last_evaluable=None,
        status="insufficient",
        echo_day=None,
    )
    if len(base) < ceil(0.8 * (last - first + 1)) or any(i not in v for i in range(-1, 8)):
        return result
    b = median(base)
    mad = median(abs(x - b) for x in base)
    p = max(range(-1, 8), key=lambda t: v[t])
    a = v[p] - b
    result.update(baseline=b, peak_day=p, peak=v[p])
    if a < max(20, 0.25 * b, 3 * 1.4826 * mad):
        result["status"] = "weak_signal"
        return result
    h = b + a / 2
    result.update(threshold=h, status="right_censored")
    last = max(v)
    for t in range(p + 1, last - confirmation + 2):
        crossing = [v.get(t + i) for i in range(confirmation)]
        if None in crossing:
            result["status"] = "gap"
            break
        result["last_evaluable"] = t - p
        if max(crossing) <= h:
            result.update(status="observed", half_days=t - p)
            # Mark an exploratory secondary peak only after a week below half.
            for j in range(t + max(7, confirmation), last):
                if (
                    all(k in v and v[k] <= h for k in range(j - 7, j))
                    and j in v
                    and j + 1 in v
                    and v[j] >= h
                    and v[j] > v[j - 1]
                    and v[j] >= v[j + 1]
                ):
                    result["echo_day"] = j
                    break
            break
    return result


def expand(row, cutoff):
    day = date.fromisoformat(row["event"]["date"])
    limit = date.fromisoformat(cutoff)
    v = {}
    for d, count in row["items"]:
        observed = date.fromisoformat(d)
        t = (observed - day).days
        if (
            t in v
            or t < -90
            or t > 365
            or observed > limit
            or observed.isoformat() != d
            or type(count) != int
            or count < 0
        ):
            raise ValueError(f"Bad day {d} in {row['event']['id']}")
        v[t] = count
    return day, v


def export(source, out):
    raw = source.read_bytes()
    data = json.loads(raw)
    meta = {"cutoff": data["cutoff"]}
    for key in ("collected", "sources"):
        if key in data:
            meta[key] = data[key]
    meta["sha256"] = hashlib.sha256(raw).hexdigest()
    meta["version"] = data.get("version", source.parent.name)
    series = []
    out.mkdir(parents=True, exist_ok=True)
    header = [
        "event",
        "edition",
        "title",
        "date",
        "relative_day",
        "views",
        "availability",
    ]
    seen = set()
    with (out / "daily.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(header)
        for row in data["series"]:
            e = row["event"]
            key = e["id"], row["lang"]
            if key in seen or row["lang"] not in ("en", "id"):
                raise ValueError(key)
            seen.add(key)
            day, v = expand(row, data["cutoff"])
            for t in range(-90, 366):
                d = str(day + timedelta(days=t))
                state = (
                    "observed"
                    if t in v
                    else ("future" if d > data["cutoff"] else "missing")
                )
                writer.writerow([*key, row["title"], d, t, v.get(t), state])
            item = {k: val for k, val in row.items() if k != "items"}
            item.update(
                metric=metric(v), n=len(v), views=[v.get(i) for i in range(-90, 366)]
            )
            series.append(item)
    meta["series"] = series
    (out / "observations.json").write_text(
        json.dumps(meta, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    with (out / "metrics.csv").open("w", encoding="utf-8", newline="") as f:
        wr = csv.writer(f, lineterminator="\n")
        wr.writerow(["event", "edition", "n", *metric({})])
        for row in series:
            m = row["metric"]
            wr.writerow([row["event"]["id"], row["lang"], row["n"], *m.values()])
    return meta


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input", type=Path, default=ROOT / "data/astronomy-v1/snapshot.json")
    p.add_argument("--out", type=Path, default=ROOT / "research/work/astronomy-analysis")
    a = p.parse_args()
    print(export(a.input, a.out)["sha256"])
