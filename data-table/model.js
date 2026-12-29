'use strict';

/**
 * Data Table — the table's logic, without any drawing (tests/data-table.test.js runs it in Node).
 *
 * Input: `raw`, made by the chart from the summary data:
 *   fields  [{ key, name, pill, role: 'dim' | 'measure', tile: 'columns' | 'levels' | 'extra' | 'tooltip',
 *              agg, fieldName, samples }]
 *   recs    [{ t: [text], r: [raw value], n: [number, or a date's ms], ix }] one per data row, in worksheet
 *           order; the arrays run parallel to `fields`
 *
 * How rows are made: one table row per combination of the dimensions that are columns. Any other
 * dimension (sub-levels, extra fields) only makes the data finer, so a row can hold several records and
 * its measures are worked out from them with each column's total rule (value()).
 *
 * A column's hierarchy (columns[key].levels) opens a row into the members of the next dimension, level
 * by level, inside the same column. A row is open by one column at a time.
 */
(function () {
  const SEP = '\u0001';

  /** What tells two members apart: the raw value and the text ('Null' text and a real null differ). */
  function ident (rec, f) { return String(rec.r[f]) + '\u0002' + rec.t[f]; }

  function isNull (rec, f) { return rec.r[f] == null; }

  // ---------------------------------------------------------------------------
  // Columns
  // ---------------------------------------------------------------------------
  /**
   * The columns to draw, and which fields the others are used for:
   *   { cols: [{ key, f, field, c (settings), levels: [field index], second, symbol }], all, usedBy }
   * Order: cfg.order, then the Marks card. A field that another column shows as its second value is
   * not a column of its own unless it is set to always show; a sub-level never is.
   */
  function columns (raw, cfg) {
    const fields = raw.fields;
    const at = {};
    fields.forEach(function (x, i) { at[x.key] = i; });
    const has = function (k) { return Object.prototype.hasOwnProperty.call(at, k); };
    const order = (cfg.order || []).filter(has);
    const list = fields.map(function (x, i) { return i; }).filter(function (i) { return fields[i].tile === 'columns'; });
    const rank = function (i) { const p = order.indexOf(fields[i].key); return p < 0 ? 1e6 + i : p; };
    list.sort(function (a, b) { return rank(a) - rank(b); });

    const settings = {};
    fields.forEach(function (x) { settings[x.key] = Dt.columnCfg(cfg, x.key); });

    const usedBy = {}; // field key → key of the column that uses it
    const levelField = {}; // field key → it is a sub-level: never a column
    list.forEach(function (i) {
      const k = fields[i].key;
      const c = settings[k];
      if (fields[i].role !== 'dim' || c.show === 'no' || !c.levels) return;
      c.levels.forEach(function (l) {
        if (l !== k && has(l) && fields[at[l]].role === 'dim' && !levelField[k]) { levelField[l] = true; usedBy[l] = usedBy[l] || k; }
      });
    });
    list.forEach(function (i) {
      const k = fields[i].key;
      const c = settings[k];
      if (c.show === 'no' || levelField[k] || (usedBy[k] && c.show !== 'yes')) return;
      const u = c.second.field;
      if (u && u !== k && has(u) && !usedBy[u]) usedBy[u] = k;
    });

    const cols = list.filter(function (i) {
      const k = fields[i].key;
      const show = settings[k].show;
      return show !== 'no' && !levelField[k] && (show === 'yes' || !usedBy[k]);
    }).map(function (i) {
      const k = fields[i].key;
      const c = settings[k];
      return {
        key: k, f: i, field: fields[i], c: c, levels: [],
        second: c.second.field && c.second.field !== k && has(c.second.field) ? at[c.second.field] : -1,
        symbol: c.symbol.field && has(c.symbol.field) ? at[c.symbol.field] : -1
      };
    });

    // Sub-levels. Fields on the Sub-levels tile that no column has claimed open the first dimension column.
    let first = true;
    cols.forEach(function (col) {
      if (col.field.role !== 'dim') return;
      if (col.c.levels) {
        col.levels = col.c.levels.filter(function (l, n, a) { return l !== col.key && has(l) && fields[at[l]].role === 'dim' && a.indexOf(l) === n; })
          .map(function (l) { return at[l]; });
      } else if (first) {
        fields.forEach(function (x, i) {
          if (x.tile === 'levels' && x.role === 'dim' && !usedBy[x.key]) { col.levels.push(i); usedBy[x.key] = col.key; }
        });
      }
      first = false;
    });
    return { cols: cols, all: list.map(function (i) { return fields[i].key; }), usedBy: usedBy, settings: settings, at: at };
  }

  // ---------------------------------------------------------------------------
  // Values
  // ---------------------------------------------------------------------------
  /** The total rule of a measure: picked, or from its aggregation in Tableau. */
  function rollOf (field, c) { return c.roll || Dt.defaultRoll(field.agg).roll; }

  const FORMULAS = {};
  function compiled (text) {
    return FORMULAS[text] || (FORMULAS[text] = ExtFormula.compile(text));
  }

  /**
   * A measure over a set of records. One record: Tableau's own value. More: the column's rule; when
   * the rule is "blank" and every record holds the same number (a rate that belongs to the row), that number.
   */
  function value (raw, info, f, recs, depth) {
    if (!recs.length) return null;
    if (recs.length === 1) { const one = recs[0].n[f]; return one != null && isFinite(one) ? one : null; }
    const c = info.settings[raw.fields[f].key];
    const roll = rollOf(raw.fields[f], c);
    const other = function (key) { return Object.prototype.hasOwnProperty.call(info.at, key) ? info.at[key] : -1; };
    if (roll === 'formula') {
      const fx = compiled(c.formula);
      if (fx.empty || fx.error || (depth || 0) > 4) return null;
      return fx.run(function (name) {
        const want = ExtFormula.norm(name);
        const i = raw.fields.findIndex(function (x) { return x.role === 'measure' && (ExtFormula.norm(x.key) === want || ExtFormula.norm(x.name) === want); });
        if (i < 0) return null;
        // A formula may name its own field: then the field is added up.
        return i === f ? add(recs, f) : value(raw, info, i, recs, (depth || 0) + 1);
      });
    }
    if (roll === 'ratio') {
      const a = other(c.num); const b = other(c.den);
      if (a < 0 || b < 0) return null;
      const x = add(recs, a); const y = add(recs, b);
      return x == null || !y ? null : x / y;
    }
    if (roll === 'wavg') {
      const w = other(c.w);
      if (w < 0) return null;
      let sv = 0; let sw = 0;
      recs.forEach(function (r) { const v = r.n[f]; const k = r.n[w]; if (v != null && isFinite(v) && k != null && isFinite(k)) { sv += v * k; sw += k; } });
      return sw ? sv / sw : null;
    }
    const vs = [];
    recs.forEach(function (r) { const v = r.n[f]; if (v != null && isFinite(v)) vs.push(v); });
    if (!vs.length) return null;
    const sum = function () { return vs.reduce(function (a, b) { return a + b; }, 0); };
    switch (roll) {
      case 'sum': return sum();
      case 'avg': return sum() / vs.length;
      case 'min': return vs.reduce(function (a, b) { return Math.min(a, b); });
      case 'max': return vs.reduce(function (a, b) { return Math.max(a, b); });
      case 'count': return vs.length;
      default: return vs.every(function (v) { return v === vs[0]; }) ? vs[0] : null;
    }
  }

  function add (recs, f) {
    let s = 0; let n = 0;
    recs.forEach(function (r) { const v = r.n[f]; if (v != null && isFinite(v)) { s += v; n++; } });
    return n ? s : null;
  }

  /** The record that stands for a dimension in a set, or null when the set holds several members. */
  function member (recs, f) {
    if (!recs.length) return null;
    const k = ident(recs[0], f);
    for (let i = 1; i < recs.length; i++) if (ident(recs[i], f) !== k) return null;
    return recs[0];
  }

  // ---------------------------------------------------------------------------
  // Rows
  // ---------------------------------------------------------------------------
  /** Records grouped by some fields, in order of first appearance. */
  function group (recs, fs) {
    const map = new Map();
    recs.forEach(function (r) {
      const k = fs.map(function (f) { return ident(r, f); }).join(SEP);
      const g = map.get(k);
      if (g) g.recs.push(r); else map.set(k, { k: k, recs: [r] });
    });
    return Array.from(map.values());
  }

  /** What a column sorts a row by: { v } a number or date, or { t } a text; null = no value. */
  function sortValue (raw, info, col, row) {
    if (col.field.role === 'measure') { const v = value(raw, info, col.f, row.recs); return v == null ? null : { v: v }; }
    const f = row.hier === col.key ? row.levelField : col.f;
    const r = row.recs[0];
    if (!r || isNull(r, f)) return null;
    return r.n[f] != null && isFinite(r.n[f]) ? { v: r.n[f] } : { t: r.t[f] };
  }

  /**
   * What a row sorts by for a field that is no column (hidden, an extra field, a sub-level). A row can
   * hold several of its values then: the smallest counts when ascending, the largest when descending.
   * A measure uses its total rule first; a calculation without one is taken the same way.
   */
  function hiddenValue (raw, info, f, row, asc) {
    if (raw.fields[f].role === 'measure') {
      const v = value(raw, info, f, row.recs);
      if (v != null) return { v: v };
    }
    let best = null;
    row.recs.forEach(function (r) {
      const num = r.n[f] != null && isFinite(r.n[f]);
      if (isNull(r, f) && !num) return;
      const x = num ? { v: r.n[f] } : { t: r.t[f] };
      if (!best || (asc ? compare(x, best) < 0 : compare(x, best) > 0)) best = x;
    });
    return best;
  }

  function compare (x, y) {
    return x.v != null && y.v != null ? x.v - y.v
      : String(x.t != null ? x.t : x.v).localeCompare(String(y.t != null ? y.t : y.v), undefined, { numeric: true, sensitivity: 'base' });
  }

  /** Sorts rows by a list of { key, dir }; a key can be any field. Rows without a value always go last; ties keep the data order. */
  function sortRows (raw, info, cols, rows, sorts) {
    const keys = (sorts || []).map(function (s) {
      const col = cols.find(function (c) { return c.key === s.key; });
      const asc = s.dir === 'asc';
      const f = col || !Object.prototype.hasOwnProperty.call(info.at, s.key) ? -1 : info.at[s.key];
      if (!col && f < 0) return null; // no longer on the worksheet
      return { sign: asc ? 1 : -1, vals: rows.map(function (r) { return col ? sortValue(raw, info, col, r) : hiddenValue(raw, info, f, r, asc); }) };
    }).filter(Boolean);
    if (!keys.length) return rows;
    return rows.map(function (r, i) { return i; }).sort(function (a, b) {
      for (let k = 0; k < keys.length; k++) {
        const x = keys[k].vals[a]; const y = keys[k].vals[b];
        if (!x || !y) { if (x || y) return x ? -1 : 1; continue; }
        const d = compare(x, y);
        if (d) return d * keys[k].sign;
      }
      return a - b;
    }).map(function (i) { return rows[i]; });
  }

  // ---------------------------------------------------------------------------
  // Filters set in the headers: filters[field key] = { in: [text] | null, min, max }
  // ---------------------------------------------------------------------------
  function isActive (flt) {
    return !!flt && (Array.isArray(flt.in) || flt.min != null || flt.max != null);
  }

  /** Dimension filters work on the records, so totals and parent rows follow a filter on a sub-level too. */
  function filterRecords (raw, info, filters, skip) {
    const on = Object.keys(filters || {}).filter(function (k) {
      return k !== skip && isActive(filters[k]) && Object.prototype.hasOwnProperty.call(info.at, k) && raw.fields[info.at[k]].role === 'dim';
    }).map(function (k) { return { f: info.at[k], set: new Set(filters[k].in || []) }; });
    if (!on.length) return raw.recs;
    return raw.recs.filter(function (r) { return on.every(function (o) { return o.set.has(r.t[o.f]); }); });
  }

  /** Measure filters work on the value of the table's main rows. `textOf(col, v)` writes it as the cell does. */
  function filterRows (raw, info, cols, rows, filters, textOf, skip) {
    const on = cols.filter(function (c) { return c.key !== skip && c.field.role === 'measure' && isActive((filters || {})[c.key]); });
    if (!on.length) return rows;
    return rows.filter(function (row) {
      return on.every(function (c) {
        const flt = filters[c.key];
        const v = value(raw, info, c.f, row.recs);
        if (flt.min != null && !(v != null && v >= flt.min)) return false;
        if (flt.max != null && !(v != null && v <= flt.max)) return false;
        return !Array.isArray(flt.in) || flt.in.indexOf(textOf(c, v)) >= 0;
      });
    });
  }

  function rootRows (raw, info, cols, recs) {
    const dims = cols.filter(function (c) { return c.field.role === 'dim'; }).map(function (c) { return c.f; });
    return group(recs, dims).map(function (g) {
      return { key: g.k, depth: 0, hier: '', levelField: -1, path: dims.slice(), recs: g.recs, parent: null };
    });
  }

  /**
   * The values a header's filter list offers, given the other filters: [{ t (text), n (rows or records) }].
   * Members already picked stay in the list. `key` is a column or one of its sub-levels.
   */
  function choices (raw, cfg, state, key, textOf) {
    const info = columns(raw, cfg);
    const f = info.at[key];
    if (f == null) return [];
    const recs = filterRecords(raw, info, state.filters, key);
    let rows = filterRows(raw, info, info.cols, rootRows(raw, info, info.cols, recs), state.filters, textOf, key);
    const seen = new Map();
    const put = function (t, s) { const x = seen.get(t); if (x) x.n++; else seen.set(t, { t: t, s: s, n: 1 }); };
    if (raw.fields[f].role === 'measure') {
      const col = info.cols.find(function (c) { return c.key === key; });
      rows.forEach(function (row) { const v = value(raw, info, f, row.recs); put(textOf(col, v), v == null ? null : { v: v }); });
    } else {
      rows.forEach(function (row) {
        const mine = {};
        row.recs.forEach(function (r) {
          if (mine[r.t[f]]) return;
          mine[r.t[f]] = 1;
          put(r.t[f], isNull(r, f) ? null : r.n[f] != null && isFinite(r.n[f]) ? { v: r.n[f] } : { t: r.t[f] });
        });
      });
    }
    const flt = (state.filters || {})[key];
    ((flt && flt.in) || []).forEach(function (t) { if (!seen.has(t)) seen.set(t, { t: t, s: { t: t }, n: 0 }); });
    return Array.from(seen.values()).sort(function (a, b) {
      if (!a.s || !b.s) return a.s ? -1 : b.s ? 1 : 0;
      if (a.s.v != null && b.s.v != null) return a.s.v - b.s.v;
      return String(a.t).localeCompare(String(b.t), undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  // ---------------------------------------------------------------------------
  // Hierarchy
  // ---------------------------------------------------------------------------
  /** The next dimension a row opens into through a column, or -1. Levels where the row has no member are skipped. */
  function nextLevel (col, row) {
    if (!col.levels.length || (row.hier && row.hier !== col.key)) return -1;
    const from = row.hier ? col.levels.indexOf(row.levelField) + 1 : 0;
    for (let i = from; i < col.levels.length; i++) {
      const f = col.levels[i];
      if (row.recs.some(function (r) { return !isNull(r, f); })) return f;
    }
    return -1;
  }

  /** Which column a row is open by ('' = closed): what the viewer clicked, else the start setting. */
  function openBy (cols, cfg, state, row) {
    if (Object.prototype.hasOwnProperty.call(state.open, row.key)) return state.open[row.key];
    if (cfg.expand.start !== 'expanded' || row.depth > 0) return '';
    const c = cols.find(function (x) { return nextLevel(x, row) >= 0; });
    return c ? c.key : '';
  }

  function childRows (col, row) {
    const f = nextLevel(col, row);
    if (f < 0) return [];
    return group(row.recs, [f]).map(function (g) {
      return { key: row.key + SEP + SEP + col.key + '=' + g.k, depth: row.depth + 1, hier: col.key, levelField: f, path: row.path.concat(f), recs: g.recs, parent: row };
    });
  }

  /**
   * The whole table: { info, cols, rows (as drawn, open sub-levels included), roots, total, count }.
   * state: { sorts: [{ key, dir }], filters: {}, open: { row key: column key | '' } }.
   */
  function build (raw, cfg, state, textOf) {
    const info = columns(raw, cfg);
    const cols = info.cols;
    const recs = filterRecords(raw, info, state.filters);
    let roots = filterRows(raw, info, cols, rootRows(raw, info, cols, recs), state.filters, textOf);
    roots = sortRows(raw, info, cols, roots, state.sorts);
    const rows = [];
    const walk = function (list) {
      list.forEach(function (row) {
        rows.push(row);
        row.next = {};
        cols.forEach(function (c) { if (nextLevel(c, row) >= 0) row.next[c.key] = true; });
        const by = openBy(cols, cfg, state, row);
        row.open = by && row.next[by] ? by : '';
        if (row.open) walk(sortRows(raw, info, cols, childRows(cols.find(function (c) { return c.key === row.open; }), row), state.sorts));
      });
    };
    walk(roots);
    const all = [];
    roots.forEach(function (r) { r.recs.forEach(function (x) { all.push(x); }); });
    return {
      info: info, cols: cols, rows: rows, roots: roots,
      total: { key: 'total', total: true, depth: 0, hier: '', levelField: -1, path: [], recs: all, next: {}, open: '' },
      count: all.length
    };
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------
  /**
   * What to send to Tableau to select exactly the marks of some rows: { criteria: [{ f, values }], exact }.
   * Tableau takes a list of values per field and selects every combination of them, so two rows picked
   * together can match a third. The fewest fields that match only the wanted records are used: all the
   * rows share, minus every field that is not needed (dates go first: their values are the hardest for
   * Tableau to match); if all together match too much, each field on its own is tried.
   * Fields that are measures in Tableau can't be selected by. `extra` = fields filtered in the headers.
   */
  function selection (raw, rows, extra) {
    if (!rows.length) return { criteria: [], exact: true };
    const want = new Set();
    rows.forEach(function (row) { row.recs.forEach(function (r) { want.add(r); }); });
    const shared = rows[0].path.filter(function (f) { return rows.every(function (r) { return r.path.indexOf(f) >= 0; }); });
    const all = shared.concat((extra || []).filter(function (f) { return shared.indexOf(f) < 0; })).filter(function (f) { return !raw.fields[f].noSelect; });
    const make = function (fs) {
      return fs.map(function (f) {
        const seen = new Set(); const values = [];
        want.forEach(function (r) { const k = ident(r, f); if (!seen.has(k)) { seen.add(k); values.push(r.r[f]); } });
        return { f: f, keys: seen, values: values };
      });
    };
    const exact = function (cr) {
      return cr.length > 0 && raw.recs.every(function (r) { return want.has(r) === cr.every(function (c) { return c.keys.has(ident(r, c.f)); }); });
    };
    const isDate = function (f) { return raw.fields[f].date; };
    let hit = null;
    if (exact(make(all))) {
      let keep = all;
      all.filter(isDate).concat(all.filter(function (f) { return !isDate(f); }).reverse()).forEach(function (f) {
        const less = keep.filter(function (x) { return x !== f; });
        if (exact(make(less))) keep = less;
      });
      hit = make(keep);
    } else {
      hit = all.map(function (f) { return make([f]); }).find(exact) || null;
    }
    return { criteria: (hit || make(all)).map(function (c) { return { f: c.f, values: c.values }; }), exact: !!hit };
  }

  /** The selected row keys after a click: the only selected row again → none; add (Ctrl / Cmd) → that row on or off. */
  function clickSelection (sel, key, add) {
    if (sel.indexOf(key) >= 0 && (add || sel.length === 1)) return sel.filter(function (k) { return k !== key; });
    return add ? sel.concat(key) : [key];
  }

  window.DtModel = {
    columns: columns, build: build, value: value, member: member, rollOf: rollOf, choices: choices,
    isActive: isActive, selection: selection, clickSelection: clickSelection, nextLevel: nextLevel, isNull: isNull
  };
})();
