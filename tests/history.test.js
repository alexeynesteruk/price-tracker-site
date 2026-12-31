import test from "node:test";
import assert from "node:assert/strict";
import { chartConfig, datasets, inPeriod, observations, yearLow } from "../history.js";
import { dateLabel, isFresh, observationDate, usd, webURL } from "../ui.js";

const now = Date.parse("2026-12-03T00:00:00Z");
const DAY = 86_400_000;
const poll = (days, price, attrs) => ({
  ts: new Date(now - days * DAY).toISOString(), store: "shop", kind: "live",
  in_stock: price != null, price_usd: price, ...attrs,
});

test("historical deals stay independent of a store's live history, including duplicate dates", () => {
  const source = [poll(1, 60), poll(4, 70, { kind: "seed" }), poll(3, 72), poll(4, 71, { kind: "seed" }),
    poll(2, null), poll(0.5, 10, { suspect: true }), poll(0, 65), poll(1, null, { store: "empty" })];
  const colors = new Map([["shop", "#abc"]]);
  const [seed, live, extra] = datasets(observations(source, now), colors);
  assert.equal(extra, undefined);
  assert.equal(seed.showLine, false);
  assert.deepEqual(seed.data.map((d) => d.y), [70, 71]);
  assert.equal(live.stepped, true);
  assert.equal(live.spanGaps, false);
  assert.deepEqual(live.data.map((d) => d.y), [72, null, 60, null, 65]);
  assert.equal(seed.borderColor, live.borderColor);
  assert.equal(source[0].price_usd, 60);
});

test("stores without a plotted price cannot stretch the time axis", () => {
  const prices = [poll(200, 10), poll(197, 11)];
  const colors = new Map([["shop", "#abc"]]);
  const bounds = (rows) => {
    const { min, max } = chartConfig(observations(rows, now), colors, [], false).options.scales.x;
    return [min, max];
  };
  assert.deepEqual(bounds([
    poll(300, null, { store: "empty" }), ...prices, poll(0, 9, { store: "empty", suspect: true }),
  ]), bounds(prices));
});

test("periods and annual low exclude invalid, suspect, missing and future observations", () => {
  const rows = observations([poll(365, 25), poll(366, 2), poll(30, 32), poll(31, 28), poll(-1, 1),
    poll(2, 5, { suspect: true }), poll(1, 3, { in_stock: false }), poll(0, null),
    poll(4, -1), poll(6, 7, { ts: "" })], now);
  assert.equal(yearLow(rows, now), 25);
  assert.equal(yearLow([], now), null);
  const prices = (period) => inPeriod(rows, period, now).map((r) => r.price).filter(Boolean);
  assert.deepEqual(prices("30d"), [32]);
  assert.deepEqual(prices("90d"), [28, 32]);
  assert.deepEqual(prices("All time"), [2, 25, 28, 32]);
});

test("UTC dates retain month precision and the producer's 36-hour boundary", () => {
  assert.equal(dateLabel(now), "Dec 3, 2026");
  assert.equal(observationDate({ time: now, kind: "seed", date_precision: "month" }), "Dec 2026");
  assert.equal(observationDate({ time: now, kind: "live" }), "Dec 3, 2026 · 00:00 UTC");
  assert.equal(isFresh(poll(1.5, 1).ts, now), true);
  assert.equal(isFresh(poll(1.5, 1).ts, now + 1), false);
  assert.equal(isFresh(poll(-1, 1).ts, now), false);
  assert.equal(isFresh(null, now), false);
  assert.equal(usd(null), "—");
  assert.equal(usd(Infinity), "—");
});

test("links must be absolute HTTP(S) without credentials", () => {
  for (const target of ["javascript:alert(1)", "data:text/html,abc", "/path", "foo", null, "https://a:b@example.org/"]) {
    assert.equal(webURL(target), null);
  }
  assert.equal(webURL("https://example.org?q=a b").searchParams.get("q"), "a b");
});
