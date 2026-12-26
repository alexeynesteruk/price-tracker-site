import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { priceHistory, observations } from "../history.js";
import { renderItem } from "../item.js";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const index = read("data/index.json");
const now = Date.parse(index.generated);
const { window } = new JSDOM(readFileSync("index.html", "utf8"), { url: "https://example.org/tracker/" });
const { document, location, history, AbortController } = window;
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
window.scrollTo = () => {};
window.matchMedia = () => new window.EventTarget();
const respond = (page) => Response.json(page);
const fetchFile = async (path) => respond(read(path));
Object.assign(globalThis, { window, document, history, location, AbortController, fetch: fetchFile });
await import("../vendor/chart.umd.min.js");
const charts = new Set();
globalThis.Chart = class {
  constructor(canvas, config) {
    this.ctx = { canvas };
    this.config = config;
    charts.add(this);
  }
  destroy() { charts.delete(this); }
};
const { route } = await import("../app.js");
await tick();
async function visit(hash) {
  history.replaceState(null, "", hash);
  await route();
  await tick();
}
const example = (id = index.items[0].id) => read("data/items/" + id + ".json");

test("every published item renders at its own URL and navigation releases the previous chart", async () => {
  for (const entry of index.items) {
    await visit("#/items/" + entry.id);
    assert.equal($("h1").textContent, entry.title);
    assert.ok($("#generated").textContent);
    assert.ok(charts.size <= 1);
    assert.equal($("a[href$='/issues/0']"), null);
    assert.equal(!!$(".meta a"), example(entry.id).item.issue > 0);
    assert.equal(!!$("article a[href*='bought.yml']"), entry.state === "active");
    if (entry.state !== "active") assert.ok($("article a[href*='resume.yml']"));
    assert.doesNotMatch($("#app").textContent, /undefined|NaN|\[object Object\]/);
  }
  await visit("#/");
  assert.equal(charts.size, 0);
  assert.equal($$(".card").length, index.items.filter((i) => i.state === "active").length);
});

test("status, owner and search survive a round trip, without changing the canonical item URL", async () => {
  const first = index.items[0];
  const owner = 'Lauren & "Sam"';
  const page = { ...index, items: [first, { ...first, id: "blue-test", title: "Blue mug", owner, state: "paused" }] };
  globalThis.fetch = async (path) => path === "data/index.json" ? respond(page) :
    respond({ item: { ...page.items[1], stores: [] }, history: [], verdict: null });
  try {
    await visit("#/");
    $("select").value = owner;
    $("select").dispatchEvent(new window.Event("change"));
    assert.equal($$(".card").length, 0);
    $("[data-tab=paused]").click();
    $("input").value = "MUG";
    $("input").dispatchEvent(new window.Event("input"));
    assert.equal($(".card").hash, "#/items/blue-test");
    await visit($(".card").hash);
    assert.match($("#app").textContent, /No stores configured/);
    assert.match($("#app").textContent, /No prices recorded/);
    await visit($("article a").hash);
    assert.equal($("input").value, "MUG");
    assert.equal($("select").value, owner);
    assert.equal($(".card h2").textContent, "Blue mug");
    assert.equal($("[data-tab=paused]").getAttribute("aria-pressed"), "true");
  } finally { globalThis.fetch = fetchFile; }
});

test("a late response cannot replace a newer page even if fetch ignores cancellation", async () => {
  let resolve, signal;
  globalThis.fetch = (_, options) => new Promise((done) => { resolve = done; signal = options.signal; });
  history.replaceState(null, "", "#/");
  const pending = route();
  globalThis.fetch = fetchFile;
  await visit("#/items/" + index.items[0].id);
  assert.equal(signal.aborted, true);
  resolve(respond(index));
  await pending;
  assert.equal($("h1").textContent, index.items[0].title);
  assert.equal($("#app").hasAttribute("aria-busy"), false);
});

test("network, HTTP and malformed payload failures are retryable, bad routes do not fetch", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const fail of [() => { throw Error("offline"); }, () => new Response("", { status: 503 }),
    () => new Response("{"), () => respond({ items: null })]) {
    globalThis.fetch = fail;
    await visit("#/");
    assert.ok($("[role=alert]"));
    globalThis.fetch = fetchFile;
    $("main button").click();
    await tick();
    assert.ok($(".card"));
  }
  let calls = 0;
  globalThis.fetch = () => { calls++; return new Response("", { status: 404 }); };
  await visit("#/items/missing");
  await visit("#/items/../../invalid");
  assert.equal(calls, 1);
  assert.equal($("h1").textContent, "Item not found");
  globalThis.fetch = fetchFile;
});

test("untrusted content stays text and a bad review link never disrupts store or issue actions", () => {
  const page = example();
  const untrusted = '<img src=x onerror=alert(1)> & "shop"';
  page.item.title = untrusted;
  page.item.issue = 0;
  page.item.state = "active";
  page.item.stores = [{ name: untrusted, key: "test", url: "javascript:alert(1)", active: true,
    currency: "INR", fails: 0, status: "gone" }];
  page.item.reviews = { summary: untrusted, sources: ["invalid", "data:text/html,x", "https://example.org/path"] };
  page.history = [];
  page.verdict = { best_now: { store: "test", price_usd: 23 }, reason: untrusted, verdict: untrusted };
  const view = renderItem(page, "#/", new AbortController().signal, now);
  assert.equal(view.querySelector("h1").textContent, untrusted);
  assert.equal(view.querySelector("img,.badge,.meta a"), null);
  assert.equal(view.querySelectorAll(".reviews a").length, 1);
  assert.equal(view.querySelector("a[href^='javascript:']"), null);
  const bought = new URL(view.querySelector("a[href*='bought.yml']").href);
  assert.equal(bought.searchParams.get("currency"), "INR");
  assert.equal(bought.searchParams.get("item_id"), page.item.id);
  assert.equal(new URL(view.querySelector(".resume").href).searchParams.get("store"), "test");
});

test("live status and stock are independent, with a dated warning for old snapshots", () => {
  const page = example();
  page.item.state = "active";
  page.item.stores = [{ name: "Market", key: "market", active: true, status: "ok", fails: 0 }];
  page.history = [{ ts: index.generated, store: "market", kind: "live", in_stock: false, price_usd: null }];
  page.verdict = { verdict: "WAIT", ts: index.generated };
  const signal = new AbortController().signal;
  const fresh = renderItem(page, "#/", signal, now);
  assert.match(fresh.querySelector("tbody").textContent, /Out of stock/);
  assert.equal(fresh.querySelector(".badge").textContent, "WAIT");
  const old = renderItem(page, "#/", signal, now + 37 * 3600000);
  assert.ok(old.querySelector(".notice"));
  assert.equal(old.querySelector(".badge").textContent, "Past WAIT");
});

test("period and store controls update both chart and table, including empty periods and chart failure", async () => {
  const rows = observations(["seed", "live"].map((kind) => ({
    kind, ts: new Date(now - 60 * 86400000).toISOString(), in_stock: true, price_usd: 12, store: "shop",
  })), now);
  const controller = new AbortController();
  const view = priceHistory(rows, null, now, controller.signal);
  document.body.append(view);
  await tick();
  assert.equal([...charts][0].config.data.datasets.length, 2);
  const summary = view.querySelector("summary");
  const toggled = new Promise((resolve) => summary.parentNode.addEventListener("toggle", resolve, { once: true }));
  summary.focus();
  summary.click();
  await toggled;
  assert.equal(document.activeElement, summary);
  assert.equal(view.querySelectorAll("tbody tr").length, 2);
  view.querySelector(".legend button").click();
  assert.equal(charts.size, 0);
  assert.match(view.textContent, /Select a store/);
  view.querySelector("[data-period='30d']").click();
  assert.match(view.textContent, /No prices in this period/);
  view.querySelector("[data-period='1y']").click();
  assert.equal(view.querySelector(".legend button").getAttribute("aria-pressed"), "false");
  view.querySelector(".legend button").click();
  await tick();
  assert.equal(charts.size, 1);
  controller.abort();
  view.remove();
  assert.equal(charts.size, 0);
  const fallback = priceHistory(rows, null, now, new AbortController().signal, async () => { throw Error("missing"); });
  await new Promise((resolve) => fallback.querySelector("details").addEventListener("toggle", resolve, { once: true }));
  assert.match(fallback.textContent, /Chart unavailable/);
  assert.equal(fallback.querySelectorAll("tbody tr").length, 2);
});
