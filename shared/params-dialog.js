'use strict';

/**
 * ExtParamsTab — the Parameters tab of every chart's Format dialog: which Tableau parameters are
 * shown in the chart (shared/params.js draws them), where, and how each one looks.
 *
 * In a configure.js:
 *   { id: 'params', label: 'Parameters', build: buildParamsTab, keys: ['paramControls'] }
 *   function buildParamsTab (p) {
 *     ExtParamsTab.build(p, { config: Wf, settings: function () { return cfg.paramControls; }, changed: changed, rebuild: rebuild });
 *   }
 * settings() returns the dialog's working copy (edited in place), changed() saves it, rebuild()
 * draws the open tab again. The list of parameters comes from the chart (ExtText.addInfo).
 */
(function (root) {
  let picked = null; // name of the parameter being formatted

  /** What the chart sent: { params: [{ name, value, open, choices }], fields: [{ name, values }] }. */
  function info () {
    const c = root.ExtText.dialogData().controls || {};
    return { params: c.params || [], fields: c.fields || [] };
  }

  /** Adds the parameter (first tick) or shows / hides it; its formatting is kept while hidden. */
  function toggle (o, name, on) {
    const it = o.items.find(function (x) { return x.name === name; });
    if (it) it.show = on;
    else if (on) o.items.push(root.ExtParams.normalize({ name: name }));
  }

  /** Moves a shown parameter past its neighbour that is also shown. */
  function move (o, name, dir) {
    const i = o.items.findIndex(function (x) { return x.name === name; });
    let j = i + dir;
    while (o.items[j] && !root.ExtParams.normalize(o.items[j]).show) j += dir;
    if (i < 0 || !o.items[j]) return false;
    const t = o.items[i];
    o.items[i] = o.items[j];
    o.items[j] = t;
    return true;
  }

  /** The look of one control on every other one; what belongs to a parameter (values, names, texts) stays. */
  function applyLook (o, from) {
    const c = root.ExtCore.clone;
    o.items.forEach(function (it, i) {
      if (it === from) return;
      const next = root.ExtParams.normalize(it);
      ['control', 'colors', 'box'].forEach(function (k) { next[k] = c(from[k]); });
      ['label', 'explanation'].forEach(function (k) {
        const text = next[k].text;
        next[k] = c(from[k]);
        next[k].text = text;
      });
      o.items[i] = next;
    });
  }

  /** The choices of one item, as the chart lists them. */
  function choicesOf (it, data) {
    if (it.source === 'typed') return root.ExtParams.parseTyped(it.typed).map(function (c) {
      const p = data.params.find(function (x) { return x.name === it.name; });
      return { key: root.ExtParams.keyOf(p, c.raw), label: c.formatted };
    });
    if (it.source === 'field') {
      const f = data.fields.find(function (x) { return x.name === it.field; });
      const p = data.params.find(function (x) { return x.name === it.name; });
      return f ? f.values.map(function (v) { return { key: root.ExtParams.keyOf(p, v.key), label: v.label }; }) : [];
    }
    const p = data.params.find(function (x) { return x.name === it.name; });
    return p ? p.choices : [];
  }

  function build (panel, d) {
    const D = root.ExtDialog;
    const h = D.h;
    const o = d.settings();
    const data = info();
    o.items.forEach(function (it, i) { o.items[i] = root.ExtParams.normalize(it); });
    const changed = d.changed;
    const redo = function () { changed(); d.rebuild(); };
    const small = function (text, title, fn) {
      const b = h('button', { type: 'button', className: 'btn btn--small', textContent: text, title: title || '' });
      b.addEventListener('click', fn);
      return b;
    };

    // ---- Which parameters ----------------------------------------------------
    const g0 = D.group(panel, 'Show in the chart');
    g0.appendChild(D.help('Tick a parameter to put its control in this chart. Viewers change it there. Unticking keeps its formatting.'));
    const names = o.items.map(function (x) { return x.name; });
    const known = data.params.map(function (x) { return x.name; });
    const all = names.concat(known.filter(function (n) { return names.indexOf(n) < 0; }));
    if (!all.length) {
      g0.appendChild(h('p', { className: 'note', textContent: 'No parameters were found in this workbook. Create one in Tableau, then open Format Extension again.' }));
    }
    all.forEach(function (n) {
      const it = o.items.find(function (x) { return x.name === n; });
      const p = data.params.find(function (x) { return x.name === n; });
      const on = !!it && it.show;
      const box = h('input', { type: 'checkbox' });
      box.checked = on;
      box.setAttribute('aria-label', 'Show ' + n);
      box.addEventListener('change', function () { toggle(o, n, box.checked); if (box.checked) picked = n; redo(); });
      const line = h('label', { className: 'param-pick' }, [box, h('span', { textContent: n }),
        h('span', { className: 'help', textContent: p ? p.value : 'not in this workbook' })]);
      line.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto;cursor:pointer';
      line.lastChild.style.cssText = 'margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      const r = h('div', { className: 'inline param-line' }, [line]);
      r.style.minHeight = '28px';
      if (on) {
        r.appendChild(small('↑', 'Earlier', function () { if (move(o, n, -1)) redo(); }));
        r.appendChild(small('↓', 'Later', function () { if (move(o, n, 1)) redo(); }));
      }
      g0.appendChild(r);
    });
    const shown = o.items.filter(function (x) { return x.show; });
    if (!shown.length) return;

    // ---- Where -----------------------------------------------------------------
    const place = kitFor(o, d);
    const g1 = D.group(panel, 'Place');
    g1.appendChild(place.selectRow('Position', 'place', [['header', 'Header, right side'], ['top', 'Own row above the chart'], ['bottom', 'Own row below the chart']], null, d.rebuild));
    if (o.place === 'header') {
      g1.appendChild(D.help('Next to the export button. When the title would get too little room, or there is no title, the controls get their own row.'));
      g1.appendChild(place.segRow('Height in header', 'vAlign', [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]));
    }
    g1.appendChild(place.segRow('Align in own row', 'align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]));
    g1.appendChild(place.numberRow('Between controls (px)', 'gap', 0, 60, 1));

    // ---- One parameter ------------------------------------------------------------
    let it = shown.find(function (x) { return x.name === picked; }) || shown[0];
    picked = it.name;
    const kit = kitFor(it, d);
    const p = data.params.find(function (x) { return x.name === it.name; });
    const g2 = D.group(panel, 'Format a parameter');
    const rp = kit.row('Parameter');
    const sel = h('select');
    shown.forEach(function (x) { sel.appendChild(h('option', { value: x.name, textContent: x.name })); });
    sel.value = it.name;
    sel.addEventListener('change', function () { picked = sel.value; d.rebuild(); });
    rp.appendChild(sel);
    g2.appendChild(rp);
    const btns = h('div', { className: 'inline preset-btns' }, [
      small('Reset this parameter', 'Back to the default look', function () {
        o.items[o.items.indexOf(it)] = root.ExtParams.normalize({ name: it.name });
        redo();
      })
    ]);
    if (o.items.length > 1) btns.insertBefore(small('Use this look for all', 'Copies style, colors, label and box to every other parameter', function () { applyLook(o, it); redo(); }), btns.firstChild);
    g2.appendChild(btns);

    const g3 = D.group(panel, 'Values');
    g3.appendChild(kit.selectRow('Values from', 'source', [['auto', 'The parameter’s own list or range'], ['field', 'A field on this worksheet'], ['typed', 'A list typed here']], null, d.rebuild));
    if (it.source === 'auto' && p && p.open) {
      const warn = h('p', { className: 'note', textContent: 'This parameter accepts any value, so it has no list and is not shown yet. Choose “A field on this worksheet” or “A list typed here”.' });
      g3.appendChild(warn);
    }
    if (it.source === 'field') {
      const list = [['', 'Choose a field…']].concat(data.fields.map(function (f) { return [f.name, f.name]; }));
      if (it.field && !data.fields.some(function (f) { return f.name === it.field; })) list.push([it.field, it.field + ' (not on this worksheet)']);
      g3.appendChild(kit.selectRow('Field', 'field', list, null, d.rebuild));
      g3.appendChild(D.help('Only values in this chart’s data are listed. If the parameter filters this chart, type the list instead, or the other values disappear.'));
    }
    if (it.source === 'typed') {
      const r = kit.row('List');
      const ta = h('textarea', { value: it.typed, placeholder: 'One value per line\nvalue | label', spellcheck: false });
      ta.style.height = '92px';
      ta.addEventListener('input', function () { it.typed = ta.value; changed(); });
      ta.addEventListener('change', d.rebuild);
      r.appendChild(ta);
      g3.appendChild(r);
      g3.appendChild(D.help('One value per line, as the parameter expects it. “West | Western region” shows a different label. Dates: 2026-12-31.'));
    }
    choicesOf(it, data).slice(0, 200).forEach(function (c) {
      const r = kit.row(c.label);
      const input = h('input', { type: 'text', value: it.options.labels[c.key] || '', placeholder: c.label });
      input.addEventListener('input', function () {
        if (input.value.trim() === '') delete it.options.labels[c.key]; else it.options.labels[c.key] = input.value;
        changed();
      });
      const show = h('input', { type: 'checkbox', title: 'Show this value' });
      show.checked = !it.options.hidden[c.key];
      show.addEventListener('change', function () {
        if (show.checked) delete it.options.hidden[c.key]; else it.options.hidden[c.key] = true;
        changed();
      });
      const cap = h('span', { className: 'help', textContent: 'show' });
      cap.style.margin = '0';
      r.appendChild(h('div', { className: 'inline' }, [input, show, cap]));
      g3.appendChild(r);
    });

    const g4 = D.group(panel, 'Style');
    g4.appendChild(kit.selectRow('Style', 'control.style', [['dropdown', 'Dropdown'], ['tabs', 'Tabs (underline)'], ['segmented', 'Segmented buttons'],
      ['pills', 'Pills'], ['toggle', 'Toggle (2 values)'], ['stepper', 'Stepper (◀ value ▶)']],
    'Toggle needs exactly two values (otherwise segmented buttons are drawn). A range of more than 500 steps is always a stepper.'));
    g4.appendChild(kit.checkboxRow('Dropdown when many', 'control.autoDropdown'));
    g4.appendChild(kit.numberRow('“Many” is more than', 'control.autoDropdownAbove', 2, 200, 1));
    g4.appendChild(kit.segRow('Size', 'control.size', [['S', 'S'], ['M', 'M'], ['L', 'L']]));
    g4.appendChild(kit.segRow('Direction', 'control.layout', [['horizontal', 'Horizontal'], ['vertical', 'Vertical'], ['wrap', 'Wrap']]));
    g4.appendChild(kit.numberRow('Width (px)', 'control.width', 0, 1000, 1));
    g4.appendChild(D.help('0 = as wide as its values need.'));
    g4.appendChild(kit.checkboxRow('Equal widths', 'control.equalWidth'));
    g4.appendChild(kit.numberRow('Gap (px)', 'control.gap', 0, 40, 1));
    g4.appendChild(kit.numberRow('Corner radius (px)', 'control.radius', 0, 40, 1));
    g4.appendChild(kit.numberRow('Border width (px)', 'control.borderWidth', 0, 6, 1));
    g4.appendChild(kit.colorRow('Border color', 'control.borderColor'));
    g4.appendChild(kit.fontFamilyRow('Font', 'control.font'));
    g4.appendChild(kit.selectRow('Weight', 'control.weight', D.WEIGHTS));
    g4.appendChild(kit.selectRow('Selected weight', 'control.selectedWeight', D.WEIGHTS));
    g4.appendChild(kit.checkboxRow('Italic', 'control.italic'));

    const g5 = D.group(panel, 'Colors');
    [['normal', 'Normal'], ['hover', 'Hover'], ['selected', 'Selected']].forEach(function (s) {
      g5.appendChild(kit.colorRow(s[1] + ' text', 'colors.' + s[0] + '.text'));
      g5.appendChild(kit.colorRow(s[1] + ' background', 'colors.' + s[0] + '.bg'));
    });
    g5.appendChild(kit.colorRow('Accent', 'colors.selected.accent'));
    g5.appendChild(D.help('Accent: the underline of tabs, the border of the selected pill or toggle value, and the focus ring.'));

    const g6 = D.group(panel, 'Label');
    g6.appendChild(kit.checkboxRow('Show label', 'label.show'));
    g6.appendChild(kit.tokenTextRow('Label', 'label.text', it.name));
    g6.appendChild(kit.segRow('Label position', 'label.position', [['left', 'Left'], ['top', 'Above']]));
    kit.fontRows(g6, 'label');

    const g7 = D.group(panel, 'Explanation');
    g7.appendChild(kit.checkboxRow('Show explanation', 'explanation.show'));
    g7.appendChild(kit.tokenTextRow('Explanation', 'explanation.text', 'e.g. Changes every chart on this page'));
    kit.fontRows(g7, 'explanation');

    buildIcon(D.group(panel, 'Icon'), it, kit, d, redo);

    const g8 = D.group(panel, 'Box');
    g8.appendChild(kit.numberRow('Padding (px)', 'box.padding', 0, 40, 1));
    g8.appendChild(kit.colorRow('Box background', 'box.bgColor'));
    g8.appendChild(kit.rangeRow('Opacity', 'box.bgOpacity', 0, 100, 1, '%'));
    g8.appendChild(kit.checkboxRow('Dashed right divider', 'box.divider'));
    g8.appendChild(kit.colorRow('Divider color', 'box.dividerColor'));
  }

  function buildIcon (g, it, kit, d, redo) {
    const D = root.ExtDialog;
    const h = D.h;
    const C = d.config;
    g.appendChild(kit.checkboxRow('Show icon', 'icon.show', d.rebuild));
    if (!it.icon.show) return;
    g.appendChild(kit.rangeRow('Icon size', 'icon.size', 10, 48, 1, ' px'));
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/svg+xml,image/webp,image/bmp,.ico' });
    file.hidden = true;
    file.addEventListener('change', function () {
      if (!file.files[0]) return;
      const name = file.files[0].name;
      D.blobToIconDataUrl(file.files[0]).then(function (url) {
        Object.assign(it.icon, { source: 'upload', dataUrl: url, name: name });
        redo();
      }).catch(function (e) { D.setStatus('Could not read that image: ' + e.message); });
    });
    const up = h('button', { type: 'button', className: 'btn btn--small', textContent: 'Upload an image…' });
    up.addEventListener('click', function () { file.value = ''; file.click(); });
    const r = kit.row('Image');
    r.appendChild(h('div', { className: 'inline' }, [up, file, h('span', { textContent: it.icon.source === 'upload' ? it.icon.name : '' })]));
    g.appendChild(r);
    g.appendChild(D.help('A Tableau shape file works too. Or pick a built-in icon:'));
    const grid = h('div');
    const fill = function () {
      grid.innerHTML = '';
      C.ICON_GROUPS.forEach(function (title) {
        const box = h('div', { className: 'grid' });
        C.ICONS.filter(function (ic) { return ic.group === title; }).forEach(function (ic) {
          const cell = h('button', { type: 'button', className: 'cell' + (ic.light ? ' cell--dark' : '') + (it.icon.source === 'builtin' && it.icon.builtinId === ic.id ? ' is-active' : ''), title: ic.label });
          cell.innerHTML = C.iconHtml(ic.id, it.icon.color).html;
          cell.addEventListener('click', function () { it.icon.source = 'builtin'; it.icon.builtinId = ic.id; d.changed(); fill(); });
          box.appendChild(cell);
        });
        if (box.children.length) grid.append(h('div', { className: 'grid-title', textContent: title }), box);
      });
    };
    g.appendChild(kit.colorRow('Icon color', 'icon.color', fill));
    fill();
    g.appendChild(grid);
  }

  /** The shared control builders, reading and writing one object (the strip or one parameter). */
  function kitFor (target, d) {
    const walk = function (path) { return Array.isArray(path) ? path : path.split('.'); };
    return root.ExtDialog.kit({
      fonts: d.config.FONTS,
      get: function (path) { return walk(path).reduce(function (x, k) { return x[k]; }, target); },
      set: function (path, value) {
        const keys = walk(path).slice();
        const last = keys.pop();
        keys.reduce(function (x, k) { return x[k]; }, target)[last] = value;
        d.changed();
      }
    });
  }

  const api = { build: build, toggle: toggle, move: move, applyLook: applyLook, choicesOf: choicesOf };
  root.ExtParamsTab = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
