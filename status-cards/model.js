'use strict';

/**
 * Status Cards — the numbers behind the cards, without any drawing (tests/status-cards.test.js).
 *
 *   build(rows, cols)          summary data → [card]; a card is one member of the Card dimension, or one measure
 *   figures(card, opts)        value, comparison, change, status text and trend of one card
 *   status(levels, opts)       the status pill: from a field's text, or from the change
 *   columns(n, w, min, gap)    how many cards next to each other
 *   order(cards, keys)         the order chosen in the dialog first, the others after it
 *
 * A card is { key, label, sel, value (column index), nth, rows, points: [{ label, day, grain, ri, sel, m: { col: { v, n, fv } }, s: { col: text } }] },
 * its points in date order (one point when there is no Date).
 */
(function () {
  const toNumber = ExtCore.toNumber;
  const SEP = '\u0001';
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

  /** Year before quarter before month…, whatever order the pills were dropped in. */
  function granularity (fieldName) {
    const m = /^(\w+)\(/.exec(String(fieldName || ''));
    const rank = { YEAR: 1, YR: 1, TYEAR: 1, QUARTER: 2, QR: 2, TQUARTER: 2, MONTH: 3, MN: 3, MY: 3, TMONTH: 3, WEEK: 4, WK: 4, TWEEK: 4, WEEKDAY: 6, HOUR: 7, MINUTE: 8, SECOND: 9 };
    return (m && rank[m[1].toUpperCase()]) || 5;
  }

  /** A sortable number for a date cell: a date, or a date part (2026, "May", "Q2", "Week 18", "Monday"). */
  function ordinal (cell) {
    if (!cell) return NaN;
    const v = cell.nativeValue != null ? cell.nativeValue : cell.value;
    if (v instanceof Date) return v.getTime();
    if (typeof v === 'number') return v;
    const texts = [v, cell.formattedValue];
    for (let i = 0; i < texts.length; i++) {
      if (texts[i] == null || texts[i] === '%null%') continue;
      const s = String(texts[i]).trim();
      const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
      if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +(iso[4] || 0), +(iso[5] || 0), +(iso[6] || 0));
      if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
      const part = /^(?:q|quarter|w|week)\s*(\d{1,2})$/i.exec(s);
      if (part) return Number(part[1]);
      const low = s.toLowerCase();
      if (/^[a-z]+$/.test(low)) {
        const d = DAYS.indexOf(low.slice(0, 3));
        if (d >= 0 && /day$|^.{3}$/.test(low)) return d + 1;
        const mo = MONTHS.indexOf(low.slice(0, 3));
        if (mo >= 0) return mo + 1;
      }
      const t = Date.parse(s);
      if (isFinite(t)) return t;
    }
    return NaN;
  }

  /**
   * The calendar day of a point (days since 1970) from its date cells: a real date, or date parts that
   * make one (YEAR + MONTH, YEAR + MONTH + DAY…). → { day, grain }; grain '' = to be read from the spacing;
   * day null when the parts don't say which year.
   */
  function calendarDay (cells, names) {
    const num = function (y, m, d) { return Math.round(Date.UTC(y, m, d) / 864e5); };
    for (let i = 0; i < cells.length; i++) {
      const v = cells[i].nativeValue != null ? cells[i].nativeValue : cells[i].value;
      if (v instanceof Date && !isNaN(v.getTime())) {
        // Tableau sends dates as UTC midnight; anything else is a local time.
        const utc = v.getTime() % 864e5 === 0;
        return { day: utc ? v.getTime() / 864e5 : num(v.getFullYear(), v.getMonth(), v.getDate()), grain: '' };
      }
      const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(v == null ? '' : v));
      if (iso) return { day: num(+iso[1], +iso[2] - 1, +iso[3]), grain: '' };
    }
    const part = {};
    names.forEach(function (n, i) { part[granularity(n)] = ordinal(cells[i]); });
    const y = part[1];
    if (!(y >= 1900 && y <= 2200)) return { day: null, grain: '' };
    if (part[3] >= 1 && part[3] <= 12) {
      const d = part[5];
      return d >= 1 && d <= 31 ? { day: num(y, part[3] - 1, d), grain: 'day' } : { day: num(y, part[3] - 1, 1), grain: 'month' };
    }
    if (part[2] >= 1 && part[2] <= 4) return { day: num(y, part[2] * 3 - 3, 1), grain: 'quarter' };
    return names.length === 1 ? { day: num(y, 0, 1), grain: 'year' } : { day: null, grain: '' };
  }

  function byDate (a, b) {
    for (let i = 0; i < a.sort.length; i++) {
      const x = a.sort[i];
      const y = b.sort[i];
      if (isNaN(x) && isNaN(y)) continue;
      if (isNaN(x)) return -1; // rows without a date never count as the latest
      if (isNaN(y)) return 1;
      if (x !== y) return x - y;
    }
    return a.i - b.i;
  }

  function textOf (cell) {
    if (!cell) return '';
    const t = cell.formattedValue != null ? cell.formattedValue : cell.value;
    return t == null || /^(%null%|null)$/i.test(String(t).trim()) ? '' : String(t).trim();
  }

  /**
   * cols: {
   *   card:    { index, fieldName } | null       one card per member (first measure only)…
   *   values:  [{ index, name }]                 …or one card per measure
   *   numbers: [index]                           every measure to read (values, comparisons)
   *   texts:   [index]                           the Status fields
   *   dates:   [{ index, fieldName }]
   *   combine: 'sum' | 'average'                 several worksheet rows for one date
   * }
   * Rows arrive last-to-first, so "as in the data" order means reading them backwards.
   */
  function build (rows, cols) {
    const groups = new Map();
    const dates = (cols.dates || []).slice().sort(function (a, b) { return granularity(a.fieldName) - granularity(b.fieldName); });
    const avg = cols.combine === 'average';
    for (let ri = rows.length - 1; ri >= 0; ri--) {
      const r = rows[ri];
      const key = cols.card ? String(r[cols.card.index].formattedValue) : '';
      let g = groups.get(key);
      if (!g) {
        g = { key: key, sel: cols.card ? [{ fieldName: cols.card.fieldName, value: [r[cols.card.index].value] }] : [], rows: [], byDate: new Map() };
        groups.set(key, g);
      }
      g.rows.push(r);
      // By value, not by text: days shown as "Dec 2026" are still different days.
      const dk = dates.map(function (d) { return String(r[d.index].value); }).join(SEP);
      let p = g.byDate.get(dk);
      if (!p) {
        p = {
          label: dates.map(function (d) { return textOf(r[d.index]); }).filter(Boolean).join(' '),
          sort: dates.map(function (d) { return ordinal(r[d.index]); }),
          sel: dates.map(function (d) { return { fieldName: d.fieldName, value: [r[d.index].value] }; }),
          i: g.byDate.size, ri: ri, m: Object.create(null), s: Object.create(null)
        };
        const at = calendarDay(dates.map(function (d) { return r[d.index]; }), dates.map(function (d) { return d.fieldName; }));
        p.day = at.day;
        p.grain = at.grain;
        g.byDate.set(dk, p);
      }
      cols.numbers.forEach(function (c) {
        const v = toNumber(r[c]);
        if (!isFinite(v)) return;
        const o = p.m[c] || (p.m[c] = { sum: 0, n: 0, v: 0, fv: null });
        o.sum += v;
        o.n++;
        o.v = avg ? o.sum / o.n : o.sum;
        o.fv = o.n === 1 ? r[c].formattedValue : null;
      });
      cols.texts.forEach(function (c) { const t = textOf(r[c]); if (t) p.s[c] = t; });
    }
    const list = Array.from(groups.values()).map(function (g) {
      g.points = Array.from(g.byDate.values()).sort(byDate);
      delete g.byDate;
      return g;
    });
    if (cols.card) {
      return list.map(function (g) { return { key: g.key, label: g.key, sel: g.sel, value: cols.values[0].index, nth: 0, rows: g.rows, points: g.points }; });
    }
    const all = list[0] || { rows: [], points: [] };
    const last = all.points[all.points.length - 1];
    return cols.values.map(function (c, i) {
      // A measure can't be selected in Tableau; its latest date can.
      return { key: c.name, label: c.name, sel: last ? last.sel : [], value: c.index, nth: i, rows: all.rows, points: all.points };
    });
  }

  /**
   * opts: {
   *   mode:     latest (the last date that has a value) | sum | average (over all dates)
   *   compare:  column index | null
   *   previous: compare with the date before instead (latest only)
   *   status:   column index | null
   * }
   * → { v, fv, ref, refFv, prevLabel, date, pct, diff, statusText, ri, trend: [{ v, fv, label, ri }] }; unknown numbers are null.
   */
  function figures (card, opts) {
    const pts = card.points.filter(function (p) { return p.m[card.value]; });
    const out = { v: null, fv: null, ref: null, refFv: null, prevLabel: '', date: '', pct: null, diff: null, statusText: '', ri: null, trend: [] };
    out.trend = pts.map(function (p) { return { v: p.m[card.value].v, fv: p.m[card.value].fv, label: p.label, ri: p.ri }; });
    const last = pts[pts.length - 1];
    if (opts.status != null) {
      const from = last ? card.points.slice(0, card.points.indexOf(last) + 1) : card.points;
      for (let i = from.length - 1; i >= 0 && !out.statusText; i--) out.statusText = from[i].s[opts.status] || '';
    }
    if (!last) return out;
    out.ri = last.ri;
    out.date = last.label;
    if (opts.mode === 'sum' || opts.mode === 'average') {
      const total = function (list) {
        if (!list.length) return null;
        const s = list.reduce(function (a, b) { return a + b; }, 0);
        return opts.mode === 'sum' ? s : s / list.length;
      };
      out.v = total(pts.map(function (p) { return p.m[card.value].v; }));
      // Only dates that have a value: a target already filled in for later months would distort the comparison.
      if (opts.compare != null) out.ref = total(pts.filter(function (p) { return p.m[opts.compare]; }).map(function (p) { return p.m[opts.compare].v; }));
    } else {
      out.v = last.m[card.value].v;
      out.fv = last.m[card.value].fv;
      if (opts.compare != null) {
        const c = last.m[opts.compare];
        if (c) { out.ref = c.v; out.refFv = c.fv; }
      } else if (opts.previous && pts.length > 1) {
        const p = pts[pts.length - 2];
        out.ref = p.m[card.value].v;
        out.refFv = p.m[card.value].fv;
        out.prevLabel = p.label;
      }
    }
    if (out.ref != null) {
      out.diff = out.v - out.ref;
      out.pct = out.ref === 0 ? null : out.diff / Math.abs(out.ref);
    }
    return out;
  }

  const plain = function (s) { return String(s == null ? '' : s).trim().toLowerCase(); };

  /**
   * levels: [{ name, match: 'ok, on track', color, from: % | null }], best first.
   * opts: { text } a field's text: the level with that name or one of its other words, else the text itself without a color;
   *       { pct, lowerIsBetter } the first level whose `from` the change reaches; `from: null` = everything else.
   * → { text, color | null } or null (no pill).
   */
  function status (levels, opts) {
    if (opts.text != null) {
      const t = plain(opts.text);
      if (!t) return null;
      const hit = levels.find(function (l) {
        return plain(l.name) === t || String(l.match || '').split(',').some(function (w) { return plain(w) && plain(w) === t; });
      });
      return hit ? { text: hit.name, color: hit.color } : { text: String(opts.text).trim(), color: null };
    }
    if (opts.pct == null || !isFinite(opts.pct)) return null;
    const x = (opts.lowerIsBetter ? -opts.pct : opts.pct) * 100;
    const l = levels.find(function (o) { return o.from == null || x >= Number(o.from) - 1e-9; });
    return l ? { text: l.name, color: l.color } : null;
  }

  /** As many columns as fit, but rows of about the same length: 4 cards where 3 fit → 2 + 2, not 3 + 1. */
  function columns (n, width, min, gap) {
    if (n < 1) return 1;
    const most = Math.max(1, Math.min(n, Math.floor((width + gap) / (Math.max(1, min) + gap))));
    return Math.ceil(n / Math.ceil(n / most));
  }

  function order (cards, keys) {
    const pos = function (c) { const i = (keys || []).indexOf(c.key); return i < 0 ? Infinity : i; };
    return cards.map(function (c, i) { return { c: c, i: i, p: pos(c) }; })
      .sort(function (a, b) { return a.p === b.p ? a.i - b.i : a.p < b.p ? -1 : 1; })
      .map(function (o) { return o.c; });
  }

  window.ScModel = { build: build, figures: figures, status: status, columns: columns, order: order, ordinal: ordinal };
})();
