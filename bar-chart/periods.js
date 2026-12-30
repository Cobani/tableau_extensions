/**
 * Bar Chart: active periods. Thin bars under the chart that show when each value of a field was active
 * (a promotion, a campaign, a price list), from its start date to its end date (Format → Active periods).
 *
 * The three fields sit on Tableau's Detail or Tooltip tile (or on Dimension) and are picked in the dialog,
 * so the manifest and its tiles stay as they are and nobody has to re-add the extension.
 *
 * Steps: collect (rows → distinct periods) → barRange (the dates each bar stands for) → cover (which bars a
 * period spans) → pack (overlapping periods go on separate rows) → draw. Everything except draw is plain
 * logic, tested in tests/bar-chart-periods.test.js.
 *
 * Settings: `periods` in config.js. Dates are whole days in local time; the end date is included.
 */
'use strict';

(function (root) {
  const COLORS = ['#EB5A46', '#3A7EC6', '#C79A1E', '#2E9E7A', '#8E62C0', '#9DB8DC', '#E08A3C', '#4FC4D9'];
  const DAY = 86400000;
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const MONTH = MONTHS.map(function (m) { return m + '|' + m.slice(0, 3); }).join('|') + '|sept'; // whole names, so "Marketing" is not March
  const EPS = 1e-6;

  /** Midnight of the day a time falls in, moved by some days / months (calendar steps, safe with clock changes). */
  function dayStart (t, addDays, addMonths) {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth() + (addMonths || 0), d.getDate() + (addDays || 0)).getTime();
  }

  function yearOf (t) { return new Date(t).getFullYear(); }

  /** Colour of a value: its own, else the next automatic one; null when switched off. */
  function colorOf (cfg, value, list) {
    const own = Object.prototype.hasOwnProperty.call(cfg.colors || {}, value) ? cfg.colors[value] : null;
    if (own === 'none') return null;
    return root.ExtCore.normalizeHex(own) || COLORS[Math.max(0, list.indexOf(value)) % COLORS.length];
  }

  /**
   * Distinct periods. items: [{ name, start, end (ms or null), bar (index) }], one per data row.
   * The same name with other dates is another period (a promotion that ran twice).
   * → [{ name, start, end, bars: Set of the bars its rows are in }]
   */
  function collect (items) {
    const map = new Map();
    items.forEach(function (it) {
      if (it.name == null) return;
      const s = it.start == null ? null : dayStart(it.start);
      const e = it.end == null ? null : dayStart(it.end);
      const key = it.name + '\u0001' + s + '\u0001' + e;
      let p = map.get(key);
      if (!p) map.set(key, p = { name: it.name, start: s, end: e, bars: new Set() });
      p.bars.add(it.bar);
    });
    return Array.from(map.values());
  }

  /** What an axis name says about its date: { y, q, m, d } (parts it has), or null when it is not a date part. */
  function datePart (text) {
    const s = String(text == null ? '' : text).trim();
    let m;
    if ((m = /^(\d{4})$/.exec(s))) return { y: +m[1] };
    if ((m = /^Q([1-4])(?:[\s\-/]*(\d{4}))?$/i.exec(s))) return m[2] ? { q: +m[1], y: +m[2] } : { q: +m[1] };
    if ((m = /^(\d{4})[\s\-/]*Q([1-4])$/i.exec(s))) return { y: +m[1], q: +m[2] };
    if ((m = new RegExp('^(' + MONTH + ')\\.?(?:[\\s,\\-]+(\\d{4}))?$', 'i').exec(s))) {
      const o = { m: MONTHS.findIndex(function (x) { return x.slice(0, 3) === m[1].slice(0, 3).toLowerCase(); }) };
      if (m[2]) o.y = +m[2];
      return o;
    }
    if (/^\d{1,2}$/.test(s) && +s >= 1 && +s <= 31) return { d: +s };
    return null;
  }

  /** True for text that is a complete date by itself. */
  function isFullDate (text) {
    return new RegExp('^\\d{4}-\\d{2}-\\d{2}|^\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|^\\d{1,2}[\\s\\-](' + MONTH + ')\\b[\\s\\-,]+\\d{4}|^(' + MONTH + ')\\.?\\s+\\d{1,2},\\s*\\d{4}', 'i').test(String(text || '').trim());
  }

  /**
   * The dates one bar stands for. levels: its axis names, outermost first: [{ text, date (ms or null), isDate }].
   * → { a, b (null = up to the next bar, see closeRanges), yearless } or null when the names hold no date.
   * Handles a real date, "March 2026", and date parts on separate levels (2026 › Q1 › March › 5).
   */
  function barRange (levels) {
    const at = {};
    let full = null;
    for (let i = 0; i < levels.length; i++) {
      const l = levels[i];
      const part = datePart(l.text);
      if (l.date != null && (l.isDate || isFullDate(l.text))) {
        full = { a: dayStart(l.date), months: !part ? 0 : part.m != null ? 1 : part.q != null ? 3 : part.y != null ? 12 : 0 };
      } else if (part) Object.assign(at, part);
      else if (/^(week|wk)\b/i.test(String(l.text))) return null; // a week number has no calendar dates of its own
    }
    if (full) return { a: full.a, b: full.months ? dayStart(full.a, 0, full.months) : null };
    if (at.d != null && at.m == null) return null; // a bare number, not a day
    if (at.y == null && at.m == null && at.q == null) return null;
    const y = at.y == null ? 2000 : at.y;
    const month = at.m != null ? at.m : at.q != null ? (at.q - 1) * 3 : 0;
    const a = new Date(y, month, at.d || 1).getTime();
    const b = at.d != null ? dayStart(a, 1) : dayStart(a, 0, at.m != null ? 1 : at.q != null ? 3 : 12);
    return at.y == null ? { a: a, b: b, yearless: true } : { a: a, b: b };
  }

  /** Ends for the bars whose name gives only a first day: the smallest step between bars (day, week, month…). */
  function closeRanges (ranges) {
    const dates = Array.from(new Set(ranges.filter(function (r) { return r && r.b == null; }).map(function (r) { return r.a; }))).sort(function (x, y) { return x - y; });
    if (!dates.length) return ranges;
    let gap = Infinity;
    for (let i = 1; i < dates.length; i++) gap = Math.min(gap, Math.round((dates[i] - dates[i - 1]) / DAY));
    const days = isFinite(gap) ? Math.max(1, gap) : 1;
    const firsts = dates.every(function (t) { return new Date(t).getDate() === 1; });
    const months = !firsts ? 0 : days >= 28 && days <= 31 ? 1 : days >= 89 && days <= 92 ? 3 : days >= 181 && days <= 184 ? 6 : days >= 365 && days <= 366 ? 12 : 0;
    return ranges.map(function (r) {
      return r && r.b == null ? { a: r.a, b: months ? dayStart(r.a, 0, months) : dayStart(r.a, days) } : r;
    });
  }

  /** The part [from, to] (0–1) of a bar's dates that s … e (exclusive) covers, or null. */
  function overlap (r, s, e) {
    if (!r.yearless) {
      if (s >= r.b || e <= r.a) return null;
      return [Math.max(0, (s - r.a) / (r.b - r.a)), Math.min(1, (e - r.a) / (r.b - r.a))];
    }
    // "March" without a year: any March the period touches
    if (!isFinite(s) || !isFinite(e) || e - s >= 366 * DAY) return [0, 1];
    let hit = null;
    for (let y = yearOf(s); y <= yearOf(e); y++) {
      const o = overlap({ a: dayStart(r.a, 0, (y - 2000) * 12), b: dayStart(r.b, 0, (y - 2000) * 12) }, s, e);
      if (o) hit = hit ? [Math.min(hit[0], o[0]), Math.max(hit[1], o[1])] : o;
    }
    return hit;
  }

  /**
   * The stretches of bars every period spans, as positions along the axis (bar i covers i … i + 1).
   * o: { dates: use start / end, snap: 'bars' (whole bars) | 'exact' (cut at the day) }.
   * Without dates (no date field picked, or no dates on the axis) a period spans the bars it has rows in.
   * → the periods that touch a bar, each with spans: [[from, to]] and on: Set of bar indices.
   */
  function cover (periods, ranges, o) {
    const byDate = o.dates && ranges.some(Boolean);
    const out = [];
    periods.forEach(function (p) {
      if (byDate && p.start == null && p.end == null) return;
      const s = p.start == null ? -Infinity : p.start;
      const e = p.end == null ? Infinity : dayStart(p.end, 1); // the end date is included
      const on = new Set();
      const spans = [];
      ranges.forEach(function (r, i) {
        const part = !byDate ? (p.bars.has(i) ? [0, 1] : null) : r && e > s ? overlap(r, s, e) : null;
        if (!part) return;
        on.add(i);
        const from = i + (o.snap === 'exact' ? part[0] : 0);
        const to = i + (o.snap === 'exact' ? part[1] : 1);
        const last = spans[spans.length - 1];
        if (last && on.has(i - 1) && from - last[1] < EPS) last[1] = to;
        else spans.push([from, to]);
      });
      if (spans.length) out.push(Object.assign({}, p, { spans: spans, on: on }));
    });
    return out;
  }

  /** Puts periods on rows so that none overlap: earliest first, the longer one first on a tie. Adds `row`. */
  function pack (list) {
    const len = function (p) { return p.spans[p.spans.length - 1][1] - p.spans[0][0]; };
    const rows = [];
    return list.slice().sort(function (a, b) { return a.spans[0][0] - b.spans[0][0] || len(b) - len(a) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); }).map(function (p) {
      let k = rows.findIndex(function (used) {
        return !used.some(function (u) { return p.spans.some(function (s) { return s[0] < u[1] - EPS && s[1] > u[0] + EPS; }); });
      });
      if (k < 0) { k = rows.length; rows.push([]); }
      rows[k].push.apply(rows[k], p.spans);
      return Object.assign(p, { row: k });
    });
  }

  /** Height of one row; names only fit under the bars of a vertical chart. */
  function rowSize (cfg, vert) {
    return Math.max(2, Number(cfg.height) || 6) + Math.max(0, Number(cfg.gap) || 0) + (vert && cfg.labels.show ? (Number(cfg.labels.size) || 10) + 4 : 0);
  }

  /** How many rows are drawn and the room they need; at most 35% of the zone, so the chart stays readable. */
  function layout (packed, cfg, vert, space) {
    const total = packed.reduce(function (a, p) { return Math.max(a, p.row + 1); }, 0);
    if (!total) return { rows: 0, size: 0, more: 0 };
    const one = rowSize(cfg, vert);
    const rows = Math.max(1, Math.min(total, Math.max(1, Math.round(Number(cfg.maxRows)) || 1), Math.floor(space * 0.35 / one)));
    const more = packed.filter(function (p) { return p.row >= rows; }).length;
    return { rows: rows, one: one, more: more, size: 6 + rows * one + (vert && more ? 13 : 0) };
  }

  function dateText (p) {
    const f = function (t) { return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
    if (p.start == null && p.end == null) return '';
    if (p.start == null) return 'until ' + f(p.end);
    if (p.end == null) return 'from ' + f(p.start);
    return p.start === p.end ? f(p.start) : f(p.start) + ' – ' + f(p.end);
  }

  /**
   * Draws the rows. o: { cfg, lay (layout), list (packed, with color), vert, at (px where the strip starts,
   * across the axis), px (position along the axis → px; second argument true for the end of a stretch),
   * end (px where the plot ends along the axis), back (group that scrolls), fixed (group that does not), id (period → data-pd),
   * node, ellipsize, font }
   */
  function draw (o) {
    const c = o.cfg;
    const h = Math.max(2, Number(c.height) || 6);
    const r = Math.min(h / 2, Math.max(0, Number(c.radius) || 0));
    const shown = o.list.filter(function (p) { return p.row < o.lay.rows; });
    const stretches = [];
    shown.forEach(function (p) { p.spans.forEach(function (s) { stretches.push({ p: p, a: o.px(s[0], false), b: o.px(s[1], true) }); }); });
    stretches.forEach(function (s) {
      const y = o.at + 6 + s.p.row * o.lay.one;
      const len = Math.max(3, s.b - s.a);
      const box = function (across, size, attrs) {
        return o.node('rect', Object.assign(o.vert ? { x: s.a, y: across, width: len, height: size } : { x: across, y: s.a, width: size, height: len }, attrs));
      };
      const id = o.id(s.p);
      o.back.appendChild(box(y, h, { rx: r, ry: r, fill: s.p.color, class: 'period', 'data-pd': id }));
      o.back.appendChild(box(y - 2, o.lay.one, { fill: '#000', 'fill-opacity': 0, 'pointer-events': 'all', class: 'period-hit', 'data-pd': id })); // easier to hover than a thin bar
      if (!o.vert || !c.labels.show) return;
      const size = Number(c.labels.size) || 10;
      const next = stretches.reduce(function (a, q) { return q.p.row === s.p.row && q.a > s.a ? Math.min(a, q.a - 6) : a; }, Math.max(o.end, s.b));
      const text = next - s.a > size ? o.ellipsize(s.p.name, next - s.a, size, c.labels.weight, o.font) : '';
      if (text.replace(/…/g, '').length < Math.min(2, s.p.name.length)) return;
      o.back.appendChild(o.node('text', { x: s.a, y: y + h + size, 'font-size': size, 'font-weight': c.labels.weight, fill: c.labels.color,
        'font-family': root.ExtCore.fontStack(o.font), 'pointer-events': 'none', class: 'period-name' }, text));
    });
    if (o.lay.more) {
      const across = o.at + 6 + o.lay.rows * o.lay.one;
      o.fixed.appendChild(o.node('text', Object.assign({ 'font-size': 10, fill: c.labels.color, 'font-family': root.ExtCore.fontStack(o.font), 'text-anchor': 'end', class: 'period-more' },
        o.vert ? { x: o.end, y: across + 9 } : { x: across, y: o.end + 11 }), '+' + o.lay.more + (o.vert ? ' more' : '')));
    }
  }

  const api = { COLORS: COLORS, colorOf: colorOf, collect: collect, datePart: datePart, isFullDate: isFullDate, barRange: barRange, closeRanges: closeRanges,
    cover: cover, pack: pack, layout: layout, dateText: dateText, draw: draw };
  root.BcPeriods = api;
})(typeof window !== 'undefined' ? window : globalThis);
