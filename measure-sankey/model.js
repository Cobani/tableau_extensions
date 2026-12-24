'use strict';

/**
 * Measure Sankey — the model: which level each measure stands on, and how much flows between them.
 * No DOM, no Tableau: used by the chart and by the Format dialog, tested in tests/measure-sankey.test.js.
 *
 * A measure is one total, so the data never says how much of measure A went into measure B. The
 * links are worked out from the totals:
 *   - "Comes from" chosen by hand (measures[key].source = 'pick', from: [keys]): only those feed it;
 *   - automatic (source = 'auto'): the level before feeds it, shared by size or filled top to bottom
 *     (cfg.flow.auto).
 * A node never gives away or receives more than its own value; what is left over simply has no link.
 */
(function () {
  const MAX_LEVELS = 8;
  const SEP = '\u0001';

  function measureCfg (cfg, key) {
    const all = cfg.measures;
    return (all && Object.prototype.hasOwnProperty.call(all, key) && all[key]) || {};
  }

  /** The saved level: 1-8, 0 = not shown (chosen), null = never chosen. */
  function savedLevel (cfg, key) {
    const v = measureCfg(cfg, key).level;
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return Math.max(0, Math.min(MAX_LEVELS, Math.round(v)));
  }

  /**
   * Levels and order of the given measures (keys in tile order).
   * auto: no level chosen yet → a starting layout: the first measure on level 1, the rest on level 2.
   * Once any level is chosen, a new measure stays out (level null) until it gets one.
   */
  function placement (cfg, keys) {
    const level = {};
    const saved = keys.map(function (k) { return savedLevel(cfg, k); });
    const auto = saved.every(function (v) { return v == null; });
    const order = (cfg.order || []).filter(function (k, i, a) { return keys.indexOf(k) >= 0 && a.indexOf(k) === i; });
    keys.forEach(function (k) { if (order.indexOf(k) < 0) order.push(k); });
    keys.forEach(function (k, i) { level[k] = auto ? (i === 0 ? 1 : 2) : saved[i]; });
    return { level: level, order: order, auto: auto };
  }

  /** Measures a measure can come from: those on an earlier level, left to right, in list order. */
  function possibleSources (cfg, keys, key) {
    const p = placement(cfg, keys);
    const lv = p.level[key];
    if (!lv) return [];
    return p.order.filter(function (k) { return p.level[k] > 0 && p.level[k] < lv; })
      .sort(function (a, b) { return p.level[a] - p.level[b] || p.order.indexOf(a) - p.order.indexOf(b); });
  }

  /**
   * Shares amounts between sources and targets. wants: [{ t: node, from: [nodes] }]. Each target
   * asks its sources in proportion to what they have left; a source asked for more than it has
   * gives everyone the same share of it. Repeated until nothing more can move.
   */
  function share (wants, add) {
    for (let round = 0; round < 60; round++) {
      const asks = [];
      const total = new Map();
      wants.forEach(function (w) {
        if (!(w.t.need > w.t.value * 1e-9)) return;
        const have = w.from.reduce(function (s, n) { return s + n.left; }, 0);
        if (!(have > 0)) return;
        w.from.forEach(function (n) {
          if (!(n.left > 0)) return;
          const amount = Math.min(w.t.need, have) * n.left / have;
          asks.push({ s: n, t: w.t, v: amount });
          total.set(n, (total.get(n) || 0) + amount);
        });
      });
      if (!asks.length) return;
      const room = new Map();
      total.forEach(function (v, n) { room.set(n, Math.min(1, n.left / v)); });
      asks.forEach(function (a) { add(a.s, a.t, a.v * room.get(a.s)); });
    }
  }

  /** Fills the targets one after the other from the sources, both in column order (fewest links). */
  function fill (sources, targets, add) {
    let i = 0;
    targets.forEach(function (t) {
      while (i < sources.length && t.need > t.value * 1e-9) {
        const s = sources[i];
        if (!(s.left > s.value * 1e-9)) { i++; continue; }
        add(s, t, Math.min(s.left, t.need));
      }
    });
  }

  function byName (a, b) { return String(a.label).localeCompare(String(b.label), undefined, { numeric: true, sensitivity: 'base' }); }

  /**
   * measures: [{ key, label, value }] in tile order →
   * { nodes, edges, cols: [[node]], levels: [level number per column], byId, edgeByKey, colTotal,
   *   auto, unplaced: [label], notDrawn: [label] }
   * Levels without a measure are left out, so columns are always next to each other.
   */
  function build (measures, cfg) {
    const byKey = {};
    measures.forEach(function (m) { byKey[m.key] = m; });
    const p = placement(cfg, measures.map(function (m) { return m.key; }));
    const g = { nodes: [], edges: [], cols: [], levels: [], byId: {}, edgeByKey: {}, colTotal: [], auto: p.auto, unplaced: [], notDrawn: [] };
    const bySize = cfg.data.negatives === 'size';
    const perLevel = {};
    p.order.forEach(function (key, ord) {
      const m = byKey[key];
      const lv = p.level[key];
      const label = measureCfg(cfg, key).label || m.label;
      if (lv == null) { g.unplaced.push(label); return; }
      if (lv === 0) return;
      const v = bySize ? Math.abs(m.value) : m.value;
      if (!(v > 0) || !isFinite(v)) { g.notDrawn.push(label); return; }
      const n = { id: key, key: key, label: label, level: lv, list: ord, value: v, real: m.value, need: v, left: v, in: 0, out: 0, ins: [], outs: [], m: m };
      g.byId[key] = n;
      (perLevel[lv] = perLevel[lv] || []).push(n);
    });
    Object.keys(perLevel).map(Number).sort(function (a, b) { return a - b; }).forEach(function (lv, L) {
      const col = perLevel[lv];
      if (cfg.data.sort === 'value') col.sort(function (a, b) { return b.value - a.value || a.list - b.list; });
      if (cfg.data.sort === 'name') col.sort(byName);
      col.forEach(function (n) { n.L = L; g.nodes.push(n); });
      g.levels.push(lv);
      g.cols.push(col);
      g.colTotal.push(col.reduce(function (s, n) { return s + n.value; }, 0));
    });

    const add = function (a, b, v) {
      const key = a.id + SEP + b.id;
      let e = g.edgeByKey[key];
      if (!e) {
        e = { key: key, a: a, b: b, value: 0 };
        g.edgeByKey[key] = e;
        g.edges.push(e);
        a.outs.push(e);
        b.ins.push(e);
      }
      e.value += v;
      a.out += v; a.left = Math.max(0, a.left - v);
      b.in += v; b.need = Math.max(0, b.need - v);
    };

    // chosen sources first (they are what the user knows), then the automatic links with what is left
    const picks = [];
    const autoOf = function (n) { const s = measureCfg(cfg, n.key).source; return s !== 'pick' && s !== 'none'; };
    g.nodes.forEach(function (n) {
      if (measureCfg(cfg, n.key).source !== 'pick') return;
      const from = (measureCfg(cfg, n.key).from || []).map(function (k) { return g.byId[k]; }).filter(function (s) { return s && s.L < n.L; });
      if (from.length) picks.push({ t: n, from: from });
    });
    share(picks, add);
    if (cfg.flow.auto !== 'none') {
      for (let L = 1; L < g.cols.length; L++) {
        const targets = g.cols[L].filter(autoOf);
        if (cfg.flow.auto === 'fill') fill(g.cols[L - 1], targets, add);
        else share(targets.map(function (t) { return { t: t, from: g.cols[L - 1] }; }), add);
      }
    }
    if (cfg.data.sort === 'flow') untangle(g);
    return g;
  }

  /** Order inside the columns with few crossings: each node moves towards the middle of its neighbours. */
  function untangle (g) {
    const renum = function (col) {
      const tot = col.reduce(function (s, n) { return s + n.value; }, 0) || 1;
      let acc = 0;
      col.forEach(function (n, i) { n.ord = i; n.frac = (acc + n.value / 2) / tot; acc += n.value; });
    };
    g.cols.forEach(renum);
    const sortCol = function (col, left) {
      const keyed = col.map(function (n) {
        let s = 0; let w = 0;
        (left ? n.ins : n.outs).forEach(function (e) { s += (left ? e.a : e.b).frac * e.value; w += e.value; });
        return { n: n, k: w ? s / w : n.frac };
      });
      keyed.sort(function (a, b) { return a.k - b.k || a.n.ord - b.n.ord; });
      keyed.forEach(function (x, i) { col[i] = x.n; });
      renum(col);
    };
    for (let it = 0; it < 6; it++) {
      for (let L = 1; L < g.cols.length; L++) sortCol(g.cols[L], true);
      for (let R = g.cols.length - 2; R >= 0; R--) sortCol(g.cols[R], false);
    }
    for (let L = 1; L < g.cols.length; L++) sortCol(g.cols[L], true);
  }

  /** Everything upstream and downstream of a node: { nodes: {id: 1}, edges: {key: 1} }. */
  function trace (g, id) {
    const out = { nodes: {}, edges: {} };
    const walk = function (n, side, end) {
      const seen = {};
      const todo = [n];
      while (todo.length) {
        const x = todo.pop();
        if (seen[x.id]) continue;
        seen[x.id] = out.nodes[x.id] = 1;
        x[side].forEach(function (e) { out.edges[e.key] = 1; todo.push(e[end]); });
      }
    };
    if (g.byId[id]) { walk(g.byId[id], 'ins', 'a'); walk(g.byId[id], 'outs', 'b'); }
    return out;
  }

  window.MsModel = { MAX_LEVELS: MAX_LEVELS, measureCfg: measureCfg, placement: placement, possibleSources: possibleSources, build: build, trace: trace };
})();
