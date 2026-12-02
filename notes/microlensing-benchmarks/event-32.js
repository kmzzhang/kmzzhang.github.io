"use strict";

(() => {
  const source = microlensingPlots["single-02"];
  const {start, end, minutes, injected, models} = event32Curves;
  const indices = source.time.map((t, i) => i).filter(i => source.time[i] >= start && source.time[i] <= end);
  const subset = values => indices.map(i => values[i]);
  const event = {
    time: subset(source.time), observed: subset(source.observed),
    sigma: subset(source.sigma), referenceResidual: subset(source.referenceResidual)
  };
  const asPoints = values => values.map((value, i) => [start + i * minutes / 1440, value]);
  const truthResidual = event.time.map((t, i) => {
    const index = Math.round((t - start) * 1440 / minutes);
    return (event.observed[i] - injected[index]) / event.sigma[i];
  });
  const panels = [
    {id: "truth", name: "Injected system", geometry: source.truth, residual: truthResidual,
     points: asPoints(injected), detail: source.truth.lenses.length + " lenses"},
    ...models.map(({id, name, delta, magnitude}) => {
      const {residual, caustic} = source.fits[id];
      return {id, name, geometry: caustic, residual: subset(residual), points: asPoints(magnitude),
              detail: caustic.lenses.length + " lenses · Δχ² = " + Math.round(delta).toLocaleString("en-US")};
    })
  ];
  const byId = id => document.getElementById(id);
  const truth = panels[0];
  const all = byId("event32-all");
  const dialog = byId("event32-detail");

  function chart(target, cls) {
    const field = node("div", undefined, "release-chart " + cls);
    field.setAttribute("role", "img");
    target.append(field);
    return field;
  }

  function drawPair(target, model, {compact = false} = {}) {
    target.replaceChildren();
    const curve = chart(target, "release-curve");
    const geometry = chart(target, "release-map");
    const line = {points: model.points, cls: model === truth ? "injected" : "submitted"};
    renderLightCurve(curve, event, model, model.name + " light curve and residuals for Event 32.",
      {xlim: [start, end], upperAxis: event32MagnificationAxis, toY: event32LogMagnification, lines: [line], compact});
    const map = model.geometry;
    const labeled = model === truth ? {...map, lenses: map.lenses.map(([x, y, mass, q], i) =>
      [x, y, mass, i === 3 ? "Planet · " + q : q])} : map;
    renderCausticMap(geometry, labeled, source.time, model === truth ? "truth" : "fit",
      model.name + " caustics and source trajectory for Event 32.", {directionArrow: true});
  }

  function showDetail(model) {
    dialog.className = "release-dialog plot-series " + model.id;
    byId("event32-detail-title").textContent = model.name + " · " + model.detail;
    dialog.showModal();
    drawPair(byId("event32-detail-pair"), model);
  }

  function addOverviewPanel(model) {
    const card = node("section", undefined, "release-fit plot-series " + model.id);
    const title = node("button", model.name, "release-panel-title");
    title.type = "button";
    title.setAttribute("aria-haspopup", "dialog");
    title.setAttribute("aria-label", "Enlarge " + model.name + " light curve and caustic map");
    title.onclick = () => showDetail(model);
    const pair = node("div", undefined, "release-pair");
    card.append(title, node("div", model.detail, "release-model-detail"), pair);
    all.append(card);
    drawPair(pair, model, {compact: true});
  }

  panels.forEach(addOverviewPanel);

  renderScoreHistory(byId("history-plot"), byId("history-legend"), event32History.models,
    event32History.histories, "32");
  for (const series of byId("event32-history").querySelectorAll(".plot-series.astra62")) {
    series.classList.add("selected-series");
    if (series.matches("path")) series.parentNode.append(series);
  }

  const containers = [all, byId("event32-detail-pair")];
  const resize = new ResizeObserver(entries => entries.forEach(entry => positionMassLabels(entry.target)));
  containers.forEach(container => resize.observe(container));
  document.fonts.ready.then(() => containers.forEach(positionMassLabels));
})();
