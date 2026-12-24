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
 * A middle total (cfg.middle) is a node without a measure: it collects what comes from the left and
 * passes it on to the right, e.g. five incomes → Total → four kinds of spending. Its level, sources,
 * name and colour are saved in cfg.measures under its id, like a measure's.
 * A node never gives away or receives more than its own value; what is left over simply has no link.
 */
(function () {
  const MAX_LEVELS = 8;
  const SEP = '\u0001';

  function measureCfg (cfg, key) {
    const all = cfg.measures;
    return (all && Object.prototype.hasOwnProperty.call(all, key) && all[key]) || {};
  }

  function middleIds (cfg) { return (cfg.middle || []).map(function (m) { return m.id; }); }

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
  function placement (cfg, measureKeys) {
    const level = {};
    const mids = middleIds(cfg);
    const keys = measureKeys.concat(mids);
    const saved = keys.map(function (k) { return savedLevel(cfg, k); });
    const auto = measureKeys.every(function (k, i) { return saved[i] == null; });
    const order = (cfg.order || []).filter(function (k, i, a) { return keys.indexOf(k) >= 0 && a.indexOf(k) === i; });
    keys.forEach(function (k) { if (order.indexOf(k) < 0) order.push(k); });
    keys.forEach(function (k, i) { level[k] = !auto ? saved[i] : i >= measureKeys.length ? 0 : i === 0 ? 1 : 2; });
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

  function usedLevels (perLevel) {
    return Object.keys(perLevel).map(Number).filter(function (lv) { return perLevel[lv].length; }).sort(function (a, b) { return a - b; });
  }

  /** The nodes that may feed n: the chosen ones on earlier levels, or the whole level before. */
  function sourcesOf (n, before, all, cfg) {
    const c = measureCfg(cfg, n.key);
    if (c.source === 'none') return [];
    if (c.source === 'pick') return all.filter(function (s) { return s.level < n.level && (c.from || []).indexOf(s.key) >= 0; });
    return cfg.flow.auto === 'none' ? [] : before;
  }

  /**
   * Gives every middle total its size: what surely comes in (sources that feed no other total, less
   * what they give straight to a measure) or what surely flows on (the same, to the right). Default:
   * the larger one, so neither side is cut; cfg.middle[].value = 'in' | 'out' picks a side. Totals
   * through which nothing flows are taken out, which can close up their level.
   */
  function sizeMiddle (perLevel, cfg, g) {
    const lvs = usedLevels(perLevel);
    const all = [].concat.apply([], lvs.map(function (lv) { return perLevel[lv]; }));
    const mids = all.filter(function (n) { return n.middle; });
    if (!mids.length) return;
    const src = new Map(); const tgt = new Map();
    all.forEach(function (n) { tgt.set(n, []); });
    lvs.forEach(function (lv, L) {
      perLevel[lv].forEach(function (n) {
        const from = sourcesOf(n, L ? perLevel[lvs[L - 1]] : [], all, cfg);
        src.set(n, from);
        from.forEach(function (s) { tgt.get(s).push(n); });
      });
    });
    const memo = [new Map(), new Map()];
    // side 0: what comes in (near = sources, back = their targets); side 1: what flows on (mirrored)
    const flow = function (n, side) {
      if (!n.middle) return n.value;
      if (memo[side].has(n)) return memo[side].get(n);
      const near = side ? tgt : src; const back = side ? src : tgt;
      let sure = 0;
      let split = 0;
      near.get(n).forEach(function (s) {
        const others = back.get(s);
        const taken = others.reduce(function (sum, o) { return sum + (!o.middle && near.get(o).length === 1 ? o.value : 0); }, 0);
        const totals = others.filter(function (o) { return o.middle; }).length;
        const have = Math.max(0, flow(s, side) - taken);
        if (totals === 1) sure += have;
        split += have / totals;
      });
      memo[side].set(n, sure);
      n.split = Math.max(n.split || 0, split);
      return sure;
    };
    mids.forEach(function (n) {
      const a = flow(n, 0); const b = flow(n, 1);
      const want = n.middle.value === 'in' ? a : n.middle.value === 'out' ? b : 0;
      n.value = n.real = n.need = n.left = want || Math.max(a, b) || n.split || 0;
    });
    mids.forEach(function (n) {
      if (n.value > 0) return;
      g.emptyMiddle.push(n.label);
      delete g.byId[n.key];
      perLevel[n.level] = perLevel[n.level].filter(function (x) { return x !== n; });
    });
  }

  // ---------------------------------------------------------------------------
  // Editing middle totals (Format dialog). Both change cfg; the levels must already be saved in it.
  // ---------------------------------------------------------------------------
  /** Moves everything above level n one up (a new level n + 1) or down (level n goes): levels of all measures (also those not in the view), names, colours. */
  function shiftLevels (cfg, n, by) {
    Object.keys(cfg.measures).forEach(function (k) {
      const e = cfg.measures[k];
      if (e && typeof e.level === 'number' && e.level > n) e.level += by;
    });
    const moved = function (map) {
      const out = {};
      Object.keys(map || {}).forEach(function (k) { out[Number(k) > n ? Number(k) + by : k] = map[k]; });
      return out;
    };
    cfg.names = moved(cfg.names);
    cfg.labels.levels = moved(cfg.labels.levels);
    if (by > 0) cfg.levels.splice(n, 0, cfg.levels.pop());
    else cfg.levels.push(cfg.levels.splice(n - 1, 1)[0]); // level n is the one that goes
  }

  function topLevel (cfg) {
    return Object.keys(cfg.measures).reduce(function (m, k) { return Math.max(m, savedLevel(cfg, k) || 0); }, 0);
  }

  function newMiddle (cfg, level) {
    const ids = middleIds(cfg);
    let i = 1;
    while (ids.indexOf('middle:' + i) >= 0) i++;
    const id = 'middle:' + i;
    cfg.middle.push({ id: id, name: ids.length ? 'Total ' + (ids.length + 1) : 'Total', value: 'larger' });
    cfg.measures[id] = { level: level };
    cfg.order = (cfg.order || []).filter(function (k) { return k !== id; }).concat(id);
    return id;
  }

  /**
   * A new level with one total between level n and the next. Measures that came from level n by choice
   * now come from the total: everything between the two levels goes through it. null = no level left.
   */
  function insertMiddle (cfg, n) {
    if (topLevel(cfg) >= MAX_LEVELS) return null;
    const onN = Object.keys(cfg.measures).filter(function (k) { return savedLevel(cfg, k) === n; });
    shiftLevels(cfg, n, 1);
    const id = newMiddle(cfg, n + 1);
    Object.keys(cfg.measures).forEach(function (k) {
      const e = cfg.measures[k];
      if (!e || e.source !== 'pick' || !(e.level > n + 1) || !(e.from || []).some(function (s) { return onN.indexOf(s) >= 0; })) return;
      e.from = e.from.filter(function (s) { return onN.indexOf(s) < 0; }).concat(id);
    });
    return id;
  }

  /** Takes a total out; its level closes up when nothing else stands on it. */
  function removeMiddle (cfg, id) {
    const lv = savedLevel(cfg, id);
    cfg.middle = cfg.middle.filter(function (m) { return m.id !== id; });
    delete cfg.measures[id];
    cfg.order = (cfg.order || []).filter(function (k) { return k !== id; });
    Object.keys(cfg.measures).forEach(function (k) {
      const e = cfg.measures[k];
      if (!e || !Array.isArray(e.from) || e.from.indexOf(id) < 0) return;
      e.from = e.from.filter(function (s) { return s !== id; });
      if (!e.from.length && e.source === 'pick') e.source = 'auto';
    });
    if (lv && !Object.keys(cfg.measures).some(function (k) { return savedLevel(cfg, k) === lv; })) {
      delete cfg.names[lv];
      if (cfg.labels.levels) delete cfg.labels.levels[lv];
      shiftLevels(cfg, lv, -1);
    }
  }

  function byName (a, b) { return String(a.label).localeCompare(String(b.label), undefined, { numeric: true, sensitivity: 'base' }); }

  /**
   * measures: [{ key, label, value }] in tile order →
   * { nodes, edges, cols: [[node]], levels: [level number per column], byId, edgeByKey, colTotal,
   *   auto, unplaced: [label], notDrawn: [label], emptyMiddle: [label] }
   * Levels without a measure are left out, so columns are always next to each other.
   */
  function build (measures, cfg) {
    const byKey = {};
    measures.forEach(function (m) { byKey[m.key] = m; });
    (cfg.middle || []).forEach(function (m) { byKey[m.id] = { key: m.id, label: m.name || 'Total', value: NaN, rawName: null, ri: null, middle: m }; });
    const p = placement(cfg, measures.map(function (m) { return m.key; }));
    const g = { nodes: [], edges: [], cols: [], levels: [], byId: {}, edgeByKey: {}, colTotal: [], auto: p.auto, unplaced: [], notDrawn: [], emptyMiddle: [] };
    const bySize = cfg.data.negatives === 'size';
    const perLevel = {};
    p.order.forEach(function (key, ord) {
      const m = byKey[key];
      const lv = p.level[key];
      const label = measureCfg(cfg, key).label || m.label;
      if (lv == null) { g.unplaced.push(label); return; }
      if (lv === 0) return;
      const v = m.middle ? 0 : bySize ? Math.abs(m.value) : m.value;
      if (!m.middle && (!(v > 0) || !isFinite(v))) { g.notDrawn.push(label); return; }
      const n = { id: key, key: key, label: label, level: lv, list: ord, value: v, real: m.value, need: v, left: v, in: 0, out: 0, ins: [], outs: [], m: m, middle: m.middle || null };
      g.byId[key] = n;
      (perLevel[lv] = perLevel[lv] || []).push(n);
    });
    sizeMiddle(perLevel, cfg, g);
    usedLevels(perLevel).forEach(function (lv, L) {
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

  /** How the labels of column L look: the level's own settings over the general ones. */
  function labelOf (g, cfg, L) {
    const Lb = cfg.labels;
    const own = (Lb.levels && Lb.levels[g.levels[L]]) || {};
    const last = L === g.cols.length - 1 && L > 0;
    const side = own.side || Lb.side;
    const yes = function (v, dflt) { return v === 'yes' ? true : v === 'no' ? false : !!dflt; };
    return {
      side: side === 'outside' ? (L === 0 ? 'left' : last ? 'right' : 'above') : side === 'left' || side === 'right' || side === 'above' ? side : last ? 'left' : 'right',
      lines: own.lines || Lb.lines || 'auto',
      value: yes(own.value, Lb.showValue),
      percent: yes(own.percent, Lb.showPercent),
      weight: Number(own.weight) || Lb.weight
    };
  }

  /**
   * Text on up to `max` lines. fits(text) says whether a line is narrow enough, cut(text) shortens one with
   * an ellipsis. Breaks at spaces and after - / _ ; only words of more than 14 letters
   * are broken inside, when at least six letters fit. → { lines, full } (full: nothing was cut).
   */
  function wrap (text, max, fits, cut) {
    const str = String(text).replace(/\s+/g, ' ').trim();
    const words = (str.match(/ ?[^ \-/_]*[-/_]*/g) || []).filter(Boolean);
    const lines = [];
    let rest = str;
    while (rest) {
      if (fits(rest)) { lines.push(rest); return { lines: lines, full: true }; }
      if (lines.length >= max - 1) break;
      let line = '';
      while (words.length && fits((line + words[0]).trim())) line += words.shift();
      if (!line.trim()) {
        const w = words[0].trim();
        let n = w.length;
        while (n > 0 && !fits(w.slice(0, n))) n--;
        if (n < 6 || w.length <= 14) break;
        line = w.slice(0, n);
        words[0] = w.slice(n);
      }
      lines.push(line.trim());
      rest = words.join('').trim();
    }
    if (rest) { const c = cut(rest); if (c) lines.push(c); }
    return { lines: lines, full: !rest };
  }

  /**
   * Label tops moved apart just enough not to touch, each as close as possible to where it wants to be.
   * items: [{ top, h }] from top to bottom → [top], or null when they don't fit between lo and hi or one
   * would move further than `limit` from its node.
   */
  function spread (items, lo, hi, limit) {
    const total = items.reduce(function (s, x) { return s + x.h; }, 0);
    if (total > hi - lo) return null;
    // without the heights before it, "no overlap" becomes "not above the one before": neighbours that clash share their mean
    let before = 0;
    const blocks = [];
    items.forEach(function (x) {
      blocks.push({ sum: x.top - before, n: 1 });
      before += x.h;
      while (blocks.length > 1) {
        const b = blocks[blocks.length - 1]; const a = blocks[blocks.length - 2];
        if (a.sum / a.n <= b.sum / b.n) break;
        a.sum += b.sum; a.n += b.n;
        blocks.pop();
      }
    });
    const out = [];
    let y = 0;
    blocks.forEach(function (b) {
      for (let i = 0; i < b.n; i++) {
        const x = items[out.length];
        out.push(Math.max(lo, Math.min(hi - total, b.sum / b.n)) + y);
        y += x.h;
      }
    });
    return out.every(function (t, i) { return Math.abs(t - items[i].top) <= limit; }) ? out : null;
  }

  /**
   * The end of a link that gives it its colour with Links → Color "outer": not a total. A total is a
   * middle total, or a measure standing alone on a level in the middle.
   */
  function outerEnd (g, e) {
    const total = function (n) { return !!n.middle || (g.cols[n.L].length === 1 && n.L > 0 && n.L < g.cols.length - 1); };
    return total(e.a) && !total(e.b) ? e.b : e.a;
  }

  /** Colour groups in use, for the legend. */
  function groupOf (cfg, key) {
    const id = measureCfg(cfg, key).group;
    return id ? (cfg.groups || []).find(function (x) { return x.id === id; }) || null : null;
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

  window.MsModel = { MAX_LEVELS: MAX_LEVELS, measureCfg: measureCfg, placement: placement, topLevel: topLevel, newMiddle: newMiddle, insertMiddle: insertMiddle, removeMiddle: removeMiddle, possibleSources: possibleSources, labelOf: labelOf, spread: spread, wrap: wrap, outerEnd: outerEnd, groupOf: groupOf, build: build, trace: trace };
})();
