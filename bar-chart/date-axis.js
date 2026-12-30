/**
 * Bar Chart: date labels under vertical bars that stay readable when there are many (Format → Dimension Axis →
 * Date labels). Plans what to write where; chart-draw.js draws it. No DOM here, tested in tests/bar-chart-date-axis.test.js.
 *
 * Styles (axisC.dateStyle):
 *   months  months at their first bar, the year below (the default)
 *   blocks  a block per month with a bracket per year
 *   days    the day on top, the month below only when it changes
 *   ends    the first, the last and the highest bar only
 *   every   a name under every bar, as before this existed
 * "Month" is the usual case: the labels take the smallest step that fits, days → months → quarters → years.
 */
'use strict';

(function (root) {
  const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAY = 86400000;
  const STEPS = { day: [1, 2, 7, 14, 28], week: [1, 2, 4, 8, 13, 26], month: [1, 2, 3, 6, 12], quarter: [1, 2, 4], year: [1, 2, 5, 10] };

  /** The style to draw. An own date format or tilted names (set before this existed) keep a name under every bar. */
  function styleOf (axisC) {
    const s = axisC.dateStyle || 'every';
    return (axisC.dateFormat && axisC.dateFormat !== 'auto') || axisC.orientation !== 'wrap' || axisC.placement !== 'axis' ? 'every' : s;
  }

  function parts (r) {
    const d = new Date(r.a);
    return { d: d.getDate(), m: d.getMonth(), q: Math.floor(d.getMonth() / 3), y: d.getFullYear() };
  }

  /** What one bar stands for: day | week (any few days) | month | quarter | year. */
  function unitOf (ranges) {
    const days = Math.min.apply(null, ranges.map(function (r) { return Math.round((r.b - r.a) / DAY); }));
    return days <= 1 ? 'day' : days < 28 ? 'week' : days >= 89 && days <= 92 ? 'quarter' : days >= 360 ? 'year' : 'month';
  }

  /**
   * o: { ranges: [{ a, b, yearless }] per bar, style, x: [left edge of each bar's slot], slot, total (axis length), size,
   *      width (text, strong) → px, values: [total per bar], noParent: the year is already shown below (groups) }
   * → null (draw every name), or { height, marks }. Offsets `o` run away from the axis:
   *   { t: 'text', x, o, h, text, anchor, strong, i (its bar, when it names just one) } · { t: 'tick', x, o, h }
   *   { t: 'block', x, w, o, h } · { t: 'line', x, w, o }
   */
  function plan (o) {
    const N = o.ranges.length;
    if (o.style === 'every' || N < 2 || !o.ranges.every(Boolean)) return null;
    const dir = o.ranges[1].a > o.ranges[0].a ? 1 : -1;
    for (let i = 1; i < N; i++) if ((o.ranges[i].a - o.ranges[i - 1].a) * dir <= 0) return null; // not in date order: every bar needs its name
    const P = o.ranges.map(parts);
    const unit = unitOf(o.ranges);
    const yearless = o.ranges.some(function (r) { return r.yearless; });
    const lh = Math.round(o.size * 1.25);
    const right = function (i) { return o.x[i] + o.slot; };
    const mid = function (i) { return o.x[i] + o.slot / 2; };
    const marks = [];
    const text = function (x, off, s, anchor, strong, i) { marks.push({ t: 'text', x: x, o: off, h: lh, text: s, anchor: anchor, strong: !!strong, i: i }); };
    /** Centre of a label kept inside the axis. */
    const inside = function (x, w) { return Math.max(w / 2, Math.min(o.total - w / 2, x)); };

    // ---- first, last and highest ----
    if (o.style === 'ends') {
      const full = function (i) {
        const p = P[i];
        const y = yearless ? '' : ' ' + p.y;
        return unit === 'year' ? String(p.y) : unit === 'quarter' ? 'Q' + (p.q + 1) + y : unit === 'month' ? SHORT[p.m] + y : p.d + ' ' + SHORT[p.m] + y;
      };
      const a = full(0); const z = full(N - 1);
      const wa = o.width(a, false); const wz = o.width(z, false);
      if (wa <= o.total) text(0, 6, a, 'start', false, 0);
      const both = wa + wz + 8 <= o.total;
      if (both) text(o.total, 6, z, 'end', false, N - 1);
      let top = 0;
      let rows = 1;
      (o.values || []).forEach(function (v, i) { if (v > o.values[top]) top = i; });
      if (both && top > 0 && top < N - 1) {
        const s = 'Highest: ' + full(top);
        const w = o.width(s, true);
        const c = mid(top);
        const clear = c - w / 2 >= wa + 8 && c + w / 2 <= o.total - wz - 8;
        marks.push({ t: 'tick', x: c, o: 0, h: 5 });
        if (clear) text(c, 6, s, 'middle', true, top);
        else if (w <= o.total) { text(inside(c, w), 6 + lh, s, 'middle', true, top); rows = 2; } // close to an end: on a row of its own
      }
      return { height: 6 + lh * rows + 2, marks: marks };
    }

    /** Neighbouring bars in the same day / month / quarter / year: [{ i0, i1, x0, x1 }]. */
    const segs = function (u) {
      const key = function (p, i) { return u === 'bar' ? i : u === 'month' ? p.y * 12 + p.m : u === 'quarter' ? p.y * 4 + p.q : p.y; };
      const out = [];
      P.forEach(function (p, i) {
        const last = out[out.length - 1];
        const k = key(p, i);
        if (last && last.k === k) { last.i1 = i; last.x1 = right(i); } else out.push({ k: k, i0: i, i1: i, x0: o.x[i], x1: right(i) });
      });
      return out;
    };
    const name = function (u, p, long) { return u === 'bar' ? String(p.d) : u === 'month' ? (long ? LONG : SHORT)[p.m] : u === 'quarter' ? 'Q' + (p.q + 1) : String(p.y); };
    const small = unit === 'day' || unit === 'week';
    const hasParent = function (u) { return !o.noParent && u !== 'year' && !(yearless && u !== 'bar'); };
    /** What stands under a label: the month (and year) of a day, the year of a month or quarter. Longest text first. */
    const above = function (u) { return u === 'bar' ? 'month' : 'year'; };
    const aboveText = function (u, p) { return u !== 'bar' ? [String(p.y)] : yearless ? [SHORT[p.m]] : [SHORT[p.m] + ' ' + p.y, SHORT[p.m]]; };

    // ---- the day on top, the month when it changes ----
    if (o.style === 'days') {
      const u = small ? 'bar' : unit;
      const w = Math.max.apply(null, P.map(function (p) { return o.width(name(u, p), true); })) + 10;
      const k = STEPS[unit].find(function (s) { return s * o.slot >= w; }) || Math.ceil(w / o.slot);
      let topEnd = -Infinity;
      let end = -Infinity;
      let shown = null; // what the row below said last
      let shownYear = null;
      for (let i = 0; i < N; i += k) {
        const s = name(u, P[i]);
        const sw = o.width(s, true);
        const sc = inside(mid(i), sw);
        if (sc - sw / 2 < topEnd + 3) continue; // pushed inwards at an end of a very narrow axis
        topEnd = sc + sw / 2;
        marks.push({ t: 'tick', x: mid(i), o: 0, h: 4 });
        text(sc, 6, s, 'middle', true, i);
        if (!hasParent(u)) continue;
        const key = u === 'bar' ? P[i].y * 12 + P[i].m : P[i].y;
        if (key === shown) continue;
        const below = u !== 'bar' ? String(P[i].y) : SHORT[P[i].m] + (!yearless && P[i].y !== shownYear ? ' ’' + String(P[i].y).slice(2) : '');
        const bw = o.width(below, false);
        const c = inside(mid(i), bw);
        if (c - bw / 2 < end + 5) continue; // no room yet: said at the next label
        text(c, 6 + lh, below, 'middle', false);
        end = c + bw / 2; shown = key; shownYear = P[i].y;
      }
      return { height: 6 + lh * (hasParent(u) ? 2 : 1) + 2, marks: marks };
    }

    // ---- months / blocks: the smallest step whose labels all fit ----
    const ladder = small ? ['bar', 'month', 'quarter', 'year'] : unit === 'month' ? ['month', 'quarter', 'year'] : unit === 'quarter' ? ['quarter', 'year'] : ['year'];
    const fits = function (list, u, long, pad) {
      return list.every(function (s, i) {
        if (list.length > 2 && (i === 0 || i === list.length - 1)) return true; // a part of a month at either end may stay without a name
        return o.width(name(u, P[s.i0], long), false) + pad <= s.x1 - s.x0;
      });
    };
    const u = ladder.find(function (c) { return fits(segs(c), c, false, 6); }) || 'year';
    const list = segs(u);
    const single = list.every(function (s) { return s.i0 === s.i1; });
    const long = single && u === 'month' && fits(list, u, true, 8) && [list[0], list[list.length - 1]].every(function (s) { return o.width(name(u, P[s.i0], true), false) + 8 <= s.x1 - s.x0; });
    const groups = hasParent(u) ? segs(above(u)) : [];

    if (o.style === 'blocks') {
      const bh = lh + 4;
      list.forEach(function (s) {
        const gap = Math.min(2, (s.x1 - s.x0) * 0.1);
        marks.push({ t: 'block', x: s.x0 + gap, w: s.x1 - s.x0 - gap * 2, o: 5, h: bh });
        const n = name(u, P[s.i0], long);
        if (o.width(n, false) + 2 <= s.x1 - s.x0) text((s.x0 + s.x1) / 2, 7, n, 'middle', false, single ? s.i0 : undefined);
      });
      groups.forEach(function (g) {
        marks.push({ t: 'line', x: g.x0 + 2, w: Math.max(1, g.x1 - g.x0 - 4), o: bh + 10 });
        const n = aboveText(u, P[g.i0]).find(function (s) { return o.width(s, true) + 2 <= g.x1 - g.x0; });
        if (n) text((g.x0 + g.x1) / 2, bh + 13, n, 'middle', true);
      });
      return { height: groups.length ? bh + 13 + lh + 2 : bh + 7, marks: marks };
    }

    let free = -Infinity;
    list.forEach(function (s, i) {
      const n = name(u, P[s.i0], long);
      const w = o.width(n, false);
      if (single) {
        const c = inside((s.x0 + s.x1) / 2, w);
        if (c - w / 2 < free + 4) return; // many years: every other one…
        text(c, 6, n, 'middle', false, s.i0);
        free = c + w / 2;
        return;
      }
      marks.push({ t: 'tick', x: s.x0, o: 0, h: 5 });
      const until = i + 1 < list.length ? s.x1 : o.total;
      if (s.x0 < free + 4 || s.x0 + 1 + w > until) return;
      text(s.x0 + 1, 6, n, 'start', false);
      free = s.x0 + 1 + w;
    });
    let last = -Infinity;
    groups.forEach(function (g, i) {
      const until = i + 1 < groups.length ? g.x1 - 4 : o.total;
      aboveText(u, P[g.i0]).some(function (s) {
        const w = o.width(s, true);
        const x = single && w <= o.slot ? mid(g.i0) - w / 2 : g.x0 + 1;
        if (x < last + 4 || x + w > until) return false;
        text(x, 6 + lh, s, 'start', true);
        last = x + w;
        return true;
      });
    });
    return { height: 6 + lh * (groups.length ? 2 : 1) + 2, marks: marks };
  }

  root.BcDateAxis = { styleOf: styleOf, unitOf: unitOf, plan: plan };
})(typeof window !== 'undefined' ? window : globalThis);
