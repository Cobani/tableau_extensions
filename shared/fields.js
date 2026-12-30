'use strict';

/**
 * ExtFields — settings follow a field (or parameter) that is renamed in Tableau.
 *
 * Settings are saved by field name: a color for "SUM(Sales)", a title with {Sales}, a formula with
 * [Sales]. Renaming the field used to leave them behind under the old name. Tableau keeps a field's id
 * when it is renamed ([data source].[sum:Sales:qk]), so this file remembers which name every id had when
 * the settings were saved, and moves the settings when the name of that id has changed.
 *
 * Loaded by every page that loads a config.js, before shared/text.js. Tested in tests/fields.test.js.
 *
 * Where the old names come from, best first:
 *   1. the workbook: write() saves the names next to the settings (settings key fieldNames1)
 *   2. this page: the names the settings were last used with
 *   3. this browser (localStorage, names only, never data) for workbooks saved before this existed
 *   4. the id itself, which holds the name the field had before it was ever renamed
 * 3 and 4 are hints: they only move settings that no field on the sheet uses.
 * A pill renamed on the shelf ("//New name") gets a new id: then it is the field that took the place of
 * one with exactly the same values (compared in memory, while editing only).
 *
 * config.js:  FIELD_NAMES says where names are (paths; * = every entry):
 *               keys      objects whose keys are names          values    a name, or a list of names
 *               formulas  texts with [Name]                     params    a parameter's name
 *               tokens    the chart's own {words}, which are not fields
 *             {Name} and <Parameter> are followed in every text; parameter controls are built in.
 *             read()  → return ExtFields.loaded(cfg, FIELD_NAMES)
 *             write() → ExtFields.stamp() before saveAsync()
 * chart.js:   ExtFields.follow({ cfg: () => cfg, write, fields, table }) after reading, before drawing
 * text.js:    setParams (parameters known), info / fromInfo (the Format dialog gets the names)
 */
(function (root) {
  const core = root.ExtCore || (typeof require !== 'undefined' ? require('./core.js') : null);

  const KEY = 'fieldNames1'; // settings key in the workbook: { f: { id: [pill name, column name] }, p: { id: name } }
  const HINTS = 'ext:fieldNames:v1';
  const MAX_NAMES = 400;
  const MAX_SHEETS = 60;
  const COMMON = {
    values: ['paramControls.items.*.field', 'shared.paramControls.items.*.field'],
    params: ['paramControls.items.*.name', 'shared.paramControls.items.*.name']
  };

  const S = {
    spec: {},
    cur: { f: {}, p: {} }, // names as they are now, by id
    known: false, // cur holds the Marks card's fields
    links: {}, // id of a pill renamed on the shelf → the id it had before
    seen: null, // [{ slot, id, print }] of the last data read
    host: null, // { cfg(), write() } of the chart
    asOf: new WeakMap(), // settings object → the names its settings are saved under (null = not known)
    alias: new WeakMap() // summary data column → other names of its field
  };

  function has (o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isMap (o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function copy (n) { return { f: Object.assign({}, n && n.f), p: Object.assign({}, n && n.p) }; }

  // ---------------------------------------------------------------------------
  // Names in the workbook and in this browser
  // ---------------------------------------------------------------------------
  function parse (text) {
    try {
      const o = JSON.parse(text);
      if (!isMap(o) || (!isMap(o.f) && !isMap(o.p))) return null;
      const out = { f: {}, p: {} };
      Object.keys(o.f || {}).forEach(function (id) { const v = o.f[id]; if (Array.isArray(v) && v[0]) out.f[id] = [String(v[0]), String(v[1] || v[0])]; });
      Object.keys(o.p || {}).forEach(function (id) { if (o.p[id]) out.p[id] = String(o.p[id]); });
      return out;
    } catch (e) { return null; }
  }

  function saved () {
    try { return parse(root.tableau.extensions.settings.get(KEY)); } catch (e) { return null; }
  }

  /** `a` with the names of `b` on top; over the limit, names that are not in `b` go first. */
  function joined (a, b) {
    const out = copy(a);
    ['f', 'p'].forEach(function (k) {
      Object.keys(b[k]).forEach(function (id) { delete out[k][id]; out[k][id] = b[k][id]; });
      const ids = Object.keys(out[k]);
      ids.slice(0, Math.max(0, ids.length - MAX_NAMES)).forEach(function (id) { delete out[k][id]; });
    });
    return out;
  }

  /** Called by every config.js write(): the names the saved settings use. */
  function stamp () {
    if (!S.known && !Object.keys(S.cur.p).length) return;
    try { root.tableau.extensions.settings.set(KEY, JSON.stringify(joined(saved(), S.cur))); } catch (e) { /* settings still save */ }
  }

  function sheetKey () {
    let host = '';
    try { host = document.referrer ? new URL(document.referrer).origin : ''; } catch (e) { /* ignore */ }
    let sheet = '';
    try { sheet = root.tableau.extensions.worksheetContent.worksheet.name; } catch (e) { /* the dialog has no worksheet */ }
    return host + '|' + String(root.location && root.location.pathname) + '|' + sheet;
  }

  function hintStore () {
    try { const o = JSON.parse(root.localStorage.getItem(HINTS) || '{}'); return isMap(o) ? o : {}; } catch (e) { return {}; }
  }

  function hints () {
    const o = hintStore()[sheetKey()];
    return (o && parse(JSON.stringify(o))) || { f: {}, p: {} };
  }

  function keepHints () {
    if (!authoring()) return;
    try {
      const all = hintStore();
      const k = sheetKey();
      const next = joined(all[k], S.cur);
      if (all[k] && JSON.stringify([all[k].f, all[k].p]) === JSON.stringify([next.f, next.p])) return;
      all[k] = { t: Date.now(), f: next.f, p: next.p };
      const keys = Object.keys(all).sort(function (a, b) { return (all[a].t || 0) - (all[b].t || 0); });
      keys.slice(0, Math.max(0, keys.length - MAX_SHEETS)).forEach(function (x) { delete all[x]; });
      root.localStorage.setItem(HINTS, JSON.stringify(all));
    } catch (e) { /* private window or full: only a hint */ }
  }

  function authoring () {
    try { return root.tableau.extensions.environment.mode !== 'viewing'; } catch (e) { return false; }
  }

  // ---------------------------------------------------------------------------
  // What was renamed
  // ---------------------------------------------------------------------------
  /** The entry of one id: the id itself, or the only one with the same id in another data source. */
  function lookup (names, id, all) {
    if (has(names, id)) return names[id];
    const t = core.idTail(id);
    if (!t || Object.keys(all).filter(function (x) { return core.idTail(x) === t; }).length !== 1) return null;
    const hit = Object.keys(names).filter(function (x) { return !has(all, x) && core.idTail(x) === t; });
    return hit.length === 1 ? names[hit[0]] : null;
  }

  function inner (name) { const m = /^[A-Z_]+\d*\((.*)\)$/i.exec(name); return m ? m[1] : name; }

  /** The name a field had before it was renamed, from its id; '' for calculations (their id is a number). */
  function originalName (id, now) {
    const b = inner(core.idBase(id, true));
    if (!b || /^(Calculation_|Multiple Values|Measure Names)/i.test(b)) return '';
    const i = inner(now);
    return i === now ? b : now.slice(0, now.length - i.length - 1) + b + ')';
  }

  /** The ways one name is written in settings: SUM(Sales), Sales, and both halves of 'a // b'. */
  function forms (name) {
    return [name, core.cleanName(name), core.cleanName(name, { alias: true }), inner(name)];
  }

  function add (list, from, to, hint) {
    if (from === to || !from || !to) return;
    const a = forms(from);
    const b = forms(to);
    a.forEach(function (x, i) {
      if (x && b[i] && x !== b[i] && !list.some(function (r) { return r.from === x; })) list.push({ from: x, to: b[i], hint: hint });
    });
  }

  /** [{ from, to, hint }] for the fields and for the parameters. base: names the settings use, or null. */
  function renames (base) {
    const old = base || { f: {}, p: {} };
    const guess = hints();
    const out = { f: [], p: [] };
    const still = {}; // names that belong to a field that kept its name
    const used = {}; // every name on the sheet now
    Object.keys(S.cur.f).forEach(function (id) {
      const now = S.cur.f[id];
      const was = lookup(old.f, id, S.cur.f) || (has(S.links, id) ? lookup(old.f, S.links[id], {}) : null);
      const names = forms(now[0]).concat(forms(now[1]));
      names.forEach(function (n) { used[n] = true; });
      if (!was || (was[0] === now[0] && was[1] === now[1])) names.forEach(function (n) { still[n] = true; });
      if (was) { add(out.f, was[0], now[0], false); add(out.f, was[1], now[1], false); } else {
        const h = guess.f[id];
        if (h) { add(out.f, h[0], now[0], true); add(out.f, h[1], now[1], true); }
        add(out.f, originalName(id, now[0]), now[0], true);
      }
    });
    out.f = out.f.filter(function (r) { return !has(r.hint ? used : still, r.from); });
    const params = Object.keys(S.cur.p).map(function (id) { return S.cur.p[id]; });
    Object.keys(S.cur.p).forEach(function (id) {
      const now = S.cur.p[id];
      const was = old.p[id];
      const from = was || guess.p[id] || core.idBase(id, true);
      if (from && from !== now && !(params.indexOf(from) >= 0 && (!was || stays(old, from)))) out.p.push({ from: from, to: now, hint: !was });
    });
    return out;
  }

  /** True when a parameter still has the name it had. */
  function stays (old, name) {
    return Object.keys(S.cur.p).some(function (id) { return S.cur.p[id] === name && (!old.p[id] || old.p[id] === name); });
  }

  // ---------------------------------------------------------------------------
  // Rewriting settings
  // ---------------------------------------------------------------------------
  const PREFIX = /^(?:m|s|l|t|c|o|hl|seg|rows|cols|series):/;

  /**
   * name → its rename, or null. Also inside the keys charts build from names: 'm:Sales', 'Sales+',
   * 'Sales #2', 'Sales (2)', 'SUM(Sales) · North', and parts joined by | or a control character.
   */
  function finder (list) {
    const by = new Map(list.map(function (r) { return [r.from, r]; }));
    const long = list.slice().sort(function (a, b) { return b.from.length - a.from.length; });
    const one = function (s) {
      if (by.has(s)) return { to: by.get(s).to, hint: by.get(s).hint };
      const x = long.find(function (r) {
        return s.indexOf(r.from) === 0 && (s.indexOf(' · ', r.from.length) === r.from.length || /^(\++| #\d+| \(\d+\))$/.test(s.slice(r.from.length)));
      });
      return x ? { to: x.to + s.slice(x.from.length), hint: x.hint } : null;
    };
    const parts = function (s) {
      const whole = one(s);
      if (whole || !/[\u0001-\u0005|]/.test(s)) return whole;
      let hit = null;
      const to = s.split(/([\u0001-\u0005|])/).map(function (p) { const r = one(p); if (r) hit = r; return r ? r.to : p; }).join('');
      return hit ? { to: to, hint: hit.hint } : null;
    };
    return function (s) {
      if (typeof s !== 'string' || !s) return null;
      const r = parts(s);
      if (r) return r;
      const m = PREFIX.exec(s);
      const rest = m ? parts(s.slice(m[0].length)) : null;
      return rest ? { to: m[0] + rest.to, hint: rest.hint } : null;
    };
  }

  /** Calls fn(parent, key) for every place a path leads to. */
  function each (o, path, fn) {
    const p = path.split('.');
    const walk = function (node, i) {
      if (!node || typeof node !== 'object') return;
      const keys = p[i] === '*' ? Object.keys(node) : has(node, p[i]) ? [p[i]] : [];
      keys.forEach(function (k) { if (i === p.length - 1) fn(node, k); else walk(node[k], i + 1); });
    };
    walk(o, 0);
  }

  function moveKeys (map, find) {
    if (!isMap(map)) return false;
    const keys = Object.keys(map);
    const to = {};
    keys.forEach(function (k) {
      const r = find(k);
      if (!r || r.to === k) return;
      if (r.hint && has(map, r.to)) return; // the new name has its own settings
      to[k] = r.to;
    });
    const moving = Object.keys(to);
    if (!moving.length) return false;
    const taken = moving.map(function (k) { return to[k]; });
    const entries = keys.filter(function (k) { return has(to, k) || taken.indexOf(k) < 0; }).map(function (k) { return [has(to, k) ? to[k] : k, map[k]]; });
    keys.forEach(function (k) { delete map[k]; });
    entries.forEach(function (e) { map[e[0]] = e[1]; }); // same place in the order
    return true;
  }

  function moveValue (node, k, find) {
    const v = node[k];
    if (Array.isArray(v)) {
      let any = false;
      v.forEach(function (x, i) { const r = find(x); if (r && r.to !== x) { v[i] = r.to; any = true; } });
      return any;
    }
    const r = find(v);
    if (!r || r.to === v) return false;
    node[k] = r.to;
    return true;
  }

  /** Text rename for {…}, […] and <…>: any capitals; names the brackets can't hold are left alone. */
  function textFinder (list, bad) {
    const by = new Map();
    list.forEach(function (r) { const k = r.from.toLowerCase(); if (!by.has(k) && !bad.test(r.to)) by.set(k, r.to); });
    return by;
  }

  function fieldToken (body, by, own) {
    const m = /^(\s*(?:if\s+(?:has\s+)?)?)([\s\S]*)$/i.exec(body);
    const s = m[2];
    const low = s.toLowerCase();
    if (own.indexOf(low.split('|')[0].trim()) >= 0) return body;
    const cond = /if\s/i.test(m[1]);
    let hit = null;
    by.forEach(function (to, from) {
      if (low.indexOf(from) !== 0 || (hit && hit.length >= from.length)) return;
      const rest = low.slice(from.length);
      if (rest === '' || /^\s*(\||\.[a-z]+\s*(\||$))/.test(rest) || /^\s+$/.test(rest) || (cond && /^(\.[a-z]+)?\s*(>|<|=|!=|$)/.test(rest))) hit = from;
    });
    return hit ? m[1] + by.get(hit) + s.slice(hit.length) : body;
  }

  function moveTexts (node, r, spec) {
    const fields = textFinder(r.f, /[{}|]/);
    const params = textFinder(r.p, /[<>]/);
    if (!fields.size && !params.size) return false;
    const own = (spec.tokens || []).map(function (t) { return t.toLowerCase(); });
    let any = false;
    const fix = function (s) {
      return s.replace(/\{([^{}]+)\}|<([^<>]+)>/g, function (all, field, param) {
        if (field != null) return '{' + fieldToken(field, fields, own) + '}';
        const k = param.trim().toLowerCase();
        return params.has(k) ? '<' + params.get(k) + '>' : all;
      });
    };
    const walk = function (o) {
      Object.keys(o).forEach(function (k) {
        const v = o[k];
        if (v && typeof v === 'object') { walk(v); return; }
        if (typeof v !== 'string' || !/[{<]/.test(v) || /^\s*(data:|<svg)/i.test(v)) return;
        const s = fix(v);
        if (s !== v) { o[k] = s; any = true; }
      });
    };
    walk(node);
    return any;
  }

  /** Moves the settings to the names of now, in place. True when something moved. */
  function apply (cfg) {
    if (!isMap(cfg)) return false;
    if (!S.known && !Object.keys(S.cur.p).length) return false;
    // settings that didn't come from read() (the Format dialog's live preview) already use the names of now
    const base = S.asOf.has(cfg) ? S.asOf.get(cfg) : S.cur;
    const r = renames(base);
    S.asOf.set(cfg, joined(base, S.cur));
    if (!r.f.length && !r.p.length) return false;
    const spec = S.spec;
    const find = finder(r.f);
    const findParam = finder(r.p);
    let any = false;
    const did = function (x) { if (x) any = true; };
    (spec.keys || []).forEach(function (p) { each(cfg, p, function (o, k) { did(moveKeys(o[k], find)); }); });
    (spec.values || []).concat(COMMON.values).forEach(function (p) { each(cfg, p, function (o, k) { did(moveValue(o, k, find)); }); });
    (spec.params || []).concat(COMMON.params).forEach(function (p) { each(cfg, p, function (o, k) { did(moveValue(o, k, findParam)); }); });
    const inBrackets = textFinder(r.f, /[[\]]/);
    (spec.formulas || []).forEach(function (p) {
      each(cfg, p, function (o, k) {
        if (typeof o[k] !== 'string') return;
        const s = o[k].replace(/\[([^\]]+)\]/g, function (all, n) { const to = inBrackets.get(n.trim().toLowerCase()); return to ? '[' + to + ']' : all; });
        if (s !== o[k]) { o[k] = s; any = true; }
      });
    });
    did(moveTexts(cfg, r, spec));
    if (any) console.info('Settings followed renamed fields:', r.f.concat(r.p).map(function (x) { return x.from + ' → ' + x.to; }));
    return any;
  }

  /** Called by every config.js read(). */
  function loaded (cfg, spec) {
    S.spec = spec || {};
    try {
      S.asOf.set(cfg, saved());
      apply(cfg);
    } catch (e) { console.warn('Renamed fields: could not check', e && e.message); } // never lose the settings over this
    return cfg;
  }

  /** Moves the chart's settings and saves them in the workbook (while editing; viewers get them in memory). */
  function run () {
    const h = S.host;
    const cfg = h && h.cfg();
    if (!cfg || !apply(cfg)) return false;
    if (authoring() && !justSaved(JSON.stringify(S.cur))) {
      try { Promise.resolve(h.write(cfg)).catch(function () { /* read-only */ }); } catch (e) { /* read-only */ }
    }
    return true;
  }

  /** Saving can make Tableau reload the extension: the same names are never saved twice in a minute. */
  function justSaved (sig) {
    try {
      const k = HINTS + ':saved';
      const last = JSON.parse(root.sessionStorage.getItem(k) || 'null');
      if (last && last.sig === sig && Date.now() - last.t < 60000) return true;
      root.sessionStorage.setItem(k, JSON.stringify({ sig: sig, t: Date.now() }));
    } catch (e) { /* ignore */ }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Chart side
  // ---------------------------------------------------------------------------
  /** A short number for a column's values, '' when it has none. In memory only. */
  function print (cells) {
    let h = 5381;
    let n = 0;
    cells.forEach(function (c) {
      const v = c ? c.value : null;
      const s = v == null || v === '%null%' ? '' : v instanceof Date ? String(v.getTime()) : String(v);
      if (s) n++;
      for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
      h = ((h * 33) ^ 31) >>> 0;
    });
    return n ? n + ':' + h : '';
  }

  /** The fields of the Marks card and the measures behind Measure Names: { names, list: [{ slot, id, print }] }. */
  function inventory (fields, table) {
    const names = {};
    const list = [];
    const edit = authoring();
    const rows = (table && table.data) || [];
    const columns = (table && table.columns) || [];
    const taken = [];
    Object.keys(fields || {}).forEach(function (slot) {
      (Array.isArray(fields[slot]) ? fields[slot] : fields[slot] ? [fields[slot]] : []).forEach(function (x) {
        const f = x && x.field && !x.name ? x.field : x; // line-chart: { field, tile }
        if (!f) return;
        const col = core.findColumn(table, f, taken) || core.findColumn(table, f, []);
        const name = String(f.name || f.fieldName || f.caption || (col && col.fieldName) || ''); // a pill can come with only its id
        if (!name || /^measure (names|values)$/i.test(name)) return;
        const id = String(f.id || f.fieldId || (col && col.fieldId) || 'name:' + name);
        if (col) {
          taken.push(col);
          if (core.norm(col.fieldName) !== core.norm(name)) S.alias.set(col, forms(name).map(function (n) { return n.toLowerCase(); }));
        }
        names[id] = [name, col ? String(col.fieldName) : name];
        list.push({ slot: slot, id: id, print: edit && col ? print(rows.map(function (r) { return r[col.index]; })) : '' });
      });
    });
    const mn = columns.find(function (c) { return /^measure names$/i.test(String(c.fieldName || '')); });
    const mv = columns.find(function (c) { return /^measure values$/i.test(String(c.fieldName || '')); });
    if (mn && mv) {
      const by = new Map();
      rows.forEach(function (r) {
        const c = r[mn.index];
        const text = c && (c.formattedValue != null && c.formattedValue !== '%null%' ? c.formattedValue : c.value);
        if (text == null || text === '%null%') return;
        const id = isId(c.value) ? c.value : 'name:' + text;
        if (!by.has(id)) by.set(id, { text: String(text), cells: [] });
        by.get(id).cells.push(r[mv.index]);
      });
      by.forEach(function (m, id) {
        names[id] = [names[id] ? names[id][0] : m.text, m.text];
        list.push({ slot: 'measure names', id: id, print: edit ? print(m.cells) : '' });
      });
    }
    return { names: names, list: list };
  }

  function isId (v) { return typeof v === 'string' && /^\[.+\]\.\[.+\]$/.test(v); }

  /** A pill renamed on the shelf: one field left a tile, one with the same values came to it. */
  function link (list) {
    const prev = S.seen;
    S.seen = list;
    if (!prev) return;
    const gone = prev.filter(function (a) { return a.print && !list.some(function (b) { return b.id === a.id; }); });
    const come = list.filter(function (b) { return b.print && !prev.some(function (a) { return a.id === b.id; }); });
    come.forEach(function (b) {
      const same = function (x) { return x.slot === b.slot && x.print === b.print; };
      const from = gone.filter(same);
      if (from.length === 1 && come.filter(same).length === 1) S.links[b.id] = from[0].id;
    });
  }

  /**
   * After every read of the worksheet, before drawing. o: { cfg: () => settings, write (cfg), fields: what the
   * Marks card holds ({ tile: [field] }), table: summary data }. True when settings moved.
   */
  function follow (o) {
    S.host = { cfg: o.cfg, write: o.write };
    try {
      const inv = inventory(o.fields, o.table);
      link(inv.list);
      S.cur.f = inv.names;
      S.known = true;
      if (root.ExtText) root.ExtText._state.model = null; // {New name} works too when the data still has the old one
      const moved = run();
      keepHints();
      return moved;
    } catch (e) {
      console.warn('Renamed fields: could not check', e && e.message); // the chart still draws
      return false;
    }
  }

  /** Parameters as Tableau lists them ([{ id, name }]). True when settings moved. */
  function setParams (list) {
    (list || []).forEach(function (p) { if (p && p.id && p.name) S.cur.p[String(p.id)] = String(p.name); });
    const moved = run();
    keepHints();
    return moved;
  }

  /** False when fields remembered by the browser have other names than the workbook's: ask the Marks card. */
  function agrees (fields) {
    const n = saved();
    if (!n) return true;
    return Object.keys(fields).every(function (slot) {
      return !Array.isArray(fields[slot]) || fields[slot].every(function (f) { return !f || !has(n.f, f.id) || !f.name || n.f[f.id][0] === f.name; });
    });
  }

  /** The name of a Measure Names cell as the pill has it (one side can still show the old name). */
  function measureName (cell) {
    if (!cell) return '';
    const f = isId(cell.value) && has(S.cur.f, cell.value) ? S.cur.f[cell.value] : null;
    return f ? f[0] : cell.formattedValue || cell.value;
  }

  function aliasOf (column) { return S.alias.get(column) || []; }

  // ---------------------------------------------------------------------------
  // Format dialog: it can't read the worksheet, the chart sends the names
  // ---------------------------------------------------------------------------
  function info () { return S.known ? copy(S.cur) : null; }

  function fromInfo (o) {
    const n = o ? parse(JSON.stringify(o)) : null;
    if (!n) return;
    S.cur = n;
    S.known = true;
  }

  const api = {
    KEY: KEY, loaded: loaded, stamp: stamp, follow: follow, setParams: setParams, agrees: agrees,
    measureName: measureName, aliasOf: aliasOf, info: info, fromInfo: fromInfo, _state: S
  };
  root.ExtFields = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
