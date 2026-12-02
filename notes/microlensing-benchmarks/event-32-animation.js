"use strict";

(() => {
  const {frames, critical, start, stepsPerDay, einsteinTimeDays} = event32Images;
  const {truth, time, observed} = microlensingPlots["single-02"];
  const {injected, minutes} = event32Curves;
  const daysPerSecond = 2;
  const last = frames.length - 1;
  const end = start + last / stepsPerDay;
  const slider = document.getElementById("event32-time");
  const play = document.getElementById("event32-play");
  const readout = document.getElementById("event32-frame");
  function complexPlane(id, symbol, xlim, ylim) {
    // The archive stores positions in days of source travel. Label the ticks
    // in Einstein radii and project them back onto the archived coordinates.
    const spatialTicks = limits => ticks(limits.map(d => d / einsteinTimeDays), 5)
      .map(({value, text}) => ({value: value * einsteinTimeDays, text}));
    return plotAxis(document.getElementById(id), {
      xlim, ylim, aspect: (xlim[1] - xlim[0]) / (ylim[0] - ylim[1]), verticalGrid: true,
      xTitle: "Re(" + symbol + ")", yTitle: "Im(" + symbol + ")",
      xTicks: spatialTicks(xlim), yTicks: spatialTicks(ylim)
    });
  }
  const source = complexPlane("event32-source-plane", "ζ", [-11.5, 11.5], [9.89, -9.89]);
  const images = complexPlane("event32-image-plane", "z", [-50, 50], [38, -48]);
  const measurements = time.map((t, i) => [t, event32LogMagnification(observed[i])])
    .filter(([t]) => t >= start && t <= end);
  const injectedLogA = injected.map(event32LogMagnification);
  const curve = plotAxis(document.getElementById("event32-animated-curve"), {
    ...event32MagnificationAxis, xlim: [start, end],
    xTitle: "Time (days)", aspect: "var(--animation-curve-aspect, 100 / 86)"
  });
  curve.photometry(measurements, 3);
  curve.line(injectedLogA.map((logA, i) => [event32Curves.start + i * minutes / 1440, logA]), "submitted");
  const timeCursor = node("span", undefined, "release-time-cursor");
  const curvePoint = node("span", undefined, "release-curve-point");
  curve.field.append(timeCursor, curvePoint);
  for (const loop of truth.loops) source.line(loop, "injected");
  // Event 32's second loop is the detached caustic from the planet.
  const cusp = truth.loops[1].reduce((top, point) => point[1] > top[1] ? point : top);
  const callout = node("span", undefined, "release-caustic-label");
  callout.style.left = 100 * source.x(cusp[0]) + "%";
  callout.style.top = 100 * source.y(cusp[1]) + "%";
  const pointer = svgElement("svg", {viewBox: "0 0 18 18", "aria-hidden": "true"});
  pointer.append(svgElement("path", {d: "M2 2l13 13m-6-1 6 1-1-6"}));
  callout.append(node("span", "Planetary caustic"), pointer);
  source.field.append(callout);
  for (const loop of critical) images.line(loop, "injected");
  source.line([[start, 0], [end, 0]], "trajectory");
  const arrow = node("span", undefined, "source-direction");
  arrow.style.left = 100 * source.x(end) + "%";
  arrow.style.top = 100 * source.y(0) + "%";
  arrow.setAttribute("aria-hidden", "true");
  source.field.append(arrow);

  const diamond = node("span", undefined, "release-source");
  diamond.setAttribute("aria-hidden", "true");
  diamond.style.top = 100 * source.y(0) + "%";
  source.field.append(diamond);
  for (const [i, [x, y, mass]] of truth.lenses.entries()) {
    images.dots([[x, y]], "lens", 3.5 + 3.5 * Math.sqrt(mass));
    const label = node("span", i === 3 ? "Planet" : "Star", "release-lens-label");
    label.style.left = 100 * images.x(x) + "%";
    label.style.top = 100 * images.y(y) + "%";
    images.field.append(label);
  }
  const dots = svgElement("svg", {class: "release-images", "aria-hidden": "true"});
  images.field.append(dots);
  const markers = Array.from({length: Math.max(...frames.map(f => f.length))}, () => {
    const circle = svgElement("circle", {});
    dots.append(circle);
    return circle;
  });
  slider.max = last;
  let index = 0;
  let playbackTimer = null;

  function draw(next) {
    index = next;
    const day = start + index / stepsPerDay;
    const frame = frames[index];
    slider.value = index;
    const dayLabel = "Day " + day.toFixed(2).replace("-", "−");
    slider.setAttribute("aria-valuetext", dayLabel);
    diamond.style.left = 100 * source.x(day) + "%";
    const sample = Math.round((day - event32Curves.start) * 1440 / minutes);
    timeCursor.style.left = curvePoint.style.left = 100 * curve.x(day) + "%";
    curvePoint.style.top = 100 * curve.y(injectedLogA[sample]) + "%";
    for (const [i, circle] of markers.entries()) {
      const image = frame[i];
      circle.style.display = image ? "" : "none";
      if (!image) continue;
      const [x, y, magnification] = image;
      circle.setAttribute("cx", 100 * images.x(x) + "%");
      circle.setAttribute("cy", 100 * images.y(y) + "%");
      circle.setAttribute("r", 2.9 * Math.sqrt(magnification));
    }
    const total = frame.reduce((sum, img) => sum + img[2], 0);
    readout.textContent = dayLabel + " · " + frame.length + " images · " + total.toFixed(1) + "×";
    play.textContent = playbackTimer !== null ? "Pause" : index === last ? "Replay" : "Play";
  }

  function pause(at = index) {
    clearInterval(playbackTimer);
    playbackTimer = null;
    draw(at);
  }

  function run() {
    const first = index === last ? 0 : index;
    const began = performance.now();
    playbackTimer = setInterval(() => {
      if (document.hidden) return;
      const elapsed = (performance.now() - began) / 1000;
      const next = (first + Math.floor(elapsed * daysPerSecond * stepsPerDay)) % frames.length;
      if (next !== index) draw(next);
    }, 1000 / 30);
    draw(first);
  }
  play.onclick = () => {
    if (playbackTimer !== null) pause();
    else run();
  };
  slider.oninput = () => pause(Number(slider.value));
  run();
})();
