'use strict';

/**
 * Status Cards — day, month to date and year to date of one card: actual, target, pace and forecast
 * (tests/status-cards-periods.test.js). Used by the "to date" big numbers and by the details window.
 *
 * Days are whole numbers (days since 1970-01-01, UTC); every period is [from, to], both included.
 *
 *   detail(card, opts)   everything the details window shows, null when the dates are no real dates
 *   toDate(card, opts)   { v, ref, prevLabel } of a month- or year-to-date big number
 *
 * opts: {
 *   compare: column index | null
 *   kind:    flow (values add up: payments, new customers) | level (balances, rates: the latest value counts)
 *   target:  what one target value stands for: date (that date only) | month | year (repeated on every row)
 *   today:   day number; a month that is still running counts up to today
 * }
 */
(function () {
  const DAY = 864e5;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const num = function (y, m, d) { return Math.round(Date.UTC(y, m, d) / DAY); };
  const parts = function (n) { const d = new Date(n * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };

  /** First and last day of the month / quarter / year / week / day that holds day n. */
  function period (grain, n) {
    const p = parts(n);
    if (grain === 'month') return [num(p.y, p.m, 1), num(p.y, p.m + 1, 0)];
    if (grain === 'quarter') { const q = p.m - p.m % 3; return [num(p.y, q, 1), num(p.y, q + 3, 0)]; }
    if (grain === 'year') return [num(p.y, 0, 1), num(p.y, 11, 31)];
    if (grain === 'week') return [n, n + 6];
    return [n, n];
  }

  /** Values per day, in date order, and how fine the dates are; null without real dates. */
  function series (card, compare) {
    const pts = card.points.filter(function (p) { return p.day != null; });
    if (!pts.length) return null;
    const map = new Map();
    pts.forEach(function (p) {
      const o = map.get(p.day) || { day: p.day, v: null, t: null };
      const add = function (k, c) { if (c) o[k] = (o[k] || 0) + c.v; };
      add('v', p.m[card.value]);
      if (compare != null) add('t', p.m[compare]);
      map.set(p.day, o);
    });
    const list = Array.from(map.values()).sort(function (a, b) { return a.day - b.day; });
    let gap = Infinity;
    for (let i = 1; i < list.length; i++) gap = Math.min(gap, list[i].day - list[i - 1].day);
    const firsts = list.every(function (o) { return parts(o.day).d === 1; });
    let grain = pts[0].grain || 'day';
    if (!pts[0].grain && list.length > 1) {
      if (firsts && gap >= 365) grain = 'year';
      else if (firsts && gap >= 90) grain = 'quarter';
      else if (firsts && gap >= 28) grain = 'month';
      else if (gap === 7 && list.every(function (o) { return (o.day - list[0].day) % 7 === 0; })) grain = 'week';
    }
    return { list: list, grain: grain };
  }

  function sum (list, from, to) {
    let s = null;
    list.forEach(function (o) { if (o.v != null && o.day >= from && o.day <= to) s = (s || 0) + o.v; });
    return s;
  }

  /**
   * The targets as spans of days with an amount. A month target on every daily row is one span of a
   * month, not thirty targets.
   */
  function spans (s, basis) {
    const grain = basis === 'month' || basis === 'year' ? basis : s.grain;
    const map = new Map();
    s.list.forEach(function (o) {
      if (o.t == null) return;
      const p = period(grain, o.day);
      map.set(p[0], { a: p[0], b: p[1], v: o.t }); // the latest value of the span
    });
    return Array.from(map.values());
  }

  /** Target for [from, to]: each span counts for the share of its days that lies inside. */
  function targetFor (sp, from, to) {
    let s = null;
    sp.forEach(function (o) {
      const days = Math.min(o.b, to) - Math.max(o.a, from) + 1;
      if (days > 0) s = (s || 0) + o.v * days / (o.b - o.a + 1);
    });
    return s;
  }

  /** Target for a whole period; days without a target (later months not filled in yet) go on at the average of the known ones. */
  function fullTarget (sp, from, to) {
    const inside = sp.filter(function (o) { return o.b >= from && o.a <= to; });
    if (!inside.length) return null;
    // Month targets for a year: missing months get the average month, so 12 × 1,000 is exactly 12,000.
    if (to - from > 360 && inside.every(function (o) { return parts(o.a).d === 1 && o.b - o.a >= 27 && o.b - o.a <= 30; })) {
      return inside.reduce(function (s, o) { return s + o.v; }, 0) / inside.length * 12;
    }
    const a = Math.max(from, Math.min.apply(null, inside.map(function (o) { return o.a; })));
    const b = Math.min(to, Math.max.apply(null, inside.map(function (o) { return o.b; })));
    return targetFor(sp, a, b) * (to - from + 1) / (b - a + 1);
  }

  const ratio = function (a, b) { return a == null || b == null || b === 0 ? null : a / b; };
  const change = function (a, b) { return a == null || b == null || b === 0 ? null : (a - b) / Math.abs(b); };

  function basics (card, opts) {
    const s = series(card, opts.compare);
    if (!s) return null;
    const have = s.list.filter(function (o) { return o.v != null; });
    if (!have.length) return null;
    const last = have[have.length - 1];
    const p = period(s.grain, last.day);
    // A month that is still running is not a full month yet.
    const asOf = opts.today != null && opts.today >= p[0] && opts.today < p[1] ? opts.today : p[1];
    return { s: s, have: have, last: last, asOf: asOf, whole: asOf === p[1], first: have[0].day, sp: opts.compare != null ? spans(s, opts.target) : [] };
  }

  /** The same days one month / year earlier: [from, to], or null when the data doesn't reach back that far. */
  function before (b, id, from) {
    const p = parts(from);
    const prev = period(id, id === 'month' ? num(p.y, p.m - 1, 1) : num(p.y - 1, 0, 1));
    if (b.first > prev[0] + (id === 'month' ? 3 : 6)) return null;
    if (b.s.grain !== 'day' && !b.whole) return null; // part of a month against a full one
    const q = parts(b.asOf);
    const end = id === 'month' ? prev[0] + q.d - 1 : num(p.y - 1, q.m + 1, 0) < num(p.y - 1, q.m, q.d) ? num(p.y - 1, q.m + 1, 0) : num(p.y - 1, q.m, q.d);
    return [prev[0], b.s.grain !== 'day' && id === 'month' ? prev[1] : Math.min(end, prev[1])];
  }

  /** One section of the details window for a measure that adds up. */
  function section (b, id) {
    const full = period(id, b.last.day);
    // When the data starts later than the period, pace and target count from there.
    const from = b.first > full[0] + (id === 'month' ? 3 : 6) ? b.first : full[0];
    const actual = sum(b.have, from, b.asOf);
    const target = targetFor(b.sp, from, b.asOf);
    const days = b.asOf - from + 1;
    const left = full[1] - b.asOf;
    const rate = actual / days;
    const forecast = left > 0 ? actual + rate * left : null;
    const whole = fullTarget(b.sp, full[0], full[1]);
    const pr = before(b, id, full[0]);
    const prev = pr && from === full[0] ? sum(b.have, pr[0], pr[1]) : null;
    return {
      id: id, from: from, to: b.asOf, partial: from !== full[0], actual: actual, target: target, achievement: ratio(actual, target),
      prev: prev, prevFrom: pr ? pr[0] : null, prevTo: pr ? pr[1] : null, prevChange: change(actual, prev),
      rate: rate, forecast: forecast, full: whole, forecastAchievement: ratio(forecast, whole)
    };
  }

  function detail (card, opts) {
    const b = basics(card, opts);
    if (!b) return null;
    const out = { kind: opts.kind === 'level' ? 'level' : 'flow', grain: b.s.grain, asOf: b.asOf, sections: [], changes: [], chart: null };
    const year = period('year', b.last.day);
    const inYear = b.have.filter(function (o) { return o.day >= year[0]; });

    if (out.kind === 'level') {
      const at = b.sp.filter(function (o) { return o.a <= b.last.day; }).pop() || null;
      const t = at ? at.v : null;
      const i = b.have.indexOf(b.last);
      out.sections.push({ id: 'latest', from: b.last.day, to: b.asOf, actual: b.last.v, target: t, achievement: ratio(b.last.v, t), prev: null, forecast: null });
      const since = function (id, o) { if (o) out.changes.push({ id: id, day: o.day, v: o.v, diff: b.last.v - o.v, pct: change(b.last.v, o.v) }); };
      const lastBefore = function (day) { return b.have.filter(function (o) { return o.day < day; }).pop(); };
      since('previous', b.have[i - 1]);
      if (b.s.grain === 'day' || b.s.grain === 'week') since('month', lastBefore(period('month', b.last.day)[0]));
      since('year', lastBefore(year[0]));
      out.chart = {
        from: year[0], to: year[1], cumulative: false, forecast: [],
        actual: inYear.map(function (o) { return [o.day, o.v]; }),
        target: b.sp.filter(function (o) { return o.b >= year[0] && o.a <= year[1]; }).reduce(function (a, o) {
          return a.concat([[Math.max(o.a, year[0]), o.v], [Math.min(o.b, year[1]), o.v]]); // flat within its month or year
        }, [])
      };
      return out;
    }

    if (b.s.grain === 'day') {
      const i = b.have.indexOf(b.last);
      const t = targetFor(b.sp, b.last.day, b.last.day);
      const p = b.have[i - 1] || null;
      out.sections.push({ id: 'day', from: b.last.day, to: b.last.day, actual: b.last.v, target: t, achievement: ratio(b.last.v, t),
        prev: p ? p.v : null, prevFrom: p ? p.day : null, prevTo: p ? p.day : null, prevChange: p ? change(b.last.v, p.v) : null, forecast: null });
    }
    if (b.s.grain === 'day' || b.s.grain === 'month') out.sections.push(section(b, 'month'));
    const y = section(b, 'year');
    out.sections.push(y);

    // Running totals of the year; a point stands at the end of its day or month.
    let total = 0;
    const actual = [[y.from - 1, 0]].concat(inYear.map(function (o) { total += o.v; return [Math.min(b.asOf, period(b.s.grain, o.day)[1]), total]; }));
    const target = [];
    if (b.sp.length && y.full != null) {
      target.push([y.from - 1, 0]);
      const known = Math.min(year[1], Math.max.apply(null, b.sp.map(function (o) { return o.b; })));
      for (let m = parts(y.from).m; m < 12; m++) {
        const end = Math.min(num(parts(year[0]).y, m + 1, 0), known);
        if (end >= y.from && end > target[target.length - 1][0]) target.push([end, targetFor(b.sp, y.from, end)]);
      }
      if (known < year[1]) { // not filled in to December: on at the average, like the full-year target
        const at = target[target.length - 1];
        target.push([year[1], y.partial ? at[1] + y.full / (year[1] - year[0] + 1) * (year[1] - known) : y.full]);
      }
    }
    out.chart = { from: y.from - 1, to: year[1], cumulative: true, actual: actual, target: target,
      forecast: y.forecast != null ? [[b.asOf, total], [year[1], y.forecast]] : [] };
    return out;
  }

  /** opts also: id (month | year), full (compare with the whole period's target instead of the part so far), previous. */
  function toDate (card, opts) {
    const b = basics(card, opts);
    if (!b) return null;
    const s = section(b, opts.id);
    const out = { v: s.actual, ref: null, prevLabel: '', label: (opts.id === 'month' ? MONTHS[parts(b.last.day).m] + ' ' : '') + parts(b.last.day).y };
    if (opts.compare != null) out.ref = opts.full ? s.full : s.target;
    else if (opts.previous && s.prev != null) {
      out.ref = s.prev;
      out.prevLabel = span(s.prevFrom, s.prevTo);
    }
    return out;
  }

  /** '20 December 2026', short: '20 Dec 2026'. */
  function text (n, short) {
    const p = parts(n);
    return p.d + ' ' + (short ? MONTHS[p.m].slice(0, 3) : MONTHS[p.m]) + ' ' + p.y;
  }

  /** '1–20 Nov 2026', '1 Jan – 20 Dec 2025', '20 Dec 2026'. */
  function span (a, b) {
    const p = parts(a);
    const q = parts(b);
    if (a === b) return text(a, true);
    if (p.y === q.y && p.m === q.m) return p.d + '–' + text(b, true);
    return p.d + ' ' + MONTHS[p.m].slice(0, 3) + (p.y === q.y ? '' : ' ' + p.y) + ' – ' + text(b, true);
  }

  window.ScPeriods = { detail: detail, toDate: toDate, num: num, parts: parts, text: text, span: span, MONTHS: MONTHS };
})();
