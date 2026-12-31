import { button, el, isPrice, observationDate, table, usd } from "./ui.js";

const DAY = 86_400_000;
const PERIODS = { "30d": 30, "90d": 90, "1y": 365, "All time": Infinity };
const COLORS = [
  "#2176cc", "#cc5630", "#159079", "#9466ce", "#b57905", "#12849a",
  "#b34385", "#777e88", "#8c564b", "#718815", "#dc3e64", "#5864ce",
];

export function observations(history, now) {
  return history
    .map((row) => ({
      ...row,
      time: Date.parse(row.ts),
      price: !row.suspect && row.in_stock && isPrice(row.price_usd) ? row.price_usd : null,
    }))
    .filter((row) => row.time <= now && (row.kind === "live" || (row.kind === "seed" && row.price !== null)))
    .sort((a, b) => a.time - b.time);
}

export function inPeriod(rows, period, now) {
  const start = now - PERIODS[period] * DAY;
  return rows.filter((row) => row.time >= start);
}

export function yearLow(rows, now) {
  let low = null;
  for (const { price } of inPeriod(rows, "1y", now)) {
    if (price !== null && (low === null || price < low)) low = price;
  }
  return low;
}

// A store can have both historical events and live polls. Keep missing or
// suspect polls as nulls so that a line never bridges an observed stock-out.
export function datasets(rows, colors) {
  const series = new Map();
  for (const row of rows) {
    const key = row.kind + "/" + row.store;
    if (!series.has(key)) {
      const live = row.kind === "live";
      const color = colors.get(row.store);
      series.set(key, {
        label: row.store, data: [], borderColor: color, backgroundColor: color,
        showLine: live, stepped: live, spanGaps: false, borderWidth: 2,
        pointStyle: live ? "rect" : "circle", pointRadius: live ? 2.5 : 4, pointHitRadius: 6,
      });
    }
    series.get(key).data.push({ x: row.time, y: row.price, row });
  }
  return [...series.values()].filter((s) => s.data.some((point) => point.y !== null));
}

function guidesFor(verdict) {
  const { typical, good_sale: good } = verdict || {};
  if (isPrice(typical) && good === typical) return [["Typical & good sale", typical, "#16845d"]];
  return [["Typical", typical, "#808897"], ["Good sale", good, "#16845d"]].filter(([, price]) => isPrice(price));
}

// Use real elapsed time, with UTC ticks. Date-only imports at midnight must
// stay on the same calendar day in every time zone.
function timeAxis(rows) {
  // Keep gaps in the datasets, but size the axis to the points we can draw.
  const start = rows.find((row) => row.price !== null).time;
  const end = rows.findLast((row) => row.price !== null).time;
  const span = end - start;
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", month: "short", day: "numeric",
    year: span > 180 * DAY ? "2-digit" : undefined,
    hour: span < 7 * DAY ? "numeric" : undefined,
    minute: span < DAY ? "2-digit" : undefined,
  });
  const padding = span === 0 ? DAY / 2 : Math.max(span * 0.02, 60_000);
  return {
    type: "linear", min: start - padding, max: end + padding,
    ticks: { count: 7, maxRotation: 0, autoSkipPadding: 16, callback: (time) => format.format(time) },
  };
}

export function chartConfig(rows, colors, guides, dark) {
  const text = dark ? "#c4ced9" : "#506073";
  const grid = { color: dark ? "#303d4d" : "#e6ebef" };
  return {
    type: "line",
    data: { datasets: datasets(rows, colors) },
    options: {
      animation: false, maintainAspectRatio: false, parsing: false, color: text,
      scales: {
        x: { ...timeAxis(rows), grid },
        y: { grid, grace: "5%", ticks: { callback: (n) => "$" + n } },
      },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: {
          title: ([point]) => observationDate(point.raw.row),
          label: ({ raw: { row } }) => [
            row.store, usd(row.price), row.kind === "seed" ? "Historical" : "Live check", row.promo,
          ].filter(Boolean).join(" · "),
        } },
      },
    },
    plugins: [{
      id: "priceGuides",
      beforeDatasetsDraw({ ctx, chartArea, scales }) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        for (const [, price, color] of guides) {
          const y = scales.y.getPixelForValue(price);
          if (y < chartArea.top || y > chartArea.bottom) continue;
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.moveTo(chartArea.left, y);
          ctx.lineTo(chartArea.right, y);
          ctx.stroke();
        }
        ctx.restore();
      },
    }],
  };
}

function swatch(color, shape) {
  const node = el("span", { class: shape, "aria-hidden": true });
  node.style.color = color;
  return node;
}

async function loadChart() {
  await import("./vendor/chart.umd.min.js");
  return globalThis.Chart;
}

export function priceHistory(rows, verdict, now, signal, load = loadChart) {
  const hidden = new Set();
  const colors = new Map();
  for (const row of rows) {
    if (row.price !== null && !colors.has(row.store)) colors.set(row.store, COLORS[colors.size % COLORS.length]);
  }
  const guides = guidesFor(verdict);
  let period = yearLow(rows, now) === null ? "All time" : "1y";
  let chart;
  let revision = 0;
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const graph = el("div", { class: "graph" });
  const filters = el("div", { class: "row legend", role: "group", "aria-label": "Visible stores" });
  const summary = el("summary");
  const tableBody = el("div");
  const details = el("details", {}, summary, tableBody);
  const periods = el("div", { class: "segments", role: "group", "aria-label": "History period" },
    Object.keys(PERIODS).map((name) => button(name, () => {
      period = name;
      updatePeriod();
    }, { "data-period": name })));
  const section = el("section", { class: "panel" },
    el("div", { class: "row spread" }, el("h2", {}, "Price history"), periods),
    filters, graph, details);

  function updatePeriod() {
    for (const b of periods.children) b.setAttribute("aria-pressed", b.dataset.period === period);
    const stores = new Set(inPeriod(rows, period, now).filter((r) => r.price !== null).map((r) => r.store));
    filters.replaceChildren(...Array.from(stores, (store) => {
      const toggle = button([swatch(colors.get(store), "dot"), store], () => {
        if (hidden.has(store)) hidden.delete(store);
        else hidden.add(store);
        toggle.setAttribute("aria-pressed", !hidden.has(store));
        draw();
      }, { "aria-pressed": !hidden.has(store) });
      return toggle;
    }));
    draw();
  }

  async function draw() {
    const current = ++revision;
    chart?.destroy();
    chart = null;
    const visible = inPeriod(rows, period, now).filter((r) => !hidden.has(r.store));
    const prices = visible.filter((r) => r.price !== null);
    summary.textContent = "View price data (" + prices.length + ")";
    details.hidden = !prices.length;
    const fillTable = () => {
      if (!details.open) return;
      tableBody.replaceChildren(table("Recorded prices", ["Date (UTC)", "Store", "Price", "Source", "Promo"],
        prices.slice().reverse().map((r) => [
          observationDate(r), r.store, usd(r.price), r.kind === "seed" ? "Historical" : "Live check", r.promo || "—",
        ])));
    };
    details.ontoggle = fillTable;
    fillTable();
    if (!prices.length) {
      const message = filters.childElementCount ? "Select a store to show its prices."
        : colors.size ? "No prices in this period. Try All time." : "No prices recorded yet.";
      graph.replaceChildren(el("p", { class: "empty", role: "status" }, message));
      return;
    }
    const canvas = el("canvas", { role: "img", "aria-label": "Price history in USD. Values are in the data table below." });
    graph.replaceChildren(el("div", { class: "chart" }, canvas),
      el("div", { class: "row caption muted" }, "Squares show live checks. Circles show historical prices.",
        guides.map(([label, price, color]) => el("span", {}, swatch(color, "dash"), label + " " + usd(price)))));
    try {
      const Chart = await load();
      if (signal.aborted || current !== revision) return;
      chart = new Chart(canvas, chartConfig(visible, colors, guides, scheme.matches));
      if (!chart.ctx) throw new Error("Canvas unavailable");
    } catch {
      if (signal.aborted || current !== revision) return;
      chart?.destroy();
      chart = null;
      graph.replaceChildren(el("p", { role: "status" }, "Chart unavailable. View the price data below."));
      details.open = true;
    }
  }

  scheme.addEventListener("change", draw, { signal });
  signal.addEventListener("abort", () => chart?.destroy(), { once: true });
  updatePeriod();
  return section;
}
