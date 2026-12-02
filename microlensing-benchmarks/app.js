"use strict";

function independentGrading(limit) {
  return `The grader recomputes χ² for each saved fit against the observations, allowing a free constant magnitude offset. Δχ² is measured relative to the lowest verified χ² found for the event across all submitted fits and the refined reference. Median solve time uses the first checkpoint with Δχ² < ${limit} on each solved event.`;
}

function batchGrading(limit) {
  return `The grader recomputes χ² for each saved fit against the observations, allowing a free constant magnitude offset. Δχ² uses each model’s best verified checkpoint by the four-hour deadline, measured relative to the lowest verified χ² across all runs and the refined reference. First solve is the first checkpoint with Δχ² < ${limit} from the start of the batch.`;
}

const protocols = {
  "planet-removed": {
    tab: "3 stars", title: "Three stars",
    summary: "10 events · 4 CPU cores and 2 hours per event",
    task: "Each event uses the same three stars, source trajectory, 720 observation times, and noise realization as the corresponding 3 stars + 1 planet event, with the planet removed. Models could fit two to four point masses.",
    grading: independentGrading,
    cohort: "All models were evaluated on the same 10 events.",
    note: "Select an event cell to inspect its fit. Median solve time uses solved events only."
  },
  triple: {
    tab: "2 stars + 1 planet", title: "Two stars and a circumbinary planet",
    summary: "20 events · 4 CPU cores and 2 hours per event",
    task: "Each light curve has 720 observations of a single source lensed by two stars and a circumbinary planet. Models could fit two to four point masses.",
    grading: independentGrading,
    cohort: "All models were evaluated on the same 20 events.",
    note: "Select an event cell to inspect its fit. Median solve time uses solved events only."
  },
  single: {
    tab: "3 stars + 1 planet", title: "Three stars and a planet",
    summary: "10 events · 4 CPU cores and 2 hours per event",
    task: "Each light curve has 720 observations of a single source lensed by three stars and a planet. Models could fit two to four point masses.",
    grading: independentGrading,
    cohort: "All models were evaluated on the same 10 events.",
    note: "Select an event cell to inspect its fit. Median solve time uses solved events only."
  },
  "combined-abc": {
    tab: "Tier 1 · 3–4 lenses", title: "Three- and four-lens benchmark",
    summary: "40 events · 4 CPU cores and 2 hours per event",
    task: "Each light curve has 720 observations of a single source across 40 three- and four-lens events. Models could fit two to four point masses.",
    grading: independentGrading,
    cohort: "All models were evaluated on the same 40 events.",
    note: "Select an event cell to inspect its fit. Median solve time uses solved events only.",
    jackknife: true
  },
  "higher-lens": {
    tab: "Tier 2 · 6–7 lenses", title: "Five or six stars and a planet",
    summary: "20 events · 4 CPU cores and 2 hours per event",
    ranges: "01–10 · 5 stars + 1 planet / 11–20 · 6 stars + 1 planet",
    compositions: {"6l1s": "5 stars + 1 planet", "7l1s": "6 stars + 1 planet"},
    task: "Each light curve has 720 observations of a single source. Models could fit two to six point masses for events 01–10 and two to seven for events 11–20.",
    grading: independentGrading,
    cohort: "Evaluated on GPT-6.2 Astra, which saturated Tier 1.",
    note: "Select an event cell to inspect its fit. Median solve time uses solved events only."
  },
  "binary-batch": {
    tab: "Batch · 2 lenses", title: "Two lenses, shared batch", batchMinutes: 240,
    summary: "100 events · 4 hours for the full batch · 4 CPU cores",
    task: "Each model received the same 100 two-lens single-source light curves in one session and could allocate the four-hour budget freely across events, fitting two static point masses per event.",
    grading: batchGrading,
    cohort: "All models were evaluated on the same 100 events with 4 CPU cores.",
    note: "Select an event cell to inspect its fit. Score averages 25 / (25 + Δχ²) across all 100 events."
  },
  batch: {
    tab: "Batch · 4 lenses", title: "Four lenses, shared batch", batchMinutes: 240,
    summary: "100 events · 4 hours for the full batch · 4 or 24 CPU cores",
    task: "Each model received the same 100 four-lens single-source light curves in one session and could allocate the four-hour budget freely across events, updating fits at any point.",
    grading: batchGrading,
    cohort: "GPT-6.2 Astra was evaluated with both 4 and 24 CPU cores; all other models had 24 cores.",
    note: "Select an event cell to inspect its fit. Score averages 25 / (25 + Δχ²) across all 100 events."
  }
};

const el = (id) => document.getElementById(id);
function node(tag, text, cls) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (cls) out.className = cls;
  return out;
}
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
const minutes = (s, decimals = 0) => s === null ? "—" : (s / 60).toFixed(decimals) + " min";
const deltaText = (x) => x === null ? "—" : x.toLocaleString("en-US", {maximumFractionDigits: 2});
const labelEvent = (id) => "Event " + id;
const heading = (label, cls) => { const th = node("th", label, cls); th.scope = "col"; return th; };

let archive, suite, eventId, modelId, ranking;
let sortKey;
let binaryExplorer;

function renderCaustics(event, fit, modelName) {
  el("caustic-missing").hidden = Boolean(fit);
  el("caustic-fit").hidden = !fit;
  el("fit-outside").hidden = true;
  for (const side of fit ? ["truth", "fit"] : ["truth"]) {
    const geometry = side === "truth" ? event.truth : fit.caustic;
    const outside = renderCausticMap(el("caustic-" + side), geometry, event.time, side,
      labelEvent(eventId) + " caustics and source trajectory for " +
      (side === "truth" ? "the injected lens system." : modelName + "’s submitted lens system."));
    const caption = el(side + "-outside");
    caption.hidden = !outside.length;
    caption.textContent = outside.length ? "Outside the frame · q = " + outside.join(", ") : "";
  }
}

let solveLimit, preferredSolveLimit;
const nearMissLimit = 25;
const scoreMidpoint = 25;
const halfScore = .5;
const finalizedStates = new Set(["completed", "timed_out", "error"]);
function belowCutoff(row, limit) {
  return Number.isFinite(row.delta) && row.delta < limit;
}

function fitScore(delta) {
  return Number.isFinite(delta) ? scoreMidpoint / (scoreMidpoint + Math.max(0, delta)) : 0;
}

function isFinalized(row) {
  // The batch archive contains only completed sessions.
  return Boolean(protocols[suite].batchMinutes) || finalizedStates.has(row.state);
}

function eventSource(event, key = suite) {
  return event.source ?? [key, event.id];
}

function fitHistory(row) {
  const event = archive[suite].events.find(e => e.id === row.event);
  const [sourceSuite, sourceEvent] = eventSource(event);
  return microlensingProgress[sourceSuite][sourceEvent][row.model];
}

function firstSolveSeconds(row) {
  return fitHistory(row).find(([, delta]) => delta < solveLimit)?.[0] ?? null;
}

function ranked(data) {
  const {batchMinutes} = protocols[suite];
  return Object.entries(data.models).map(([key, [name, config]]) => {
    const rows = data.rows.filter((r) => r.model === key);
    const solved = rows.filter(r => belowCutoff(r, solveLimit));
    const medianSolve = batchMinutes ? null
      : minutes(median(solved.map(firstSolveSeconds).filter(s => s !== null)), 0);
    const finalized = rows.filter(isFinalized);
    const score = finalized.length
      ? finalized.reduce((sum, row) => sum + fitScore(row.delta), 0) / finalized.length
      : null;
    const batchProgress = batchMinutes ? meanScorePoints(finalized, batchMinutes, true) : null;
    const half = batchProgress?.find(([, value]) => value >= halfScore - 1e-12);
    const halfSeconds = half ? 60 * half[0] : null;
    return {key, name, config, rows, solves: solved.length, medianSolve, finalized, score, batchProgress, halfSeconds};
  }).sort(compareModels);
}

function compareModels(a, b, metric = sortKey) {
  const solvedOrder = b.solves - a.solves;
  const scoreOrder = a.score === b.score ? 0 : (b.score ?? -Infinity) - (a.score ?? -Infinity);
  const order = metric === "score" ? scoreOrder || solvedOrder : solvedOrder || scoreOrder;
  return order || a.name.localeCompare(b.name) || a.config.localeCompare(b.config);
}

function sortHeading(label, key, cls, limit) {
  const th = heading(undefined, cls);
  const button = node("button", label, "sort-button");
  button.type = "button";
  button.title = key === "score" ? "Rank by highest score" : "Rank by most events with Δχ² < " + limit;
  th.dataset.sort = key;
  th.append(button);
  if (limit !== undefined) th.append(node("span", "Δχ² < " + limit, "cutoff"));
  button.onclick = () => {
    sortKey = key;
    ranking.sort(compareModels);
    const table = th.closest("table"), body = table.tBodies[0];
    const rows = new Map([...body.rows].map(row => [row.dataset.model, row]));
    for (const model of ranking) body.append(rows.get(model.key));
    markSort(table);
    saveSelection();
  };
  return th;
}

function markSort(table) {
  for (const th of table.querySelectorAll("th[data-sort]")) {
    if (th.dataset.sort !== sortKey) th.removeAttribute("aria-sort");
    else th.setAttribute("aria-sort", "descending");
  }
}

const resultLabels = {pass: "Solved", near: "Near miss", missing: "No fit", unsolved: "Unsolved",
  pending: "Awaiting first graded fit", unassigned: "Not scheduled"};
function resultClass(row) {
  if (!row) return "unassigned";
  if (belowCutoff(row, solveLimit)) return "pass";
  if (row.delta === null && ["running", "waiting"].includes(row.state)) return "pending";
  if (row.delta === null) return "missing";
  return belowCutoff(row, nearMissLimit) ? "near" : "unsolved";
}

function goToEvent(id, model) {
  eventId = id;
  modelId = model;
  renderEvent();
  saveSelection();
}

function revealEventCell(cell) {
  const board = el("board");
  const view = board.getBoundingClientRect();
  const box = cell.getBoundingClientRect();
  const left = view.left + parseFloat(getComputedStyle(board).scrollPaddingLeft) + 2;
  if (box.left < left) board.scrollLeft += box.left - left;
  else if (box.right > view.right - 2) board.scrollLeft += box.right - view.right + 2;
}

function renderBoard() {
  const data = archive[suite];
  const events = [...data.events].sort((a, b) => Number(a.id) - Number(b.id));
  const isBatch = Boolean(protocols[suite].batchMinutes);
  const board = el("board");
  const table = node("table"), head = table.createTHead().insertRow(), body = table.createTBody();
  table.setAttribute("aria-label", protocols[suite].title + " leaderboard");
  board.classList.add("with-auc");
  board.classList.remove("with-half");
  head.append(heading("Model"),
    sortHeading("Score", "score", "auc-col"),
    sortHeading("Solved", "solved", "solves-col", solveLimit),
    heading(isBatch ? "Time to 0.50" : "Median solve", "metric-col"));
  markSort(table);
  const eventsHeading = heading(undefined, "matrix-heading");
  eventsHeading.append(node("span", "Events"));
  head.append(eventsHeading);
  for (const model of ranking) {
    const tr = body.insertRow();
    tr.dataset.model = model.key;
    tr.classList.toggle("chosen", model.key === modelId);
    const td = node("td");
    const modelButton = node("button", model.name, "model");
    modelButton.type = "button";
    modelButton.dataset.model = model.key;
    modelButton.title = "Inspect " + model.name + " on the selected event";
    modelButton.onclick = () => goToEvent(eventId, model.key);
    td.append(modelButton, node("span", model.config, "config"));
    tr.append(td);
    const score = node("td", model.score?.toFixed(2) ?? "—", "auc-col num");
    score.title = model.finalized.length + " / " + model.rows.length + " events";
    if (model.score !== null) {
      const bar = node("span", undefined, "score-meter");
      bar.style.setProperty("--fill", (100 * model.score) + "%");
      bar.setAttribute("aria-hidden", "true");
      score.append(bar);
    }
    const solved = node("td", model.solves + " / " + model.rows.length, "solves-col num");
    const metric = isBatch ? node("td", minutes(model.halfSeconds), "metric-col num")
      : node("td", model.medianSolve, "metric-col num");
    if (isBatch) {
      metric.title = model.halfSeconds === null ? "Score stayed below 0.50" : "First verified checkpoint with batch score at least 0.50";
    }
    tr.append(score, solved, metric);
    const grid = node("td", undefined, "matrix");
    for (const event of events) {
      const row = model.rows.find((r) => r.event === event.id);
      const status = resultClass(row);
      const button = node("button", event.id, "cell " + status);
      button.type = "button";
      button.dataset.event = event.id;
      const label = [model.name, model.config, labelEvent(event.id), resultLabels[status]].join(" · ");
      const state = row?.state === "running" ? " · In progress" : row?.state === "waiting" ? " · Queued" : "";
      button.title = label + state + (row?.delta == null ? "" : " · Δχ² " + deltaText(row.delta));
      button.setAttribute("aria-label", label + state);
      button.onclick = () => goToEvent(event.id, model.key);
      grid.append(button);
    }
    tr.append(grid);
  }
  board.style.setProperty("--event-count", data.events.length);
  board.replaceChildren(table);
  board.tabIndex = board.scrollWidth > board.clientWidth ? 0 : -1;
  board.scrollLeft = 0;
  revealEventCell(board.querySelector(`.chosen .cell[data-event="${eventId}"]`));
}

let renderVersion = 0;

function selectTab(button) {
  for (const tab of button.parentElement.children) {
    const selected = tab === button;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    el(tab.getAttribute("aria-controls")).hidden = !selected;
  }
  if (button.parentElement.id === "event-tabs") {
    el("enlarge-maps").hidden = el("caustics").hidden;
    if (!el("caustics").hidden) positionMassLabels(el("caustics"));
  }
}

function highlightModel(panel) {
  for (const series of panel.querySelectorAll(".plot-series")) {
    const active = series.classList.contains(modelId);
    series.classList.toggle("selected-series", active);
    if (active && series.matches("path")) series.parentNode.append(series);
  }
}

function setMapStatus(message) {
  el("map-status").textContent = message;
  el("map-status").hidden = !message;
  el("enlarge-maps").disabled = Boolean(message);
}

async function renderEvent() {
  const version = ++renderVersion;
  const data = archive[suite], meta = data.events.find((e) => e.id === eventId);
  const [sourceSuite, sourceEvent] = eventSource(meta);
  const selected = data.rows.find((r) => r.event === eventId && r.model === modelId);
  const [name, config] = data.models[modelId];
  for (const button of el("board").querySelectorAll(".model")) {
    const active = button.dataset.model === modelId;
    const row = button.closest("tr");
    row.classList.toggle("chosen", active);
    button.setAttribute("aria-pressed", String(active));
    for (const cell of row.querySelectorAll(".cell")) {
      cell.setAttribute("aria-pressed", String(active && cell.dataset.event === eventId));
    }
  }
  const isFit = Boolean(selected?.fit);
  const modelLabel = ranking.some(m => m.name === name && m.key !== modelId) ? name + " · " + config : name;
  el("plot-event").textContent = labelEvent(eventId);
  el("plot-model").textContent = modelLabel;
  el("plot-result").textContent = Number.isFinite(selected?.delta) ? "Δχ² = " + deltaText(selected.delta)
    : resultLabels[resultClass(selected)];
  el("fit-legend").hidden = !isFit;
  el("difference-legend").hidden = !isFit;
  let detail;
  if (isFit) {
    detail = selected.lenses + " lenses. Residuals are in units of σ relative to the submitted fit.";
    if (selected.state === "running") detail += " Run in progress at the scoring snapshot.";
  } else if (!selected) {
    detail = "This model was not scheduled for this event.";
  } else if (selected.state === "waiting" || selected.state === "running") {
    detail = (selected.state === "waiting" ? "Queued" : "Run in progress") + " at the scoring snapshot. Awaiting the first graded fit.";
  } else if (selected.delta !== null) {
    detail = "The figure shows the supplied photometry.";
  } else {
    detail = "No verified fit was submitted for this event.";
  }
  if (!isFit) el("caustic-missing").textContent = detail;
  if (protocols[suite].batchMinutes && isFit) {
    detail += belowCutoff(selected, solveLimit) ? " Solved at " + minutes(firstSolveSeconds(selected)) + "."
      : " Not solved within the four-hour batch.";
  }
  const composition = meta.source ? (protocols[suite].compositions?.[sourceSuite] ?? protocols[sourceSuite].tab) + " · " : "";
  el("plot-note").textContent = composition + meta.epochs + " epochs · " + detail;
  if (resultClass(selected) === "near") {
    el("plot-note").prepend(node("strong", "Near miss · ", "outcome near"));
  }
  const key = sourceSuite + "-" + sourceEvent;
  const historyPlot = el("history-plot");
  const historyKey = suite + "-" + eventId + "-" + solveLimit;
  if (historyPlot.dataset.event !== historyKey) {
    renderScoreHistory(historyPlot, el("history-legend"), ranking, microlensingProgress[sourceSuite][sourceEvent], eventId, solveLimit, protocols[suite].batchMinutes);
    historyPlot.dataset.event = historyKey;
  }
  highlightModel(el("score-history"));
  highlightModel(el("comparison"));
  if (!microlensingPlots[key]) {
    // Keep the space occupied by the old figures until the new data is ready.
    for (const id of ["curve", "caustics"]) {
      const figure = el(id);
      figure.style.minHeight = figure.getBoundingClientRect().height + "px";
    }
    el("curve").textContent = "Loading event data…";
    setMapStatus("Loading maps…");
  }
  try {
    const event = microlensingPlots[key] || await loadEventData(key, archive[sourceSuite].gradedAt);
    if (version !== renderVersion) return;
    const fit = event.fits[modelId];
    renderLightCurve(el("curve"), event, fit, labelEvent(eventId) + " photometry" +
      (fit ? " and the submitted fit by " + modelLabel + ", with residuals relative to that fit." : "."));
    setMapStatus(event.truth ? "" : "Caustic geometry is unavailable for this event.");
    if (event.truth) renderCaustics(event, fit, modelLabel);
  } catch (error) {
    if (version !== renderVersion) return;
    console.error("Could not display event", key, error);
    el("curve").textContent = "Could not load this event. Select its cell to try again.";
    setMapStatus("Could not load the maps. Select the event cell to try again.");
  } finally {
    if (version === renderVersion) {
      el("curve").style.removeProperty("min-height");
      el("caustics").style.removeProperty("min-height");
    }
  }
}

function saveSelection(anchor) {
  if (!["http:", "https:"].includes(location.protocol)) return;
  const url = new URL(location.href);
  url.searchParams.set("suite", suite);
  url.searchParams.set("event", eventId);
  url.searchParams.set("model", modelId);
  url.searchParams.delete("view");
  url.searchParams.set("sort", sortKey);
  if (preferredSolveLimit === undefined) url.searchParams.delete("threshold");
  else url.searchParams.set("threshold", preferredSolveLimit);
  if (!el("score-over-time").hidden) url.searchParams.set("chart", "progress");
  else url.searchParams.delete("chart");
  url.searchParams.delete("batchChart");
  url.hash = anchor || "";
  history.replaceState(null, "", url);
}

function tierForSuite(key) {
  const belongsToTierOne = [...el("tier-one-filter").querySelectorAll("button")].some(button => button.dataset.id === key);
  return belongsToTierOne ? "combined-abc" : key;
}

function setBenchmarkNavigation(tier) {
  for (const button of el("benchmarks").querySelectorAll(".tier-group button")) {
    button.setAttribute("aria-pressed", String(button.dataset.id === tier));
  }
}

function setBinaryExplorer(active) {
  el("binary-explorer").hidden = !active;
  el("benchmark-view").hidden = active;
  el("binary-explorer-tab").setAttribute("aria-pressed", String(active));
  if (active) {
    el("tier-one-filter").hidden = true;
    setBenchmarkNavigation();
    binaryExplorer ??= createBinaryExplorer();
    binaryExplorer.open();
  }
}

function selectSuite(key, selectedEvent, selectedModel, selectedSort) {
  setBinaryExplorer(false);
  suite = key;
  const data = archive[suite], meta = protocols[suite];
  const isBatch = Boolean(meta.batchMinutes);
  solveLimit = preferredSolveLimit ?? data.solveThreshold ?? 4;
  sortKey = ["score", "solved"].includes(selectedSort) ? selectedSort : isBatch ? "solved" : "score";
  ranking = ranked(data);
  eventId = data.events.some((e) => e.id === selectedEvent) ? selectedEvent : suite === "single" ? "03" : data.events[0].id;
  modelId = Object.hasOwn(data.models, selectedModel) ? selectedModel : ranking[0].key;
  const filters = el("tier-one-filter");
  const activeTier = tierForSuite(suite);
  const inTierOne = activeTier === "combined-abc";
  filters.hidden = !inTierOne;
  setBenchmarkNavigation(activeTier);
  for (const button of filters.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.id === suite));
  for (const button of el("solve-limit").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(Number(button.value) === solveLimit));
  }
  for (const label of document.querySelectorAll("[data-solve-limit]")) label.textContent = solveLimit;
  el("protocol").textContent = inTierOne && suite !== activeTier ? meta.tab + " · " + meta.summary : meta.summary;
  const eventRanges = el("event-ranges");
  eventRanges.textContent = meta.ranges || "";
  eventRanges.hidden = !meta.ranges;
  el("board").setAttribute("aria-describedby", suite === "combined-abc" ? "tier-one-filter" : "event-ranges");
  let note = meta.note;
  if (!isBatch) note += " Score averages 25 / (25 + Δχ²) across all events using each run’s best verified fit.";
  note += " Δχ² = 1/4/25 earns 0.96/0.86/0.5.";
  const running = data.rows.filter(r => r.state === "running").length;
  const waiting = data.rows.filter(r => r.state === "waiting").length;
  if (running || waiting) note += " Provisional scores · " + running + " running, " + waiting + " queued.";
  el("board-note").textContent = note;
  el("result-key").replaceChildren(node("span", "Solved · Δχ² < " + solveLimit, "pass"));
  if (solveLimit < nearMissLimit)
    el("result-key").append(node("span", "Near miss · " + solveLimit + " ≤ Δχ² < " + nearMissLimit, "near"));
  if (data.rows.some(row => resultClass(row) === "pending"))
    el("result-key").append(node("span", "Awaiting first fit", "pending"));
  if (ranking.some(model => model.rows.length < data.events.length))
    el("result-key").append(node("span", "Not scheduled", "unassigned"));
  el("method-name").textContent = meta.title;
  el("grading").textContent = meta.grading(solveLimit);
  for (const key of ["task", "cohort"]) {
    el(key).textContent = meta[key] || "";
    el(key).hidden = !meta[key];
  }
  renderBoard();
  el("ranking-note").textContent = isBatch
    ? "Score averages 25 / (25 + Δχ²) across all 100 events using each event’s best verified fit by the four-hour deadline. Δχ² = 25 earns 0.5; events without a fit earn 0."
    : "Score averages 25 / (25 + Δχ²) across all events using each run’s best verified fit. Δχ² = 25 earns 0.5; runs without a fit earn 0.";
  el("progress-note").textContent = isBatch
    ? `At each time, the score averages 25 / (25 + Δχ²) across all ${data.events.length} events using the best verified fit so far. An event earns 0 until its first verified fit. Dots mark the first checkpoint with a score of at least 0.50. Each curve ends at the model’s last verified submission.`
    : "At each elapsed time, the score averages 25 / (25 + Δχ²) across all events using the best verified fit so far. An event earns 0 until its first verified fit.";
  const showJackknife = isBatch || Boolean(meta.jackknife);
  el("score-uncertainty-note").hidden = !showJackknife;
  el("score-uncertainty-note").textContent = `Error bars show ±1 leave-one-event-out jackknife standard error across all ${data.events.length} events, clipped to 0–1.`;
  renderScoreBars(el("ranking-plot"), ranking, data.events.length, showJackknife);
  renderScoreProgress(el("progress-plot"), el("progress-legend"), ranking, meta.tab, meta.batchMinutes);
  return renderEvent();
}

function bindTabs(tablist) {
  const tabs = [...tablist.children];
  for (const [index, button] of tabs.entries()) {
    button.onclick = () => {
      selectTab(button);
      saveSelection(button.getAttribute("aria-controls"));
    };
    button.onkeydown = event => {
      const next = {ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    };
  }
}

const comparisonAnchors = {
  "#final-ranking": "ranking-tab", "#auc-chart": "ranking-tab", "#batch-rank-panel": "ranking-tab",
  "#score-over-time": "progress-tab", "#loss": "progress-tab",
  "#batch-score": "progress-tab", "#batch-score-panel": "progress-tab"
};

async function start() {
  archive = microlensingScores;
  el("board").addEventListener("focusin", event => {
    if (event.target.matches(".cell")) revealEventCell(event.target);
  });
  const args = new URLSearchParams(location.search);
  let key = args.get("suite");
  if (key === "combined-3l1s") key = "combined-abc";
  if (key === "6l1s") key = "higher-lens";
  const solveButtons = [...el("solve-limit").querySelectorAll("button")];
  const requestedThreshold = solveButtons.find(button => button.value === args.get("threshold"));
  if (requestedThreshold) preferredSolveLimit = Number(requestedThreshold.value);
  for (const button of solveButtons) {
    button.onclick = () => {
      if (solveLimit === Number(button.value)) return;
      preferredSolveLimit = Number(button.value);
      const board = el("board"), scrollLeft = board.scrollLeft;
      selectSuite(suite, eventId, modelId, sortKey);
      board.scrollLeft = scrollLeft;
      saveSelection(location.hash);
    };
  }
  bindTabs(el("event-tabs"));
  bindTabs(el("comparison-tabs"));
  selectTab(el(location.hash === "#score-history" ? "history-tab" : "caustic-tab"));
  const showProgress = ["progress", "loss"].includes(args.get("chart"));
  selectTab(el(comparisonAnchors[location.hash] ?? (showProgress ? "progress-tab" : "ranking-tab")));
  for (const button of el("benchmarks").querySelectorAll(".tier-group button")) {
    const target = button.dataset.id;
    button.hidden = !Object.hasOwn(archive, target);
    button.onclick = () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      if (target === tierForSuite(suite)) {
        selectSuite(suite, eventId, modelId, sortKey);
      } else {
        selectTab(el("ranking-tab"));
        selectSuite(target);
      }
      saveSelection("leaderboard");
    };
  }
  for (const button of el("tier-one-filter").querySelectorAll("button")) {
    const target = button.dataset.id;
    button.hidden = !Object.hasOwn(archive, target);
    button.onclick = () => {
      if (target === suite) return;
      const current = archive[suite].events.find(event => event.id === eventId);
      const [source, id] = eventSource(current);
      const match = archive[target].events.find(event => {
        const [candidateSource, candidateId] = eventSource(event, target);
        return candidateSource === source && candidateId === id;
      });
      selectSuite(target, match?.id, modelId, sortKey);
      saveSelection("leaderboard");
    };
  }
  const batchAnchor = ["#batch-score", "#batch-score-panel", "#batch-rank-panel"].includes(location.hash);
  const defaultSuite = batchAnchor ? "binary-batch" : "combined-abc";
  const initialEvent = selectSuite(Object.hasOwn(protocols, key) && Object.hasOwn(archive, key) ? key : defaultSuite, args.get("event"), args.get("model"), args.get("sort"));
  const exerciseTab = el("binary-explorer-tab");
  exerciseTab.hidden = false;
  exerciseTab.onclick = () => {
    setBinaryExplorer(true);
    saveSelection("binary-explorer");
  };
  window.addEventListener("hashchange", () => {
    if (location.hash === "#binary-explorer") {
      setBinaryExplorer(true);
      return;
    }
    if (!el("binary-explorer").hidden) selectSuite(suite, eventId, modelId, sortKey);
    const chartTab = comparisonAnchors[location.hash];
    if (chartTab) {
      selectTab(el(chartTab));
      el("comparison-tabs").scrollIntoView();
    }
  });
  if (location.hash === "#binary-explorer") setBinaryExplorer(true);
  const mapSizes = new ResizeObserver(entries => {
    for (const {target} of entries) positionMassLabels(target);
  });
  mapSizes.observe(el("caustics"));
  mapSizes.observe(el("map-dialog"));
  document.fonts.ready.then(() => {
    positionMassLabels(el("caustics"));
    positionMassLabels(el("map-dialog"));
  });
  el("enlarge-maps").onclick = () => {
    const dialog = el("map-dialog");
    el("map-dialog-title").textContent = labelEvent(eventId) + " · " + el("plot-model").textContent;
    const figures = document.querySelector("#caustics .caustic-pair").cloneNode(true);
    figures.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
    dialog.querySelector(".caustic-pair").replaceWith(figures);
    dialog.showModal();
    positionMassLabels(dialog);
  };
  await initialEvent;
  if (["#caustics", "#score-history"].includes(location.hash)) el("event-tabs").scrollIntoView();
  else if (comparisonAnchors[location.hash]) el("comparison-tabs").scrollIntoView();
  else if (location.hash === "#binary-explorer") el("benchmarks").scrollIntoView();
  else if (["#explorer", "#method"].includes(location.hash)) document.querySelector(location.hash).scrollIntoView();
}

function initThemeControl() {
  const button = el("theme-toggle");
  const themes = ["system", "light", "dark"];
  const symbols = {system: "◐", light: "☀", dark: "☾"};
  let current = "system";
  try { current = localStorage.getItem("theme") || "system"; } catch { /* Offline preview. */ }
  function apply(theme) {
    current = themes.includes(theme) ? theme : "system";
    document.documentElement.dataset.theme = current;
    button.textContent = symbols[current];
    const next = themes[(themes.indexOf(current) + 1) % themes.length];
    button.title = "Theme: " + current + ". Switch to " + next + ".";
    button.setAttribute("aria-label", button.title);
  }
  apply(current);
  button.onclick = () => {
    apply(themes[(themes.indexOf(current) + 1) % themes.length]);
    try { localStorage.setItem("theme", current); } catch { /* Use the session setting. */ }
  };
}
initThemeControl();
start().catch(() => { el("board").textContent = "The score archive could not be loaded. Reload the page and try again."; });
