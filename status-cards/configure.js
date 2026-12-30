'use strict';

/**
 * Format dialog for the Status Cards extension ("Format Extension" on the Marks
 * card, or right-click / double-click a card).
 *
 * Every change is saved straight away (debounced), so the cards behind the
 * dialog update live. Cancel restores what was stored on open.
 * The chart passes what it knows about the data as the dialog payload,
 * because a dialog can't read the worksheet.
 */
(function () {
  var cfg = null;
  var original = null;
  var saveTimer = null;
  var hist = null; // undo / redo steps (shared/dialog.js)
  var activeTab = 'each';
  var card = null; // the card picked on the Each card tab
  var info = { cards: [], split: false, hasDate: false, compare: [], status: [], texts: [], focus: null };
  const TOKENS = ['Card', 'Value', 'Change', 'Comparison', 'Comparison name', 'Date']; // filled in by chart.js, figuresOf()

  var WEIGHTS = ExtDialog.WEIGHTS;

  // Controls shared by every Format dialog: shared/dialog.js.
  const kit = ExtDialog.kit({
    get: get,
    set: set,
    fonts: Sc.FONTS
  });
  const h = ExtDialog.h, P = ExtDialog.P, group = ExtDialog.group, help = ExtDialog.help,
    escapeHtml = ExtDialog.escapeHtml, blobToIconDataUrl = ExtDialog.blobToIconDataUrl,
    setStatus = ExtDialog.setStatus, baseUrl = ExtDialog.baseUrl;
  const row = kit.row, textRow = kit.textRow, numberRow = kit.numberRow, rangeRow = kit.rangeRow,
    checkboxRow = kit.checkboxRow, selectRow = kit.selectRow, segRow = kit.segRow, colorRow = kit.colorRow,
    unitRow = kit.unitRow, fontFamilyRow = kit.fontFamilyRow, fontRows = kit.fontRows;
  const copyText = ExtDialog.copyText, download = ExtDialog.download,
    getAt = ExtDialog.getAt, setAt = ExtDialog.setAt, delAt = ExtDialog.delAt;
  var TABS = [
    { id: 'each', label: 'Each card', build: buildEachTab, keys: ['cards', 'cardOrder'] },
    { id: 'text', label: 'Title & text', build: buildTextTab, keys: ['title', 'value', 'compare'] },
    { id: 'numbers', label: 'Numbers', build: buildNumbersTab, keys: ['format'], paths: ['value.mode', 'value.combine'] },
    { id: 'change', label: 'Change', build: buildChangeTab, keys: ['change'], paths: ['compare.fallback', 'compare.period'] },
    { id: 'status', label: 'Status', build: buildStatusTab, keys: ['status'] },
    { id: 'trend', label: 'Trend line', build: buildTrendTab, keys: ['trend'] },
    { id: 'link', label: 'Link row', build: buildLinkTab, keys: ['link'] },
    { id: 'detail', label: 'Details window', build: buildDetailTab, keys: ['detail'] },
    { id: 'layout', label: 'Layout', build: buildLayoutTab, keys: ['tile'] },
    { id: 'card', label: 'Zone', build: buildCardTab, keys: ['card', 'interaction', 'data', 'export'] },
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
        info.cards = p.cards || [];
        info.split = !!p.split;
        info.hasDate = !!p.hasDate;
        info.compare = p.compare || [];
        info.status = p.status || [];
        info.texts = p.texts || [];
        info.focus = p.focus || null;
      } catch (e) { /* opened without payload */ }

      cfg = Sc.read();
      original = Sc.clone(cfg);

      if (info.focus && info.focus.tab) activeTab = info.focus.tab;
      if (info.focus && info.focus.card) card = info.focus.card;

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
      console.error('Status Cards dialog failed to initialize:', err);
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

  /** Rebuild but keep the scroll position (for controls that show/hide rows). */
  function rebuild () { buildTabs(); }

  /** Parameters shown as controls with the cards (shared/params-dialog.js). */
  function buildParamsTab (p) {
    ExtParamsTab.build(p, { config: Sc, settings: function () { return cfg.paramControls; }, changed: changed, rebuild: buildTabs });
  }

  function resetTab () {
    var tab = TABS.find(function (t) { return t.id === activeTab; });
    if (tab.id === 'each') { // only the card in view
      if (card != null) { delete cfg.cards[card]; }
    } else {
      // Settings that another tab shows (big number: date rule; comparison: fallback) stay as they are.
      const kept = TABS.reduce(function (a, t) { return t === tab ? a : a.concat(t.paths || []); }, []).map(function (p) { return [p, getAt(cfg, p)]; });
      tab.keys.forEach(function (k) { cfg[k] = Sc.clone(Sc.DEFAULTS[k]); });
      kept.forEach(function (k) { setAt(cfg, k[0], k[1]); });
      (tab.paths || []).forEach(function (p) { setAt(cfg, p, getAt(Sc.DEFAULTS, p)); });
    }
    changed();
    buildTabs();
  }

  // ---------------------------------------------------------------------------
  // Number format editor
  // ---------------------------------------------------------------------------
  function fmtRows (g, base) {
    g.appendChild(selectRow('Number format', P(base, 'scale'), [
      ['auto', 'Automatic (decimals only below 100)'], ['none', 'Full number'], ['dynamic', 'Dynamic (K / M / B)'], ['K', 'Thousands (K)'], ['M', 'Millions (M)'],
      ['B', 'Billions (B)'], ['percent', 'Percentage (%)'], ['percentDynamic', 'Percentage, dynamic (K / M / B %)'], ['workbook', 'Workbook format']
    ], null, rebuild));
    const scale = get(P(base, 'scale'));
    if (scale === 'percent' || scale === 'percentDynamic') {
      g.appendChild(checkboxRow('Value is a 0–1 ratio', P(base, 'pctFromRatio')));
      g.appendChild(help('On: 0.4523 → 45.23%. Off: 45.23 → 45.23%.'));
    }
    if (scale === 'workbook') g.appendChild(help('Uses Tableau’s format when a value comes from a single row; sums over several rows fall back to Dynamic.'));
    if (scale !== 'auto') g.appendChild(numberRow('Decimal places', P(base, 'decimals'), 0, 6, 1));
    g.appendChild(unitRow('Unit', P(base, 'unit'), 'e.g. SAR, pts'));
    g.appendChild(selectRow('Unit position', P(base, 'unitPosition'), [['suffix', 'After number'], ['prefix', 'Before number']]));
    g.appendChild(selectRow('Negative numbers', P(base, 'negStyle'), [['minus', '−201.4'], ['hyphen', '-201.4'], ['paren', '(201.4)']]));
    const sample = h('div', { className: 'sample' });
    const upd = function () {
      const f = get(base);
      sample.textContent = 'Preview: ' + [1284500, 3221, -452, 0.0382].map(function (v) { return Sc.formatNumber(v, f); }).join('   ');
    };
    upd();
    g.addEventListener('input', upd);
    g.addEventListener('change', upd);
    g.appendChild(sample);
  }

  // ---------------------------------------------------------------------------
  // Each card tab: what one card does differently
  // ---------------------------------------------------------------------------
  /** The cards in the order the sheet draws them (like ScModel.order). */
  function cardKeys () {
    const first = cfg.cardOrder.filter(function (k) { return info.cards.indexOf(k) >= 0; });
    return first.concat(info.cards.filter(function (k) { return first.indexOf(k) < 0; }));
  }

  function moveCard (by) {
    const keys = cardKeys();
    const i = keys.indexOf(card);
    if (i + by < 0 || i + by >= keys.length) return;
    keys.splice(i, 1);
    keys.splice(i + by, 0, card);
    set('cardOrder', keys);
    rebuild();
  }

  /** A row whose empty value means "as set for all cards". */
  function ownSelect (label, key, options, after) {
    return selectRow(label, ['cards', card, key], options, null, after);
  }

  function buildEachTab (p) {
    const keys = cardKeys();
    if (!keys.length) {
      group(p, 'Each card').appendChild(help('Drop measures on Values first: every card then has its own settings here.'));
      return;
    }
    if (keys.indexOf(card) < 0) card = keys[0];
    defaultsOf(card);

    const g0 = group(p, 'Card');
    const i = keys.indexOf(card);
    const r = row('Card');
    const sel = h('select');
    keys.forEach(function (k) { sel.appendChild(h('option', { value: k, textContent: (Sc.own(cfg, k).name || k) + (Sc.own(cfg, k).hide ? ' (hidden)' : '') })); });
    sel.value = card;
    sel.addEventListener('change', function () { card = sel.value; rebuild(); });
    const up = h('button', { type: 'button', className: 'mini', textContent: '▲', title: 'Earlier', disabled: i === 0 });
    const down = h('button', { type: 'button', className: 'mini', textContent: '▼', title: 'Later', disabled: i === keys.length - 1 });
    up.addEventListener('click', function () { moveCard(-1); });
    down.addEventListener('click', function () { moveCard(1); });
    r.appendChild(h('div', { className: 'inline' }, [sel, up, down]));
    g0.appendChild(r);
    g0.appendChild(help('Everything on this tab is for this card only. The other tabs are for all cards.'));
    g0.appendChild(kit.tokenTextRow('Title', ['cards', card, 'name'], card));
    g0.appendChild(checkboxRow('Hide this card', ['cards', card, 'hide'], rebuild));

    const g1 = group(p, 'Comparison and status');
    const fallback = cfg.compare.fallback === 'previous' ? 'the previous date' : 'nothing';
    g1.appendChild(ownSelect('Compare with', 'compare', [['', info.compare.length ? 'Automatic (by position on the tile, else ' + fallback + ')' : 'Automatic (' + fallback + ')'], ['none', 'Nothing'], ['previous', 'The previous date']]
      .concat(info.compare.map(function (n) { return ['m:' + n, n]; }))));
    g1.appendChild(kit.tokenTextRow('Comparison text', ['cards', card, 'text'], cfg.compare.text, { tokens: TOKENS }));
    g1.appendChild(help('Empty = as for all cards. E.g. “vs. Target = {Comparison}”.'));
    g1.appendChild(ownSelect('Big number', 'mode', [['', 'As for all cards'], ['latest', 'Latest date'], ['month', 'Month to date'], ['year', 'Year to date'], ['sum', 'Total of all dates'], ['average', 'Average of all dates']]));
    g1.appendChild(ownSelect('Better is', 'better', [['', 'As for all cards'], ['high', 'Higher'], ['low', 'Lower']]));
    g1.appendChild(ownSelect('Status', 'status', [['', 'Automatic'], ['change', 'From the change'], ['none', 'No status']]
      .concat(info.texts.map(function (n) { return ['m:' + n, 'Field: ' + n]; }))));
    g1.appendChild(ownSelect('Trend line color', 'trend', [['', 'As for all cards'], ['status', 'Like the status'], ['change', 'Like the change'], ['fixed', 'Own color'], ['none', 'No trend line']], function () {
      if (get(['cards', card, 'trend']) === 'fixed' && !get(['cards', card, 'trendColor'])) set(['cards', card, 'trendColor'], cfg.trend.color);
      rebuild();
    }));
    if (get(['cards', card, 'trend']) === 'fixed') g1.appendChild(colorRow('Color', ['cards', card, 'trendColor']));

    const g2 = group(p, 'Link row');
    g2.appendChild(ownSelect('Show', 'link', [['', 'As for all cards (' + (cfg.link.show ? 'on' : 'off') + ')'], ['on', 'On'], ['off', 'Off']], rebuild));
    if (get(['cards', card, 'link']) === 'on' || (!get(['cards', card, 'link']) && cfg.link.show)) {
      g2.appendChild(kit.tokenTextRow('Text', ['cards', card, 'linkText'], cfg.link.text, { tokens: TOKENS }));
      g2.appendChild(ownSelect('On click', 'action', [['', 'As for all cards'], ['popup', 'Open the details window'], ['select', 'Run Tableau’s dashboard actions'], ['url', 'Open a web address']], rebuild));
      const action = get(['cards', card, 'action']) || cfg.link.action;
      if (action === 'url') g2.appendChild(textRow('Web address', ['cards', card, 'url'], cfg.link.url || 'https://…'));
      g2.appendChild(help(actionHelp(action)));
    }

    const gd = group(p, 'Month and year to date');
    gd.appendChild(ownSelect('This measure holds', 'kind', [['', 'As for all cards']].concat(KINDS)));
    gd.appendChild(ownSelect('Its target is for', 'target', [['', 'As for all cards']].concat(TARGETS)));
    gd.appendChild(help('For the details window and a big number to date.'));

    const g3 = group(p, 'Numbers');
    const own = h('input', { type: 'checkbox', checked: !!get(['cards', card, 'format']) });
    own.addEventListener('change', function () { set(['cards', card, 'format'], own.checked ? Sc.clone(cfg.format) : null); rebuild(); });
    const ro = row('Own number format');
    ro.appendChild(h('div', { className: 'inline' }, [own]));
    g3.appendChild(ro);
    if (own.checked) fmtRows(g3, ['cards', card, 'format']);
  }

  /** The controls need every key to exist; '' = as for all cards. Written without marking a change. */
  function defaultsOf (key) {
    cfg.cards[key] = Object.assign({ name: '', hide: false, compare: '', status: '', mode: '', better: '', text: '', trend: '', trendColor: '', format: null, link: '', linkText: '', action: '', url: '', kind: '', target: '' }, Sc.own(cfg, key));
  }

  function actionHelp (action) {
    if (action === 'popup') return 'Opens a window on top of the dashboard with day, month and year to date, targets, forecasts and a chart. Set it up on the Details window tab.';
    if (action === 'url') return 'Opens in a new tab. {Field} and <Parameter> are filled in and encoded, e.g. https://example.com/kpi?name={KPI}. If Tableau blocks the new tab, use dashboard actions instead.';
    return info.split
      ? 'Selects the card’s member, so a “Go to Sheet”, URL or filter action on this sheet (run on Select) fires for that card.'
      : 'Selects the latest date, because Tableau can’t select a measure: an action on this sheet fires, but it is the same one for every card. For different destinations use web addresses, or one measure with a KPI dimension on the Card tile.';
  }

  const KINDS = [['flow', 'Values that add up (payments, new customers)'], ['level', 'Levels (balances, customer base, rates)']];
  const TARGETS = [['date', 'That date only'], ['month', 'The whole month (repeated on every date)'], ['year', 'The whole year (repeated on every date)']];

  // ---------------------------------------------------------------------------
  // Tabs for all cards
  // ---------------------------------------------------------------------------
  function buildTextTab (p) {
    const g1 = group(p, 'Title');
    g1.appendChild(help('The title is the measure’s or member’s name; change it per card in Each card.'));
    fontRows(g1, 'title', true);
    g1.appendChild(numberRow('Lines', 'title.lines', 1, 5, 1));

    const g2 = group(p, 'Big number');
    fontRows(g2, 'value', true);
    g2.appendChild(numberRow('Space above (px)', 'value.space', 0, 100, 1));
    g2.appendChild(help('A number that is too wide gets smaller. In a low zone the empty space goes first, then the cards scroll.'));

    const g3 = group(p, 'Comparison text');
    g3.appendChild(checkboxRow('Show', 'compare.show'));
    g3.appendChild(kit.tokenTextRow('Text', 'compare.text', '', { tokens: TOKENS }));
    g3.appendChild(help('{Comparison} is the target’s value, {Comparison name} its field name. Also: {Value}, {Change}, {Date}, {Card}, any field and <Parameter>.'));
    fontRows(g3, 'compare', true);
  }

  function buildNumbersTab (p) {
    const g1 = group(p, 'Big number');
    g1.appendChild(selectRow('Shows', 'value.mode', [['latest', 'Latest date'], ['month', 'Month to date'], ['year', 'Year to date'], ['sum', 'Total of all dates'], ['average', 'Average of all dates']]));
    g1.appendChild(segRow('Several rows for one date', 'value.combine', [['sum', 'Add up'], ['average', 'Average']]));
    g1.appendChild(help('Only matters when a field on Detail splits a date into several rows. Choose Average for ratios.'));
    const g2 = group(p, 'Format');
    fmtRows(g2, 'format');
    g2.appendChild(help('For the big number, the comparison and the tooltip. A card can have its own in Each card.'));
  }

  function buildChangeTab (p) {
    const g1 = group(p, 'Change');
    g1.appendChild(checkboxRow('Show', 'change.show'));
    g1.appendChild(selectRow('Cards without a field on Compare with', 'compare.fallback', [['previous', 'Compare with the previous date'], ['none', 'No comparison']]));
    g1.appendChild(segRow('Big number to date: compare with', 'compare.period', [['full', 'Whole target'], ['toDate', 'Target so far']]));
    g1.appendChild(help('Only for a big number that is month or year to date. What one target value stands for is set on the Details window tab.'));
    g1.appendChild(segRow('Show as', 'change.kind', [['pct', '% change'], ['diff', 'Difference']]));
    g1.appendChild(numberRow('Decimal places', 'change.decimals', 0, 6, 1));
    g1.appendChild(checkboxRow('“+” on increases', 'change.plusSign'));
    const g2 = group(p, 'Colors');
    g2.appendChild(checkboxRow('Lower is better', 'change.lowerIsBetter'));
    g2.appendChild(colorRow('Better', 'change.goodColor'));
    g2.appendChild(colorRow('Worse', 'change.badColor'));
    g2.appendChild(colorRow('No change', 'change.neutralColor'));
    const g3 = group(p, 'Text');
    fontRows(g3, 'change', true);
  }

  function levelCard (parent, l, i) {
    const n = cfg.status.levels.length;
    const last = i === n - 1;
    const at = ['status', 'levels', String(i)];
    const box = h('div', { className: 'subcard' });
    const del = h('button', { type: 'button', className: 'mini', textContent: '✕', title: 'Remove', disabled: n < 2 });
    del.addEventListener('click', function () {
      const list = cfg.status.levels.filter(function (_, k) { return k !== i; });
      list[list.length - 1].from = null; // the last level takes everything below
      set('status.levels', list);
      rebuild();
    });
    box.appendChild(h('div', { className: 'dothead' }, [h('b', { className: 'dimname', textContent: l.name || 'Status ' + (i + 1) }), del]));
    box.appendChild(textRow('Text', P(at, 'name')));
    box.appendChild(colorRow('Color', P(at, 'color')));
    if (last) box.appendChild(help('From the change: everything below the statuses above.'));
    else box.appendChild(numberRow('When the change is at least (%)', P(at, 'from'), -1000000, 1000000, 'any'));
    box.appendChild(textRow('Also for these field values', P(at, 'match'), 'e.g. ok, on track'));
    parent.appendChild(box);
  }

  function buildStatusTab (p) {
    const g1 = group(p, 'Status pill');
    g1.appendChild(checkboxRow('Show', 'status.show'));
    g1.appendChild(selectRow('Comes from', 'status.source', [['auto', 'A text field on Tooltip, or the change when there is none'], ['field', 'Only the field on Tooltip'], ['change', 'Only the change']]));
    g1.appendChild(help(info.status.length
      ? 'Text on Tableau’s Tooltip tile: ' + info.status.join(', ') + '. The first goes with the first card, and so on; choose another in Each card.'
      : 'To use a field, drop one that returns the status text on Tableau’s own Tooltip tile (Marks card). Without one the change decides, with the limits below. With Lower is better a rise counts as a fall.'));

    const g2 = group(p, 'Statuses, best first');
    cfg.status.levels.forEach(function (l, i) { levelCard(g2, l, i); });
    const add = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Add a status' });
    add.addEventListener('click', function () {
      const list = cfg.status.levels.slice();
      const before = list.length > 1 ? list[list.length - 2].from : 0;
      list.splice(list.length - 1, 0, { name: 'New', match: '', color: '#2F6FB8', from: Number(before) - 5 });
      set('status.levels', list);
      rebuild();
    });
    g2.appendChild(add);
    g2.appendChild(colorRow('Any other field value', 'status.otherColor'));

    const g3 = group(p, 'Look');
    g3.appendChild(rangeRow('Background strength', 'status.tint', 0, 60, 1, '%'));
    g3.appendChild(checkboxRow('Dot before the text', 'status.dot'));
    fontRows(g3, 'status', false);
  }

  function buildTrendTab (p) {
    const g1 = group(p, 'Trend line');
    if (!info.hasDate) g1.appendChild(help('Needs a field on the Date tile.'));
    g1.appendChild(checkboxRow('Show', 'trend.show'));
    g1.appendChild(selectRow('Color', 'trend.colorBy', [['status', 'Like the status'], ['change', 'Like the change'], ['fixed', 'One color']], null, rebuild));
    if (cfg.trend.colorBy === 'fixed') g1.appendChild(colorRow('Line color', 'trend.color'));
    g1.appendChild(numberRow('Thickness (px)', 'trend.thickness', 0.5, 12, 0.5));
    g1.appendChild(rangeRow('Width', 'trend.width', 10, 80, 1, '%'));
    g1.appendChild(numberRow('Height (px)', 'trend.height', 10, 300, 1));
    g1.appendChild(numberRow('Latest dates only (0 = all)', 'trend.points', 0, 1000, 1));
    g1.appendChild(checkboxRow('Fill below the line', 'trend.area'));
    g1.appendChild(checkboxRow('Dot on the latest date', 'trend.dot'));
  }

  function buildLinkTab (p) {
    const g1 = group(p, 'Link row at the bottom');
    g1.appendChild(checkboxRow('Show on every card', 'link.show'));
    g1.appendChild(help('To show it only on some cards, leave this off and switch it on in Each card.'));
    g1.appendChild(kit.tokenTextRow('Text', 'link.text', '', { tokens: TOKENS }));
    g1.appendChild(checkboxRow('Arrow', 'link.arrow'));
    g1.appendChild(selectRow('On click', 'link.action', [['popup', 'Open the details window'], ['select', 'Run Tableau’s dashboard actions'], ['url', 'Open a web address']], null, rebuild));
    if (cfg.link.action === 'url') g1.appendChild(textRow('Web address', 'link.url', 'https://…'));
    g1.appendChild(help(actionHelp(cfg.link.action)));
    const g2 = group(p, 'Text style');
    fontRows(g2, 'link', true);
  }

  function buildDetailTab (p) {
    const g0 = group(p, 'How to read the data');
    if (!info.hasDate) g0.appendChild(help('Needs a field on the Date tile; an exact date (one row per day) shows the most.'));
    g0.appendChild(selectRow('Values hold', 'detail.kind', KINDS));
    g0.appendChild(selectRow('One target value is for', 'detail.target', TARGETS));
    g0.appendChild(help('Example: 12,000 a month on every daily row → choose “The whole month”. On 20 December the month-to-date target is then 12,000 × 20 / 31. A card can differ: see Each card.'));

    const g1 = group(p, 'Show');
    g1.appendChild(checkboxRow('Daily performance', 'detail.day'));
    g1.appendChild(checkboxRow('Monthly performance', 'detail.month'));
    g1.appendChild(checkboxRow('Annual performance', 'detail.year'));
    g1.appendChild(checkboxRow('Forecasts', 'detail.forecast'));
    g1.appendChild(checkboxRow('Chart of the year', 'detail.chart'));
    g1.appendChild(help('Forecast = so far + average per day × days left. Without a target the window compares with the same days last month and last year.'));

    const g2 = group(p, 'Texts');
    g2.appendChild(kit.tokenTextRow('After date and status', 'detail.subtitle', '', { tokens: TOKENS }));
    g2.appendChild(kit.tokenTextRow('Introduction', 'detail.intro', '', { tokens: TOKENS }));
    g2.appendChild(kit.tokenTextRow('Note at the bottom', 'detail.note', '', { tokens: TOKENS }));

    const g3 = group(p, 'Look');
    g3.appendChild(colorRow('Actual', 'detail.actualColor'));
    g3.appendChild(colorRow('Target', 'detail.targetColor'));
    g3.appendChild(colorRow('Forecast', 'detail.forecastColor'));
    g3.appendChild(help('Achievements have the colors and limits of the Status tab (74.6% = 25.4% below target). Background, text and number format are those of the cards.'));
    g3.appendChild(numberRow('Window width (px)', 'detail.width', 320, 1600, 10));
    g3.appendChild(numberRow('Window height (px)', 'detail.height', 300, 1600, 10));
  }

  function buildLayoutTab (p) {
    const g1 = group(p, 'Arrangement');
    g1.appendChild(numberRow('Cards per row (0 = automatic)', 'tile.columns', 0, 12, 1));
    g1.appendChild(numberRow('Smallest card width (px)', 'tile.minWidth', 80, 1000, 1));
    g1.appendChild(numberRow('Space between cards (px)', 'tile.gap', 0, 100, 1));
    g1.appendChild(segRow('Card height', 'tile.fit', [[true, 'Fit the zone'], [false, 'Fixed']], rebuild));
    if (!cfg.tile.fit) g1.appendChild(numberRow('Height (px)', 'tile.height', 60, 1000, 1));
    g1.appendChild(help('Cards that don’t fit scroll.'));
    const g2 = group(p, 'Card look');
    g2.appendChild(numberRow('Padding (px)', 'tile.padding', 0, 60, 1));
    g2.appendChild(colorRow('Background', 'tile.bgColor'));
    g2.appendChild(rangeRow('Opacity', 'tile.bgOpacity', 0, 100, 1, '%'));
    g2.appendChild(numberRow('Rounded corners (px)', 'tile.radius', 0, 100, 1));
    g2.appendChild(numberRow('Border (px)', 'tile.borderWidth', 0, 10, 0.5));
    g2.appendChild(colorRow('Border and link line color', 'tile.borderColor'));
    g2.appendChild(checkboxRow('Shadow', 'tile.shadow'));
  }

  function buildCardTab (p) {
    const g1 = group(p, 'Behind the cards');
    g1.appendChild(numberRow('Padding (px)', 'card.padding', 0, 60, 1));
    g1.appendChild(colorRow('Color', 'card.bgColor'));
    g1.appendChild(rangeRow('Opacity', 'card.bgOpacity', 0, 100, 1, '%'));
    g1.appendChild(numberRow('Rounded corners (px)', 'card.radius', 0, 200, 1));
    g1.appendChild(help('0% is fully transparent. Set worksheet and container shading to None in Tableau to see through.'));

    const g2 = group(p, 'Interaction');
    g2.appendChild(checkboxRow('Click selects in Tableau', 'interaction.selectInTableau'));
    g2.appendChild(help((info.split ? 'Click a card to select it' : 'Click a card to select its latest date (Tableau can’t select a measure)') + ', so dashboard actions fire. Click again, click an empty area or press Escape to clear.'));
    g2.appendChild(checkboxRow('Show the extension’s tooltip', 'interaction.tooltip'));
    g2.appendChild(checkboxRow('Use Tableau’s tooltip', 'interaction.tableauTooltip'));
    g2.appendChild(help('Shows the tooltip designed in Tableau (Worksheet → Tooltip) instead of this extension’s. Needs Tableau 2024.2 or newer; otherwise the extension’s own tooltip is used.'));
    g2.appendChild(checkboxRow('Right-click menu', 'interaction.rightClickMenu'));

    const g3 = group(p, 'Export');
    g3.appendChild(checkboxRow('Save as picture button', 'export.picture'));
    g3.appendChild(help('Shows a button in the top-right corner (on hover) that saves all cards as one PNG picture.'));
    const g4 = group(p, 'Data');
    g4.appendChild(numberRow('Maximum rows', 'data.maxRows', 0, 1000000, 1));
    g4.appendChild(help('How many rows are read from the worksheet (0 = all). When rows are left out, a note in the corner says so.'));
  }

  // ---------------------------------------------------------------------------
  // Presets
  // ---------------------------------------------------------------------------
  var PRESET_TYPE = 'tableau-status-cards-preset';
  var PRESET_STORE = 'status-cards:presets:v1';

  /**
   * Settings tied to this worksheet's fields and data (each card's own settings and order, row limit).
   * "Look only" presets leave them out, and an import keeps the sheet's own unless asked otherwise.
   */
  var FIELD_PATHS = [
    'paramControls', // the workbook's parameters shown with the cards
    'cards', 'cardOrder', // point at this worksheet's cards
    'link.url', // an address of this workbook
    'detail.kind', 'detail.target', // what this worksheet's values and targets stand for
    'data.maxRows' // how many rows this worksheet sends
  ];

  /**
   * Preset format version. Presets keep only the settings that differ from the
   * defaults, so new options reach old presets on their own. When a setting
   * changes shape, bump this and add a step to PRESET_MIGRATIONS (key = the
   * version it upgrades from) so older preset files keep working.
   */
  var PRESET_VERSION = 1;
  var PRESET_MIGRATIONS = {};

  function migratePreset (pr) {
    var v = pr.version || 1;
    if (v > PRESET_VERSION) throw new Error('This preset was made with a newer Status Cards. Update the extension, then import it again.');
    for (; v < PRESET_VERSION; v++) if (PRESET_MIGRATIONS[v]) pr = PRESET_MIGRATIONS[v](pr) || pr;
    pr.version = PRESET_VERSION;
    return pr;
  }

  var presetUi = { scope: 'look', name: '', keepFields: true, msg: null, pasted: '' };

  /** Only the settings that differ from the defaults (smaller files, future-proof). */
  function diffFromDefaults (cur, def) {
    if (Array.isArray(cur) || cur == null || typeof cur !== 'object') return JSON.stringify(cur) === JSON.stringify(def) ? undefined : Sc.clone(cur);
    if (def == null || typeof def !== 'object' || Array.isArray(def) || !Object.keys(def).length) {
      return Object.keys(cur).length ? Sc.clone(cur) : undefined;
    }
    var out = {};
    Object.keys(cur).forEach(function (k) {
      var d = diffFromDefaults(cur[k], def[k]);
      if (d !== undefined) out[k] = d;
    });
    return Object.keys(out).length ? out : undefined;
  }

  function makePreset (scope, name) {
    var s = Sc.clone(cfg);
    if (scope === 'look') FIELD_PATHS.forEach(function (p) { delAt(s, p); });
    return {
      type: PRESET_TYPE,
      version: PRESET_VERSION,
      name: name || 'Status Cards preset',
      scope: scope,
      exported: new Date().toISOString(),
      settings: diffFromDefaults(s, Sc.DEFAULTS) || {}
    };
  }

  /** Accepts a preset file, or the raw settings JSON of a workbook. */
  function parsePreset (text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error('This isn’t valid JSON. Paste the whole preset, from { to }.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('This isn’t a Status Cards preset.');
    if (o.type && o.type !== PRESET_TYPE) throw new Error('This preset is for another extension (' + o.type + ').');
    if (o.type === PRESET_TYPE) {
      if (!o.settings || typeof o.settings !== 'object') throw new Error('The preset has no settings.');
      return migratePreset(o);
    }
    if (o.statusCards1) { try { o = typeof o.statusCards1 === 'string' ? JSON.parse(o.statusCards1) : o.statusCards1; } catch (e) { /* fall through */ } }
    var known = Object.keys(o).filter(function (k) { return k in Sc.DEFAULTS; });
    if (!known.length) throw new Error('No Status Cards settings found in this file.');
    return { type: PRESET_TYPE, version: PRESET_VERSION, name: 'Imported settings', scope: 'all', settings: o };
  }

  function applyImported (pr, keepFields) {
    pr = migratePreset(pr);
    var next = Sc.merge(Sc.DEFAULTS, pr.settings);
    var own = pr.scope === 'look' || keepFields;
    FIELD_PATHS.forEach(function (p) {
      var has = getAt(pr.settings, p) !== undefined;
      if (own || !has) setAt(next, p, Sc.clone(getAt(cfg, p)));
    });
    cfg = next;
    changed();
    buildTabs();
  }

  function loadStore () {
    try { var a = JSON.parse(localStorage.getItem(PRESET_STORE) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function saveStore (list) {
    try { localStorage.setItem(PRESET_STORE, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  function fileName (name) {
    return (String(name || 'status-cards-preset').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'status-cards-preset') + '.json';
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
    g1.appendChild(help('Saves these cards’ settings as a preset you can import into another Status Cards, in this or any workbook.'));
    var rName = row('Preset name');
    var name = h('input', { type: 'text', value: presetUi.name, placeholder: 'e.g. Dark cards' });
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
      ? 'Texts, numbers, change, status, trend line, link row, details window, layout, zone. Leaves out what belongs to this sheet’s data: each card’s own settings and order, the web address, what values and targets stand for, the row limit.'
      : 'Every setting, including each card’s own. Best for a copy of the same sheet.'));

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
    g2.appendChild(help('Applies a preset to these cards. Cancel at the bottom undoes it.'));
    g2.appendChild((function () {
      var r = row('Keep this sheet’s');
      var input = h('input', { type: 'checkbox' });
      input.checked = presetUi.keepFields;
      input.addEventListener('change', function () { presetUi.keepFields = input.checked; });
      r.appendChild(h('div', { className: 'inline' }, [input, h('span', { className: 'help preset-inline-help', textContent: 'card settings and order, web address, row limit' })]));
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
    if (window.ExtTheme && ExtTheme.section) {
      p.appendChild(ExtTheme.section({
        h: h,
        name: 'Status Cards',
        themeMap: Sc.THEME_MAP,
        getSettings: function () { return cfg; },
        applySettings: function (next) { cfg = Sc.legible(next); changed(); buildTabs(); }
      }));
    }
  }

  // ---------------------------------------------------------------------------
  // State + persistence
  // ---------------------------------------------------------------------------
  function get (path) {
    return P(path).reduce(function (o, k) { return o == null ? undefined : o[k]; }, cfg);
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
      return Sc.write(cfg).then(function () { setStatus('Saved'); })
        .catch(function (err) { setStatus('Could not save: ' + (err && err.message)); console.error(err); });
    } catch (err) {
      console.error(err);
      return Promise.resolve();
    }
  }

  function close () {
    tableau.extensions.ui.closeDialog(' ');
  }


  window.StatusCardsConfigure = { init: init };
})();
