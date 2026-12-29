'use strict';

/**
 * Format dialog for the Measure Sankey extension ("Format Extension" on the
 * Marks card, or the chart's right-click menu).
 *
 * Every change shows in the chart at once (live preview) and is saved a
 * moment later. Cancel restores what was stored on open. The chart passes its
 * measures as the dialog payload, because a dialog can't read
 * the worksheet.
 *
 * The Icon, Title & text, Card and Presets tabs are copied from Bar Chart.
 */
(function () {
  var cfg = null;
  var original = null;
  var saveTimer = null;
  var hist = null; // undo / redo steps (shared/dialog.js)
  var activeTab = 'levels';
  var info = { liveId: null, focus: null, measures: [], params: [], middle: {} };
  var openMeasure = null; // measure whose settings are open in the Levels tab
  var openLabels = {}; // level number → its label settings are unfolded (Nodes & labels)
  var dragging = false; // a measure is being dragged: the list must not be rebuilt under it

  var WEIGHTS = ExtDialog.WEIGHTS;

  // Controls shared by every Format dialog: shared/dialog.js.
  const kit = ExtDialog.kit({
    get: get,
    set: set,
    fonts: Ms.FONTS,
    textNullAsEmpty: true,
    selectFirstIfMissing: true
  });
  const h = ExtDialog.h, P = ExtDialog.P, group = ExtDialog.group, help = ExtDialog.help,
    readAsDataUrl = ExtDialog.readAsDataUrl, setStatus = ExtDialog.setStatus, copyText = ExtDialog.copyText,
    download = ExtDialog.download, getAt = ExtDialog.getAt, setAt = ExtDialog.setAt, delAt = ExtDialog.delAt;
  const row = kit.row, textRow = kit.textRow, numberRow = kit.numberRow, rangeRow = kit.rangeRow,
    checkboxRow = kit.checkboxRow, selectRow = kit.selectRow, segRow = kit.segRow, colorRow = kit.colorRow,
    fontFamilyRow = kit.fontFamilyRow, fontRows = kit.fontRows;

  var TABS = [
    { id: 'icon', label: 'Icon', build: buildIconTab, keys: ['icon'] },
    { id: 'text', label: 'Title & text', build: buildTextTab, keys: ['title', 'explanation'] },
    { id: 'levels', label: 'Levels', build: buildLevelsTab, keys: ['measures', 'middle', 'groups', 'order', 'names', 'levels', 'flow', 'data.sort', 'data.negatives'] },
    { id: 'nodes', label: 'Nodes & labels', build: buildNodesTab, keys: ['nodes', 'labels'] },
    { id: 'links', label: 'Links & highlight', build: buildLinksTab, keys: ['links', 'highlight'] },
    { id: 'numbers', label: 'Numbers', build: buildNumbersTab, keys: ['numbers'] },
    { id: 'legend', label: 'Headers & legend', build: buildLegendTab, keys: ['headers', 'legend'] },
    { id: 'search', label: 'Search & actions', build: buildSearchTab, keys: ['search', 'tooltip', 'interaction'] },
    { id: 'card', label: 'Card', build: buildCardTab, keys: ['card', 'data.maxRows', 'export'] },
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

      cfg = Ms.read();
      original = Ms.clone(cfg);

      if (info.focus && info.focus.tab && TABS.some(function (t) { return t.id === info.focus.tab; })) activeTab = info.focus.tab;
      if (info.focus && info.focus.item != null) openMeasure = String(info.focus.item);
      if (openMeasure) setTimeout(showOpen, 0);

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
      window.addEventListener('storage', onChartInfo);
      document.getElementById('cancel').addEventListener('click', function () {
        cfg = original;
        flush().then(close);
      });
      document.getElementById('done').addEventListener('click', function () { flush().then(close); });
      document.getElementById('reset-tab').addEventListener('click', resetTab);
    }).catch(function (err) {
      console.error('Measure Sankey dialog failed to initialize:', err);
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

  /** Scrolls the opened measure's settings into view. */
  function showOpen () {
    var it = document.querySelector('.mitem.is-open');
    if (it) it.scrollIntoView({ block: 'nearest' });
  }

  /** Parameters shown as controls in the chart (shared/params-dialog.js). */
  function buildParamsTab (p) {
    ExtParamsTab.build(p, { config: Ms, settings: function () { return cfg.paramControls; }, changed: changed, rebuild: buildTabs });
  }

  function resetTab () {
    var tab = TABS.find(function (t) { return t.id === activeTab; });
    tab.keys.forEach(function (k) {
      var path = k.split('.');
      var def = path.reduce(function (o, x) { return o == null ? undefined : o[x]; }, Ms.DEFAULTS);
      var last = path.pop();
      var tgt = path.reduce(function (o, x) { return o[x]; }, cfg);
      tgt[last] = Ms.clone(def);
    });
    cfg = Ms.normalize(cfg);
    changed();
    buildTabs();
  }

  // ---------------------------------------------------------------------------
  // Levels: one box per level with its measures; drag between them or use the list on the row
  // ---------------------------------------------------------------------------
  var LEVEL_OPTIONS = [];
  for (var lvN = 1; lvN <= MsModel.MAX_LEVELS; lvN++) LEVEL_OPTIONS.push(lvN);

  function keysNow () { return info.measures.map(function (m) { return m.key; }); }
  function middleOf (key) { return cfg.middle.find(function (m) { return m.id === key; }) || null; }
  function measureOf (key) {
    var mid = middleOf(key);
    if (mid) return { key: key, label: mid.name || 'Total', text: (info.middle && info.middle[key]) || '' };
    return info.measures.find(function (m) { return m.key === key; }) || { key: key, label: key, text: '' };
  }
  function shownName (key) { return MsModel.measureCfg(cfg, key).label || measureOf(key).label; }
  function entry (key) { return (cfg.measures[key] = MsModel.measureCfg(cfg, key) === cfg.measures[key] ? cfg.measures[key] : {}); }

  /** Writes the levels and the order shown now into the settings, so the starting layout becomes a choice. */
  function fixPlacement () {
    var p = MsModel.placement(cfg, keysNow());
    p.order.forEach(function (k) { if (p.level[k] != null) entry(k).level = p.level[k]; });
    saveOrder(p.order);
  }

  /** Measures that are not in the view now keep their place at the end of the list. */
  function saveOrder (keys) {
    cfg.order = keys.concat((cfg.order || []).filter(function (k) { return keys.indexOf(k) < 0; }));
  }

  function setLevel (key, n) {
    fixPlacement();
    entry(key).level = n;
    changed();
    rebuild();
  }

  function sourceBadge (key, p) {
    var c = MsModel.measureCfg(cfg, key);
    var can = MsModel.possibleSources(cfg, keysNow(), key);
    if (!can.length) return '';
    if (c.source === 'none') return 'starts here';
    if (c.source !== 'pick') return cfg.flow.auto === 'none' ? 'no source chosen' : '';
    var from = (c.from || []).filter(function (k) { return can.indexOf(k) >= 0; });
    return !from.length ? 'no source chosen' : from.length === 1 ? 'from ' + shownName(from[0]) : 'from ' + from.length + ' measures';
  }

  function buildLevelsTab (p) {
    var g = group(p, 'Measures and levels');
    if (!info.measures.length) {
      g.appendChild(help('Open this window from the chart, with measures on the Marks card, to choose their levels.'));
    } else {
      var pl = MsModel.placement(cfg, keysNow());
      g.appendChild(help('Drag a measure to the level it belongs to, or pick the level on its row. Level 1 is the left column. Click a measure to choose what it comes from, its name and color.'));
      g.appendChild(help('“+ Middle level” puts a total between two levels: it collects everything on its left and passes it on to the right, e.g. incomes → Total → spending. “+ Total” adds one to a level, for groups such as Needs and Wants.'));
      if (pl.auto && info.measures.length > 1) g.appendChild(h('p', { className: 'note', textContent: 'No levels chosen yet, so this is a starting layout: the first measure on level 1, the others on level 2.' }));
      var top = Math.max.apply(null, pl.order.map(function (k) { return pl.level[k] || 0; }));
      var shown = Math.min(MsModel.MAX_LEVELS, Math.max(2, top) + 1); // always one empty level to drop into
      var box = h('div', { className: 'lvls' });
      for (var n = 1; n <= shown; n++) {
        box.appendChild(levelBox(n, pl));
        if (n < top) box.appendChild(insertButton(n));
      }
      box.appendChild(levelBox(0, pl));
      liveSort(box);
      g.appendChild(box);
    }

    buildGroups(p);

    var g2 = group(p, 'Automatic links');
    g2.appendChild(selectRow('Shared', 'flow.auto', [['share', 'By size (every source feeds every measure)'], ['fill', 'Top to bottom (fewest links)'], ['none', 'Off (only the sources I choose)']], null, rebuild));
    g2.appendChild(help('Totals don’t say how much of one measure went into another. For measures without a chosen source, the level before is shared out this way. A measure never gives or receives more than its own value.'));

    var g3 = group(p, 'Order and negative values');
    g3.appendChild(selectRow('Order in columns', 'data.sort', [['list', 'As in the list above'], ['value', 'Value (largest first)'], ['name', 'Name (A–Z)'], ['flow', 'Follow the flow (fewest crossings)']]));
    g3.appendChild(selectRow('Negative measures', 'data.negatives', [['hide', 'Leave out (a note names them)'], ['size', 'Draw by size, e.g. costs stored as −500']]));
  }

  /** Named colours shared by several measures; the legend lists them. */
  function buildGroups (p) {
    var g = group(p, 'Color groups');
    g.appendChild(help('A color with a name, for measures that belong together, e.g. “New customers”. Add one, then click a measure above and choose its group. With groups in use, the legend lists them.'));
    cfg.groups.forEach(function (x, i) {
      var col = h('input', { type: 'color', value: x.color });
      col.setAttribute('aria-label', 'Color of group ' + (i + 1));
      col.addEventListener('input', function () { set(['groups', i, 'color'], col.value.toUpperCase()); });
      var nm = h('input', { type: 'text', value: x.name, placeholder: 'Name in the legend' });
      nm.addEventListener('input', function () { set(['groups', i, 'name'], nm.value); });
      nm.addEventListener('change', rebuild);
      var rm = h('button', { type: 'button', className: 'mini', textContent: '✕', title: 'Remove this group' });
      rm.addEventListener('click', function () {
        cfg.groups.splice(i, 1);
        Object.keys(cfg.measures).forEach(function (k) { if (cfg.measures[k] && cfg.measures[k].group === x.id) delete cfg.measures[k].group; });
        changed();
        rebuild();
      });
      g.appendChild(h('div', { className: 'lvl-head cgroup' }, [col, nm, rm]));
    });
    var add = h('button', { type: 'button', className: 'btn btn--small', textContent: '+ Color group' });
    add.addEventListener('click', function () {
      var i = 1;
      while (cfg.groups.some(function (x) { return x.id === 'g' + i; })) i++;
      if (!cfg.groups.length) cfg.legend.show = true;
      cfg.groups.push({ id: 'g' + i, name: 'Group ' + i, color: cfg.nodes.palette[(i - 1) % cfg.nodes.palette.length] });
      changed();
      rebuild();
    });
    g.appendChild(add);
  }

  /** Label settings of single levels, over the general ones. */
  function buildLevelLabels (p) {
    var g = group(p, 'Labels per level');
    g.appendChild(help('Only what should differ from the settings above, e.g. the middle level above its bar and without a value.'));
    var pl = MsModel.placement(cfg, keysNow());
    var used = pl.order.map(function (k) { return pl.level[k]; }).filter(function (n, i, a) { return n > 0 && a.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
    used.forEach(function (n) {
      var own = (cfg.labels.levels || {})[n] || {};
      var changedOne = Object.keys(own).some(function (k) { return own[k]; });
      var d = h('details', { className: 'more' });
      d.open = !!openLabels[n];
      d.addEventListener('toggle', function () { openLabels[n] = d.open; });
      d.appendChild(h('summary', { textContent: Ms.levelName(cfg, n) + (changedOne ? ' (changed)' : '') }));
      var at = function (k) { return ['labels', 'levels', n, k]; };
      var yesNo = [['', 'As above'], ['yes', 'Show'], ['no', 'Hide']];
      d.appendChild(selectRow('Position', at('side'), [['', 'As above'], ['left', 'Left of the node'], ['right', 'Right of the node'], ['above', 'Above the node']]));
      d.appendChild(selectRow('Lines', at('lines'), [['', 'As above'], ['one', 'One (value behind the name)'], ['two', 'Two (value under the name)']]));
      d.appendChild(selectRow('Value', at('value'), yesNo));
      d.appendChild(selectRow('% of column', at('percent'), yesNo));
      d.appendChild(selectRow('Name weight', at('weight'), [['', 'As above']].concat(WEIGHTS)));
      g.appendChild(d);
    });
  }

  function insertButton (n) {
    var b = h('button', { type: 'button', className: 'lvl-add', textContent: '+ Middle level', title: 'Put a total between level ' + n + ' and level ' + (n + 1) });
    b.disabled = MsModel.topLevel(cfg) >= MsModel.MAX_LEVELS;
    if (b.disabled) b.title = 'All ' + MsModel.MAX_LEVELS + ' levels are in use';
    b.addEventListener('click', function () {
      fixPlacement();
      openMeasure = MsModel.insertMiddle(cfg, n);
      changed();
      rebuild();
      showOpen();
    });
    return b;
  }

  function levelBox (n, pl) {
    var b = h('div', { className: 'lvl' + (n ? '' : ' lvl--off') });
    b.setAttribute('data-level', String(n));
    var head = h('div', { className: 'lvl-head' });
    if (n) {
      var col = h('input', { type: 'color', value: cfg.levels[n - 1].color, title: 'Color of level ' + n + ' (Nodes & labels → Color by: Level)' });
      col.addEventListener('input', function () { set(['levels', n - 1, 'color'], col.value.toUpperCase()); });
      var nm = h('input', { type: 'text', value: cfg.names[n] || '', placeholder: 'Level ' + n, title: 'Column header' });
      nm.setAttribute('aria-label', 'Name of level ' + n);
      nm.addEventListener('input', function () { set(['names', n], nm.value); });
      var tot = h('button', { type: 'button', className: 'lvl-total', textContent: '+ Total', title: 'Add a total to this level' });
      tot.addEventListener('click', function () {
        fixPlacement();
        openMeasure = MsModel.newMiddle(cfg, n);
        changed();
        rebuild();
        showOpen();
      });
      head.append(col, h('b', { textContent: String(n) }), nm, tot);
    } else head.appendChild(h('b', { textContent: 'Not shown' }));
    b.appendChild(head);
    var list = h('div', { className: 'lvl-list' });
    pl.order.filter(function (k) { return (pl.level[k] || 0) === n; }).forEach(function (k) { list.appendChild(measureRow(k, n, pl)); });
    b.appendChild(list);
    return b;
  }

  function measureRow (key, n, pl) {
    var item = h('div', { className: 'mitem' + (openMeasure === key ? ' is-open' : '') + (middleOf(key) ? ' is-middle' : '') });
    item.setAttribute('data-key', key);
    var name = h('button', { type: 'button', className: 'mname', title: key });
    var grp = MsModel.groupOf(cfg, key);
    if (grp) {
      var dot = h('span', { className: 'mdot', title: grp.name });
      dot.style.background = grp.color;
      name.appendChild(dot);
    }
    name.appendChild(h('span', { className: 'mtext', textContent: shownName(key) }));
    if (middleOf(key)) name.appendChild(h('span', { className: 'mbadge mbadge--mid', textContent: 'total' }));
    var badge = pl.level[key] == null ? 'new: choose a level' : n ? sourceBadge(key, pl) : '';
    if (badge) name.appendChild(h('span', { className: 'mbadge', textContent: badge }));
    name.addEventListener('click', function () { openMeasure = openMeasure === key ? null : key; rebuild(); showOpen(); });
    var sel = h('select', { title: 'Level' });
    sel.setAttribute('aria-label', 'Level of ' + shownName(key));
    LEVEL_OPTIONS.forEach(function (x) { sel.appendChild(h('option', { value: String(x), textContent: 'Level ' + x })); });
    sel.appendChild(h('option', { value: '0', textContent: 'Not shown' }));
    sel.value = String(n);
    sel.addEventListener('change', function () { setLevel(key, Number(sel.value)); });
    item.appendChild(h('div', { className: 'mrow' }, [h('span', { className: 'grip', textContent: '⋮⋮', title: 'Drag to a level' }), name, h('span', { className: 'mval', textContent: measureOf(key).text }), sel]));
    if (openMeasure === key) item.appendChild(measureBody(key, n));
    return item;
  }

  /** The opened measure: where it comes from, its name, its own colour. */
  function measureBody (key, n) {
    var body = h('div', { className: 'mbody' });
    if (n) {
      var can = MsModel.possibleSources(cfg, keysNow(), key);
      if (!can.length) body.appendChild(help('On the first level: the flow starts here.'));
      else {
        var c = MsModel.measureCfg(cfg, key);
        var r = row('Comes from');
        var sel = h('select');
        [['auto', 'Automatic (the level before)'], ['pick', 'The measures I choose'], ['none', 'Nothing (starts here)']].forEach(function (o) { sel.appendChild(h('option', { value: o[0], textContent: o[1] })); });
        sel.value = c.source === 'pick' || c.source === 'none' ? c.source : 'auto';
        sel.addEventListener('change', function () { fixPlacement(); entry(key).source = sel.value; changed(); rebuild(); showOpen(); });
        r.appendChild(sel);
        body.appendChild(r);
        if (sel.value === 'pick') {
          var box = h('div', { className: 'sources' });
          can.forEach(function (k) {
            var ck = h('input', { type: 'checkbox' });
            ck.checked = (c.from || []).indexOf(k) >= 0;
            ck.addEventListener('change', function () {
              fixPlacement();
              var e = entry(key);
              e.from = (e.from || []).filter(function (x) { return x !== k; });
              if (ck.checked) e.from.push(k);
              changed();
              rebuild();
            });
            box.appendChild(h('label', {}, [ck, h('span', { textContent: shownName(k) })]));
          });
          body.appendChild(box);
        }
      }
    }
    if (middleOf(key)) {
      body.appendChild(selectRow('Value', ['middle', cfg.middle.indexOf(middleOf(key)), 'value'], [['larger', 'Larger of the two sides'], ['in', 'What comes in'], ['out', 'What flows on']]));
      body.appendChild(help('Worked out from the measures on both sides. When they differ, the tooltip shows what is left over or short.'));
    }
    body.appendChild(textRow('Name in the chart', ['measures', key, 'label'], measureOf(key).label));
    if (cfg.groups.length) body.appendChild(selectRow('Color group', ['measures', key, 'group'], [['', 'None']].concat(cfg.groups.map(function (x) { return [x.id, x.name || 'Unnamed']; })), null, rebuild));
    body.appendChild(checkboxRow('Own color', ['measures', key, 'ownColor'], function () {
      if (!entry(key).color) set(['measures', key, 'color'], cfg.levels[Math.max(0, n - 1)].color);
      rebuild();
    }));
    if (MsModel.measureCfg(cfg, key).ownColor) body.appendChild(colorRow('Color', ['measures', key, 'color']));
    if (middleOf(key)) {
      var rm = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Remove this total' });
      rm.addEventListener('click', function () { fixPlacement(); MsModel.removeMiddle(cfg, key); openMeasure = null; changed(); rebuild(); });
      body.appendChild(h('div', { className: 'mremove' }, [rm]));
    }
    return body;
  }

  /**
   * Live sorting: the dragged measure follows the mouse, moves between the levels as it passes over
   * them and the others make room. The window scrolls near its top and bottom. Esc cancels.
   */
  function liveSort (box) {
    box.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !e.target.closest || !e.target.closest('.grip, .mname')) return;
      var item = e.target.closest('.mitem');
      var sx = e.clientX; var sy = e.clientY;
      var y = sy; var grab = 0; var timer = null;
      var panels = document.getElementById('panels');
      if (e.target.closest('.grip')) e.preventDefault();
      var place = function () {
        var boxes = Array.prototype.slice.call(box.querySelectorAll('.lvl'));
        var over = boxes[0];
        boxes.forEach(function (b) { if (b.getBoundingClientRect().top <= y) over = b; });
        var list = over.querySelector('.lvl-list');
        var before = Array.prototype.find.call(list.children, function (c) {
          if (c === item) return false;
          var r = c.getBoundingClientRect();
          return y < r.top + r.height / 2;
        }) || null;
        var next = item.nextElementSibling;
        if (item.parentNode !== list || (before !== next && before !== item)) list.insertBefore(item, before);
        item.style.transform = '';
        item.style.transform = 'translateY(' + Math.round(y - grab - item.getBoundingClientRect().top) + 'px)';
      };
      var tick = function () {
        var pr = panels.getBoundingClientRect();
        var dy = y < pr.top + 36 ? -12 : y > pr.bottom - 36 ? 12 : 0;
        if (dy) { var was = panels.scrollTop; panels.scrollTop += dy; if (panels.scrollTop !== was) place(); }
        timer = requestAnimationFrame(tick);
      };
      var onMove = function (ev) {
        y = ev.clientY;
        if (!dragging) {
          if (Math.abs(ev.clientX - sx) < 5 && Math.abs(y - sy) < 5) return;
          dragging = true;
          window.focus(); // so Esc reaches this window even when nothing in it was clicked before
          grab = sy - item.getBoundingClientRect().top;
          item.classList.add('is-dragged');
          box.classList.add('is-sorting');
          timer = requestAnimationFrame(tick);
        }
        ev.preventDefault();
        place();
      };
      var stop = function (cancel) {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        document.removeEventListener('keydown', onKey, true);
        if (!dragging) return;
        dragging = false;
        cancelAnimationFrame(timer);
        // the click that ends a drag must not also open the measure
        var kill = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
        window.addEventListener('click', kill, true);
        setTimeout(function () { window.removeEventListener('click', kill, true); }, 0);
        if (!cancel) {
          fixPlacement();
          var order = [];
          Array.prototype.forEach.call(box.querySelectorAll('.mitem'), function (it) {
            var k = it.getAttribute('data-key');
            order.push(k);
            var n = Number(it.closest('.lvl').getAttribute('data-level'));
            // a new measure left lying in "Not shown" stays new, unless it was the one dragged
            if (n || it === item || MsModel.measureCfg(cfg, k).level != null) entry(k).level = n;
          });
          saveOrder(order);
          changed();
        }
        rebuild();
      };
      var onUp = function () { stop(false); };
      var onCancel = function () { stop(true); };
      var onKey = function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(true); } };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
      document.addEventListener('keydown', onKey, true);
    });
  }

  // ---------------------------------------------------------------------------
  // Nodes & labels
  // ---------------------------------------------------------------------------
  function buildNodesTab (p) {
    var g1 = group(p, 'Nodes');
    g1.appendChild(rangeRow('Width', 'nodes.width', 6, 40, 1, ' px'));
    g1.appendChild(rangeRow('Corner radius', 'nodes.radius', 0, 20, 1, ' px'));
    g1.appendChild(rangeRow('Vertical gap', 'nodes.gap', 0, 40, 1, ' px'));
    g1.appendChild(help('A node is as tall as its measure. The gap shrinks on its own when a column is crowded.'));
    var cb = selectRow('Color by', 'nodes.colorBy', [['level', 'Level (one color per column)'], ['measure', 'Measure (each its own)'], ['source', 'Main source (color flows on)'], ['single', 'One color']]);
    cb.querySelector('select').addEventListener('change', rebuild);
    g1.appendChild(cb);
    if (cfg.nodes.colorBy === 'single') g1.appendChild(colorRow('Color', 'nodes.color'));
    if (cfg.nodes.colorBy === 'measure' || cfg.nodes.colorBy === 'source') {
      g1.appendChild(help(cfg.nodes.colorBy === 'source' ? 'A measure takes the color of the measure most of it comes from. The ones that start a flow use these colors in turn.' : 'The colors are used in turn, in the order of the list in Levels.'));
      for (var i = 0; i < cfg.nodes.palette.length; i++) g1.appendChild(colorRow('Palette color ' + (i + 1), ['nodes', 'palette', i]));
    }
    if (cfg.nodes.colorBy === 'level') g1.appendChild(help('Level colors are set in Levels. A measure’s color group or own color (Levels → click the measure) wins.'));

    var g2 = group(p, 'Labels');
    g2.appendChild(checkboxRow('Show labels', 'labels.show'));
    g2.appendChild(selectRow('Side', 'labels.side', [['auto', 'Auto (right of the node, left in the last column)'], ['outside', 'Outside (first left, last right, middle above)'], ['right', 'Right of the node'], ['left', 'Left of the node'], ['above', 'Above the node']]));
    g2.appendChild(selectRow('Lines', 'labels.lines', [['auto', 'Auto (two when there is room)'], ['one', 'One (value behind the name)'], ['two', 'Two (value under the name)']]));
    g2.appendChild(checkboxRow('Show value', 'labels.showValue'));
    g2.appendChild(checkboxRow('Show % of column total', 'labels.showPercent'));
    g2.appendChild(selectRow('Decimals of the %', 'labels.percentDecimals', [['auto', 'Auto (one below 10%)'], ['0', 'None'], ['1', 'One']]));
    g2.appendChild(numberRow('Max width (px)', 'labels.maxWidth', 40, 400, 5));
    g2.appendChild(numberRow('Lines for long names', 'labels.nameLines', 1, 6, 1));
    g2.appendChild(help('A name that doesn’t fit goes on to a new line, up to this many; then it gets “…” (hover for the full name). Where a column is crowded, names get fewer lines, and labels that still overlap are left out, smallest first.'));
    g2.appendChild(checkboxRow('Outline for readability', 'labels.halo'));
    g2.appendChild(colorRow('Outline color', 'labels.haloColor'));

    var g3 = group(p, 'Label text');
    g3.appendChild(fontFamilyRow('Font', 'labels.font'));
    g3.appendChild(numberRow('Size (px)', 'labels.size', 8, 30, 1));
    g3.appendChild(selectRow('Name weight', 'labels.weight', WEIGHTS));
    g3.appendChild(colorRow('Name color', 'labels.color'));
    g3.appendChild(selectRow('Value weight', 'labels.valueWeight', WEIGHTS));
    g3.appendChild(colorRow('Value color', 'labels.valueColor'));
    buildLevelLabels(p);
  }

  // ---------------------------------------------------------------------------
  // Links & highlight
  // ---------------------------------------------------------------------------
  function buildLinksTab (p) {
    var g1 = group(p, 'Links');
    var lc = selectRow('Color', 'links.color', [['source', 'From the source node'], ['target', 'From the target node'], ['outer', 'From the measure (not the total)'], ['gradient', 'Gradient (source to target)'], ['single', 'One color']]);
    lc.querySelector('select').addEventListener('change', rebuild);
    g1.appendChild(lc);
    if (cfg.links.color === 'single') g1.appendChild(colorRow('Link color', 'links.singleColor'));
    if (cfg.links.color === 'outer') g1.appendChild(help('Links into a total take the color of the measure they come from, links out of it the color of the measure they go to.'));
    if (cfg.links.color === 'gradient') g1.appendChild(help('With more than 600 links the gradient falls back to the source color.'));
    g1.appendChild(rangeRow('Opacity', 'links.opacity', 5, 100, 1, '%'));

    var g2 = group(p, 'Highlight');
    g2.appendChild(checkboxRow('Highlight on hover', 'highlight.hover'));
    g2.appendChild(help('Hover a node: everything before and after it lights up. Hover a link: that link and its two nodes. A click keeps the highlight until you click again, click empty space or press Esc.'));
    g2.appendChild(rangeRow('Highlighted links', 'highlight.linkOpacity', 10, 100, 1, '%'));
    g2.appendChild(rangeRow('Everything else', 'highlight.dimOpacity', 0, 60, 1, '%'));
    g2.appendChild(colorRow('Search match outline', 'highlight.matchColor'));
  }

  // ---------------------------------------------------------------------------
  // Numbers
  // ---------------------------------------------------------------------------
  function buildNumbersTab (p) {
    var g1 = group(p, 'Number format');
    var fmtRow = selectRow('Format', 'numbers.scale', [['dynamic', 'Dynamic (K / M / B)'], ['K', 'Thousands (K)'], ['M', 'Millions (M)'], ['B', 'Billions (B)'],
      ['none', 'Full number'], ['percent', 'Percentage (value is a 0–1 ratio)']]);
    g1.appendChild(fmtRow);
    g1.appendChild(checkboxRow('Always 3 digits', 'numbers.significant'));
    g1.appendChild(help('1.17B, 96.4M, 298M: as many decimals as leave three digits, instead of the number below.'));
    g1.appendChild(numberRow('Decimal places', 'numbers.decimals', 0, 6, 1));
    g1.appendChild(textRow('Unit', 'numbers.unit', 'e.g. SAR'));
    g1.appendChild(selectRow('Unit position', 'numbers.unitPosition', [['suffix', 'After number'], ['prefix', 'Before number']]));
    var sample = h('div', { className: 'sample' });
    var upd = function () { sample.textContent = 'Preview: ' + Ms.formatNumber(1284500, cfg.numbers) + '   ' + Ms.formatNumber(46200, cfg.numbers) + '   ' + Ms.formatNumber(0.4523, cfg.numbers); };
    upd();
    g1.addEventListener('input', upd);
    g1.addEventListener('change', upd);
    g1.appendChild(sample);
    g1.appendChild(help('Used for the values in labels and column totals. The tooltip always shows the full number.'));

    var g2 = group(p, 'Text');
    g2.appendChild(fontFamilyRow('Font of column totals', 'numbers.font'));
  }

  // ---------------------------------------------------------------------------
  // Headers & legend
  // ---------------------------------------------------------------------------
  function buildLegendTab (p) {
    var g1 = group(p, 'Column headers');
    g1.appendChild(checkboxRow('Show headers', 'headers.show'));
    g1.appendChild(checkboxRow('Show column totals', 'headers.totals'));
    g1.appendChild(fontFamilyRow('Font', 'headers.font'));
    g1.appendChild(numberRow('Size (px)', 'headers.size', 7, 24, 1));
    g1.appendChild(selectRow('Weight', 'headers.weight', WEIGHTS));
    g1.appendChild(colorRow('Color', 'headers.color'));
    g1.appendChild(checkboxRow('Uppercase', 'headers.uppercase'));
    g1.appendChild(rangeRow('Letter spacing', 'headers.spacing', 0, 0.3, 0.01, ' em'));
    g1.appendChild(help('Header texts are the level names in Levels.'));

    var g2 = group(p, 'Legend');
    g2.appendChild(checkboxRow('Show legend', 'legend.show'));
    g2.appendChild(help('Lists the color groups (Levels → Color groups). Without groups, the level colors when Nodes & labels → Color by is “Level”.'));
    g2.appendChild(segRow('Position', 'legend.position', [['header', 'Next to title'], ['top', 'Above chart'], ['bottom', 'Below chart']]));
    g2.appendChild(fontFamilyRow('Font', 'legend.font'));
    g2.appendChild(numberRow('Size (px)', 'legend.size', 7, 24, 1));
    g2.appendChild(colorRow('Color', 'legend.color'));
  }

  // ---------------------------------------------------------------------------
  // Search & actions
  // ---------------------------------------------------------------------------
  function buildSearchTab (p) {
    var g1 = group(p, 'Search box');
    g1.appendChild(checkboxRow('Show search box', 'search.show'));
    g1.appendChild(textRow('Placeholder', 'search.placeholder', 'Search measures…'));
    g1.appendChild(segRow('Matches', 'search.mode', [['highlight', 'Highlight their flow'], ['filter', 'Show only their flow']]));
    g1.appendChild(numberRow('Width (px)', 'search.width', 100, 400, 10));
    g1.appendChild(help('Typing finds measures by name and outlines them. Esc clears.'));

    var g2 = group(p, 'Tooltip');
    g2.appendChild(checkboxRow('Show tooltip', 'tooltip.show'));
    g2.appendChild(checkboxRow('Use Tableau’s tooltip', 'interaction.tableauTooltip'));
    g2.appendChild(help('Shows the tooltip you design in Tableau (Worksheet → Tooltip), including viz in tooltip, instead of this extension’s own tooltip. Needs Tableau 2024.2 or newer; older versions keep the extension’s tooltip.'));

    var g3 = group(p, 'Actions');
    g3.appendChild(checkboxRow('Select in Tableau', 'interaction.selectInTableau'));
    g3.appendChild(help('Clicking a measure selects it in the worksheet, so dashboard actions follow. Works with Measure Names on its tile; with measures dropped one by one, a click only keeps the highlight.'));
    g3.appendChild(checkboxRow('Right-click menu', 'interaction.rightClickMenu'));
    g3.appendChild(segRow('Double-click a node', 'interaction.dblclick', [['format', 'Open its settings'], ['none', 'Nothing']]));
    g3.appendChild(segRow('Format window', 'interaction.dialog', [['onTop', 'On top of Tableau'], ['floating', 'Floating']]));
    g3.appendChild(help('On top keeps this window in front of Tableau until Done. Floating lets you click the workbook, but the window can go behind Tableau. Takes effect the next time it opens.'));
  }

  // ---------------------------------------------------------------------------
  // Title & text, Card (Bar Chart's)
  // ---------------------------------------------------------------------------
  function buildTextTab (p) {
    var g1 = group(p, 'Title');
    g1.appendChild(checkboxRow('Show title', 'title.show'));
    g1.appendChild(kit.tokenTextRow('Title', 'title.text', 'Flow', { tokens: ['total', 'nodes', 'links', 'flow'] }));
    g1.appendChild(kit.tokenHelp('This chart also has {total}, {nodes}, {links} and {flow} (the level names joined by →). {total} is the first level’s total.'));
    g1.appendChild(segRow('Alignment', 'title.align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
    fontRows(g1, 'title');

    var g2 = group(p, 'Explanation text');
    g2.appendChild(checkboxRow('Show explanation', 'explanation.show'));
    g2.appendChild(checkboxRow('Keep space when empty', 'explanation.reserveSpace'));
    g2.appendChild(kit.tokenTextRow('Text', 'explanation.text', 'Hover a measure to follow its flow', { tokens: ['total', 'nodes', 'links', 'flow'] }));
    fontRows(g2, 'explanation', true);
  }

  function buildCardTab (p) {
    var g1 = group(p, 'Card');
    g1.appendChild(numberRow('Padding (px)', 'card.padding', 0, 60, 1));
    g1.appendChild(numberRow('Space above chart', 'card.gap', 0, 60, 1));

    var g2 = group(p, 'Background');
    g2.appendChild(colorRow('Color', 'card.bgColor'));
    g2.appendChild(rangeRow('Opacity', 'card.bgOpacity', 0, 100, 1, '%'));
    g2.appendChild(numberRow('Rounded corners (px)', 'card.radius', 0, 200, 1));
    g2.appendChild(help('0% is fully transparent. Set worksheet and container shading to None in Tableau to see through.'));

    var g3 = group(p, 'Chart area background');
    g3.appendChild(colorRow('Color', 'card.plotBg'));
    g3.appendChild(rangeRow('Opacity', 'card.plotBgOpacity', 0, 100, 1, '%'));
    
    var gExp = group(p, 'Export');
    gExp.appendChild(checkboxRow('Save as picture button', 'export.picture'));
    gExp.appendChild(help('Shows a button in the top-right corner (on hover) that saves the chart as a PNG picture.'));
    var gData = group(p, 'Data');
    gData.appendChild(numberRow('Maximum rows', 'data.maxRows', 0, 1000000, 1));
    gData.appendChild(h('div', { className: 'help', textContent: 'How many rows are read from the worksheet (0 = all). When rows are left out, a note in the corner of the chart says so.' }));

  }

  // ---------------------------------------------------------------------------
  // Presets tab: export / import the chart's settings (file, clipboard, or
  // "My presets" kept in this browser)
  // ---------------------------------------------------------------------------
  var PRESET_TYPE = 'tableau-measure-sankey-preset';
  var PRESET_STORE = 'measure-sankey:presets:v1';

  /**
   * Preset format version. Presets keep only the settings that differ from the
   * defaults, so new options and changed defaults reach old presets on their
   * own. When a setting is renamed or moved, bump this and add a step to
   * PRESET_MIGRATIONS so older preset files keep working.
   *   1 → first format (2026-12-24)
   */
  var PRESET_VERSION = 1;
  var PRESET_MIGRATIONS = {};

  function migratePreset (pr) {
    var v = Number(pr.version) || 1;
    if (v > PRESET_VERSION) throw new Error('This preset was made with a newer Measure Sankey. Update the extension, then import it again.');
    pr = Ms.clone(pr);
    for (; v < PRESET_VERSION; v++) if (PRESET_MIGRATIONS[v]) pr = PRESET_MIGRATIONS[v](pr) || pr;
    pr.version = PRESET_VERSION;
    return pr;
  }

  /**
   * Settings tied to this worksheet's fields (levels and sources of
   * the measures, level names, title text). "Look only" presets leave them out,
   * and an import keeps the chart's own unless asked otherwise.
   */
  var FIELD_PATHS = ['paramControls', 'measures', 'middle', 'groups', 'order', 'names', 'title.text', 'explanation.text'];

  var presetUi = { scope: 'look', name: '', keepFields: true, msg: null, pasted: '' };

  /** Only the settings that differ from the defaults (smaller files, future-proof). */
  function diffFromDefaults (cur, def) {
    if (Array.isArray(cur) || cur == null || typeof cur !== 'object') return JSON.stringify(cur) === JSON.stringify(def) ? undefined : Ms.clone(cur);
    if (def == null || typeof def !== 'object' || Array.isArray(def) || !Object.keys(def).length) {
      return Object.keys(cur).length ? Ms.clone(cur) : undefined;
    }
    var out = {};
    Object.keys(cur).forEach(function (k) {
      var d = diffFromDefaults(cur[k], def[k]);
      if (d !== undefined) out[k] = d;
    });
    return Object.keys(out).length ? out : undefined;
  }

  function makePreset (scope, name) {
    var s = Ms.clone(cfg);
    if (scope === 'look') FIELD_PATHS.forEach(function (p) { delAt(s, p); });
    return {
      type: PRESET_TYPE,
      version: PRESET_VERSION,
      name: name || 'Measure Sankey preset',
      scope: scope,
      exported: new Date().toISOString(),
      settings: diffFromDefaults(s, Ms.DEFAULTS) || {}
    };
  }

  /** Accepts a preset file, or the raw settings JSON of a workbook. */
  function parsePreset (text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error('This isn’t valid JSON. Paste the whole preset, from { to }.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('This isn’t a Measure Sankey preset.');
    if (o.type && o.type !== PRESET_TYPE) throw new Error('This preset is for another extension (' + o.type + ').');
    if (o.type === PRESET_TYPE) {
      if (!o.settings || typeof o.settings !== 'object') throw new Error('The preset has no settings.');
      return migratePreset(o);
    }
    if (o.measureSankey1) { try { o = typeof o.measureSankey1 === 'string' ? JSON.parse(o.measureSankey1) : o.measureSankey1; } catch (e) { /* fall through */ } }
    var known = Object.keys(o).filter(function (k) { return k in Ms.DEFAULTS; });
    if (!known.length) throw new Error('No Measure Sankey settings found in this file.');
    return { type: PRESET_TYPE, version: PRESET_VERSION, name: 'Imported settings', scope: 'all', settings: o };
  }

  function applyImported (pr, keepFields) {
    pr = migratePreset(pr);
    var next = Ms.readFrom(pr.settings);
    FIELD_PATHS.forEach(function (p) {
      var has = getAt(pr.settings, p) !== undefined;
      if (keepFields || pr.scope === 'look' || !has) setAt(next, p, Ms.clone(getAt(cfg, p)));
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
    return (String(name || 'measure-sankey-preset').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'measure-sankey-preset') + '.json';
  }

  function presetMsg (g) {
    // kept for a few seconds: the tab is rebuilt when the chart reports back after an import
    if (!presetUi.msg || Date.now() - presetUi.msg.t > 8000) { presetUi.msg = null; return; }
    g.appendChild(h('p', { className: 'preset-msg' + (presetUi.msg.error ? ' is-error' : ''), textContent: presetUi.msg.text }));
  }

  function say (text, error) { presetUi.msg = { text: text, error: !!error, t: Date.now() }; rebuild(); }

  function describe (pr) {
    var d = pr.exported ? new Date(pr.exported) : null;
    return (pr.scope === 'look' ? 'Look only' : 'Everything') + (d && !isNaN(d) ? ' · ' + d.toLocaleDateString() : '');
  }

  function buildPresetsTab (p) {
    presetMsg(p);
    // ---- Export
    var g1 = group(p, 'Export');
    g1.appendChild(help('Saves this chart’s settings as a preset you can import into another Measure Sankey, in this or any workbook.'));
    var rName = row('Preset name');
    var name = h('input', { type: 'text', value: presetUi.name, placeholder: 'e.g. Dark compact' });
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
      ? 'Level colours, nodes, links, highlight, headers, legend, search, card… Leaves out what belongs to these measures: their levels, sources, names, colors and color groups, the level names, title and explanation text.'
      : 'Every setting, including the levels, sources and names of the measures and the title and explanation text. Best for a copy of the same sheet.'));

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
    g2.appendChild(help('Applies a preset to this chart. Cancel at the bottom undoes it.'));
    g2.appendChild((function () {
      var r = row('Keep this chart’s');
      var input = h('input', { type: 'checkbox' });
      input.checked = presetUi.keepFields;
      input.addEventListener('change', function () { presetUi.keepFields = input.checked; });
      r.appendChild(h('div', { className: 'inline' }, [input, h('span', { className: 'help preset-inline-help', textContent: 'measure levels and sources, level names, title text' })]));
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
        name: 'Measure Sankey',
        themeMap: Ms.THEME_MAP,
        getSettings: function () { return cfg; },
        applySettings: function (next) { cfg = Ms.normalize(next); changed(); rebuild(); }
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
        var r = Ms.iconHtml(ic.builtinId, ic.color);
        slot.innerHTML = r.html;
        slot.classList.toggle('slot--dark', !!r.icon.light);
        name.textContent = r.icon.label;
      } else if (ic.mask && ic.dataUrl) {
        var t = 24; var iw = ic.w || 1; var ih = ic.h || 1;
        var W = iw >= ih ? t : Math.round(t * iw / ih); var H = iw >= ih ? Math.round(t * ih / iw) : t;
        var mk = 'url(' + ic.dataUrl + ') center / contain no-repeat';
        slot.innerHTML = '<span style="display:block;width:' + W + 'px;height:' + H + 'px;background-color:' + ic.color + ';-webkit-mask:' + mk + ';mask:' + mk + '"></span>';
        name.textContent = ic.name || 'Uploaded image';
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

    if (ic.source === 'shape') ic.source = 'upload'; // Tableau shapes were removed: a picked shape is kept as an image
    var sources = [['builtin', 'Built-in'], ['upload', 'Upload']];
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
        Ms.ICON_GROUPS.forEach(function (groupName) {
          var icons = Ms.ICONS.filter(function (icon) { return icon.group === groupName; });
          if (!icons.length) return;
          gridWrap.appendChild(h('div', { className: 'grid-title', textContent: groupName + ' (' + icons.length + ')' }));
          var grid = h('div', { className: 'grid' });
          icons.forEach(function (icon) {
            var cell = h('button', { type: 'button', className: 'cell', title: icon.label });
            if (icon.light) cell.classList.add('cell--dark');
            cell.innerHTML = Ms.iconHtml(icon.id, ic.color).html;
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
    } else {
      body.appendChild(colorRow('Icon color', 'icon.color', function () { refreshPreview(); }));
      body.appendChild(help(ic.dataUrl && !ic.mask ? 'This image keeps its own colours (added before uploads became one-colour shapes). Upload it again to recolour it.' : 'Uploads become one-colour shapes like the built-ins, so Size and Icon color apply.'));
      buildUpload(body, refreshPreview);
    }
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
      textContent: 'The image becomes a one-colour shape (its transparent or light background is dropped), stored at 96 px.'
    }));

    var take = function (file) {
      if (!file) return;
      blobToMask(file).then(function (m) {
        cfg.icon.source = 'upload';
        cfg.icon.dataUrl = m.url;
        cfg.icon.mask = true;
        cfg.icon.w = m.w;
        cfg.icon.h = m.h;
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

  // ---------------------------------------------------------------------------
  // Images
  // ---------------------------------------------------------------------------

  /**
   * Turns an image into a one-colour shape like the built-in icons: a 96 px PNG
   * whose alpha is the shape. Transparent images keep their alpha; opaque ones
   * (JPG, logos on white) use darkness against a light background, or lightness
   * against a dark one.
   */
  function blobToMask (blob) {
    return readAsDataUrl(blob).then(function (url) {
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth || 96; var hh = img.naturalHeight || 96;
          var k = 96 / Math.max(w, hh);
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k));
          var ctx = c.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, c.width, c.height);
          var d = ctx.getImageData(0, 0, c.width, c.height);
          var px = d.data;
          var n = px.length / 4;
          var see = 0;
          for (var i = 0; i < n; i++) if (px[i * 4 + 3] < 250) see++;
          var useAlpha = see > n * 0.02;
          // background brightness from the border
          var lumAt = function (j) { return (0.2126 * px[j] + 0.7152 * px[j + 1] + 0.0722 * px[j + 2]) / 255; };
          var bsum = 0; var bn = 0;
          for (var x = 0; x < c.width; x++) { bsum += lumAt(x * 4) + lumAt(((c.height - 1) * c.width + x) * 4); bn += 2; }
          var lightBg = bsum / bn >= 0.5;
          for (var p2 = 0; p2 < n; p2++) {
            var o = p2 * 4;
            var a = px[o + 3] / 255;
            if (!useAlpha) { var l = lumAt(o); a = lightBg ? 1 - l : l; a = Math.max(0, Math.min(1, (a - 0.06) / 0.88)); }
            px[o] = 0; px[o + 1] = 0; px[o + 2] = 0; px[o + 3] = Math.round(a * 255);
          }
          ctx.putImageData(d, 0, 0);
          resolve({ url: c.toDataURL('image/png'), w: c.width, h: c.height });
        };
        img.onerror = function () { reject(new Error('unsupported image format')); };
        img.src = url;
      });
    });
  }

  // ---------------------------------------------------------------------------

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

  /**
   * A change is shown in the chart at once through the live-preview channel
   * (localStorage, see the chart's onLiveSettings), and saved to the workbook a
   * moment later. Saves never overlap: a change during a save is saved after it.
   */
  var liveTimer = null;
  function changed () {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(pushLive, 16);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 450);
    if (hist) hist.record();
  }

  function pushLive () {
    if (!info.liveId) return;
    try { window.localStorage.setItem('measure-sankey:live:' + info.liveId, JSON.stringify({ t: Date.now(), cfg: cfg })); } catch (e) { /* preview only */ }
  }

  function flush () {
    clearTimeout(saveTimer);
    clearTimeout(liveTimer);
    pushLive();
    return persist();
  }

  var saving = null;
  var saveAgain = false;
  function persist () {
    if (saving) { saveAgain = true; return saving; }
    try {
      setStatus('Saving…');
      saving = Ms.write(cfg).then(function () { setStatus('Saved'); })
        .catch(function (err) { setStatus('Could not save: ' + (err && err.message)); console.error(err); })
        .then(function () {
          saving = null;
          if (saveAgain) { saveAgain = false; return persist(); }
        });
      return saving;
    } catch (err) {
      console.error(err);
      saving = null;
      return Promise.resolve();
    }
  }

  /** The chart sends back what the dialog lists (fields, legend items …) after each change. */
  function onChartInfo (e) {
    if (!info.liveId || e.key !== 'measure-sankey:info:' + info.liveId || !e.newValue) return;
    var p;
    try { p = JSON.parse(e.newValue); } catch (err) { return; }
    var before = JSON.stringify(info);
    Object.keys(info).forEach(function (k) { if (k !== 'focus' && k !== 'liveId' && p[k] != null) info[k] = p[k]; });
    if (JSON.stringify(info) === before) return;
    var a = document.activeElement;
    var typing = a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /text|number|search/.test(a.type)));
    if (!typing && !dragging) rebuild();
  }

  function cleanupLive () {
    try {
      window.localStorage.removeItem('measure-sankey:live:' + info.liveId);
      window.localStorage.removeItem('measure-sankey:info:' + info.liveId);
    } catch (e) { /* ignore */ }
  }

  function close () {
    cleanupLive();
    tableau.extensions.ui.closeDialog(' ');
  }

  window.MeasureSankeyConfigure = { init: init };
})();
