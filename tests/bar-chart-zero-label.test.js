'use strict';
// bar-chart: the value label of a bar without length (a 0) goes where the bar would grow, not under the axis.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');
const B = h.sandbox(h.configScripts('bar-chart').concat(['bar-chart/chart-state.js', 'bar-chart/chart-layout.js'])).BcChart;

test('"Outside, at the end" of a 0: above the axis with vertical bars, right of it with horizontal ones', function () {
  const at = function (vert, end, hint) { return B.placeOn({ w: 20, h: 12 }, B.barFrame(vert, 10, 30, 100, end, hint), 'outsideEnd', 4); };
  assert.equal(at(true, 100, -1).y, 90); // y runs down: above the axis at 100
  assert.equal(at(true, 60, -1).y, 50); // same side as a bar with a value
  assert.equal(at(false, 100, 1).x, 114);
  assert.equal(at(true, 100, 1).y, 110); // reversed axis, or only negative values
});
