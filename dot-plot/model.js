'use strict';

/**
 * Dot Plot — the numbers behind the chart, without any drawing (tests/dot-plot.test.js).
 *
 *   build(rows, cols)              summary data → { series: [{ key }], list: [row] }
 *   orderSeries(series, order)     the order chosen in the dialog first, the others after it
 *   change(list, a, b, method)     change of dot `a` against dot `b` over all rows
 *   sortRows(list, opts)           sorted copy; rows without the value last
 *   scale(values, opts)            round axis limits and ticks
 *
 * A row is { key, label, sel, row, i, pts: { dotName: { v, w, n, fv, row } } }.
 */
(function () {
  const toNumber = ExtCore.toNumber;
  const SEP = '\u0001';

  /**
   * cols: {
   *   cats:    [{ index, fieldName }]       the Rows tile
   *   values:  [{ index, name }]            the Values tile; one dot per measure…
   *   series:  { index } | null             …or one dot per member of the Dots tile (first measure only)
   *   weight:  { index } | null
   *   combine: 'sum' | 'average'
   * }
   * Rows arrive last-to-first, so "as in the data" order means reading them backwards.
   */
  function build (rows, cols) {
    const byKey = new Map();
    const names = new Map();
    const avg = cols.combine === 'average';
    const add = function (g, name, cell, w, ri) {
      if (!names.has(name)) names.set(name, { key: name });
      const v = toNumber(cell);
      if (!isFinite(v)) return;
      let p = g.pts[name];
      if (!p) p = g.pts[name] = { sum: 0, wsum: 0, w: 0, n: 0, v: 0, fv: null, row: ri };
      p.n++;
      p.sum += v;
      p.wsum += v * w;
      p.w = cols.weight ? p.w + w : 1; // without a Weight tile every row counts the same
      p.v = !avg ? p.sum : cols.weight && p.w > 0 ? p.wsum / p.w : p.sum / p.n;
      p.fv = p.n === 1 ? cell.formattedValue : null;
    };
    if (!cols.series) cols.values.forEach(function (c) { names.set(c.name, { key: c.name }); });

    for (let ri = rows.length - 1; ri >= 0; ri--) {
      const r = rows[ri];
      const texts = cols.cats.map(function (c) { return String(r[c.index].formattedValue); });
      const key = texts.join(SEP);
      let g = byKey.get(key);
      if (!g) {
        g = {
          key: key,
          label: texts.join(' · '),
          sel: cols.cats.map(function (c) { return { fieldName: c.fieldName, value: [r[c.index].value] }; }),
          row: ri, i: byKey.size, pts: Object.create(null)
        };
        byKey.set(key, g);
      }
      let w = 1;
      if (cols.weight) {
        w = toNumber(r[cols.weight.index]);
        if (!(w > 0) || !isFinite(w)) w = 0;
      }
      if (cols.series) {
        if (cols.values.length) add(g, String(r[cols.series.index].formattedValue), r[cols.values[0].index], w, ri);
      } else {
        cols.values.forEach(function (c) { add(g, c.name, r[c.index], w, ri); });
      }
    }
    return { series: Array.from(names.values()), list: Array.from(byKey.values()) };
  }

  function orderSeries (series, order) {
    const pos = function (s) { const i = (order || []).indexOf(s.key); return i < 0 ? Infinity : i; };
    return series.map(function (s, i) { return { s: s, i: i, p: pos(s) }; })
      .sort(function (a, b) { return a.p === b.p ? a.i - b.i : a.p < b.p ? -1 : 1; })
      .map(function (o) { return o.s; });
  }

  function pctChange (a, b) { return b === 0 ? null : (a - b) / Math.abs(b); }

  function value (row, key) { const p = row.pts[key]; return p ? p.v : null; }

  /**
   * Change of dot a against dot b, over the rows that have both (a promotion that hasn't finished has
   * no "after", so it can't distort the comparison). Rows count equally, or by the Weight tile.
   *   total: the (weighted) average of a against that of b
   *   mean:  the (weighted) average of the rows' own changes
   * → { pct, diff, n (rows used), of (rows with a baseline) }; pct / diff are null when unknown.
   */
  function change (list, a, b, method) {
    const both = list.filter(function (r) { return r.pts[a] && r.pts[b]; });
    const out = { pct: null, diff: null, n: both.length, of: list.filter(function (r) { return r.pts[b]; }).length };
    if (method === 'mean') {
      const avg = function (f) {
        let s = 0;
        let w = 0;
        both.forEach(function (r) {
          const x = f(r.pts[a].v, r.pts[b].v);
          if (x == null) return;
          const rw = r.pts[b].w;
          s += x * rw;
          w += rw;
        });
        return w > 0 ? s / w : null;
      };
      out.pct = avg(pctChange);
      out.diff = avg(function (x, y) { return x - y; });
      return out;
    }
    const mean = function (k) {
      let s = 0;
      let w = 0;
      both.forEach(function (r) { const p = r.pts[k]; s += p.v * p.w; w += p.w; });
      return w > 0 ? s / w : null;
    };
    const ma = mean(a);
    const mb = mean(b);
    if (ma == null || mb == null) return out;
    out.pct = pctChange(ma, mb);
    out.diff = ma - mb;
    return out;
  }

  /** opts: { by: none | name | value | change, key, base, dir: desc | asc } */
  function sortRows (list, opts) {
    const out = list.slice();
    if (!opts || opts.by === 'none') return out;
    const sign = opts.dir === 'asc' ? 1 : -1;
    if (opts.by === 'name') {
      return out.sort(function (p, q) { return sign * p.label.localeCompare(q.label, undefined, { numeric: true }) || p.i - q.i; });
    }
    const f = function (r) {
      const v = value(r, opts.key);
      if (opts.by === 'value') return v;
      const b = value(r, opts.base);
      return v == null || b == null ? null : pctChange(v, b);
    };
    return out.map(function (r) { return { r: r, v: f(r) }; }).sort(function (p, q) {
      if (p.v == null || q.v == null) return p.v == null ? (q.v == null ? p.r.i - q.r.i : 1) : -1;
      return sign * (p.v - q.v) || p.r.i - q.r.i;
    }).map(function (o) { return o.r; });
  }

  /** The smallest round step (1, 2, 2.5, 5 × a power of ten) that is at least x. */
  function niceStep (x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const m = [1, 2, 2.5, 5, 10].find(function (k) { return k * p >= x * (1 - 1e-9); });
    return m * p;
  }

  /** opts: { range: auto | zero | fixed, min, max, steps } → { lo, hi, step, ticks } */
  function scale (values, opts) {
    const steps = Math.max(1, Math.min(20, Math.round(opts.steps) || 5));
    const clean = function (v) { return Number(v.toPrecision(15)); };
    let lo;
    let hi;
    const fixed = opts.range === 'fixed' && Number(opts.max) > Number(opts.min);
    if (fixed) {
      lo = Number(opts.min);
      hi = Number(opts.max);
    } else {
      lo = values.length ? values.reduce(function (a, b) { return Math.min(a, b); }) : 0;
      hi = values.length ? values.reduce(function (a, b) { return Math.max(a, b); }) : 1;
      if (opts.range === 'zero') { lo = Math.min(0, lo); hi = Math.max(0, hi); }
      if (lo === hi) { const d = Math.abs(lo) * 0.1 || 1; lo -= d; hi += d; }
    }
    const step = niceStep((hi - lo) / steps);
    const e = 1e-9;
    const k0 = fixed ? Math.ceil(lo / step - e) : Math.floor(lo / step + e);
    const k1 = fixed ? Math.floor(hi / step + e) : Math.ceil(hi / step - e);
    const ticks = [];
    for (let k = k0; k <= k1; k++) ticks.push(clean(k * step) || 0);
    if (!fixed) { lo = ticks[0]; hi = ticks[ticks.length - 1]; }
    return { lo: lo, hi: hi, step: clean(step), ticks: ticks };
  }

  /** Decimals needed to write every multiple of `step` exactly (at most 6). */
  function stepDecimals (step) {
    for (let d = 0; d < 6; d++) {
      const x = step * Math.pow(10, d);
      if (Math.abs(x - Math.round(x)) < 1e-6 * Math.max(1, x)) return d;
    }
    return 6;
  }

  window.DpModel = { build: build, orderSeries: orderSeries, change: change, pctChange: pctChange, value: value, sortRows: sortRows, scale: scale, stepDecimals: stepDecimals };
})();
