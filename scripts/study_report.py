"""Render the English extension report from the checked analysis and dataset manifest."""
from importlib.metadata import version
from pathlib import Path
from statistics import median
import json
import sys

import mistune

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "web/public"


def load(path):
    return json.loads(path.read_bytes())


def markdown(data, manifest):
    counts = manifest["counts"]
    summary = data["summary"]
    methods = {
        "persistence": "Persistence", "seasonal_naive": "Seasonal naive",
        "exponential": "Exponential", "power": "Shifted power law",
        "stretched": "Stretched exponential",
    }
    forecast = "\n".join(
        f"| {methods[name]} | {row['scored']} | {row['matched']} | {row['median_mae']:.2f} | {row['median_rmse']:.2f} |"
        for name, row in data["forecast_summary"].items()
    )
    sensitivity = "\n".join(
        f"| {name.replace('_', ' ').capitalize()} | {sum(row['status'].values())} | {row['status'].get('observed',0)} | {row['observed_median']} | {row['echo_count']} |"
        for name, row in data["sensitivity"].items()
    )
    fits = []
    for name in ("exponential", "power", "stretched"):
        primary = [r["primary"]["models"][name] for r in data["fits"] if name in r["primary"]["models"]]
        echo = [r["before_echo"]["models"][name] for r in data["fits"] if name in r["before_echo"]["models"]]
        empirical = [row["mae"] for row in primary if row["converged"]]
        echo_mae = [row["mae"] for row in echo if row["converged"]]
        fits.append(f"| {methods[name]} | {sum(row['converged'] for row in primary)}/{len(primary)} | "
                    f"{sum(row['boundary'] for row in primary)} | {median(empirical):.2f} | {median(echo_mae):.2f} |")
    packages = ", ".join(f"{name} {version(name)}" for name in ("numpy", "scipy", "scikit-learn", "nbformat"))
    interval = "–".join(f"{value:g}" for value in data["bootstrap"]["interval"])
    group_counts = data["regression"]["folds"]
    fold_notes = ", ".join(f"{row['training_groups']} train / {row['evaluation_groups']} evaluation" for row in group_counts)
    return f"""# Echoes of Attention

## Canonical-title extension · research report

**Muhammad Rezka Al Maghribi · {data['version']} · 13 December 2026**

We measured when daily Wikipedia visits fell below half their local excess above baseline. The extension contains **{counts['event']} distinct events** spanning six categories and both geographic scopes. The observed-only median was **{summary['observed_median']} days** among {summary['status']['observed']} measurable edition records. The sample is exploratory and the study target is 300 events.

### Sources and scope

The 13 Indonesian and 13 international triggers cover 2016–2026. The canonical-title observation window spans days −90 to +365, with a cutoff of {manifest['cutoff']} UTC. The snapshot acquisition began at {manifest['collected']} UTC. A total of {counts['observed']:,} article-days were observed, {counts['missing']:,} had no value by the cutoff, and {counts['future']:,} fall after it. The two edition rows per event include no observations when an edition was excluded or returned no records.

The measure is daily all-access, user-classified article activity from Wikimedia Analytics. Repeat views contribute. Editions are separate article languages. Location, memory, and event causality are beyond the data. An article may cover other developments. The title audit used observed creation evidence, outgoing move logs and current alias samples. Counts retain canonical-title scope and do not aggregate redirects.

### Empirical duration and sensitivity

Baseline is the median over days −90 through −8. The earliest maximum from day −1 through +7 defines the local peak. We require the excess to clear strength thresholds based on the baseline and its dispersion. Measured duration begins at the peak and ends at the first of three days at or below the half-excess threshold. A gap or truncated follow-up can prevent confirmation. Weak signals retain their own status.

| Rule | Evaluated records | Measured | Median days | Rebound candidates |
|---|---:|---:|---:|---:|
{sensitivity}

The primary calculation found {summary['status'].get('weak_signal',0)} weak signals, {summary['status'].get('insufficient',0)} insufficient series, and {summary['echo_count']} candidate rebounds. The conditional 95% group-bootstrap interval was {interval} days, based on {data['bootstrap']['groups']} observed article groups, 1,000 resamples and seed 42. It describes resampling within this selected sample. The survival sensitivity includes measured and right-censored durations and excludes indeterminate gaps. A candidate rebound is an outcome of the detection rule. Dated evidence is required to explain its cause.

### Retrospective curves

Fit the three bounded curves to the first consecutive post-peak days, ending at day 30 or at an earlier missing day. The sensitivity ends before a detected rebound if it precedes that window. Model half-lives and residuals are available separately in the analysis JSON.

| Model | Converged / attempted | At parameter bound | Median fit MAE | Median before-echo MAE |
|---|---:|---:|---:|---:|
{chr(10).join(fits)}

### Historical forecasting

Origins were +6, +13, and +20. Training uses the available pre-event baseline and observations through the chosen origin. The following seven complete counts form the scoring window. Values below are medians in daily views over the matched folds, with separate counts for all scored folds per method.

| Method | Scored folds | Matched folds | Median MAE | Median RMSE |
|---|---:|---:|---:|---:|
{forecast}

Short-window empirical strength and model fit eligibility have distinct denominators. The shifted power model sometimes saturated its parameter bounds. The exponential model had the lowest matched median MAE here, while the stretched model had the lowest median RMSE. Rankings depend on the sample, loss and origin. Repeated folds and language editions share event context and should not be treated as independent generalization evidence.

### Grouped modeling and reproducibility

The cluster analysis had {data['clustering']['groups']} of the {data['clustering']['minimum']} groups required. Observed-only regression eligible groups totalled {data['regression']['eligible_groups']}. Chronological fold counts after group and observation-window purges were {fold_notes}. Neither task reached its prespecified evidence threshold.

Snapshot SHA-256 `{data['sha256']}`. Export runtime Python {manifest['python']}. Analysis environment {packages}. Rerun the offline exporter and analysis and compare the manifest, JSON and [notebook](STUDY.ipynb). See the [frozen protocol](STUDY-PROTOCOL.md) and the event evidence in `data/candidates.csv` and `data/curation-log.csv`.

**Sources** · [Wikimedia Analytics page views](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/reference/page-views.html) · [Wikidata entity data](https://www.wikidata.org/wiki/Wikidata:Data_access) · [MediaWiki move log interface](https://www.mediawiki.org/wiki/API:Logevents)
"""


if __name__ == "__main__":
    result = load(ROOT / "research/artifacts/extension-analysis.json")
    manifest = load(PUBLIC / "data/extension-v1/manifest.json")
    assert result["sha256"] == manifest["sha256"]
    report = markdown(result, manifest)
    path = ROOT / "research/STUDY-REPORT.md"
    path.write_text(report, encoding="utf-8", newline="\n")
    if len(sys.argv) == 2:
        html = mistune.create_markdown(escape=True, plugins=["table"])(report)
        Path(sys.argv[1]).write_text(html, encoding="utf-8", newline="\n")
