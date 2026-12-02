"use strict";

function causticIntersections(loops, [[x0, y0], [x1, y1]]) {
  const dx = x1 - x0, dy = y1 - y0;
  const lengthSquared = dx * dx + dy * dy;
  const side = ([x, y]) => (x - x0) * dy - (y - y0) * dx;
  const fractions = [];
  for (const loop of loops) {
    for (let i = 1; i < loop.length; i++) {
      const a = loop[i - 1], b = loop[i], sa = side(a), sb = side(b);
      if ((sa < 0) === (sb < 0)) continue;
      const weight = sa / (sa - sb);
      const x = a[0] + weight * (b[0] - a[0]), y = a[1] + weight * (b[1] - a[1]);
      const fraction = ((x - x0) * dx + (y - y0) * dy) / lengthSquared;
      if (fraction >= 0 && fraction <= 1) fractions.push(fraction);
    }
  }
  return fractions.sort((a, b) => a - b).filter((value, index, all) => index === 0 || value - all[index - 1] > 1e-7);
}

function storedBinaryCurve(angle, impact) {
  // The static binary is symmetric across its lens axis, and the epochs are symmetric about t0.
  angle %= 360;
  if (angle > 180) {
    angle = 360 - angle;
    impact = -impact;
  }
  const reverseTime = angle > 90;
  return {angle: reverseTime ? 180 - angle : angle, impact, reverseTime};
}

function reverseLightCurveTime(points) {
  return points.map(([epoch, magnitude]) => [-epoch, magnitude]).reverse();
}

const playgroundMapLimits = {xlim: [-1.05, 1.36], ylim: [1, -1], aspect: 1.205};
// Match the reference view at log sₚ = 0.20, log qₚ = −3.50, and φₚ = 337.5°.
const planetMapLimits = {xlim: [-.24954, 1.48512], ylim: [.5604, -.87916], aspect: playgroundMapLimits.aspect};

async function inflatePlaygroundData(data) {
  const compressed = Uint8Array.from(atob(data), character => character.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new DataView(await new Response(stream).arrayBuffer());
}

function renderLikelihood(target, logS, logQ, chi2, minimumChi2, planet = false) {
  const width = logS.length, height = logQ.length;
  const dx = (logS[1] - logS[0]) / 2, dy = (logQ[1] - logQ[0]) / 2;
  const xlim = [logS[0] - dx, logS.at(-1) + dx];
  const ylim = [logQ.at(-1) + dy, logQ[0] - dy];
  target.replaceChildren();
  const panel = plotAxis(target, {xlim, ylim, aspect: playgroundMapLimits.aspect,
    xTitle: planet ? "log₁₀ sₚ" : "log₁₀ s", yTitle: planet ? "log₁₀ qₚ" : "log₁₀ q",
    xTicks: ticks(xlim, 4), yCount: 4});
  const svg = panel.field.querySelector("svg");
  panel.field.parentElement.setAttribute("role", "img");
  panel.field.parentElement.setAttribute("aria-label", "Likelihood slice over log separation and log mass ratio");

  const palette = [[253, 231, 37], [122, 209, 81], [34, 168, 132], [42, 120, 142], [65, 68, 135], [68, 1, 84]];
  const maxDelta = 10000;
  const colorPosition = delta => Math.min(1, Math.log1p(delta) / Math.log1p(maxDelta));
  const canvas = node("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  for (let i = 0; i < chi2.length; i++) {
    const col = i % width, row = height - 1 - Math.floor(i / width);
    const pixel = (row * width + col) * 4;
    const color = colorPosition(chi2[i] - minimumChi2) * (palette.length - 1);
    const lower = Math.min(palette.length - 2, Math.floor(color));
    image.data.set(palette[lower].map((value, channel) => value + (color - lower) * (palette[lower + 1][channel] - value)), pixel);
    image.data[pixel + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  svg.prepend(svgElement("image", {width: 1000, height: 1000, preserveAspectRatio: "none",
    href: canvas.toDataURL(), class: "likelihood-image"}));

  const marker = node("span", undefined, "likelihood-marker");
  marker.setAttribute("aria-hidden", "true");
  panel.field.append(marker);
  const key = node("div", undefined, "likelihood-key");
  const gradient = node("div", undefined, "likelihood-gradient");
  gradient.style.background = `linear-gradient(to right, ${palette.map(rgb => `rgb(${rgb.join(",")})`).join(",")})`;
  for (const value of [0, 10, 100, 1000, maxDelta]) {
    const tick = node("span", value === maxDelta ? "≥10,000" : value.toLocaleString("en-US"));
    tick.style.left = 100 * colorPosition(value) + "%";
    gradient.append(tick);
  }
  key.append(node("span", "Δχ² from global grid minimum"), gradient);
  target.append(key);
  return ([s, q]) => {
    marker.style.left = 100 * panel.x(s) + "%";
    marker.style.top = 100 * panel.y(q) + "%";
  };
}

function createPlaygroundCursor(prefix, time, initialTime) {
  const readout = el(prefix + "-readout"), crossingList = el(prefix + "-crossings");
  const first = time[0], last = time.at(-1), span = last - first;
  const formatDay = day => day.toFixed(2).replace("-", "−");
  let day = initialTime;

  function marker(panel, className) {
    const element = node("span", undefined, className);
    element.setAttribute("aria-hidden", "true");
    panel.field.append(element);
    return element;
  }

  return (map, curve, [[startX, startY], [endX, endY]], fitted, crossings) => {
    const source = marker(map, "binary-marker");
    const guide = marker(curve, "binary-guide");
    const light = marker(curve, "binary-marker");
    const dx = endX - startX, dy = endY - startY;
    function seek(next) {
      day = Math.max(first, Math.min(last, next));
      const fraction = (day - first) / span;
      const right = time.findIndex(epoch => epoch >= day);
      const left = Math.max(0, right - 1);
      const weight = right === left ? 0 : (day - time[left]) / (time[right] - time[left]);
      const magnitude = fitted[left] + weight * (fitted[right] - fitted[left]);
      const x = map.x(startX + fraction * dx), y = map.y(startY + fraction * dy);
      source.hidden = x < 0 || x > 1 || y < 0 || y > 1;
      source.style.left = 100 * x + "%";
      source.style.top = 100 * y + "%";
      light.style.left = guide.style.left = 100 * curve.x(day) + "%";
      light.style.top = 100 * curve.y(magnitude) + "%";
      readout.textContent = "Day " + formatDay(day) + " · " + magnitude.toFixed(2) + " mag";
    }
    function scrub(pointer) {
      const rect = curve.field.getBoundingClientRect();
      seek(first + span * (pointer.clientX - rect.left) / rect.width);
    }
    curve.field.classList.add("binary-interactive");
    curve.field.onpointerdown = pointer => {
      if (pointer.button !== 0) return;
      curve.field.setPointerCapture(pointer.pointerId);
      scrub(pointer);
    };
    curve.field.onpointermove = pointer => {
      if (pointer.pointerType === "mouse" || curve.field.hasPointerCapture(pointer.pointerId)) scrub(pointer);
    };
    crossingList.replaceChildren(node("span", crossings.length ? "Trial caustic crossings" : "No trial caustic crossings"),
      ...crossings.map(fraction => node("span", formatDay(first + span * fraction) + " d")));
    seek(day);
  };
}

function renderPlanetIllustration(data) {
  const {logS, logQ, angles, injected} = data;
  const sliders = [el("planet-log-s"), el("planet-log-q"), el("planet-angle")];
  const axes = [logS, logQ, angles];
  const outputs = sliders.map(slider => el(slider.id + "-value"));
  const mapTarget = el("planet-map"), curveTarget = el("planet-curve");
  const status = el("planet-status"), fitScore = el("planet-fit-score");
  const photometry = reverseLightCurveTime(data.observations);
  const observedMagnitudes = photometry.map(([, mag]) => mag);
  const track = [...data.track].reverse();
  const time = data.trialTime.map(epoch => -epoch).reverse();
  const anomaly = [-data.anomaly[1], -data.anomaly[0]];
  const initialTime = -(data.startTime ?? (data.anomaly[0] + data.anomaly[1]) / 2);
  const linkCursor = createPlaygroundCursor("planet", time, initialTime);
  const angleLoads = new Map();
  let frame = 0, revision = 0, displayedAngle, displayed, moveMarker;

  function loadAngle(angle) {
    if (!angleLoads.has(angle)) {
      const pending = loadEventData(data.gridPrefix + angle, "2").then(async asset => ({
        chi2: asset.chi2, trials: JSON.parse(new TextDecoder().decode(await inflatePlaygroundData(asset.trials)))
      })).catch(error => {
        angleLoads.delete(angle);
        throw error;
      });
      angleLoads.set(angle, pending);
    }
    return angleLoads.get(angle);
  }

  async function draw(version) {
    const selection = sliders.map(slider => slider.valueAsNumber);
    const [s, q, pa] = selection;
    const angle = pa % 360;
    [s.toFixed(2), q.toFixed(2), pa + "°"].forEach((label, index) => { outputs[index].textContent = label; });
    if (angle !== displayedAngle) {
      fitScore.textContent = "—";
      status.textContent = "Loading planet models…";
      status.hidden = false;
      const next = await loadAngle(angle);
      if (version !== revision) return;
      displayed = next;
      displayedAngle = angle;
      moveMarker = renderLikelihood(el("planet-likelihood"), logS, logQ, displayed.chi2, data.minimumChi2, true);
    }
    const index = axis => Math.round((selection[axis] - Number(sliders[axis].min)) / Number(sliders[axis].step));
    const trialIndex = index(1) * logS.length + index(0);
    const trial = displayed.trials[trialIndex];
    const fitted = [...trial.curve].reverse();
    moveMarker(selection);
    fitScore.textContent = (displayed.chi2[trialIndex] / data.observations.length).toFixed(2);
    status.hidden = true;

    mapTarget.replaceChildren();
    const map = plotAxis(mapTarget, {...planetMapLimits,
      xTitle: "Lens-axis position (θE)", yTitle: "Perpendicular position (θE)", verticalGrid: true});
    map.line(track, "trajectory");
    for (const loop of trial.caustics) map.line(loop, "submitted");
    map.dots([data.lenses[0]], "lens", 8);
    map.dots([data.lenses[1]], "lens", 4.5);
    map.dots([trial.planet], "submitted", 5.5);

    curveTarget.replaceChildren();
    const curve = plotAxis(curveTarget, {xlim: [time[0], time.at(-1)],
      ylim: extent(observedMagnitudes.concat(fitted)), xTitle: "Time (days)", yTitle: "Magnitude",
      aspect: playgroundMapLimits.aspect});
    const [anomalyStart, anomalyEnd] = anomaly.map(time => 1000 * curve.x(time));
    curve.field.querySelector("svg").prepend(svgElement("rect", {
      x: anomalyStart, y: 0, width: anomalyEnd - anomalyStart, height: 1000, class: "planet-anomaly"
    }));
    curve.line(time.map((epoch, index) => [epoch, fitted[index]]), "submitted");
    curve.dots(photometry, "photometry", 3.4);
    linkCursor(map, curve, track, fitted, causticIntersections(trial.caustics, track));
  }

  function scheduleDraw() {
    const version = ++revision;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw(version).catch(error => {
      if (version !== revision) return;
      status.textContent = "Could not load the planet model. Move a slider to try again.";
      status.hidden = false;
      console.error("Could not load the planet model", error);
    }));
  }

  for (const [index, slider] of sliders.entries()) {
    const axis = axes[index];
    slider.min = axis[0];
    slider.max = axis.at(-1);
    slider.step = (axis[1] - axis[0]).toFixed(2);
    slider.oninput = scheduleDraw;
  }
  function setSliders(values) {
    sliders.forEach((slider, index) => { slider.value = values[index]; });
    scheduleDraw();
  }
  el("planet-answer").onclick = () => { setSliders(injected); };
  setSliders(data.start);
  el("planet-illustration").hidden = false;
}

function createBinaryExplorer() {
  const status = el("binary-status");
  let loading;

  async function prepare(data) {
    const {baseline, time: modelTime, observed, observationIndices, sigma, einsteinTime} = data;
    const time = modelTime.map(epoch => -epoch).reverse();
    const first = time[0], last = time.at(-1);
    const linkCursor = createPlaygroundCursor("binary", time, -(data.startTime ?? 0));
    const photometry = reverseLightCurveTime(observationIndices.map((index, i) => [modelTime[index], observed[i]]));
    const sliders = ["binary-log-s", "binary-log-q", "binary-alpha", "binary-u0"].map(el);
    const values = [data.logS, data.logQ, [0, data.angles[1], 360], data.impacts.filter(value => value >= 0)];
    const outputs = sliders.map(input => el(input.id + "-value"));
    const curveTarget = el("binary-curve"), mapTarget = el("binary-map");
    const pairLoads = new Map();
    let drawVersion = 0, drawFrame = 0, prefetchTimer, curveLimits;
    let updateLikelihood = () => {};

    function loadPair(sIndex, qIndex) {
      const key = `${data.gridPrefix}${sIndex}-${qIndex}`;
      if (!pairLoads.has(key)) {
        const pending = loadEventData(key, "differences").then(async pair => ({
          loops: pair.loops, bytes: await inflatePlaygroundData(pair.curves)
        })).catch(error => {
          pairLoads.delete(key);
          throw error;
        });
        pairLoads.set(key, pending);
      }
      return pairLoads.get(key);
    }

    function readSliders() {
      const state = sliders.map(input => input.valueAsNumber);
      const [logS, logQ, angle, impact] = state;
      [logS.toFixed(2), logQ.toFixed(2), angle + "°", impact.toFixed(2)]
        .forEach((value, i) => { outputs[i].textContent = value; });
      return state;
    }

    async function draw([logS, logQ, angle, impact], version) {
      const sIndex = Math.round((logS - data.logS[0]) / Number(sliders[0].step));
      const qIndex = Math.round((logQ - data.logQ[0]) / Number(sliders[1].step));
      const {loops, bytes} = await loadPair(sIndex, qIndex);
      if (version !== drawVersion) return;
      const stored = storedBinaryCurve(angle, impact);
      const angleIndex = Math.round(stored.angle / Number(sliders[2].step));
      const impactIndex = Math.round((stored.impact - data.impacts[0]) / Number(sliders[3].step));
      const offset = 2 * modelTime.length * (angleIndex * data.impacts.length + impactIndex);
      let millimagnitudes = 0;
      const fitted = modelTime.map((_, i) => {
        millimagnitudes += bytes.getInt16(offset + 2 * i, true);
        return baseline + millimagnitudes / 1000;
      });
      if (stored.reverseTime) fitted.reverse();
      const chi2 = observationIndices.reduce((sum, index, i) => sum + ((observed[i] - fitted[index]) / sigma) ** 2, 0);
      el("binary-fit-score").textContent = (chi2 / observed.length).toFixed(2);
      // Reverse the fit after scoring so the observation indices stay aligned.
      fitted.reverse();

      curveTarget.replaceChildren();
      const limits = extent(observed.concat(fitted));
      curveLimits = curveLimits ? [Math.min(curveLimits[0], limits[0]), Math.max(curveLimits[1], limits[1])] : limits;
      const curve = plotAxis(curveTarget, {xlim: [first, last], ylim: curveLimits,
        xTitle: "Time (days)", yTitle: "Magnitude", aspect: playgroundMapLimits.aspect});
      curve.dots(photometry, "photometry", 3.4);
      curve.line(time.map((epoch, i) => [epoch, fitted[i]]), "submitted");

      mapTarget.replaceChildren();
      const map = plotAxis(mapTarget, {...playgroundMapLimits, xTitle: "Lens-axis position (θE)",
        yTitle: "Perpendicular position (θE)", verticalGrid: true});
      const radians = (angle % 360) * Math.PI / 180;
      const sin = Math.sin(radians), cos = Math.cos(radians);
      const track = [first, last].map(epoch => [impact * sin + epoch / einsteinTime * cos,
        -impact * cos + epoch / einsteinTime * sin]);
      for (const loop of loops) map.line(loop, "injected");
      map.line(track, "trajectory");
      const crossings = causticIntersections(loops, track);
      const s = 10 ** logS, q = 10 ** logQ;
      map.dots([[-q * s / (1 + q), 0]], "lens", 8);
      map.dots([[s / (1 + q), 0]], "lens", 4.5);

      linkCursor(map, curve, track, fitted, crossings);
      status.hidden = true;
      clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(() => {
        if (el("binary-explorer").hidden || version !== drawVersion) return;
        for (const [i, j] of [[sIndex - 1, qIndex], [sIndex + 1, qIndex], [sIndex, qIndex - 1], [sIndex, qIndex + 1]]) {
          if (i < 0 || i >= data.logS.length || j < 0 || j >= data.logQ.length) continue;
          loadPair(i, j).catch(() => {});
        }
      }, 140);
    }

    function scheduleDraw() {
      const state = readSliders(), version = ++drawVersion;
      updateLikelihood(state);
      cancelAnimationFrame(drawFrame);
      drawFrame = requestAnimationFrame(() => {
        draw(state, version).catch(error => {
          if (version !== drawVersion) return;
          status.textContent = "Could not load this trial curve. Move a slider to try again.";
          status.hidden = false;
          console.error("Could not load the trial curve", error);
        });
      });
    }

    for (const [index, input] of sliders.entries()) {
      const grid = values[index];
      input.min = grid[0];
      input.max = grid.at(-1);
      input.step = (grid[1] - grid[0]).toFixed(2);
      input.oninput = scheduleDraw;
    }
    function setSliders(state) {
      curveLimits = undefined;
      sliders.forEach((input, index) => { input.value = state[index]; });
    }
    el("binary-answer").onclick = () => { setSliders(data.injected); scheduleDraw(); };
    setSliders(data.start);
    await draw(readSliders(), ++drawVersion);
    el("binary-data").hidden = false;
    loadEventData("playground-likelihood-v1", "13").then(async illustration => {
      const bytes = await inflatePlaygroundData(illustration.binary);
      const target = el("binary-likelihood");
      const cells = data.logS.length * data.logQ.length;
      const impactCount = values[3].length;
      let previousSlice = -1, mark;
      updateLikelihood = ([s, q, angle, impact]) => {
        const slice = Math.round(angle / Number(sliders[2].step)) * impactCount + Math.round(impact / Number(sliders[3].step));
        if (slice !== previousSlice) {
          const chi2 = Array.from({length: cells}, (_, index) => bytes.getFloat32(4 * (slice * cells + index), true));
          mark = renderLikelihood(target, data.logS, data.logQ, chi2, illustration.binaryMinimumChi2);
          previousSlice = slice;
        }
        mark([s, q]);
      };
      updateLikelihood(readSliders());
      renderPlanetIllustration(illustration.planet);
    }).catch(error => {
      el("binary-likelihood").textContent = "Could not load the likelihood plots.";
      console.error("Could not load the Playground likelihood plots", error);
    });
  }

  function open() {
    if (loading) return;
    status.textContent = "Loading playground…";
    status.hidden = false;
    loading = loadEventData("binary-explorer-v2", "3").then(prepare).catch(error => {
      loading = null;
      status.textContent = "Could not load the playground. Reopen this tab to retry.";
      console.error("Could not load the playground", error);
    });
  }
  return {open};
}
