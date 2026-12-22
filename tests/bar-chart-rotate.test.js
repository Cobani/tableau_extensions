'use strict';
// bar-chart: small multiples one at a time (chart-rotate.js): order, timer, what makes it wait.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers.js');

function setup (panels) {
  const win = h.sandbox(h.configScripts('bar-chart').concat(['bar-chart/chart-state.js', 'bar-chart/chart-rotate.js']));
  const B = win.BcChart;
  const S = B.S;
  S.cfg = win.Bc.merge(win.Bc.DEFAULTS, { panels: Object.assign({ display: 'rotate', rotateSeconds: 1 }, panels) });
  S.el = { note: { style: {} }, card: { classList: { contains: function () { return false; } } } };
  const keys = ['a', 'b', 'c'];
  const log = { cleared: 0 };
  B.unpin = B.clearHoverNow = function () {};
  B.clearSelection = function () { log.cleared++; S.state.sel = null; };
  B.redrawPlot = function () { B.rotate.pick(keys, keys); };
  B.rotate.pick(keys, keys);
  return { B: B, S: S, R: B.rotate, log: log, wait: function (n) { for (let i = 0; i < n; i++) B.rotate.tick(); } };
}

test('bar-chart rotate: old workbooks keep every panel on screen', function () {
  assert.equal(h.sandbox(h.configScripts('bar-chart')).Bc.DEFAULTS.panels.display, 'all');
});

test('bar-chart rotate: goes round in both directions', function () {
  const R = setup().R;
  assert.equal(R.wrap(2, 1, 3), 0);
  assert.equal(R.wrap(0, -1, 3), 2);
  assert.equal(R.wrap(0, 1, 0), 0);
});

test('bar-chart rotate: moves on after the set seconds and comes back to the first', function () {
  const t = setup();
  t.wait(3); assert.equal(t.S.rot.key, 'a');
  t.wait(1); assert.equal(t.S.rot.key, 'b');
  t.wait(8); assert.equal(t.S.rot.key, 'a');
});

test('bar-chart rotate: waits for the mouse, a selection, a pinned tooltip and pause, then a full wait again', function () {
  const t = setup();
  [['over', t.S.rot], ['sel', t.S.state], ['pinned', t.S.state], ['paused', t.S.rot]].forEach(function (p) {
    const before = t.S.rot.key;
    t.wait(3);
    p[1][p[0]] = true; t.wait(20); assert.equal(t.S.rot.key, before, p[0]);
    p[1][p[0]] = null; t.wait(3); assert.equal(t.S.rot.key, before, p[0] + ' released');
    t.wait(1); assert.notEqual(t.S.rot.key, before);
  });
  const m = setup({ rotatePause: false });
  m.S.rot.over = true; m.wait(4);
  assert.equal(m.S.rot.key, 'b');
});

test('bar-chart rotate: moving by hand clears a selection the viewer can no longer see', function () {
  const t = setup();
  t.S.state.sel = 'x';
  t.R.go(1, 1);
  assert.equal(t.log.cleared, 1);
  assert.equal(t.S.rot.key, 'b');
});

test('bar-chart rotate: new data keeps the panel showing, or starts again when it is gone', function () {
  const t = setup();
  t.R.go(2, 1);
  assert.equal(t.R.pick(['b', 'c', 'd'], []), 1);
  assert.equal(t.R.pick(['b', 'd'], []), 0);
  assert.equal(t.S.rot.key, 'b');
});
