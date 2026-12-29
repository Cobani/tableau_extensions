'use strict';

/**
 * Format dialog for the Data Table extension ("Format Extension" on the
 * Marks card, or the table's right-click menu).
 *
 * Every change is saved straight away (debounced), so the table behind the
 * dialog updates live. Cancel restores what was stored on open.
 * The table passes its fields as the dialog payload,
 * because a dialog can't read the worksheet.
 *
 * The Icon, Title & text, Numbers, Card and Presets tabs are the Bar Chart's
 * (Icon and Title & text come from KPI Card; Card from Waterfall).
 */
(function () {
  var cfg = null;
  var original = null;
  var saveTimer = null;
  var hist = null; // undo / redo steps (shared/dialog.js)
  var activeTab = 'columns';
  var shapeIndex = null;
  var info = { fields: [], focus: null };

  var WEIGHTS = ExtDialog.WEIGHTS;

  // Controls shared by every Format dialog: shared/dialog.js.
  const kit = ExtDialog.kit({
    get: get,
    set: set,
    fonts: Dt.FONTS,
    textNullAsEmpty: true,
    selectFirstIfMissing: true
  });
  const h = ExtDialog.h, P = ExtDialog.P, group = ExtDialog.group, help = ExtDialog.help,
    escapeHtml = ExtDialog.escapeHtml, blobToIconDataUrl = ExtDialog.blobToIconDataUrl,
    setStatus = ExtDialog.setStatus, baseUrl = ExtDialog.baseUrl, copyText = ExtDialog.copyText,
    download = ExtDialog.download, getAt = ExtDialog.getAt, setAt = ExtDialog.setAt, delAt = ExtDialog.delAt;
  const row = kit.row, textRow = kit.textRow, numberRow = kit.numberRow, rangeRow = kit.rangeRow,
    checkboxRow = kit.checkboxRow, selectRow = kit.selectRow, segRow = kit.segRow, colorRow = kit.colorRow,
    unitRow = kit.unitRow, fontFamilyRow = kit.fontFamilyRow, fontRows = kit.fontRows;
  var TABS = [
    { id: 'icon', label: 'Icon', build: buildIconTab, keys: ['icon'] },
    { id: 'text', label: 'Title & text', build: buildTextTab, keys: ['title', 'explanation'] },
    { id: 'columns', label: 'Columns', build: buildColumnsTab, keys: ['columns', 'order'] },
    { id: 'rows', label: 'Rows', build: buildRowsTab, keys: ['rows'] },
    { id: 'headers', label: 'Headers', build: buildHeadersTab, keys: ['headers'] },
    { id: 'expand', label: 'Expand', build: buildExpandTab, keys: ['expand'] },
    { id: 'totals', label: 'Total row', build: buildTotalsTab, keys: ['totals'] },
    { id: 'sort', label: 'Sort & filter', build: buildSortTab, keys: ['sort', 'interaction.sort', 'interaction.filter', 'interaction.resize'] },
    { id: 'tooltip', label: 'Tooltip & actions', build: buildTooltipTab, keys: ['tooltip', 'interaction'] },
    { id: 'export', label: 'Export', build: buildExportTab, keys: ['export'] },
    { id: 'numbers', label: 'Numbers', build: buildNumbersTab, keys: ['numbers', 'format'] },
    { id: 'card', label: 'Card', build: buildCardTab, keys: ['card', 'data'] },
    { id: 'params', label: 'Parameters', build: buildParamsTab, keys: ['paramControls'] },
    { id: 'presets', label: 'Presets', build: buildPresetsTab, keys: [] }
  ];

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init () {
    return tableau.extensions.initializeDialogAsync().then(function (payload) {
      ExtText.readPayload(payload); // fields and parameters for the title / explanation
      try {
        var p = JSON.parse(payload || '{}');
        Object.keys(info).forEach(function (k) { if (p[k] != null) info[k] = p[k]; });
      } catch (e) { /* opened without payload */ }

      cfg = Dt.read();
      original = Dt.clone(cfg);

      if (info.focus && info.focus.tab) activeTab = info.focus.tab;

      buildTabs();
      hist = ExtDialog.history({
        snapshot: function () { return JSON.stringify(cfg); },
        restore: function (json) { cfg = JSON.parse(json); changed(); buildTabs(); }
      });
      ExtDialog.footerTools({ history: hist, footer: document.querySelector('.footer') });
      ExtDialog.search({
        tabs: document.getElementById('tabs'),
        container: document.getElementById('panels'),
        getTabs: function () { return TABS; },
        openTab: function (id) { activeTab = id; buildTabs(); }
      });
      document.getElementById('cancel').addEventListener('click', function () {
        cfg = original;
        flush().then(close);
      });
      document.getElementById('done').addEventListener('click', function () { flush().then(close); });
      document.getElementById('reset-tab').addEventListener('click', resetTab);
    }).catch(function (err) {
      console.error('Data Table dialog failed to initialize:', err);
    });
  }

  function buildTabs () {
    var nav = document.getElementById('tabs');
    var panels = document.getElementById('panels');
    var scroll = panels.scrollTop;
    nav.innerHTML = '';
    panels.innerHTML = '';

    TABS.forEach(function (tab) {
      var b = h('button', { className: 'tab', type: 'button', role: 'tab', textContent: tab.label });
      b.setAttribute('aria-selected', String(tab.id === activeTab));
      b.addEventListener('click', function () { activeTab = tab.id; panels.scrollTop = 0; buildTabs(); });
      nav.appendChild(b);

      var panel = h('section', { className: 'panel', role: 'tabpanel' });
      panel.hidden = tab.id !== activeTab;
      if (!panel.hidden) tab.build(panel);
      panels.appendChild(panel);
    });
    panels.scrollTop = scroll;
  }

  function rebuild () { buildTabs(); }

  /** Parameters shown as controls in the chart (shared/params-dialog.js). */
  function buildParamsTab (p) {
    ExtParamsTab.build(p, { config: Dt, settings: function () { return cfg.paramControls; }, changed: changed, rebuild: buildTabs });
  }

  function resetTab () {
    var tab = TABS.find(function (t) { return t.id === activeTab; });
    tab.keys.forEach(function (k) {
      var path = k.split('.');
      var def = path.reduce(function (o, x) { return o == null ? undefined : o[x]; }, Dt.DEFAULTS);
      var last = path.pop();
      var tgt = path.reduce(function (o, x) { return o[x]; }, cfg);
      tgt[last] = Dt.clone(def);
    });
    changed();
    buildTabs();
  }

  // ---------------------------------------------------------------------------
  // Number format editor (KPI Card "Big number" options + Waterfall signs)
  // ---------------------------------------------------------------------------
  function fmtRows (g, base, opts) {
    opts = opts || {};
    var fmtRow = selectRow('Number format', P(base, 'scale'), [
      ['short', 'Short, three digits (820M, 1.21B)'], ['dynamic', 'Dynamic (K / M / B)'], ['K', 'Thousands (K)'], ['M', 'Millions (M)'],
      ['B', 'Billions (B)'], ['none', 'Full number'],
      ['percent', 'Percentage (%)'], ['percentDynamic', 'Percentage, dynamic (K / M / B %)'],
      ['workbook', 'Workbook format']
    ]);
    fmtRow.querySelector('select').addEventListener('change', rebuild);
    g.appendChild(fmtRow);
    var scale = get(P(base, 'scale'));
    if (scale === 'percent' || scale === 'percentDynamic') {
      g.appendChild(checkboxRow('Value is a 0–1 ratio', P(base, 'pctFromRatio')));
      g.appendChild(help('On: 0.4523 → 45.23%. Off: 45.23 → 45.23%.'));
    }
    if (scale === 'workbook') g.appendChild(help('Uses Tableau’s format when a cell is a single value; totals fall back to Dynamic.'));
    if (scale === 'short') g.appendChild(help('Numbers below 10,000 are written in full; decimals only for those that are not whole.'));
    g.appendChild(numberRow('Decimal places', P(base, 'decimals'), 0, 6, 1));
    g.appendChild(checkboxRow('Thousands separator', P(base, 'thousands')));
    g.appendChild(unitRow('Unit', P(base, 'unit'), 'e.g. SAR, M, %'));
    g.appendChild(selectRow('Unit position', P(base, 'unitPosition'), [['suffix', 'After number'], ['prefix', 'Before number']]));
    g.appendChild(checkboxRow('Space before / after unit', P(base, 'unitSpace')));
    if (!opts.noSign) g.appendChild(checkboxRow('“+” on positive values', P(base, 'plusSign')));
    g.appendChild(selectRow('Negative numbers', P(base, 'negStyle'), [['minus', '−201.4'], ['hyphen', '-201.4'], ['paren', '(201.4)']]));
    var sample = h('div', { className: 'sample' });
    var upd = function () {
      var f = get(base);
      sample.textContent = 'Preview: ' + Dt.formatNumber(1284500, f, { signed: true }) + '   ' + Dt.formatNumber(262.1, f, { signed: true }) +
        '   ' + Dt.formatNumber(-45200, f, { signed: true }) + '   ' + Dt.formatNumber(0.4523, f, { signed: true });
    };
    upd();
    g.addEventListener('input', upd);
    g.addEventListener('change', upd);
    g.appendChild(sample);
  }


  function note (g, html) { var n = h('p', { className: 'note' }); n.innerHTML = html; g.appendChild(n); return n; }

  /** Font rows plus capitals / letter spacing (header and total label styles). */
  function textStyleRows (g, base) {
    fontRows(g, base);
    g.appendChild(checkboxRow('Capitals', P(base, 'upper')));
    g.appendChild(numberRow('Letter spacing', P(base, 'letterSpacing'), 0, 40, 1));
  }


  // ---------------------------------------------------------------------------
  // Columns tab: the list of columns, and everything about the one picked
  // ---------------------------------------------------------------------------
  var ui = { sel: '', scroll: 0 };

  function fieldInfo (key) { return info.fields.find(function (f) { return f.key === key; }) || null; }
  function colCfg (key) { return Dt.columnCfg(cfg, key); }
  function fieldLabel (key) { return colCfg(key).label || key; }

  /** What the chart will make of the current settings (the same code: model.js). */
  function layout () { return DtModel.columns({ fields: info.fields }, cfg); }

  function buildColumnsTab (p) {
    var g = group(p, 'Columns');
    if (!info.fields.length) {
      g.appendChild(help('Drop dimensions and measures on the Columns tile first, then open this window again.'));
      return;
    }
    if (info.focus && info.focus.item) { ui.sel = info.focus.item; info.focus = null; }
    if (!fieldInfo(ui.sel)) ui.sel = info.fields[0].key;
    var L = layout();
    g.appendChild(help('In table order. Click a column to change it below. The eye hides or shows it.'));
    var box = h('div', { className: 'memberlist collist' });
    L.all.forEach(function (key, i) { box.appendChild(fieldRow(L, key, i)); });
    g.appendChild(box);
    if (info.fields.some(function (f) { return colCfg(f.key).width > 0; })) {
      var bw = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Reset all column widths', title: 'Every column as wide as its content needs' });
      bw.style.marginTop = '8px';
      bw.addEventListener('click', function () { Object.keys(cfg.columns).forEach(function (k) { if (cfg.columns[k]) delete cfg.columns[k].width; }); changed(); rebuild(); });
      g.appendChild(bw);
    }
    box.addEventListener('scroll', function () { ui.scroll = box.scrollTop; });
    var keep = ui.scroll;
    setTimeout(function () { box.scrollTop = keep; }, 0); // the list is redrawn after every click: stay where it was
    var rest = info.fields.filter(function (f) { return f.tile !== 'columns'; });
    if (rest.length) {
      g.appendChild(h('div', { className: 'help listhead', textContent: 'Fields on the other tiles' }));
      var b2 = h('div', { className: 'memberlist' });
      rest.forEach(function (f) { b2.appendChild(fieldRow(L, f.key, -1)); });
      g.appendChild(b2);
    }
    buildColumnCard(p, L, ui.sel);
  }

  function fieldRow (L, key, i) {
    var f = fieldInfo(key);
    var c = colCfg(key);
    var shown = L.cols.some(function (x) { return x.key === key; });
    var r = h('div', { className: 'member mrow' + (key === ui.sel ? ' is-sel' : '') + (shown || i < 0 ? '' : ' is-off') });
    r.appendChild(h('span', { className: 'mslot', textContent: f.role === 'measure' ? '#' : f.date ? '◷' : 'Abc' }));
    r.appendChild(h('span', { className: 'mname' }, [h('span', { textContent: c.label || f.name }), h('span', { className: 'src', textContent: c.label ? '  ' + f.name : '' })]));
    var right = h('span', { className: 'inline' });
    var badge = function (t, title) { right.appendChild(h('span', { className: 'badge', textContent: t, title: title || '' })); };
    if (L.usedBy[key]) badge('in ' + fieldLabel(L.usedBy[key]), 'Used by this column');
    var col = L.cols.find(function (x) { return x.key === key; });
    if (col && col.levels.length) badge(col.levels.length + (col.levels.length === 1 ? ' sub-level' : ' sub-levels'));
    if (col && c.display !== 'text') badge({ marker: 'Marker', pill: 'Pill', bar: 'Bar' }[c.display]);
    if (f.role === 'measure' && !c.roll && f.warn) right.appendChild(h('span', { className: 'warn', textContent: '⚠', title: warnText(f) }));
    if (i >= 0) {
      var btn = function (t, title, on, fn) {
        var b = h('button', { type: 'button', className: 'mini', textContent: t, title: title, disabled: !on });
        b.addEventListener('click', function (e) { e.stopPropagation(); fn(); changed(); rebuild(); });
        right.appendChild(b);
      };
      var move = function (d) { return function () { var o = L.all.slice(); o.splice(i, 1); o.splice(i + d, 0, key); cfg.order = o; }; };
      btn('▲', 'Move left', i > 0, move(-1));
      btn('▼', 'Move right', i < L.all.length - 1, move(1));
      btn(shown ? '👁' : '–', shown ? 'Hide this column' : 'Show this column', true, function () { set(['columns', key, 'show'], shown ? 'no' : 'yes'); });
    }
    r.appendChild(right);
    r.addEventListener('click', function () { ui.sel = key; rebuild(); });
    return r;
  }

  function warnText (f) {
    return f.agg === 'AGG' ? 'A calculation: rows made of several marks and the total stay empty until you pick how it adds up'
      : /AVG|MEDIAN/.test(f.agg) ? 'An average of averages: pick Weighted average for an exact total' : 'Distinct counts can’t be added up exactly';
  }

  function options (list, none) { return [['', none]].concat(list.map(function (f) { return [f.key, fieldLabel(f.key)]; })); }

  function buildColumnCard (p, L, key) {
    var f = fieldInfo(key);
    var c = colCfg(key);
    var at = function (rest) { return P(['columns', key], rest); };
    var isCol = f.tile === 'columns';
    var others = info.fields.filter(function (x) { return x.key !== key; });
    var dims = others.filter(function (x) { return x.role === 'dim'; });
    var nums = others.filter(function (x) { return x.role === 'measure'; });
    var measure = f.role === 'measure';

    var g = group(p, fieldLabel(key));
    g.appendChild(textRow('Name', at('label'), f.name));
    if (isCol) {
      g.appendChild(selectRow('Show', at('show'), [['auto', 'Automatic'], ['yes', 'Always'], ['no', 'Never']], null, rebuild));
      if (c.show === 'auto' && L.usedBy[key]) g.appendChild(help('Hidden, because it is shown inside “' + fieldLabel(L.usedBy[key]) + '”. Choose Always to give it its own column too.'));
      g.appendChild(selectRow('Display as', at('display'), Dt.DISPLAYS.filter(function (d) { return d[0] === 'text' || (measure ? d[0] === 'bar' : d[0] !== 'bar'); }), null, rebuild));
      if (c.display === 'marker') g.appendChild(segRow('Marker', at('marker'), [['square', 'Square'], ['dot', 'Dot']]));
      if (c.display === 'bar') {
        g.appendChild(colorRow('Bar color', at('bar.color')));
        g.appendChild(colorRow('Negative bar color', at('bar.negColor')));
        g.appendChild(numberRow('Longest bar (px)', at('bar.width'), 4, 400, 1));
        g.appendChild(numberRow('Bar height (px)', at('bar.height'), 2, 40, 1));
        g.appendChild(numberRow('Value of the longest bar', at('bar.max'), 0, 1e15, 0.01));
        g.appendChild(help('0 = the largest value shown.'));
      }
      g.appendChild(segRow('Align', at('align'), [['auto', 'Auto'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
      g.appendChild(numberRow('Width (px)', at('width'), 0, 1200, 1));
      g.appendChild(help('0 = as wide as its content needs. You can also drag the column’s right edge in the table, or double-click it to fit the content.'));
      g.appendChild(checkboxRow('Wrap what doesn’t fit', at('wrap')));
      g.appendChild(help(measure ? 'The header goes on to more lines when the column is too narrow. Numbers are never broken up: they end in “…”.' : 'Text and header go on to more lines when the column is too narrow. Off: they end in “…”.'));
      g.appendChild(selectRow('Weight', at('weight'), [[0, 'Automatic']].concat(WEIGHTS)));
      optColorRow(g, 'Text color', at('color'), cfg.rows.text.color);
      g.appendChild(checkboxRow('Italic', at('italic')));
      g.appendChild(textRow('Empty values', at('emptyText'), measure ? 'e.g. running, –' : 'Null'));
      g.appendChild(checkboxRow('Sort from the header', at('sortable')));
      g.appendChild(checkboxRow('Filter list in the header', at('filterable')));
    }

    if (f.date) {
      var gd = group(p, 'Date');
      gd.appendChild(selectRow('Date format', at('dateFormat'), Dt.DATE_FORMATS));
    }

    if (isCol && !measure) buildLevels(p, L, key, dims);
    if (isCol && !measure && (c.display === 'marker' || c.display === 'pill')) buildColors(p, f, c, at);

    if (isCol) {
      var g2 = group(p, 'Second value in the same cell');
      g2.appendChild(selectRow('Field', at('second.field'), options(others, 'None'), null, rebuild));
      g2.appendChild(help('Writes another field next to this one: a name and its code, a rate and (its base), a start and an end date.'));
      if (c.second.field) {
        g2.appendChild(textRow('Text before it', at('second.before'), 'e.g. ( or – '));
        g2.appendChild(textRow('Text after it', at('second.after'), 'e.g. )'));
        g2.appendChild(checkboxRow('Same style as the value', at('second.same'), rebuild));
        if (!c.second.same) g2.appendChild(checkboxRow('On its own line', at('second.below')));
        g2.appendChild(help('Its number or date format is set on that field: click it in the list above.'));
      }
      var g3 = group(p, 'Symbol after the value');
      g3.appendChild(selectRow('When', at('symbol.field'), options(others, 'Never'), null, rebuild));
      if (c.symbol.field) {
        g3.appendChild(textRow('is', at('symbol.values'), 'e.g. Cancelled, Failed'));
        g3.appendChild(help('One value, or several separated by commas.'));
        g3.appendChild(textRow('Symbol', at('symbol.text'), '✕'));
        optColorRow(g3, 'Color', at('symbol.color'), cfg.rows.text.color);
      }
    }

    if (measure) {
      var g4 = group(p, 'Totals');
      var auto = Dt.ROLLUPS.find(function (r) { return r[0] === f.roll; });
      g4.appendChild(selectRow('Add up as', at('roll'), [['', 'Automatic: ' + (auto ? auto[1].toLowerCase() : 'sum')]].concat(Dt.ROLLUPS), null, rebuild));
      if (!c.roll && f.warn) g4.appendChild(h('div', { className: 'help is-warn', textContent: warnText(f) + '.' }));
      g4.appendChild(help('Used by the total row and by every row that holds several marks (a row with sub-levels). A row that is a single mark shows Tableau’s own value.'));
      if (c.roll === 'wavg') g4.appendChild(selectRow('Weight', at('w'), options(nums, 'Pick a measure')));
      if (c.roll === 'ratio') {
        g4.appendChild(selectRow('Numerator', at('num'), options(nums, 'Pick a measure')));
        g4.appendChild(selectRow('Denominator', at('den'), options(nums, 'Pick a measure')));
      }
      if (c.roll === 'formula') {
        g4.appendChild(ExtFormula.editor({
          value: c.formula, fields: nums.map(function (x) { return x.name; }),
          onChange: function (t) { set(at('formula'), t); }
        }));
      }
      if (isCol) g4.appendChild(checkboxRow('Show in the total row', at('total')));

      var g5 = group(p, 'Number format');
      g5.appendChild(segRow('Format', at('format'), [['auto', 'Automatic'], ['numbers', 'Numbers tab'], ['custom', 'Custom']], function () {
        if (colCfg(key).format === 'custom' && !colCfg(key).fmt) {
          var s = Dt.guessFormat(f.samples);
          set(at('fmt'), Dt.clone(s && (s.scale !== 'none' || s.unit) ? s : cfg.format));
        }
        rebuild();
      }));
      if (c.format === 'auto') g5.appendChild(help('Percentages, currency and units are written like in Tableau; other numbers as on the Numbers tab.'));
      if (c.format === 'custom') fmtRows(g5, at('fmt'));
    }
  }

  /** A color that can be left automatic: a tick, then the picker. */
  function optColorRow (g, label, path, start) {
    var r = row(label);
    var on = !!get(path);
    var ck = h('input', { type: 'checkbox', title: 'Own color' });
    ck.checked = on;
    ck.addEventListener('change', function () { set(path, ck.checked ? start : ''); rebuild(); });
    var wrap = h('div', { className: 'inline' }, [ck]);
    if (on) wrap.appendChild(colorRow('', path).querySelector('.inline'));
    else wrap.appendChild(h('span', { className: 'help preset-inline-help', textContent: 'Automatic' }));
    r.appendChild(wrap);
    g.appendChild(r);
  }

  /** Hierarchy: the dimensions this column opens into, outermost first. */
  function buildLevels (p, L, key, dims) {
    var g = group(p, 'Hierarchy');
    var c = colCfg(key);
    var col = L.cols.find(function (x) { return x.key === key; });
    var now = c.levels || (col ? col.levels.map(function (i) { return info.fields[i].key; }) : []);
    g.appendChild(help('Rows of this column get an arrow that opens the next level under them, with every measure worked out for it. Outermost level first, e.g. Region, then Store. Any column with text or dates can have its own.'));
    var save = function (list) { set(['columns', key, 'levels'], list); rebuild(); };
    var box = h('div', { className: 'dimlist' });
    box.appendChild(h('div', { className: 'dimitem lv0' }, [h('span', { className: 'dimname', textContent: fieldLabel(key) })]));
    now.forEach(function (l, i) {
      var it = h('div', { className: 'dimitem' }, [h('span', { className: 'dimname', textContent: '› ' + fieldLabel(l) + (fieldInfo(l) ? '' : ' (not on the worksheet)') })]);
      it.style.marginLeft = (i + 1) * 16 + 'px';
      [['▲', 'Move up', i > 0, function (a) { a.splice(i - 1, 0, a.splice(i, 1)[0]); }],
        ['▼', 'Move down', i < now.length - 1, function (a) { a.splice(i + 1, 0, a.splice(i, 1)[0]); }],
        ['✕', 'Remove', true, function (a) { a.splice(i, 1); }]].forEach(function (o) {
        var b = h('button', { type: 'button', className: 'mini', textContent: o[0], title: o[1], disabled: !o[2] });
        b.addEventListener('click', function () { var a = now.slice(); o[3](a); save(a); });
        it.appendChild(b);
      });
      box.appendChild(it);
    });
    g.appendChild(box);
    var free = dims.filter(function (d) { return now.indexOf(d.key) < 0; });
    if (free.length) {
      var r = row('Add a level');
      var sel = h('select');
      sel.appendChild(h('option', { value: '', textContent: 'Pick a dimension…' }));
      free.forEach(function (d) { sel.appendChild(h('option', { value: d.key, textContent: fieldLabel(d.key) + (d.tile === 'columns' ? ' (now a column)' : '') })); });
      sel.addEventListener('change', function () { if (sel.value) save(now.concat(sel.value)); });
      r.appendChild(sel);
      g.appendChild(r);
    } else if (!now.length) {
      g.appendChild(help('Drop a dimension on the Sub-levels tile to use it here.'));
    }
    if (c.levels) {
      var b = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Back to automatic' });
      b.addEventListener('click', function () { save(null); });
      g.appendChild(b);
    } else {
      g.appendChild(help('Automatic: the first text column opens into the fields on the Sub-levels tile, in their order.'));
    }
  }

  function buildColors (p, f, c, at) {
    var g = group(p, 'Colors');
    if (c.display === 'pill') g.appendChild(help('Words like Active, Cancelled, Pending or Over get a green, red, amber or grey tone by themselves. Pick a color to change one.'));
    var box = h('div', { className: 'memberlist' });
    f.members.slice(0, 60).forEach(function (m, i) {
      var pick = h('input', { type: 'color', value: Dt.memberColor(c, m, i) });
      pick.addEventListener('input', function () { set(at(null).concat(['colors', m]), pick.value.toUpperCase()); rs.hidden = false; });
      var rs = h('button', { type: 'button', className: 'mini', textContent: '↺', title: 'Automatic color' });
      rs.hidden = !(c.colors && c.colors[m]);
      rs.addEventListener('click', function () { delete cfg.columns[f.key].colors[m]; changed(); rebuild(); });
      box.appendChild(h('div', { className: 'member' }, [h('span', { className: 'mslot' }), h('span', { className: 'mname', textContent: m }), h('span', { className: 'inline' }, [rs, pick])]));
    });
    g.appendChild(box);
    if (f.members.length > 60) g.appendChild(help('The first 60 values.'));
  }

  // ---------------------------------------------------------------------------
  // Rows, Headers, Expand, Totals, Sort
  // ---------------------------------------------------------------------------
  function buildRowsTab (p) {
    var g1 = group(p, 'Rows');
    g1.appendChild(numberRow('Row height (px)', 'rows.height', 14, 160, 1));
    g1.appendChild(numberRow('Space left and right of a cell', 'rows.padX', 0, 60, 1));
    g1.appendChild(checkboxRow('Line under every row', 'rows.line', rebuild));
    if (cfg.rows.line) {
      g1.appendChild(colorRow('Line color', 'rows.lineColor'));
      g1.appendChild(numberRow('Line thickness (px)', 'rows.lineWidth', 1, 6, 1));
    }
    g1.appendChild(checkboxRow('Shade every other row', 'rows.banding', rebuild));
    if (cfg.rows.banding) g1.appendChild(colorRow('Shade', 'rows.bandColor'));
    g1.appendChild(checkboxRow('Headers and total stay in view', 'rows.freezeHeader'));
    g1.appendChild(checkboxRow('First column stays in view', 'rows.freezeFirst'));
    g1.appendChild(help('While the table is scrolled sideways, the first column is filled with the Card color, because the other columns pass under it.'));

    var g2 = group(p, 'Text');
    fontRows(g2, 'rows.text');
    g2.appendChild(selectRow('First column weight', 'rows.firstWeight', WEIGHTS));
    var g3 = group(p, 'Second value in a cell');
    fontRows(g3, 'rows.second');
    var g4 = group(p, 'Empty values');
    g4.appendChild(colorRow('Color', 'rows.emptyColor'));
    g4.appendChild(checkboxRow('Italic', 'rows.emptyItalic'));
    g4.appendChild(help('What an empty value says is set per column: Columns → Empty values.'));
  }

  function buildHeadersTab (p) {
    var g1 = group(p, 'Headers');
    g1.appendChild(checkboxRow('Show headers', 'headers.show'));
    g1.appendChild(numberRow('Height (px)', 'headers.height', 14, 120, 1));
    textStyleRows(g1, 'headers.style');
    g1.appendChild(checkboxRow('Line under the headers', 'headers.line', rebuild));
    if (cfg.headers.line) g1.appendChild(colorRow('Line color', 'headers.lineColor'));
    var g2 = group(p, 'Background');
    g2.appendChild(colorRow('Color', 'headers.bg'));
    g2.appendChild(rangeRow('Opacity', 'headers.bgOpacity', 0, 100, 1, '%'));
    var g3 = group(p, 'Sort and filter icons');
    g3.appendChild(segRow('Show', 'headers.icons', [['hover', 'On hover'], ['always', 'Always']]));
    g3.appendChild(help('The icon of a sorted or filtered column always shows. Choose Always for touch screens.'));
    g3.appendChild(colorRow('Color when in use', 'headers.iconColor'));
  }

  function buildExpandTab (p) {
    var g1 = group(p, 'Expand and collapse');
    g1.appendChild(help('Which columns open, and into what, is set per column: Columns → Hierarchy.'));
    g1.appendChild(segRow('When the table opens', 'expand.start', [['collapsed', 'Collapsed'], ['expanded', 'First level open']]));
    g1.appendChild(segRow('Icon', 'expand.icon', [['chevron', 'Arrow'], ['plus', 'Plus / minus']]));
    g1.appendChild(numberRow('Indent per level (px)', 'expand.indent', 0, 80, 1));
    g1.appendChild(checkboxRow('Repeat the other text columns', 'expand.repeat'));
    g1.appendChild(help('Off: a sub-level row leaves the text columns of its parent row empty.'));
    var g2 = group(p, 'Sub-level rows');
    g2.appendChild(selectRow('Weight', 'expand.weight', WEIGHTS));
    g2.appendChild(colorRow('Text color', 'expand.color'));
    g2.appendChild(colorRow('Background', 'expand.bg'));
    g2.appendChild(rangeRow('Background opacity', 'expand.bgOpacity', 0, 100, 1, '%'));
  }

  function buildTotalsTab (p) {
    var g1 = group(p, 'Total row');
    g1.appendChild(segRow('Position', 'totals.place', [['bottom', 'Bottom'], ['top', 'Top'], ['none', 'None']], rebuild));
    if (cfg.totals.place === 'none') return;
    g1.appendChild(textRow('Label', 'totals.label', 'Total'));
    g1.appendChild(help('Totals follow the header filters. How each measure adds up is set per column: Columns → Totals.'));
    g1.appendChild(selectRow('Weight', 'totals.weight', WEIGHTS));
    g1.appendChild(colorRow('Text color', 'totals.color'));
    g1.appendChild(colorRow('Background', 'totals.bg'));
    g1.appendChild(rangeRow('Background opacity', 'totals.bgOpacity', 0, 100, 1, '%'));
    g1.appendChild(checkboxRow('Line between rows and total', 'totals.line', rebuild));
    if (cfg.totals.line) g1.appendChild(colorRow('Line color', 'totals.lineColor'));
  }

  function buildSortTab (p) {
    var g1 = group(p, 'Sorting');
    g1.appendChild(checkboxRow('Click a header to sort', 'interaction.sort'));
    g1.appendChild(help('First click: largest first (text: A → Z). Second click: the other way. Third click: back to the order below. Shift-click sorts by several columns.'));
    var shown = layout().cols.map(function (c) { return c.key; });
    g1.appendChild(selectRow('Order when the table opens', 'sort.field', [['', 'As in the worksheet']].concat(info.fields.map(function (f) {
      return [f.key, fieldLabel(f.key) + (shown.indexOf(f.key) < 0 ? ' (not a column)' : '')];
    })), null, rebuild));
    if (cfg.sort.field && shown.indexOf(cfg.sort.field) < 0) g1.appendChild(help('Sorts by this field without showing it. When a row holds several of its values, the smallest counts for ascending and the largest for descending.'));
    if (cfg.sort.field) g1.appendChild(segRow('Direction', 'sort.dir', [['desc', 'Descending'], ['asc', 'Ascending']]));
    var gw = group(p, 'Resizing');
    gw.appendChild(checkboxRow('Resize with the mouse', 'interaction.resize'));
    gw.appendChild(help('Drag a column’s edge, in the header or on any row, to change its width; drag the line under a row to change the height of all rows. While you edit the workbook the sizes are saved in it; for viewers they last until the dashboard is closed. They can also be typed: Columns → Width, Rows → Row height.'));
    var g2 = group(p, 'Filtering');
    g2.appendChild(checkboxRow('Filter list in every header', 'interaction.filter'));
    g2.appendChild(help('Header sorts and filters are for the person looking at the table: they last until the dashboard is closed and do not filter other sheets. Click a row for that. Switch sorting or filtering off for single columns under Columns.'));
  }

  function buildTooltipTab (p) {
    var g1 = group(p, 'Rows');
    g1.appendChild(checkboxRow('Highlight the row under the mouse', 'interaction.hover', rebuild));
    if (cfg.interaction.hover) {
      g1.appendChild(colorRow('Highlight color', 'interaction.hoverColor'));
      g1.appendChild(rangeRow('Strength', 'interaction.hoverOpacity', 0, 100, 1, '%'));
    }
    g1.appendChild(checkboxRow('Click selects in Tableau', 'interaction.selectInTableau', rebuild));
    g1.appendChild(help('Dashboard filter, highlight and go-to actions run for the clicked row. Click it again, or an empty part of the table, to clear. Ctrl / ⌘-click picks several rows.'));
    if (cfg.interaction.selectInTableau) {
      g1.appendChild(colorRow('Clicked row color', 'interaction.selectColor'));
      g1.appendChild(rangeRow('Strength', 'interaction.selectOpacity', 0, 100, 1, '%'));
    }

    var g2 = group(p, 'Tooltip');
    g2.appendChild(segRow('Show tooltip', 'tooltip.show', [['auto', 'Automatic'], ['on', 'Always'], ['off', 'Never']]));
    g2.appendChild(help('Automatic: only when there are fields on the Tooltip tile of the Marks card, and lists those. Always: lists every column too.'));
    g2.appendChild(checkboxRow('Full numbers', 'tooltip.fullNumbers'));
    g2.appendChild(checkboxRow('Use Tableau’s tooltip', 'interaction.tableauTooltip'));
    g2.appendChild(help('Shows the tooltip you design in Tableau (Worksheet → Tooltip) instead. Needs Tableau 2024.2 or newer. Rows made of several marks and the total have none.'));

    var g3 = group(p, 'Format window');
    g3.appendChild(checkboxRow('Right-click menu', 'interaction.rightClickMenu'));
    g3.appendChild(selectRow('Double-click a cell', 'interaction.dblclick', [['format', 'Opens its column settings'], ['none', 'Nothing']]));
    g3.appendChild(segRow('Format window', 'interaction.dialog', [['onTop', 'Always on top'], ['floating', 'Floating']]));
    g3.appendChild(help('Always on top: the Format window stays in front of Tableau until Done or Cancel; the table behind it still updates live. Floating: you can click the workbook while it is open, but it can fall behind Tableau.'));
  }

  // ---------------------------------------------------------------------------
  // Export tab
  // ---------------------------------------------------------------------------
  function buildExportTab (p) {
    var g1 = group(p, 'Export button');
    g1.appendChild(segRow('Show', 'export.button', [['hover', 'On hover'], ['always', 'Always'], ['never', 'Never']]));
    g1.appendChild(help('The button at the top right exports to Excel or CSV and copies the table.'));
    g1.appendChild(checkboxRow('Save as picture', 'export.picture'));
    g1.appendChild(help('Adds a PNG picture of the whole table to the export menu.'));
    var g2 = group(p, 'Files');
    g2.appendChild(textRow('File name', 'export.fileName', 'Empty = the title'));
    g2.appendChild(help('Today’s date is added, e.g. “Promotion scorecard 2026-12-23.xlsx”.'));
    g2.appendChild(checkboxRow('Title and explanation on top (Excel)', 'export.includeTitle'));
    note(p, '“Table as shown” exports the rows in view order: header filters, sorting and open sub-levels included, with real numbers and the same number formats. “Data” lists one row per mark with every field. Tableau Desktop can block downloads from extensions: then use <b>Copy table</b> and paste into Excel.');
  }

  // ---------------------------------------------------------------------------
  // Numbers tab
  // ---------------------------------------------------------------------------
  function buildNumbersTab (p) {
    var g1 = group(p, 'Number format');
    fmtRows(g1, 'format');
    g1.appendChild(help('Used by every measure set to Automatic that has no percentage, currency or unit in Tableau, and by those set to Numbers tab (Columns → Number format).'));
    var g2 = group(p, 'Other text');
    g2.appendChild(fontFamilyRow('Font', 'numbers.font'));
    g2.appendChild(help('Font of the filter list and the tooltip. Table fonts are on the Rows and Headers tabs.'));
  }

  function buildCardTab (p) {
    var g1 = group(p, 'Card');
    g1.appendChild(numberRow('Padding (px)', 'card.padding', 0, 60, 1));
    g1.appendChild(numberRow('Space above table', 'card.gap', 0, 60, 1));

    var g2 = group(p, 'Background');
    g2.appendChild(colorRow('Color', 'card.bgColor'));
    g2.appendChild(rangeRow('Opacity', 'card.bgOpacity', 0, 100, 1, '%'));
    g2.appendChild(numberRow('Rounded corners (px)', 'card.radius', 0, 200, 1));
    g2.appendChild(help('0% is fully transparent. Set worksheet and container shading to None in Tableau to see through.'));

    var g3 = group(p, 'Table area background');
    g3.appendChild(colorRow('Color', 'card.plotBg'));
    g3.appendChild(rangeRow('Opacity', 'card.plotBgOpacity', 0, 100, 1, '%'));
    g3.appendChild(help('Shades only the area with the table, e.g. a light panel behind the rows.'));
    var gData = group(p, 'Data');
    gData.appendChild(numberRow('Maximum rows', 'data.maxRows', 0, 1000000, 1));
    gData.appendChild(h('div', { className: 'help', textContent: 'How many rows are read from the worksheet (0 = all). When rows are left out, a note in the corner of the chart says so.' }));

  }

  // ---------------------------------------------------------------------------
  // Presets tab: export / import the chart's settings (file, clipboard, or
  // "My presets" kept in this browser)
  // ---------------------------------------------------------------------------
  var PRESET_TYPE = 'tableau-data-table-preset';
  var PRESET_STORE = 'datatable:presets:v1';

  /**
   * Version of the settings shape inside a preset. When a setting is renamed, moved or
   * changes meaning, raise this and add a step to PRESET_MIGRATIONS (key = the version the
   * step upgrades FROM), so older preset files keep working.
   */
  var PRESET_VERSION = 1;
  var PRESET_MIGRATIONS = {};

  function migratePreset (pr) {
    var v = Number(pr.version) || 1;
    if (v > PRESET_VERSION) throw new Error('This preset was made with a newer Data Table. Update the extension, then import it again.');
    for (; v < PRESET_VERSION; v++) if (PRESET_MIGRATIONS[v]) pr = PRESET_MIGRATIONS[v](pr) || pr;
    pr.version = PRESET_VERSION;
    return pr;
  }

  /**
   * Settings tied to this worksheet (title text, explanation, file name,
   * columns, their order and the start sort). "Look only" presets leave them out, and an
   * import keeps the chart's own unless asked otherwise.
   */
  var FIELD_PATHS = ['paramControls', 'title.text', 'explanation.text', 'export.fileName', 'columns', 'order', 'sort.field'];

  var presetUi = { scope: 'look', name: '', keepFields: true, msg: null, pasted: '' };

  /** Only the settings that differ from the defaults (smaller files, future-proof). */
  function diffFromDefaults (cur, def) {
    if (Array.isArray(cur) || cur == null || typeof cur !== 'object') return JSON.stringify(cur) === JSON.stringify(def) ? undefined : Dt.clone(cur);
    if (def == null || typeof def !== 'object' || Array.isArray(def) || !Object.keys(def).length) {
      return Object.keys(cur).length ? Dt.clone(cur) : undefined;
    }
    var out = {};
    Object.keys(cur).forEach(function (k) {
      var d = diffFromDefaults(cur[k], def[k]);
      if (d !== undefined) out[k] = d;
    });
    return Object.keys(out).length ? out : undefined;
  }

  function makePreset (scope, name) {
    var s = Dt.clone(cfg);
    if (scope === 'look') FIELD_PATHS.forEach(function (p) { delAt(s, p); });
    return {
      type: PRESET_TYPE,
      version: PRESET_VERSION,
      name: name || 'Data table preset',
      scope: scope,
      exported: new Date().toISOString(),
      settings: diffFromDefaults(s, Dt.DEFAULTS) || {}
    };
  }

  /** Accepts a preset file, or the raw settings JSON of a workbook. */
  function parsePreset (text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error('This isn’t valid JSON. Paste the whole preset, from { to }.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('This isn’t a Data Table preset.');
    if (o.type && o.type !== PRESET_TYPE) throw new Error('This preset is for another extension (' + o.type + ').');
    if (o.type === PRESET_TYPE) {
      if (!o.settings || typeof o.settings !== 'object') throw new Error('The preset has no settings.');
      return migratePreset(o);
    }
    if (o.dataTable1) { try { o = typeof o.dataTable1 === 'string' ? JSON.parse(o.dataTable1) : o.dataTable1; } catch (e) { /* fall through */ } }
    var known = Object.keys(o).filter(function (k) { return k in Dt.DEFAULTS; });
    if (!known.length) throw new Error('No Data Table settings found in this file.');
    return { type: PRESET_TYPE, version: PRESET_VERSION, name: 'Imported settings', scope: 'all', settings: o };
  }

  function applyImported (pr, keepFields) {
    var next = Dt.merge(Dt.DEFAULTS, pr.settings);
    FIELD_PATHS.forEach(function (p) {
      var has = getAt(pr.settings, p) !== undefined;
      if (keepFields || pr.scope === 'look' || !has) setAt(next, p, Dt.clone(getAt(cfg, p)));
    });
    cfg = next;
    changed();
  }

  function loadStore () {
    try { var a = JSON.parse(localStorage.getItem(PRESET_STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function saveStore (list) {
    try { localStorage.setItem(PRESET_STORE, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  function fileName (name) {
    return (String(name || 'data-table-preset').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'data-table-preset') + '.json';
  }

  function presetMsg (g) {
    if (!presetUi.msg) return;
    g.appendChild(h('p', { className: 'preset-msg' + (presetUi.msg.error ? ' is-error' : ''), textContent: presetUi.msg.text }));
    presetUi.msg = null;
  }

  function say (text, error) { presetUi.msg = { text: text, error: !!error }; rebuild(); }

  function describe (pr) {
    var d = pr.exported ? new Date(pr.exported) : null;
    return (pr.scope === 'look' ? 'Look only' : 'Everything') + (d && !isNaN(d) ? ' · ' + d.toLocaleDateString() : '');
  }

  function buildPresetsTab (p) {
    presetMsg(p);
    // ---- Export
    var g1 = group(p, 'Export');
    g1.appendChild(help('Saves this table’s settings as a preset you can import into another Data Table, in this or any workbook.'));
    var rName = row('Preset name');
    var name = h('input', { type: 'text', value: presetUi.name, placeholder: 'e.g. Scorecard' });
    name.addEventListener('input', function () { presetUi.name = name.value; });
    rName.appendChild(name);
    g1.appendChild(rName);
    var rScope = row('Include');
    var seg = h('div', { className: 'seg' });
    [['look', 'Look only'], ['all', 'Everything']].forEach(function (o) {
      var b = h('button', { type: 'button', textContent: o[1] });
      b.setAttribute('aria-pressed', String(presetUi.scope === o[0]));
      b.addEventListener('click', function () { presetUi.scope = o[0]; rebuild(); });
      seg.appendChild(b);
    });
    rScope.appendChild(seg);
    g1.appendChild(rScope);
    g1.appendChild(help(presetUi.scope === 'look'
      ? 'Rows, headers, total row, colors, numbers, card… Leaves out what belongs to this sheet: columns, title, explanation and file name.'
      : 'Every setting, including the title text. Best for a copy of the same sheet.'));

    var ta = h('textarea', { className: 'preset-json', readOnly: true, spellcheck: false });
    var current = function () { return JSON.stringify(makePreset(presetUi.scope, presetUi.name.trim()), null, 2); };
    var btns = h('div', { className: 'inline preset-btns' });
    var bDl = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Download .json' });
    var bCp = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Copy' });
    var bSave = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Save to My presets' });
    var bShow = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Show JSON' });
    bDl.addEventListener('click', function () {
      var t = current();
      ta.value = t;
      say(download(t, fileName(presetUi.name)) ? 'Downloaded ' + fileName(presetUi.name) + '. If nothing appeared (Tableau Desktop can block downloads), use Copy and paste it into a text file.' : 'Download isn’t available here. Use Copy instead.', false);
    });
    bCp.addEventListener('click', function () {
      var t = current();
      ta.value = t; ta.hidden = false;
      copyText(t, ta).then(function (ok) { say(ok ? 'Copied. Paste it into a .json or text file, an email or chat.' : 'Couldn’t copy. Select the text below and copy it yourself.', !ok); });
    });
    bSave.addEventListener('click', function () {
      var nm = presetUi.name.trim() || 'Preset ' + (loadStore().length + 1);
      var list = loadStore().filter(function (x) { return x.name !== nm; });
      var pr = makePreset(presetUi.scope, nm);
      list.unshift(pr);
      say(saveStore(list) ? 'Saved “' + nm + '” to My presets.' : 'Couldn’t save in this browser. Download or copy the preset instead.', false);
    });
    bShow.addEventListener('click', function () { ta.value = current(); ta.hidden = !ta.hidden; });
    btns.append(bDl, bCp, bSave, bShow);
    g1.appendChild(btns);
    ta.hidden = true;
    g1.appendChild(ta);

    // ---- Import
    var g2 = group(p, 'Import');
    g2.appendChild(help('Applies a preset to this table. Cancel at the bottom undoes it.'));
    g2.appendChild((function () {
      var r = row('Keep this table’s');
      var input = h('input', { type: 'checkbox' });
      input.checked = presetUi.keepFields;
      input.addEventListener('change', function () { presetUi.keepFields = input.checked; });
      r.appendChild(h('div', { className: 'inline' }, [input, h('span', { className: 'help preset-inline-help', textContent: 'columns, title, explanation and file name' })]));
      return r;
    })());
    var file = h('input', { type: 'file', accept: '.json,application/json,text/plain' });
    file.style.display = 'none';
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var pr = parsePreset(rd.result);
          applyImported(pr, presetUi.keepFields);
          say('Applied “' + (pr.name || f.name) + '” (' + describe(pr) + ').', false);
        } catch (e) { say(e.message, true); }
      };
      rd.onerror = function () { say('Couldn’t read the file.', true); };
      rd.readAsText(f);
    });
    var paste = h('textarea', { className: 'preset-json', spellcheck: false, placeholder: 'Or paste a preset here' });
    paste.value = presetUi.pasted;
    paste.addEventListener('input', function () { presetUi.pasted = paste.value; });
    var ib = h('div', { className: 'inline preset-btns' });
    var bFile = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Choose file…' });
    bFile.addEventListener('click', function () { file.value = ''; file.click(); });
    var bPaste = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Apply pasted' });
    bPaste.addEventListener('click', function () {
      if (!paste.value.trim()) { say('Paste a preset into the box first.', true); return; }
      try {
        var pr = parsePreset(paste.value);
        applyImported(pr, presetUi.keepFields);
        presetUi.pasted = '';
        say('Applied “' + pr.name + '” (' + describe(pr) + ').', false);
      } catch (e) { say(e.message, true); }
    });
    ib.append(bFile, bPaste, file);
    g2.appendChild(ib);
    g2.appendChild(paste);

    // ---- My presets (this browser)
    var g3 = group(p, 'My presets');
    var list = loadStore();
    if (!list.length) {
      g3.appendChild(h('p', { className: 'note', textContent: 'None yet. “Save to My presets” keeps a preset on this computer for this extension, ready for any workbook. Download or copy a preset to share it or move it to another computer.' }));
    } else {
      g3.appendChild(help('Kept on this computer for this extension (any workbook). Clearing the browser data of Tableau removes them, so download the ones you want to keep.'));
      list.forEach(function (pr, i) {
        var r = h('div', { className: 'preset-item' });
        var t = h('div', { className: 'preset-name' }, [h('b', { textContent: pr.name }), h('span', { className: 'help', textContent: ' ' + describe(pr) })]);
        var apply = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Apply' });
        apply.addEventListener('click', function () { applyImported(pr, presetUi.keepFields); say('Applied “' + pr.name + '”.', false); });
        var dl = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Download' });
        dl.addEventListener('click', function () { download(JSON.stringify(pr, null, 2), fileName(pr.name)); });
        var del = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Delete', title: 'Delete this preset' });
        del.addEventListener('click', function () {
          if (del.dataset.sure) { var l = loadStore(); l.splice(i, 1); saveStore(l); say('Deleted “' + pr.name + '”.', false); return; }
          del.dataset.sure = '1'; del.textContent = 'Sure?';
          setTimeout(function () { delete del.dataset.sure; del.textContent = 'Delete'; }, 2500);
        });
        r.append(t, h('div', { className: 'inline' }, [apply, dl, del]));
        g3.appendChild(r);
      });
    }

    // ---- Brand theme (shared by all extensions)
    if (window.ExtTheme && ExtTheme.section) {
      p.appendChild(ExtTheme.section({
        h: h,
        name: 'Data Table',
        themeMap: Dt.THEME_MAP,
        getSettings: function () { return cfg; },
        applySettings: function (next) { cfg = next; changed(); rebuild(); }
      }));
    }
  }
  function buildIconTab (p) {
    var ic = cfg.icon;

    var preview = h('div', { className: 'icon-preview' });
    var slot = h('div', { className: 'slot' });
    var name = h('div', { className: 'name' });
    preview.append(slot, name);
    var refreshPreview = function () {
      slot.innerHTML = '';
      slot.classList.remove('slot--dark');
      if (!ic.show) { name.textContent = 'Icon hidden'; return; }
      if (ic.source === 'builtin') {
        var r = Dt.iconHtml(ic.builtinId, ic.color);
        slot.innerHTML = r.html;
        slot.classList.toggle('slot--dark', !!r.icon.light);
        name.textContent = r.icon.label;
      } else if (ic.dataUrl) {
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth || 24; var hh = img.naturalHeight || 24;
          if (w >= hh) { img.style.width = '24px'; img.style.height = 'auto'; } else { img.style.height = '24px'; img.style.width = 'auto'; }
        };
        img.src = ic.dataUrl;
        slot.appendChild(img);
        name.textContent = ic.name || (ic.source === 'shape' ? 'Tableau shape' : 'Uploaded image');
      } else {
        name.textContent = 'No image chosen yet';
      }
    };
    refreshPreview();

    var g = group(p, 'Icon');
    g.appendChild(preview);
    g.appendChild(checkboxRow('Show icon', 'icon.show', function () { refreshPreview(); }));
    g.appendChild(rangeRow('Size', 'icon.size', 12, 96, 1, ' px'));
    g.appendChild(h('div', { className: 'help', textContent: 'Length of the icon\u2019s longer side. Figma default is 24 px; icons stay sharpest up to about 48 px.' }));

    var sources = [['builtin', 'Built-in'], ['shape', 'Tableau shapes'], ['upload', 'Upload']];
    var sourceRow = row('Source');
    var seg = h('div', { className: 'seg' });
    sources.forEach(function (s) {
      var b = h('button', { type: 'button', textContent: s[1] });
      b.setAttribute('aria-pressed', String(ic.source === s[0]));
      b.addEventListener('click', function () {
        ic.source = s[0];
        if (s[0] === 'builtin') ic.show = true;
        changed();
        buildTabs();
      });
      seg.appendChild(b);
    });
    sourceRow.appendChild(seg);
    g.appendChild(sourceRow);

    var body = group(p, sources.find(function (s) { return s[0] === ic.source; })[1]);

    if (ic.source === 'builtin') {
      var gridWrap = h('div');
      var fillGrid = function () {
        gridWrap.innerHTML = '';
        Dt.ICON_GROUPS.forEach(function (groupName) {
          var icons = Dt.ICONS.filter(function (icon) { return icon.group === groupName; });
          if (!icons.length) return;
          gridWrap.appendChild(h('div', { className: 'grid-title', textContent: groupName + ' (' + icons.length + ')' }));
          var grid = h('div', { className: 'grid' });
          icons.forEach(function (icon) {
            var cell = h('button', { type: 'button', className: 'cell', title: icon.label });
            if (icon.light) cell.classList.add('cell--dark');
            cell.innerHTML = Dt.iconHtml(icon.id, ic.color).html;
            if (icon.id === ic.builtinId) cell.classList.add('is-active');
            cell.addEventListener('click', function () {
              ic.builtinId = icon.id;
              ic.show = true;
              Array.prototype.forEach.call(gridWrap.querySelectorAll('.cell'), function (c) { c.classList.remove('is-active'); });
              cell.classList.add('is-active');
              changed();
              refreshPreview();
            });
            grid.appendChild(cell);
          });
          gridWrap.appendChild(grid);
        });
      };
      body.appendChild(colorRow('Icon color', 'icon.color', function () { refreshPreview(); fillGrid(); }));
      body.appendChild(h('div', { className: 'help', textContent: 'Recolours the built-in icons.' }));
      fillGrid();
      body.appendChild(gridWrap);
    } else if (ic.source === 'shape') {
      buildShapePicker(body, refreshPreview);
    } else {
      buildUpload(body, refreshPreview);
    }
  }

  /** Lists Tableau shape palettes served by serve.py (/shapes/index.json). */
  function buildShapePicker (body, refreshPreview) {
    var note = h('p', { className: 'note', textContent: 'Loading shape palettes…' });
    body.appendChild(note);

    var loadIndex = shapeIndex ? Promise.resolve(shapeIndex)
      : fetch(baseUrl() + 'shapes/index.json', { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (j) { shapeIndex = j; return j; });

    loadIndex.then(function (index) {
      var palettes = (index.palettes || []).filter(function (pl) { return pl.files && pl.files.length; });
      if (!palettes.length) {
        note.innerHTML = 'No shape palettes found. serve.py looked in:<br><code>' +
          (index.searched || []).map(escapeHtml).join('</code><br><code>') +
          '</code><br>Set <code>KPI_SHAPES_DIRS</code> before starting it to add folders.';
        return;
      }
      note.textContent = 'Shapes are copied into the workbook when picked, so they keep working after publishing.';

      var selRow = row('Palette');
      var sel = h('select');
      palettes.forEach(function (pl, i) { sel.appendChild(h('option', { value: String(i), textContent: pl.name + ' (' + pl.files.length + ')' })); });
      var remembered = palettes.findIndex(function (pl) { return cfg.icon.name.indexOf(pl.name + ' / ') === 0; });
      sel.value = String(remembered >= 0 ? remembered : 0);
      selRow.appendChild(sel);
      body.appendChild(selRow);

      var grid = h('div', { className: 'grid' });
      body.appendChild(grid);

      var fill = function () {
        grid.innerHTML = '';
        var pl = palettes[Number(sel.value)];
        pl.files.forEach(function (f) {
          var label = pl.name + ' / ' + f.name;
          var cell = h('button', { type: 'button', className: 'cell', title: f.name });
          cell.appendChild(h('img', { src: baseUrl() + f.url, alt: '', loading: 'lazy' }));
          if (cfg.icon.source === 'shape' && cfg.icon.name === label) cell.classList.add('is-active');
          cell.addEventListener('click', function () {
            fetch(baseUrl() + f.url).then(function (r) { return r.blob(); })
              .then(blobToIconDataUrl)
              .then(function (url) {
                cfg.icon.source = 'shape';
                cfg.icon.dataUrl = url;
                cfg.icon.name = label;
                cfg.icon.show = true;
                Array.prototype.forEach.call(grid.children, function (c) { c.classList.remove('is-active'); });
                cell.classList.add('is-active');
                changed();
                refreshPreview();
              })
              .catch(function (e) { setStatus('Could not load that shape: ' + e.message); });
          });
          grid.appendChild(cell);
        });
      };
      sel.addEventListener('change', fill);
      fill();
    }).catch(function () {
      note.innerHTML = 'Tableau shapes are listed by the local helper server. Start the extension with ' +
        '<code>./serve.sh</code> (it runs <code>serve.py</code>), then reopen this dialog. ' +
        'You can still upload a shape file from the <b>Upload</b> tab.';
    });
  }

  function buildUpload (body, refreshPreview) {
    var drop = h('label', { className: 'drop' });
    var input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/svg+xml,image/webp,image/bmp,.ico' });
    drop.append(input,
      h('b', { textContent: 'Choose an image' }),
      h('span', { textContent: 'or drop it here — PNG, SVG, JPG, GIF. Tableau custom shapes work too.' }));
    body.appendChild(drop);
    body.appendChild(h('p', {
      className: 'note',
      textContent: 'Scaled to 24 px on its longer side. Raster images are stored at 96 px for sharp rendering on high-DPI screens.'
    }));

    var take = function (file) {
      if (!file) return;
      blobToIconDataUrl(file).then(function (url) {
        cfg.icon.source = 'upload';
        cfg.icon.dataUrl = url;
        cfg.icon.name = file.name;
        cfg.icon.show = true;
        changed();
        refreshPreview();
      }).catch(function (e) { setStatus('Could not read that image: ' + e.message); });
    };
    input.addEventListener('change', function () { take(input.files[0]); });
    ['dragenter', 'dragover'].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
    });
    drop.addEventListener('drop', function (e) { take(e.dataTransfer.files[0]); });
  }

  function buildTextTab (p) {
    var g1 = group(p, 'Title');
    g1.appendChild(checkboxRow('Show title', 'title.show'));
    g1.appendChild(kit.tokenTextRow('Title', 'title.text', 'Empty = the first column’s name'));
    g1.appendChild(kit.tokenHelp());
    g1.appendChild(segRow('Alignment', 'title.align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
    g1.appendChild(h('div', { className: 'help', textContent: 'The explanation text follows the same alignment.' }));
    fontRows(g1, 'title');

    var g2 = group(p, 'Explanation text');
    g2.appendChild(checkboxRow('Show explanation', 'explanation.show'));
    g2.appendChild(segRow('Position', 'explanation.place', [['right', 'Beside the title'], ['below', 'Below']]));
    g2.appendChild(checkboxRow('Keep space when empty', 'explanation.reserveSpace'));
    g2.appendChild(h('div', { className: 'help', textContent: 'Reserves the explanation line even when it is empty or hidden, so charts line up across a dashboard.' }));
    g2.appendChild(kit.tokenTextRow('Text', 'explanation.text', 'e.g. % Top-Up vs Local Transfer'));
    fontRows(g2, 'explanation', true);
  }

  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // State + persistence
  // ---------------------------------------------------------------------------
  function get (path) {
    var a = P(path);
    // A column is saved only where it differs, so what is not saved reads as its default.
    if (a[0] === 'columns' && a.length > 2) return a.slice(2).reduce(function (o, k) { return o == null ? undefined : o[k]; }, colCfg(a[1]));
    return a.reduce(function (o, k) { return o == null ? undefined : o[k]; }, cfg);
  }

  function set (path, value) {
    var keys = P(path);
    var last = keys.pop();
    keys.reduce(function (o, k) {
      if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
      return o[k];
    }, cfg)[last] = value;
    changed();
  }

  function changed () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 180);
    if (hist) hist.record();
  }

  function flush () {
    clearTimeout(saveTimer);
    return persist();
  }

  function persist () {
    try {
      setStatus('Saving…');
      return Dt.write(cfg).then(function () { setStatus('Saved'); })
        .catch(function (err) { setStatus('Could not save: ' + (err && err.message)); console.error(err); });
    } catch (err) {
      console.error(err);
      return Promise.resolve();
    }
  }

  function close () {
    tableau.extensions.ui.closeDialog(' ');
  }


  window.DataTableConfigure = { init: init };
})();

