"use strict";

const microlensingPlots = Object.create(null);
const loadingEvents = new Map();
const eventMinutes = 120;

function loadEventData(key, gradedAt) {
  if (microlensingPlots[key]) return Promise.resolve(microlensingPlots[key]);
  if (loadingEvents.has(key)) return loadingEvents.get(key);
  const script = document.createElement("script");
  script.src = "data/" + encodeURIComponent(key) + ".js" + (gradedAt ? "?v=" + encodeURIComponent(gradedAt) : "");
  const pending = new Promise((resolve, reject) => {
    script.onload = () => microlensingPlots[key] ? resolve(microlensingPlots[key]) : reject(Error(key));
    script.onerror = () => reject(Error(key));
  }).finally(() => { script.remove(); loadingEvents.delete(key); });
  loadingEvents.set(key, pending);
  document.head.append(script);
  return pending;
}

function ticks([a, b], count) {
  const min = Math.min(a, b), max = Math.max(a, b);
  const rawStep = (max - min) / count;
  const unit = 10 ** Math.floor(Math.log10(rawStep));
  const relative = rawStep / unit;
  const step = unit * [1, 2, 2.5, 5, 10].reduce((best, n) =>
    Math.abs(n - relative) < Math.abs(best - relative) ? n : best);
  const marks = [];
  for (let i = Math.ceil(min / step); i <= Math.floor(max / step); i++) {
    const value = Number((i * step).toPrecision(12));
    marks.push({value, text: String(value).replace("-", "−")});
  }
  return marks;
}

function extent(values) {
  const low = Math.min(...values), high = Math.max(...values);
  const pad = (high - low || 1) * .055;
  return [low - pad, high + pad];
}

function node(tag, text, cls) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (cls) out.className = cls;
  return out;
}

function svgElement(name, attrs) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

function plotAxis(target, {xlim, ylim, xTitle, yTitle, aspect, yCount = 5, verticalGrid = false,
                           xTicks = ticks(xlim, 6), yTicks = ticks(ylim, yCount)}) {
  const axis = node("div", undefined, "plot-axis");
  const field = node("div", undefined, "plot-field");
  field.style.aspectRatio = aspect;
  const svg = svgElement("svg", {viewBox: "0 0 1000 1000", preserveAspectRatio: "none", "aria-hidden": "true"});
  field.append(svg, node("span", yTitle, "plot-y-title"));
  // Domains run left to right and top to bottom, including the magnitude axis.
  const x = value => (value - xlim[0]) / (xlim[1] - xlim[0]);
  const y = value => (value - ylim[0]) / (ylim[1] - ylim[0]);
  const project = (a, b) => (1000 * x(a)).toFixed(4) + " " + (1000 * y(b)).toFixed(4);
  function path(d, cls, width) {
    const attrs = {d, class: cls, "vector-effect": "non-scaling-stroke"};
    if (width !== undefined) attrs["stroke-width"] = width;
    svg.append(svgElement("path", attrs));
  }
  function line(points, cls) {
    path(points.map(([a, b], i) => (i ? "L" : "M") + project(a, b)).join(""), cls);
  }
  function dots(points, cls, diameter) {
    // Round caps on zero-length segments keep markers circular at every aspect ratio.
    path(points.map(([a, b]) => "M" + project(a, b) + "h0").join(""), cls + " dots", diameter);
  }
  function photometry(points, diameter) {
    // Percentage centers follow the plot, while radii use CSS pixels at every aspect ratio.
    const layer = svgElement("svg", {class: "photometry", "aria-hidden": "true"});
    for (const [a, b] of points) {
      layer.append(svgElement("circle", {cx: 100 * x(a) + "%", cy: 100 * y(b) + "%", r: diameter / 2}));
    }
    svg.before(layer);
  }
  for (const tick of yTicks) {
    const label = node("span", tick.text, "plot-y-tick");
    label.style.top = (100 * y(tick.value)) + "%";
    field.append(label);
    line([[xlim[0], tick.value], [xlim[1], tick.value]], "gridline");
  }
  for (const tick of xTicks) {
    if (xTitle) {
      const label = node("span", tick.text, "plot-x-tick");
      label.style.left = (100 * x(tick.value)) + "%";
      field.append(label);
    }
    if (verticalGrid) line([[tick.value, ylim[0]], [tick.value, ylim[1]]], "gridline");
  }
  axis.append(field);
  if (xTitle) axis.append(node("div", xTitle, "plot-x-title"));
  target.append(axis);
  return {field, x, y, line, dots, photometry};
}

function renderScoreHistory(target, legend, models, histories, eventId, limit = null, batchMinutes) {
  target.replaceChildren();
  legend.replaceChildren();
  target.setAttribute("aria-label", "Best verified Δχ² over time for all participants on Event " + eventId);
  const deadline = batchMinutes ?? eventMinutes;
  // Keep zero visible while spanning orders of magnitude.
  const scale = delta => Math.sign(delta) * Math.log10(1 + Math.abs(delta) / .3);
  const deltas = Object.values(histories).flat().map(point => point[1]);
  const low = Math.min(0, ...deltas), high = Math.max(limit ?? 0, ...deltas);
  const marks = low <= -1 ? [-1, 0] : [0];
  if (limit !== null) marks.push(limit);
  for (let value = limit === null ? 1 : 100; value <= high; value *= 10) marks.push(value);
  const compact = new Intl.NumberFormat("en-US", {notation: "compact"});
  const panel = plotAxis(target, {
    xlim: [0, deadline], ylim: [scale(high) + .12, scale(low) - .12],
    xTitle: batchMinutes ? "Time since batch start (min)" : "Elapsed run time (min)",
    yTitle: "Best Δχ²", aspect: 1.95, verticalGrid: true,
    xTicks: [0, 1, 2, 3, 4].map(i => ({value: i * deadline / 4, text: String(i * deadline / 4)})),
    yTicks: marks.map(delta => ({value: scale(delta), text: compact.format(delta)}))
  });
  if (limit !== null) panel.line([[0, scale(limit)], [deadline, scale(limit)]], "solve-threshold");
  for (const model of models) {
    const checkpoints = histories[model.key];
    const duplicate = models.some(other => other.key !== model.key && other.name === model.name);
    const label = node("span");
    const name = node("span", model.name, "legend-label");
    if (duplicate) name.append(node("span", model.config, "legend-detail"));
    const row = model.rows.find(r => r.event === eventId);
    if (!checkpoints?.length) name.append(node("span", resultLabels[resultClass(row)], "legend-detail"));
    else if (row.state === "running") name.append(node("span", "In progress", "legend-detail"));
    label.append(name);
    legend.append(label);
    if (!checkpoints?.length) continue;
    const cls = "plot-series history-series " + model.key;
    label.prepend(node("i", undefined, cls));
    const steps = [];
    for (const [seconds, delta] of checkpoints) {
      const minute = seconds / 60;
      if (steps.length) steps.push([minute, steps.at(-1)[1]]);
      steps.push([minute, scale(delta)]);
    }
    if (row.state !== "running") steps.push([deadline, steps.at(-1)[1]]);
    panel.line(steps, cls);
    panel.dots([steps[0]], cls, 4);
  }
}

function meanScorePoints(rows, deadline, stopAtLastSubmission = false) {
  const gains = [];
  let lastSubmission = null;
  for (const row of rows) {
    let best = 0;
    for (const [seconds, delta] of fitHistory(row)) {
      if (seconds > deadline * 60) break;
      lastSubmission = Math.max(lastSubmission ?? 0, seconds / 60);
      const score = fitScore(delta);
      if (score <= best) continue;
      gains.push([seconds / 60, score - best]);
      best = score;
    }
  }
  const end = stopAtLastSubmission ? lastSubmission : deadline;
  if (end === null) return [];
  gains.sort((a, b) => a[0] - b[0]);

  let totalScore = 0;
  const points = [[0, 0]];
  for (const [minute, gain] of gains) {
    totalScore += gain;
    const point = [minute, Math.min(1, totalScore / rows.length)];
    if (points.at(-1)[0] === minute) points[points.length - 1] = point;
    else points.push(point);
  }
  if (points.at(-1)[0] < end) points.push([end, points.at(-1)[1]]);
  return points;
}

function renderScoreProgress(target, legend, models, suiteName, batchMinutes) {
  target.replaceChildren();
  legend.replaceChildren();
  const deadline = batchMinutes ?? eventMinutes;
  const timeStep = batchMinutes ? deadline / 4 : 20;
  target.setAttribute("aria-label", `Score over ${deadline} minutes for ${suiteName}`);
  const panel = plotAxis(target, {
    xlim: [0, deadline], ylim: [1.02, -.02], aspect: 1.95,
    yTitle: "Score", xTitle: batchMinutes ? "Time since batch start (min)" : "Elapsed time per event (min)",
    xTicks: Array.from({length: deadline / timeStep + 1}, (_, index) => {
      const value = index * timeStep;
      return {value, text: String(value)};
    }),
    yTicks: [0, .25, .5, .75, 1].map(value => ({value, text: String(value)}))
  });
  for (const model of models) {
    const cls = "plot-series " + model.key;
    const label = node("span"), name = node("span", model.name, "legend-label");
    if (!batchMinutes && model.finalized.length < model.rows.length) {
      name.append(node("span", model.finalized.length + " / " + model.rows.length + " runs", "legend-detail"));
    } else if (batchMinutes && models.some(other => other.key !== model.key && other.name === model.name)) {
      name.append(node("span", model.config, "legend-detail"));
    }
    label.append(name);
    legend.append(label);
    if (!model.finalized.length) continue;
    const steps = [];
    for (const [time, score] of model.batchProgress ?? meanScorePoints(model.finalized, deadline)) {
      if (steps.length) steps.push([time, steps.at(-1)[1]]);
      steps.push([time, score]);
    }
    if (!steps.length) continue;
    label.prepend(node("i", undefined, cls));
    panel.line(steps, cls);
    if (batchMinutes && model.halfSeconds !== null) panel.dots([[model.halfSeconds / 60, halfScore]], cls, 5);
  }
}

function renderScoreBars(target, models, eventCount, showJackknife = false) {
  const axis = node("div", undefined, "auc-axis");
  axis.setAttribute("aria-hidden", "true");
  for (let i = 0; i <= 4; i++) {
    const tick = node("span", String(i / 4));
    tick.style.setProperty("--position", (25 * i) + "%");
    axis.append(tick);
  }
  const bars = node("ol", undefined, "auc-bars");
  bars.setAttribute("aria-label", "Models ranked by highest score");
  for (const model of [...models].sort((a, b) => compareModels(a, b, "score"))) {
    const value = model.score;
    const row = node("li");
    const track = node("div", undefined, "auc-track");
    track.style.setProperty("--amount", (value === null ? 0 : 100 * value) + "%");
    if (value !== null) track.append(node("span", undefined, "auc-bar plot-series " + model.key));
    row.title = model.name + " · " + model.finalized.length + " / " + model.rows.length + " events";
    if (showJackknife && eventCount > 1 && model.finalized.length === eventCount) {
      const squaredDeviations = model.finalized.reduce((sum, run) => {
        const leaveOneOut = (eventCount * value - fitScore(run.delta)) / (eventCount - 1);
        return sum + (leaveOneOut - value) ** 2;
      }, 0);
      const error = Math.sqrt((eventCount - 1) * squaredDeviations / eventCount);
      const whisker = node("span", undefined, "auc-error");
      whisker.setAttribute("aria-hidden", "true");
      track.style.setProperty("--error-low", 100 * Math.max(0, value - error) + "%");
      track.style.setProperty("--error-high", 100 * Math.min(1, value + error) + "%");
      track.append(whisker);
      row.title += " · Jackknife standard error ±" + error.toFixed(4);
    }
    track.append(node("span", value?.toFixed(2) ?? "—", "auc-value"));
    const name = node("span", model.name, "auc-name");
    if (models.some(other => other.key !== model.key && other.name === model.name)) {
      name.append(node("span", model.config, "config"));
    }
    row.append(name, track);
    bars.append(row);
  }
  target.replaceChildren(axis, bars);
}

function renderLightCurve(target, event, fit, description, options = {}) {
  const {time, observed, sigma, referenceResidual} = event;
  const xlim = options.xlim ?? [time[0], time.at(-1)];
  const submitted = fit ? observed.map((m, i) => m - fit.residual[i] * sigma[i]) : [];
  const asSeries = values => values.map((v, i) => [time[i], v]);
  target.replaceChildren();
  target.setAttribute("aria-label", description);
  const project = points => options.toY ? points.map(([t, value]) => [t, options.toY(value)]) : points;
  const brightnessAxis = options.upperAxis ?? {ylim: options.ylim ?? extent(observed.concat(submitted)), yTitle: "Magnitude"};
  const upper = plotAxis(target, {xlim, ...brightnessAxis, xTitle: fit ? "" : "Time (days)",
    aspect: options.compact ? 1.7 : fit ? 2.75 : 2.12, yCount: options.compact ? 3 : 5});
  upper.photometry(project(asSeries(observed)), options.compact ? 2.3 : 4.5);
  if (!fit) return;
  for (const line of options.lines ?? [{points: asSeries(submitted), cls: "submitted"}]) {
    upper.line(project(line.points), line.cls);
  }

  const bestMinusSubmitted = referenceResidual ? fit.residual.map((r, i) => r - referenceResidual[i]) : [];
  const ylim = options.residualLimits ?? extent(fit.residual.concat(bestMinusSubmitted, 0)).reverse();
  const lower = plotAxis(target, {xlim, ylim, xTitle: "Time (days)", yTitle: "Residual (σ)", aspect: options.compact ? 3.8 : 7.2, yCount: 3,
    xTicks: ticks(xlim, options.compact ? 3 : 6)});
  lower.line([[xlim[0], 0], [xlim[1], 0]], "trajectory");
  lower.photometry(asSeries(fit.residual), options.compact ? 2 : 4);
  if (bestMinusSubmitted.length) lower.line(asSeries(bestMinusSubmitted), "submitted residual");
}

function renderCausticMap(target, data, time, side, description, {directionArrow = false} = {}) {
  const start = time[0], end = time.at(-1), span = end - start;
  const xlim = [start - .035 * span, end + .035 * span], ylim = [.38 * span, -.38 * span];
  target.replaceChildren();
  target.setAttribute("aria-label", description + " Lens mass ratios: " + data.lenses.map(l => l[3]).join(", ") + ".");
  const panel = plotAxis(target, {xlim, ylim, xTitle: "Time along trajectory (days)", yTitle: "Cross-track offset (days)",
    aspect: 1.07 / .76, verticalGrid: true});
  const cls = side === "truth" ? "injected" : "submitted";
  panel.line([[start, 0], [end, 0]], "trajectory");
  for (const loop of data.loops) panel.line(loop, cls);
  if (directionArrow) {
    const arrow = node("span", undefined, "source-direction");
    arrow.setAttribute("aria-hidden", "true");
    arrow.style.left = 100 * panel.x(end) + "%";
    arrow.style.top = 100 * panel.y(0) + "%";
    panel.field.append(arrow);
  }
  const outside = [];
  for (const [a, b, mass, q] of data.lenses) {
    const x = panel.x(a), y = panel.y(b);
    const label = node("span", q, "mass-ratio");
    if (x < 0 || x > 1 || y < 0 || y > 1) {
      outside.push(q);
      label.classList.add("off-frame");
      const arrow = svgElement("svg", {class: "mass-arrow", viewBox: "0 0 16 16", "aria-hidden": "true"});
      arrow.append(svgElement("path", {d: "M2 8h12m-5-4.5L14 8l-5 4.5"}));
      label.prepend(arrow);
    } else {
      panel.dots([[a, b]], "lens", 3.5 + 3.5 * Math.sqrt(mass));
    }
    label.dataset.x = x;
    label.dataset.y = y;
    panel.field.append(label);
  }
  positionMassLabels(target);
  return outside;
}

const clearOf = (box, occupied) => occupied.every(other =>
  box.left >= other.right || box.right <= other.left || box.top >= other.bottom || box.bottom <= other.top);

function positionEdgeLabel({label, x, y}, width, height, occupied) {
  // Intersect the center-to-lens ray with the map boundary in normalized coordinates.
  const dx = x / width - .5, dy = y / height - .5;
  const sideEdge = Math.abs(dx) >= Math.abs(dy);
  const scale = .5 / Math.max(Math.abs(dx), Math.abs(dy));
  const borderX = width * (.5 + dx * scale), borderY = height * (.5 + dy * scale);
  const {width: w, height: h} = label.getBoundingClientRect();
  const inset = 3;
  const arrow = label.querySelector(".mass-arrow");
  label.style.flexDirection = dx > 0 ? "row-reverse" : "row";
  const radius = arrow.clientWidth / 2;
  const arrowX = dx > 0 ? w - radius : radius;
  const left = borderX - arrowX, top = borderY - h / 2;
  const clamp = (v, max) => Math.max(inset, Math.min(max - inset, v));

  // Keep the arrow and its q together, sliding along the edge if another lens is nearby.
  const boxAt = shift => {
    const l = clamp(left + (sideEdge ? 0 : shift), width - w);
    const t = clamp(top + (sideEdge ? shift : 0), height - h);
    return {left: l, top: t, right: l + w, bottom: t + h};
  };
  let box = boxAt(0);
  const extent = sideEdge ? height : width;
  for (let offset = 4; !clearOf(box, occupied) && offset <= extent; offset += 4) {
    const candidate = [boxAt(-offset), boxAt(offset)].find(b => clearOf(b, occupied));
    if (candidate) box = candidate;
  }
  label.style.left = box.left + "px";
  label.style.top = box.top + "px";
  const angle = Math.atan2(y - box.top - h / 2, x - box.left - arrowX);
  arrow.style.transform = "rotate(" + angle + "rad)";
  occupied.push(box);
}

function positionMassLabels(container) {
  for (const field of container.querySelectorAll(".plot-field:has(.mass-ratio)")) {
    const {width, height} = field.getBoundingClientRect();
    if (!width) continue;
    const lenses = [...field.querySelectorAll(".mass-ratio")].map(label =>
      ({label, x: width * label.dataset.x, y: height * label.dataset.y}));
    const visible = lenses.filter(({label}) => !label.classList.contains("off-frame"));
    const occupied = visible.map(({x, y}) => ({left: x - 4, top: y - 4, right: x + 4, bottom: y + 4}));
    for (const lens of lenses.filter(({label}) => label.classList.contains("off-frame"))) {
      positionEdgeLabel(lens, width, height, occupied);
    }
    for (const {label, x, y} of visible) {
      const {width: w, height: h} = label.getBoundingClientRect();
      const candidates = [];
      for (const gap of [5, 12, 20]) {
        for (const dx of [gap, -gap - w]) {
          for (const dy of [-gap - h, gap]) {
            const left = Math.max(0, Math.min(x + dx, width - w));
            const top = Math.max(0, Math.min(y + dy, height - h));
            candidates.push({left, top, right: left + w, bottom: top + h});
          }
        }
      }
      const box = candidates.find(b => clearOf(b, occupied)) || candidates[0];
      Object.assign(label.style, {left: box.left + "px", top: box.top + "px"});
      occupied.push(box);
    }
  }
}
