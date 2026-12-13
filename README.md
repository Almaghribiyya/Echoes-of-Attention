# Echoes of Attention

*How long do events in space hold our attention?*

An English–Indonesian data science portfolio about how attention to astronomy and space events changes on Wikipedia. Search the atlas, examine daily views and how long interest stays elevated, or compare up to three events.

## Local preview

Use Node 24 LTS and npm. At the repository root run `npm ci` and `npm run dev`. The local server prints its address. All curated routes work from static files after installation. Browse the Indonesian versions under `/id/`. For a production preview run `npm run build` and `npm run preview`. Use Wrangler's local Worker server to test optional Wikimedia queries. Set a public contact User-Agent only for an intentional live test.

## Reproduce the astronomy atlas

The atlas uses five events with Wikipedia views in English and Indonesian through 11 December 2026 UTC. The event groups cover sky phenomena, astronomical observations, and exploration milestones. Article activity measures how page views change over time.

Run the deterministic exporter with Python 3.12 from the repository root. Choose a new output directory.

```sh
python -m research.astronomy research/work/astronomy-reproduction
python -m pytest -q tests
npm run check
npm test
npm run build
npm run test:e2e
npm run dry-run
```

Compare the exported files with the [public astronomy manifest](web/public/data/astronomy-v1/manifest.json). The [input snapshot](data/astronomy-v1/snapshot.json) records the original observations and source versions. The [curation register](data/astronomy-v1/curation.json) records candidates and provenance.

Each event links to date evidence. A project-wide open-source license is pending. Preserve third-party notices. [Wikimedia Analytics](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/) · [Wikidata](https://www.wikidata.org/)
