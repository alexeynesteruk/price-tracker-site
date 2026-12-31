import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isPrice, webURL } from "../ui.js";

function read(file) {
  return parsePublic(readFileSync("data/" + file, "utf8"), file);
}

function parsePublic(raw, file) {
  const message = "Check for private fields in " + file;
  const privateField = /"(?:evidence|vault_note|lifecycle|invoice|notify_buy|notes|purchase_notes|order_id|order_number)"\s*:/i;
  const privateValue = /(?:vault|obsidian):\/\/|\b\d{3}-\d{7}-\d{7}\b/i;
  // Check the published bytes as well as decoded JSON. Escapes can obscure
  // names and values, while parsing alone can discard duplicate keys.
  const check = (text) => assert.ok(!privateField.test(text) && !privateValue.test(text), message);
  check(raw);
  const data = JSON.parse(raw);
  check(JSON.stringify(data));
  return data;
}

test("public snapshots reject private fields and escaped values without printing them", () => {
  for (const sample of [
    '{"item":{"bought":{"notes":"private purchase"}}}',
    '{"items":[{"notify_buy":true}]}',
    '{"item":{"bought":{"order_id":"private order"}}}',
    '{"source":"vault://private","source":"public"}',
    '{"history":[{"evid\\u0065nce":"private evidence"}]}',
    '{"source":"vault:\\/\\/private"}',
    '{"description":"123-1234567-123456\\u0037"}',
  ]) {
    assert.throws(() => parsePublic(sample, "fixture.json"), { message: "Check for private fields in fixture.json" });
  }
});

test("published index and item files agree, with valid history, prices and public links", () => {
  const index = read("index.json");
  const generated = Date.parse(index.generated);
  assert.ok(Number.isFinite(generated));
  assert.ok(index.items.length > 0);
  const files = index.items.map((i) => i.id + ".json");
  assert.deepEqual(files.sort(), readdirSync("data/items").filter((f) => f.endsWith(".json")).sort());
  for (const entry of index.items) {
    const { id } = entry;
    assert.match(id, /^[a-z0-9-]+$/);
    const { item, history, verdict } = read("items/" + id + ".json");
    for (const field of ["id", "title", "category", "state", "owner", "bought"]) {
      assert.deepEqual(entry[field], item[field] ?? null, id + " " + field);
    }
    for (const field of ["verdict", "confidence", "best_now"]) {
      assert.deepEqual(entry[field], verdict?.[field] ?? null, id + " " + field);
    }
    assert.ok(["active", "bought", "paused"].includes(item.state), id);
    assert.equal(item.state === "bought", !!item.bought, id);
    if (item.bought) assert.ok(isPrice(item.bought.price_usd), id);
    const keys = new Set(item.stores.map((s) => s.key));
    assert.equal(keys.size, item.stores.length, id);
    for (const store of item.stores) assert.ok(webURL(store.url), id);
    for (const source of item.reviews?.sources || []) assert.ok(webURL(source), id);
    let last = null;
    const latest = new Map();
    for (const row of history) {
      const ts = Date.parse(row.ts);
      assert.ok(ts <= generated, id + " date");
      assert.ok(["seed", "live"].includes(row.kind), id);
      assert.ok(row.in_stock ? isPrice(row.price_usd) : row.price_usd === null, id + " stock/price");
      if (row.kind !== "live") continue;
      assert.ok(keys.has(row.store), id + " store");
      last = Math.max(ts, last ?? -Infinity);
      if (!row.suspect && (!latest.has(row.store) || ts >= Date.parse(latest.get(row.store).ts))) {
        latest.set(row.store, row);
      }
    }
    assert.equal(entry.last_checked ? Date.parse(entry.last_checked) : null, last, id + " last check");
    if (entry.best_now) {
      const offer = latest.get(entry.best_now.store);
      assert.ok(offer?.in_stock, id + " availability");
      assert.equal(offer.price_usd, entry.best_now.price_usd, id + " best price");
      assert.ok(item.stores.some((s) => s.key === offer.store && s.active && s.status !== "gone"), id);
    }
  }
});
