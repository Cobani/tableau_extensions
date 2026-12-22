/**
 * Bar Chart: small multiples one at a time (Format → Grouping → Small multiples → One at a time).
 *
 * Which panel is showing, the timer that moves to the next one, and the arrows / dots under the
 * chart. drawPlot (chart.js) asks pick() which panel to draw and calls show() / off() on every
 * paint; a turn redraws only the plot, from the data already read (no Tableau calls).
 * The panel showing is remembered by its key, so new data or a filter keeps it when it still exists.
 */
'use strict';

(function () {
  const B = window.BcChart, S = B.S;
  const TICK = 250; // ms between looks at the clock
  const MAX_DOTS = 12; // more panels than this: "3 / 24" instead of dots
  // Not saved: each viewer's own position and pause.
  const rot = S.rot = { keys: [], names: [], i: 0, key: null, waited: 0, over: false, paused: false, entering: '', timer: null };

  /** Position after `step` panels from i, going round. */
  function wrap (i, step, n) { return n > 0 ? ((i + step) % n + n) % n : 0; }

  function seconds (PN) {
    const s = Number(PN.rotateSeconds);
    return isFinite(s) && s >= 1 ? s : 1;
  }

  /** The panel to draw now: the one showing before if it is still there, else the first. */
  function pick (keys, names) {
    let i = keys.indexOf(rot.key);
    if (i < 0) { i = 0; rot.waited = 0; }
    rot.keys = keys; rot.names = names; rot.i = i; rot.key = keys[i];
    return i;
  }

  function go (i, dir) {
    if (!rot.keys.length || i === rot.i) return;
    B.unpin();
    B.clearHoverNow();
    if (S.state.sel) B.clearSelection(); // a bar the viewer can no longer see must not keep filtering the dashboard
    rot.key = rot.keys[i];
    rot.waited = 0;
    const fx = S.cfg.panels.rotateEffect;
    rot.entering = fx === 'fade' ? 'is-fade' : fx === 'slide' ? (dir < 0 ? 'is-slide-back' : 'is-slide') : '';
    B.redrawPlot();
    rot.entering = '';
  }

  /** The timer waits while the viewer is reading or working with this panel. */
  function held () {
    return rot.paused || document.hidden || !!S.state.pinned || !!S.state.sel ||
      (rot.over && S.cfg.panels.rotatePause !== false) ||
      S.el.note.style.display === 'block' || S.el.card.classList.contains('is-empty');
  }

  function tick () {
    if (!S.cfg) return;
    if (held()) { rot.waited = 0; return; } // a full wait again afterwards
    rot.waited += TICK;
    if (rot.waited >= seconds(S.cfg.panels) * 1000) go(wrap(rot.i, 1, rot.keys.length), 1);
  }

  function off () {
    if (rot.timer) clearInterval(rot.timer);
    rot.timer = null;
    rot.waited = 0;
  }

  function navButton (cls, label, text, act, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('data-act', act);
    b.textContent = text;
    b.addEventListener('click', fn);
    return b;
  }

  /** After the panel is drawn: starts or stops the timer. */
  function show () {
    const auto = S.cfg.panels.rotateAuto !== false;
    if (!auto) off();
    else if (!rot.timer) rot.timer = setInterval(tick, TICK);
  }

  /** Arrows, dots and pause; null when they are switched off (never off without the timer: there would be no way on). */
  function nav () {
    const PN = S.cfg.panels;
    const auto = PN.rotateAuto !== false;
    if (auto && PN.rotateControls === false) return null;
    const n = rot.keys.length;
    const bar = document.createElement('div');
    bar.className = 'pane-nav';
    bar.setAttribute('data-snapshot', 'skip'); // not in Save as picture
    bar.style.color = PN.titleColor;
    // clicks here are not clicks on the chart
    ['click', 'dblclick'].forEach(function (t) { bar.addEventListener(t, function (e) { e.stopPropagation(); }); });
    bar.appendChild(navButton('pn-btn', 'Previous panel', '\u2039', 'prev', function () { go(wrap(rot.i, -1, n), -1); }));
    if (n <= MAX_DOTS) {
      rot.names.forEach(function (name, i) {
        const d = navButton('pn-dot', name || 'Panel ' + (i + 1), '', 'dot' + i, function () { go(i, i < rot.i ? -1 : 1); });
        if (i === rot.i) { d.classList.add('is-on'); d.setAttribute('aria-current', 'true'); }
        bar.appendChild(d);
      });
    } else {
      const c = document.createElement('span');
      c.className = 'pn-count';
      c.textContent = (rot.i + 1) + ' / ' + n;
      bar.appendChild(c);
    }
    bar.appendChild(navButton('pn-btn', 'Next panel', '\u203a', 'next', function () { go(wrap(rot.i, 1, n), 1); }));
    if (auto) {
      const p = navButton('pn-btn pn-play', '', '', 'pause', function () { rot.paused = !rot.paused; rot.waited = 0; face(); });
      const face = function () {
        const t = rot.paused ? 'Start rotating' : 'Stop rotating';
        p.title = t;
        p.setAttribute('aria-label', t);
        p.classList.toggle('is-paused', rot.paused);
      };
      face();
      bar.appendChild(p);
    }
    return bar;
  }

  // Called from the other chart files as B.<name>(…).
  B.rotate = { wrap: wrap, pick: pick, go: go, tick: tick, show: show, off: off, nav: nav };
})();
