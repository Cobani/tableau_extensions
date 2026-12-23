'use strict';

/**
 * ExtZones — paints the background of a plot by a field: one coloured zone per run of neighbouring
 * points / bars that have the same value (a phase, a season, a campaign, weekday / weekend…).
 * Used by line-chart and bar-chart; tested in tests/zones.test.js.
 *
 * The field sits on Tableau's own Detail or Tooltip tile, or on the axis tile, and is picked in
 * Format → Background. (Tableau allows four custom tiles and bar-chart uses all four; without a new
 * tile the manifest stays the same, so nobody has to re-add the extension.)
 *
 * Settings, in each chart's DEFAULTS as `background`:
 *   { field: pill name ('' = off), opacity: %, colors: { value: '#hex' | 'none' }, tooltip,
 *     labels: { show, position: below | top | bottom, size, weight, color } }
 *   line-chart also has `edge`: middle (between two points) | start (at a zone's first point).
 *
 * Chart side: isZoneField, textOf, count / top, find, order, runs, colorOf, belowRoom, draw.
 * Dialog side: buildTab.
 */
(function (root) {
  const COLORS = ['#68707D', '#EB644C', '#1A89FF', '#2E9E6A', '#FFB914', '#7A5195', '#4FC4D9', '#B8428B'];
  const MAX_VALUES = 40; // values listed in the Format dialog

  /** True for a field that has categories to paint: any dimension, or a measure that is text (e.g. ATTR). */
  function isZoneField (field, numeric) {
    const role = String((field && field.role) || '').toLowerCase();
    if (role === 'dimension' || !numeric) return true;
    if (role === 'measure') return false;
    return !/^(SUM|AVG|MIN|MAX|CNT|CNTD|COUNT|COUNTD|MEDIAN|AGG|STDEV|STDEVP|VAR|VARP|PCT\d+)\(/i.test(String((field && field.name) || ''));
  }

  /** A cell's text, or null for Null / empty (those points get no colour). */
  function textOf (cell) {
    if (!cell || cell.value === '%null%') return null;
    const t = cell.formattedValue != null ? String(cell.formattedValue) : cell.value == null ? '' : String(cell.value);
    return t.trim() === '' || t === 'Null' || t === '%null%' ? null : t;
  }

  /** Counts one row's value into `map` (one map per point, so a point with several values can be settled). */
  function count (map, text) {
    if (text != null) map.set(text, (map.get(text) || 0) + 1);
    return map;
  }

  /** The value most rows of a point have (a tie: the first one seen), or null. */
  function top (map) {
    let best = null;
    let n = 0;
    if (map) map.forEach(function (c, v) { if (c > n) { best = v; n = c; } });
    return best;
  }

  /** The picked field among the ones on the sheet, or null (off, or no longer on the sheet). */
  function find (fields, bg) {
    return bg && bg.field ? (fields || []).find(function (f) { return f.key === bg.field; }) || null : null;
  }

  /** Distinct values in the order given, without nulls: their position picks the automatic colour. */
  function order (values) {
    return Array.from(new Set((values || []).filter(function (v) { return v != null; })));
  }

  /** Neighbouring equal values → [{ value, i0, i1 }]; nulls end a run and make none. */
  function runs (values) {
    const out = [];
    values.forEach(function (v, i) {
      if (v == null) return;
      const last = out[out.length - 1];
      if (last && last.value === v && last.i1 === i - 1) last.i1 = i;
      else out.push({ value: v, i0: i, i1: i });
    });
    return out;
  }

  /** Colour of a value: its own, else the next automatic one; null when switched off. */
  function colorOf (bg, value, list) {
    const own = Object.prototype.hasOwnProperty.call(bg.colors || {}, value) ? bg.colors[value] : null;
    if (own === 'none') return null;
    return root.ExtCore.normalizeHex(own) || COLORS[Math.max(0, list.indexOf(value)) % COLORS.length];
  }

  /** Height to keep free under the plot for the zone names (0 = none there). */
  function belowRoom (bg) {
    return bg.labels.show && bg.labels.position === 'below' ? (Number(bg.labels.size) || 11) + 8 : 0;
  }

  /**
   * Draws the zones. o: { bg, zones: [{ value, color, a, b }] (px along the axis), vert (axis runs
   * left to right), lo, hi (px across it), below (y where names under the plot start, null = no
   * room there), back / front (groups), node (tag, attrs, text), ellipsize (text, width, size, weight, family), family }
   */
  function draw (o) {
    const L = o.bg.labels;
    const size = Number(L.size) || 11;
    const opacity = Math.max(0, Math.min(100, Number(o.bg.opacity) || 0)) / 100;
    o.zones.forEach(function (z) {
      if (!z.color) return;
      // whole pixels: neighbouring zones share an edge without a light or dark seam
      const a = Math.round(z.a);
      const len = Math.max(0, Math.round(z.b) - a);
      const across = Math.max(0, o.hi - o.lo);
      o.back.appendChild(o.node('rect', Object.assign({ class: 'bg-zone', fill: z.color, 'fill-opacity': opacity },
        o.vert ? { x: a, y: o.lo, width: len, height: across } : { x: o.lo, y: a, width: across, height: len })));
      if (!L.show) return;
      const attrs = { class: 'bg-zone-name', 'font-size': size, 'font-weight': L.weight, fill: L.color,
        'font-family': root.ExtCore.fontStack(o.family), 'pointer-events': 'none' };
      let room = len - 6;
      if (o.vert) {
        if (L.position === 'below' && o.below == null) return;
        Object.assign(attrs, { x: a + len / 2, 'text-anchor': 'middle',
          y: L.position === 'below' ? o.below + size : L.position === 'bottom' ? o.hi - 5 : o.lo + size + 3 });
      } else {
        // horizontal bars: at the end of the zone ("bottom": at the axis), there is no "under the chart" per zone
        if (len < size + 4) return;
        const atAxis = L.position === 'bottom';
        room = across * 0.4;
        Object.assign(attrs, { x: atAxis ? o.lo + 6 : o.hi - 6, y: a + size + 3, 'text-anchor': atAxis ? 'start' : 'end' });
      }
      const text = room > size ? o.ellipsize(z.value, room, size, L.weight, o.family) : '';
      if (text.replace(/…/g, '').length < Math.min(2, z.value.length)) return; // too narrow to say anything
      o.front.appendChild(o.node('text', attrs, text));
    });
  }

  /** What the Format dialog needs: every field that can be picked, with its values. */
  function dialogInfo (fields) {
    return (fields || []).map(function (f) {
      return { key: f.key, name: f.name, tile: f.tile, total: f.list.length, values: f.list.slice(0, MAX_VALUES) };
    });
  }

  /**
   * The Background tab. d: { kit, get, set, fields (dialogInfo), rebuild, edge (line chart), horizontal (bars) }
   */
  function buildTab (p, d) {
    const D = root.ExtDialog;
    const K = d.kit;
    const bg = d.get('background');
    const fields = d.fields || [];
    const cur = find(fields, bg);

    const g = D.group(p, 'Color the background by a field');
    const options = [['', 'None']].concat(fields.map(function (f) { return [f.key, f.name + ' (' + f.tile + ')']; }));
    if (bg.field && !cur) options.push([bg.field, bg.field + ' (not on the sheet)']);
    g.appendChild(K.selectRow('Field', 'background.field', options, null, d.rebuild));
    g.appendChild(D.help('Drop a field with a few values, such as a phase, season or campaign, on Tableau’s Detail tile, then pick it here. ' +
      'Neighbors with the same value share one colored zone. If one position has several values, the most frequent one is used.'));
    if (!bg.field) return;
    if (!cur) { g.appendChild(D.help('This field is no longer on the Marks card, so nothing is painted.')); return; }
    g.appendChild(K.rangeRow('Opacity', 'background.opacity', 0, 100, 1, '%'));
    if (d.edge) {
      g.appendChild(K.segRow('A zone starts', 'background.edge', [['middle', 'Between points'], ['start', 'At its first point']]));
    }
    g.appendChild(K.checkboxRow('Show in the tooltip', 'background.tooltip'));

    const gc = D.group(p, 'Colors');
    cur.values.forEach(function (value) {
      const path = ['background', 'colors', value];
      const auto = colorOf({ colors: {} }, value, cur.values);
      const shown = colorOf(bg, value, cur.values);
      const r = K.row(value, path);
      const on = D.h('input', { type: 'checkbox', checked: !!shown, title: 'Paint this value' });
      const color = D.h('input', { type: 'color', value: shown || auto, disabled: !shown, title: 'Color of ' + value });
      on.addEventListener('change', function () { color.disabled = !on.checked; d.set(path, on.checked ? color.value.toUpperCase() : 'none'); });
      color.addEventListener('input', function () { d.set(path, color.value.toUpperCase()); });
      r.appendChild(D.h('div', { className: 'inline' }, [on, color]));
      gc.appendChild(r);
    });
    if (!cur.values.length) gc.appendChild(D.help('This field has no values here.'));
    if (cur.total > cur.values.length) gc.appendChild(D.help('The first ' + cur.values.length + ' of ' + cur.total + ' values. The others take the automatic colors.'));

    const gl = D.group(p, 'Zone names');
    gl.appendChild(K.checkboxRow('Show names', 'background.labels.show', d.rebuild));
    if (!bg.labels.show) return;
    gl.appendChild(K.selectRow('Place', 'background.labels.position', d.horizontal
      ? [[bg.labels.position === 'top' ? 'top' : 'below', 'At the end of the bars'], ['bottom', 'At the axis']]
      : [['below', 'Under the chart'], ['top', 'Inside, at the top'], ['bottom', 'Inside, at the bottom']]));
    gl.appendChild(K.numberRow('Size (px)', 'background.labels.size', 6, 24, 1));
    gl.appendChild(K.selectRow('Weight', 'background.labels.weight', D.WEIGHTS));
    gl.appendChild(K.colorRow('Color', 'background.labels.color'));
    gl.appendChild(D.help('A name is shortened to fit its zone and left out where the zone is too narrow.'));
  }

  const api = {
    COLORS: COLORS, isZoneField: isZoneField, textOf: textOf, count: count, top: top, find: find, order: order, runs: runs,
    colorOf: colorOf, belowRoom: belowRoom, draw: draw, dialogInfo: dialogInfo, buildTab: buildTab
  };
  root.ExtZones = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
