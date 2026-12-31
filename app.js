import { renderItem } from "./item.js";
import { button, dateLabel, el, isPrice, snapshotNotice, usd, verdictBadge } from "./ui.js";

const STATES = ["active", "bought", "paused"];
const ID = /^[a-z0-9-]+$/;
const titleCase = (text) => text[0].toUpperCase() + text.slice(1);

function card(item, generated, signal) {
  const paid = item.state === "bought" && item.bought;
  const active = item.state === "active";
  const offer = paid || item.best_now;
  const meta = paid ? dateLabel(paid.date) : item.last_checked ? "Checked " + dateLabel(item.last_checked) : "No live checks";
  return el("a", { class: "card", href: "#/items/" + item.id },
    el("div", { class: "row muted" },
      active ? verdictBadge(item.verdict, [generated, item.last_checked], signal) : el("span", { class: "state" }, item.state),
      active && item.confidence && item.confidence + " confidence"),
    el("h2", {}, item.title),
    el("div", { class: "price" }, isPrice(offer?.price_usd) ?
      (paid ? "Paid " : "") + usd(offer.price_usd) : active ? "No offer" : "View history",
      offer?.store && el("span", { class: "muted" }, offer.store)),
    el("div", { class: "row spread muted" }, el("span", {}, meta), el("span", {}, item.owner)));
}

function renderList({ items, generated }, remember, signal) {
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const owners = [...new Set(items.map((i) => i.owner))].sort();
  let state = STATES.includes(params.get("state")) ? params.get("state") : "active";
  const search = el("input", { type: "search", placeholder: "Search items", "aria-label": "Search items" });
  search.value = params.get("q") || "";
  const owner = el("select", { "aria-label": "Filter by owner" }, el("option", { value: "" }, "Everyone"),
    owners.map((name) => el("option", { value: name }, name)));
  if (owners.includes(params.get("owner"))) owner.value = params.get("owner");
  const grid = el("div", { class: "grid" });
  // Reuse each card and its expiry timer across filter changes.
  const cards = new Map(items.map((item) => [item, card(item, generated, signal)]));
  const count = el("span", { class: "sr-only", role: "status" });
  const tabs = el("div", { class: "segments", role: "group", "aria-label": "Item status" },
    STATES.map((name) => button("", () => { state = name; update(); }, { "data-tab": name })));

  function update() {
    const query = search.value.trim().toLowerCase();
    const matches = items.filter((i) => (!owner.value || i.owner === owner.value) &&
      i.title.toLowerCase().includes(query));
    const visible = matches.filter((i) => i.state === state);
    for (const tab of tabs.children) {
      const name = tab.dataset.tab;
      tab.setAttribute("aria-pressed", name === state);
      tab.textContent = titleCase(name) + " (" + matches.filter((i) => i.state === name).length + ")";
    }
    count.textContent = visible.length + " " + state + " items";
    grid.replaceChildren(...visible.map((item) => cards.get(item)));
    if (!visible.length) {
      grid.append(el("p", { class: "empty" }, query || owner.value ? "No items match these filters." : "No " + state + " items."));
    }
    const filters = new URLSearchParams();
    if (state !== "active") filters.set("state", state);
    if (owner.value) filters.set("owner", owner.value);
    if (query) filters.set("q", search.value);
    const hash = filters.size ? "#/?" + filters : "#/";
    if (location.hash !== hash) history.replaceState(null, "", hash);
    remember(hash);
  }
  owner.addEventListener("change", update);
  search.addEventListener("input", update);
  update();
  return el("div", {}, el("h1", {}, "Tracked items"),
    el("div", { class: "row toolbar" }, tabs, owners.length > 1 && owner, search, count),
    snapshotNotice(generated, signal), grid);
}

function validItem(item) {
  return typeof item?.id === "string" && ID.test(item.id) && typeof item.title === "string" &&
    typeof item.owner === "string" && STATES.includes(item.state);
}

async function readPage(id, signal) {
  const path = id ? "data/items/" + id + ".json" : "data/index.json";
  const response = await fetch(path, { signal, cache: "no-store" });
  if (id && response.status === 404) return null;
  if (!response.ok) throw new Error("HTTP " + response.status);
  const page = await response.json();
  const valid = id ? validItem(page.item) && page.item.id === id &&
    Array.isArray(page.history) && Array.isArray(page.item.stores)
    : Array.isArray(page.items) && page.items.every(validItem) && Number.isFinite(Date.parse(page.generated));
  if (!valid) throw new Error("Invalid snapshot");
  return page;
}

const app = document.querySelector("#app");
const updated = document.querySelector("#generated");
let request;
let back = "#/";

export async function route() {
  request?.abort();
  request = new AbortController();
  const { signal } = request;
  const id = location.hash.match(/^#\/items\/([a-z0-9-]+)$/)?.[1];
  const list = !location.hash || /^#\/(?:\?.*)?$/.test(location.hash);
  updated.textContent = "";
  document.title = "Price Tracker";
  app.replaceChildren(el("p", { role: "status" }, "Loading prices…"));
  app.setAttribute("aria-busy", "true");
  try {
    const page = id || list ? await readPage(id, signal) : null;
    if (signal.aborted) return;
    if (!page) {
      app.replaceChildren(el("h1", {}, "Item not found"), el("a", { href: back }, "← All items"));
      return;
    }
    const stamp = id ? page.verdict?.ts : page.generated;
    if (stamp) updated.textContent = "Updated " + dateLabel(stamp, "time");
    if (id) document.title = page.item.title + " · Price Tracker";
    app.replaceChildren(id ? renderItem(page, back, signal) : renderList(page, (hash) => { back = hash; }, signal));
  } catch (error) {
    if (signal.aborted) return;
    console.error("Unable to load price data", error);
    app.replaceChildren(el("h1", {}, "Couldn’t load prices"),
      el("p", { role: "alert" }, "Check your connection and try again."),
      el("div", { class: "row" }, button("Retry", route), id && el("a", { href: back }, "← All items")));
  } finally {
    if (!signal.aborted) {
      app.removeAttribute("aria-busy");
      app.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
}

window.addEventListener("hashchange", route);
route();
