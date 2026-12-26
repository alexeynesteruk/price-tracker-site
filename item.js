import { observations, priceHistory, yearLow } from "./history.js";
import { dateLabel, el, external, isFresh, oldSnapshot, table, usd, verdictBadge } from "./ui.js";

const ISSUES = "https://github.com/alexeynesteruk/price-tracker-data/issues/";

function action(label, template, params, style = "btn") {
  const query = new URLSearchParams({ template: template + ".yml", ...params });
  return external(ISSUES + "new?" + query, label, style);
}

function storeName(item, key) {
  return item.stores.find((store) => store.key === key)?.name || key;
}

function priceSummary(item, v, low) {
  const paid = item.state === "bought" && item.bought;
  const best = v?.best_now;
  const window = v?.window;
  const month = window?.months?.[0];
  const metric = (name, amount, note) => el("div", { class: "metric" },
    el("dt", {}, name), el("dd", {}, amount), note && el("dd", { class: "muted" }, note));
  return el("dl", { class: "metrics" },
    paid ? metric("Paid", usd(paid.price_usd), storeName(item, paid.store) + " · " + dateLabel(paid.date))
      : item.state === "active" && metric("Best at check", usd(best?.price_usd),
        best ? storeName(item, best.store) : "No offer recorded"),
    (paid || item.state === "paused") && metric("12-month low", usd(low), "All recorded prices"),
    v && metric("Typical", usd(v.typical), v.typical_label),
    v && metric("Good sale (p25)", usd(v.good_sale), (v.n_events ?? 0) + " deal events"),
    v && metric("Baseline floor", usd(v.floor?.price_usd),
      v.floor && dateLabel(v.floor.date) + " · Excludes imported deals"),
    v && metric("Recurring sale", month ? new Date(Date.UTC(2000, month - 1)).toLocaleString("en-US",
      { month: "long", timeZone: "UTC" }) : "—",
      month ? usd(window.expect_low) + " – " + usd(window.expect_high) : v.window_note));
}

function storesSection(item, rows) {
  const section = el("section", { class: "panel" }, el("h2", {}, "Stores"));
  if (!item.stores.length) {
    section.append(el("p", { class: "muted" }, "No stores configured for this item."));
    return section;
  }
  // A successful check may report a stock-out. Keep check health and
  // the last trusted observation separate, even when a store is blocked.
  const latest = new Map();
  for (const row of rows) {
    if (row.kind === "live" && !row.suspect) latest.set(row.store, row);
  }
  section.append(table("Store checks", ["Store", "Last observation", "Check status", "Last success", "Failures"],
    item.stores.map((store) => {
      const row = latest.get(store.key);
      const last = row?.in_stock === false ? "Out of stock" : usd(row?.price);
      const status = !store.active ? "inactive" : store.status;
      return [
        el("div", {}, external(store.url, store.name), el("small", {}, store.key)),
        el("div", {}, last, row && el("small", {}, dateLabel(row.time))),
        el("div", {}, status, item.state === "active" && store.status === "gone" &&
          action("Resume " + store.key, "resume", { item_id: item.id, store: store.key }, "resume")),
        dateLabel(store.last_ok), store.fails,
      ];
    })));
  return section;
}

function reviewsSection(reviews) {
  if (!reviews) return null;
  const points = (label, values) => Array.isArray(values) && values.length > 0 &&
    el("div", {}, el("h3", {}, label), el("ul", {}, values.map((text) => el("li", {}, text))));
  const sources = Array.isArray(reviews.sources) ? reviews.sources.map((url) => external(url)).filter(Boolean) : [];
  return el("section", { class: "panel reviews" }, el("h2", {}, "Reviews"),
    el("p", {}, reviews.summary),
    el("div", { class: "columns" }, points("Pros", reviews.pros), points("Cons", reviews.cons)),
    sources.length > 0 && el("div", { class: "row" }, "Sources", sources));
}

export function renderItem(page, back, signal, now = Date.now()) {
  const { item, verdict: v } = page;
  const rows = observations(page.history, now);
  const active = item.state === "active";
  const best = v?.best_now;
  const store = item.stores.find((s) => s.key === best?.store);
  const last = rows.findLast((r) => r.kind === "live");
  const checked = best ? rows.findLast((r) => r.kind === "live" && r.store === best.store && !r.suspect) : last;
  const fresh = isFresh(v?.ts, now) && isFresh(checked?.ts, now);
  const issue = Number.isSafeInteger(item.issue) && item.issue > 0 &&
    external(ISSUES + item.issue, "Issue #" + item.issue);
  const actions = active
    ? action("Bought", "bought", {
        item_id: item.id, currency: store?.currency || "USD", store: best?.store || "",
      }, "btn primary")
    : action("Resume tracking", "resume", { item_id: item.id }, "btn primary");
  return el("article", {},
    el("div", { class: "row spread" }, el("a", { href: back }, "← All items"), actions),
    el("h1", {}, item.title),
    el("div", { class: "row meta muted" },
      el("span", { class: "state" }, item.state), el("span", {}, item.owner), el("span", {}, item.category), issue,
      last && "Last checked " + dateLabel(last.time, "time")),
    active && v?.ts && !isFresh(v.ts, now) && oldSnapshot(),
    priceSummary(item, v, yearLow(rows, now)),
    active && (v ? el("div", { class: "assessment" },
      el("div", { class: "row" }, verdictBadge(v.verdict, fresh), v.rule,
        v.confidence && el("span", { class: "muted" }, v.confidence + " confidence")),
      v.reason && el("details", {}, el("summary", {}, "Assessment from " + dateLabel(v.ts)),
        el("p", {}, v.reason))) : el("p", { class: "muted" }, "No verdict yet.")),
    priceHistory(rows, v, now, signal),
    storesSection(item, rows), reviewsSection(item.reviews));
}
