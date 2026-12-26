# Price Tracker

GitHub Pages serves this repository directly. The list reads `data/index.json` and each item reads `data/items/<id>.json`. All paths are relative so the site works under a project subdirectory. Tracking, purchase and resume actions open GitHub issue forms in `alexeynesteruk/price-tracker-data`.

## Local preview and checks

Serve the repository root over HTTP with `python3 -m http.server 8000 --bind 127.0.0.1`. The browser needs HTTP to load modules and JSON. No build step or CDN access is required.

For development use Node 24.15 or newer in the Node 24 series and run

```sh
npm ci --ignore-scripts
npm run check
```

The checks compare the published Chart.js file and licenses with the installed packages, exercise navigation and charts, and check the public snapshot for inconsistent records and private fields. The GitHub Actions workflow runs the same checks on pushes and pull requests.

Update dependencies with

```sh
npm install --ignore-scripts --save-exact chart.js@latest
npm install --ignore-scripts --save-dev --save-exact jsdom@latest
npm run vendor
npm run check
npm audit
```

Include the lockfile and regenerated `vendor/` files in the same change. Only item pages load Chart.js. The date axis uses UTC and the browser's Intl API.

## Refreshing prices

The sibling data repository owns price collection and verdicts. From its root, export to the site checkout and check the result before publishing.

```sh
python3 -m scripts.build_site items ../price-tracker-site
cd ../price-tracker-site
npm run check
```

The exporter defaults to the sibling site and accepts an explicit output directory. It replaces generated JSON and prunes obsolete item pages. Use a temporary output directory when experimenting. Treat all published files as public, including data the page does not display. Keep purchase notes, order numbers, evidence and private vault paths in the source repository.

## Reading the data

- Prices are in USD. The Bought form uses the selected store's currency.
- The site marks assessments older than 36 hours as historical. A successful store check can record that an item was out of stock.
- Live observations form stepped lines. Stock-outs and suspect observations break them. Imported historical observations are isolated points. Store buttons filter both the chart and its data table.
- The 12-month low includes recorded deals. The baseline floor comes from the exporter and excludes imported deal events and the latest 36 hours.
