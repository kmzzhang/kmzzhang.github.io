"use strict";

// Use the injection's flux calibration for every panel so a measurement or
// a submitted prediction has the same ordinate wherever it appears.
function event32LogMagnification(magnitude) {
  const {baselineMagnitude, sourceFraction} = event32Curves;
  const relativeFlux = 10 ** (0.4 * (baselineMagnitude - magnitude));
  return Math.log10(1 + (relativeFlux - 1) / sourceFraction);
}

const event32MagnificationAxis = {
  yTitle: "Magnification",
  ylim: [Math.log10(150), 0],
  yTicks: [1, 2, 5, 10, 20, 50, 100].map(a => ({value: Math.log10(a), text: String(a)}))
};
