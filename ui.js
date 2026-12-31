// Children are text or DOM nodes. Data from the snapshot is never parsed as HTML.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

export function webURL(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {
    // A broken optional link should not prevent the rest of the page loading.
  }
  return null;
}

export function external(url, label, className) {
  const safe = webURL(url);
  if (!safe) return label || null;
  return el("a", { href: safe.href, target: "_blank", rel: "noopener noreferrer", class: className },
    label || safe.hostname);
}

export function button(label, onClick, attrs = {}) {
  const node = el("button", { type: "button", ...attrs }, label);
  node.addEventListener("click", onClick);
  return node;
}

export function table(label, columns, rows) {
  return el("div", { class: "scroll", tabindex: 0, role: "region", "aria-label": label },
    el("table", { "aria-label": label },
      el("thead", {}, el("tr", {}, columns.map((column) => el("th", { scope: "col" }, column)))),
      el("tbody", {}, rows.map((cells) => el("tr", {}, cells.map((cell) => el("td", {}, cell)))))));
}

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const isPrice = (value) => Number.isFinite(value) && value > 0;
export const usd = (value) => isPrice(value) ? dollars.format(value) : "—";

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
export function dateLabel(value, precision = "day") {
  const time = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(time)) return "—";
  if (precision === "month") return monthFormat.format(time);
  const date = dateFormat.format(time);
  return precision === "time" ? date + " · " + new Date(time).toISOString().slice(11, 16) + " UTC" : date;
}

export function observationDate(row) {
  return dateLabel(row.time, row.kind === "live" ? "time" : row.date_precision);
}

const FRESH_FOR = 36 * 60 * 60 * 1000;

export function isFresh(timestamp, now) {
  const age = now - Date.parse(timestamp);
  return age >= 0 && age <= FRESH_FOR;
}

// Update in place so expiry never resets focus, filters or the chart. A check
// is still current at exactly 36 hours, and expires one millisecond later.
function onExpiry(timestamps, signal, now, expire) {
  if (!timestamps.every((ts) => isFresh(ts, now))) return expire();
  const deadline = Math.min(...timestamps.map(Date.parse)) + FRESH_FOR + 1;
  const timer = setTimeout(finish, deadline - now);
  // A suspended tab can miss its timer while the wall clock keeps moving.
  function checkClock() {
    if (Date.now() >= deadline) finish();
  }
  function finish() {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", checkClock);
    signal.removeEventListener("abort", finish);
    if (!signal.aborted) expire();
  }
  document.addEventListener("visibilitychange", checkClock);
  signal.addEventListener("abort", finish, { once: true });
}

export function verdictBadge(verdict, timestamps, signal, now = Date.now()) {
  if (!["BUY", "WATCH", "WAIT"].includes(verdict)) return null;
  const badge = el("span", { class: "badge " + verdict }, verdict);
  onExpiry(timestamps, signal, now, () => {
    badge.className = "badge past";
    badge.textContent = "Past " + verdict;
  });
  return badge;
}

export function snapshotNotice(timestamp, signal, now = Date.now()) {
  const notice = el("p", { class: "notice", hidden: true },
    "This snapshot is over 36 hours old. Prices and recommendations may have changed.");
  onExpiry([timestamp], signal, now, () => { notice.hidden = false; });
  return notice;
}
