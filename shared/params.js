'use strict';

/**
 * ExtParams — Tableau parameters as controls inside a chart: tabs, buttons, pills, dropdown,
 * toggle or stepper in the chart's header (next to the export button) or in a row above / below it.
 * The same choices, styles and rules as the stand-alone Parameter Switcher, several at a time.
 *
 * Loaded by every chart's index.html and configure.html after shared/text.js. A change here
 * changes every chart: it is covered by tests/params.test.js.
 *
 * Settings: cfg.paramControls = { place, align, vAlign, gap, items: [ITEM…] } (DEFAULTS below; the
 * same literal is in every config.js). items is empty by default: then nothing is asked from
 * Tableau, nothing is drawn and no style is added, so a chart without controls is as it was.
 *
 * Chart page:
 *   ExtParams.init({ worksheet, host, settings, onLayout, iconHtml })   once, after the handshake
 *       host        the card element (.card with a .head), or document.body for a zone of cards
 *       settings()  → cfg.paramControls as it is now
 *       onLayout()  redraw: the controls took or gave back room
 *       iconHtml    the config's own iconHtml(id, color, size)
 *   ExtParams.sync()       first line of paint(): settings may have changed
 *   ExtParams.dialogInfo() what the Parameters tab lists (ExtText.addInfo sends it)
 * Format dialog: shared/params-dialog.js.
 *
 * Parameters are read through ExtText (one getParametersAsync shared with <Parameter> in titles)
 * and only when at least one control is shown. The controls stay visible when the chart is empty:
 * a value without data must not take away the way back.
 */
(function (root) {
  const core = root.ExtCore || (typeof require !== 'undefined' ? require('./core.js') : null);

  const DEFAULTS = {
    place: 'header', // header (right side, next to the export button) | top (own row) | bottom (own row)
    align: 'right', // left | center | right, when the controls have their own row
    vAlign: 'top', // top | middle | bottom, in the header
    gap: 10, // px between parameters
    items: [] // one ITEM per parameter, in the order shown
  };

  /** One parameter's control. Saved items are merged over this, so new settings reach old workbooks. */
  const ITEM = {
    name: '', // the Tableau parameter
    show: true, // unticking keeps the formatting
    source: 'auto', // auto (the parameter's own list or range) | field (values of a worksheet field) | typed
    field: '',
    typed: '', // one value per line; "value | label" gives it a label
    options: { labels: {}, hidden: {} }, // keyed by the value as text
    control: {
      style: 'dropdown', // tabs | segmented | pills | dropdown | toggle (2 values) | stepper
      layout: 'horizontal', // horizontal | vertical | wrap
      equalWidth: false,
      width: 0, // px; 0 = as wide as needed
      gap: 6,
      size: 'S', // S | M | L
      radius: 6,
      borderWidth: 1,
      borderColor: '#D5D9DF',
      font: 'Lato',
      weight: 500,
      selectedWeight: 700,
      italic: false,
      autoDropdown: true,
      autoDropdownAbove: 12
    },
    colors: {
      normal: { text: '#68707D', bg: '#FFFFFF' },
      hover: { text: '#263244', bg: '#F1F3F5' },
      selected: { text: '#EB644C', bg: '#FDEDEA', accent: '#EB644C' }
    },
    icon: { show: false, source: 'builtin', builtinId: 'fg-bar-chart-solid', size: 16, color: '#EB644C', dataUrl: '', name: '' },
    label: { show: false, text: '', position: 'left', font: 'Lato', size: 12, weight: 500, color: '#68707D', italic: false }, // text '' → the parameter's name
    explanation: { show: false, text: '', font: 'Lato', size: 11, weight: 400, color: '#68707D', italic: true },
    box: { padding: 0, bgColor: '#FFFFFF', bgOpacity: 0, divider: false, dividerColor: '#E2E4E8' }
  };

  const SIZES = {
    S: { font: 12, padY: 4, padX: 10, height: 26 },
    M: { font: 14, padY: 6, padX: 14, height: 32 },
    L: { font: 16, padY: 9, padX: 18, height: 40 }
  };
  const MAX_RANGE_CHOICES = 500;

  function normalize (item) { return core.merge(ITEM, item); }

  // ---------------------------------------------------------------------------
  // Values (same rules as parameter-switcher/chart.js)
  // ---------------------------------------------------------------------------
  function typeOf (p) { return String((p && p.dataType) || '').toLowerCase(); }
  function isNum (dt) { return dt === 'int' || dt === 'float'; }

  /** The raw value in the parameter's own type. */
  function coerce (p, raw) {
    const dt = typeOf(p);
    if (isNum(dt)) { const n = Number(raw); return raw !== '' && isFinite(n) ? n : raw; }
    if (dt === 'string') return String(raw);
    if (dt === 'bool' || dt === 'boolean') return raw === true || String(raw).toLowerCase() === 'true';
    return raw;
  }

  /** Values are compared as text; numbers and dates are normalised first (5 = 5.0, a Date = its ISO text). */
  function keyOf (p, raw) {
    const dt = typeOf(p);
    if (isNum(dt) && raw !== '' && raw != null && isFinite(Number(raw))) return String(Number(raw));
    if (/^date/.test(dt) && raw != null) {
      const d = new Date(raw);
      if (isFinite(d)) return dt === 'date' ? d.toISOString().slice(0, 10) : d.toISOString();
    }
    return String(raw);
  }

  /** "value" or "value | label" per line → [{ raw, formatted }], repeated values left out. */
  function parseTyped (text) {
    const seen = {};
    return String(text || '').split(/\r?\n/).map(function (line) {
      const i = line.indexOf('|');
      const raw = (i < 0 ? line : line.slice(0, i)).trim();
      const label = i < 0 ? '' : line.slice(i + 1).trim();
      return { raw: raw, formatted: label || raw };
    }).filter(function (c) {
      if (c.raw === '' || seen[c.raw]) return false;
      seen[c.raw] = true;
      return true;
    });
  }

  /** Distinct values of one summary data column, read backwards (rows arrive last-to-first). */
  function columnValues (table, index) {
    const seen = {};
    const out = [];
    const data = (table && table.data) || [];
    for (let i = data.length - 1; i >= 0; i--) {
      const cell = data[i][index];
      if (!cell || cell.value == null || cell.value === '%null%') continue;
      const key = String(cell.value);
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ raw: cell.value, formatted: cell.formattedValue != null ? String(cell.formattedValue) : key });
    }
    return out;
  }

  /** { choices: [{ key, raw, formatted }], range, stepperOnly, issue }. cells: values to use instead of the parameter's own. */
  function buildChoices (p, cells) {
    const av = p.allowableValues || {};
    const type = String(av.type || 'all').toLowerCase();
    const m = { choices: [], range: null, stepperOnly: false, issue: '' };
    if (cells) {
      m.choices = cells.map(function (c) { return { key: keyOf(p, c.raw), raw: coerce(p, c.raw), formatted: c.formatted }; });
    } else if (type === 'list') {
      m.choices = (av.allowableValues || []).map(function (dv) {
        return { key: keyOf(p, dv.value), raw: dv.value, formatted: String(dv.formattedValue != null ? dv.formattedValue : dv.value) };
      });
    } else if (type === 'range') {
      const min = Number(av.minValue && av.minValue.value);
      const max = Number(av.maxValue && av.maxValue.value);
      if (!isNum(typeOf(p)) || !isFinite(min) || !isFinite(max) || max < min) {
        m.issue = 'open';
      } else {
        let step = Number(av.stepSize);
        if (!(step > 0)) step = typeOf(p) === 'int' ? 1 : (max - min) / 100 || 1;
        m.range = { min: min, max: max, step: step };
        const count = Math.floor((max - min) / step + 1e-9) + 1;
        if (count > MAX_RANGE_CHOICES) m.stepperOnly = true;
        else for (let i = 0; i < count; i++) {
          const v = +(min + i * step).toFixed(10);
          m.choices.push({ key: String(v), raw: v, formatted: String(v) });
        }
      }
    } else {
      m.issue = 'open'; // accepts any value: nothing to list
    }
    if (!m.issue && !m.choices.length && !m.stepperOnly) m.issue = 'empty';
    return m;
  }

  function labelFor (options, key, formatted) {
    const l = options && options.labels && options.labels[key];
    return l != null && String(l).trim() !== '' ? String(l) : String(formatted == null ? key : formatted);
  }

  /** Style actually drawn: toggle needs two choices; too many choices fall back to the dropdown. */
  function effectiveStyle (control, n, stepperOnly) {
    let s = control.style;
    if (stepperOnly) return 'stepper';
    if (s === 'toggle' && n !== 2) s = 'segmented';
    if (s !== 'stepper' && control.autoDropdown && n > control.autoDropdownAbove) s = 'dropdown';
    return s;
  }

  /** The alias ("Display As") of a list value, or null. A number that is only formatted is not an alias. */
  function aliasOf (dv) {
    if (!dv || dv.formattedValue == null) return null;
    const f = String(dv.formattedValue);
    if (f === String(dv.value)) return null;
    if (typeof dv.value === 'number') {
      const n = Number(f.replace(/[,\s\u00a0%]/g, ''));
      if (isFinite(n) && (n === dv.value || n === dv.value * 100)) return null;
    }
    return f;
  }

  /** What to offer Tableau, best first: the alias for a list parameter with aliases, else the raw value (numbers as text). */
  function valueCandidates (p, choice) {
    const out = [];
    const add = function (v) { if (v != null && v !== '' && out.indexOf(v) < 0) out.push(v); };
    const av = p.allowableValues || {};
    if (String(av.type || '').toLowerCase() === 'list') {
      add(aliasOf((av.allowableValues || []).find(function (dv) { return keyOf(p, dv.value) === choice.key; })));
    }
    const dt = typeOf(p);
    const raw = coerce(p, choice.raw);
    if (isNum(dt) && typeof raw === 'number') add(String(dt === 'int' ? Math.round(raw) : raw));
    else add(raw);
    return out;
  }

  /** changeValueAsync with each candidate until Tableau takes one; rejects with the first error. */
  function changeValue (p, choice) {
    const list = valueCandidates(p, choice);
    let firstErr = null;
    const attempt = function (i) {
      if (i >= list.length) return Promise.reject(firstErr || new Error('No value to set'));
      return Promise.resolve().then(function () { return p.changeValueAsync(list[i]); }).then(function (res) {
        // Tableau may "accept" a value it could not match and leave the parameter as it was.
        if (res && res.value !== undefined && keyOf(p, res.value) !== choice.key && i + 1 < list.length) {
          return attempt(i + 1).catch(function () { return res; });
        }
        return res;
      }, function (err) {
        if (!firstErr) firstErr = err;
        return attempt(i + 1);
      });
    };
    return attempt(0);
  }

  // ---------------------------------------------------------------------------
  // One control
  // ---------------------------------------------------------------------------
  function mk (tag, cls, attrs) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }

  function applyFont (node, f) {
    node.style.fontFamily = core.fontStack(f.font);
    node.style.fontSize = f.size + 'px';
    node.style.fontWeight = String(f.weight);
    node.style.fontStyle = f.italic ? 'italic' : 'normal';
    node.style.color = f.color;
  }

  function control (fail) {
    const el = mk('div', 'pxc-item');
    let item = null;
    let p = null;
    let m = null; // buildChoices()
    let selected = null;
    let currentText = '';
    let ui = null;
    let drawn = '';
    let changing = 0;

    function shown () { return m.choices.filter(function (c) { return !item.options.hidden[c.key]; }); }

    function readCurrent () {
      const cv = p.currentValue || {};
      selected = cv.value == null ? null : keyOf(p, cv.value);
      let hit = m.choices.find(function (c) { return c.key === selected; });
      if (!hit && cv.formattedValue != null) {
        const ft = String(cv.formattedValue); // aliased values: match on the alias
        hit = m.choices.find(function (c) { return c.formatted === ft; });
        if (hit) selected = hit.key;
      }
      currentText = hit ? labelFor(item.options, hit.key, hit.formatted) : String(cv.formattedValue != null ? cv.formattedValue : (selected == null ? '' : selected));
    }

    /** The selection moves at once; when Tableau refuses the value it goes back. */
    function choose (choice) {
      if (choice.key === selected) return;
      const before = [selected, currentText];
      const par = p;
      selected = choice.key;
      currentText = labelFor(item.options, choice.key, choice.formatted);
      const asked = currentText;
      changing++;
      paintSelection();
      changeValue(par, choice).then(function () {
        changing--;
        if (!changing) { readCurrent(); paintSelection(); }
      }, function (err) {
        changing--;
        console.error('Parameter "' + par.name + '" (' + par.dataType + '): Tableau did not accept ' +
          JSON.stringify(valueCandidates(par, choice)) + '. ' + (err && (err.message || err.errorCode) || err));
        if (!changing) { selected = before[0]; currentText = before[1]; paintSelection(); }
        fail('Tableau did not accept “' + asked + '”. The parameter was not changed.');
      });
    }

    function stepBy (dir) {
      const cur = Number(p.currentValue && p.currentValue.value);
      if (m.range && isFinite(cur)) {
        const v = Math.min(m.range.max, Math.max(m.range.min, +(cur + dir * m.range.step).toFixed(10)));
        if (v !== cur) choose({ key: String(v), raw: v, formatted: String(v) });
      }
    }

    function vars () {
      const c = item.control;
      const k = item.colors;
      const s = SIZES[c.size] || SIZES.S;
      const v = {
        font: core.fontStack(c.font), fs: s.font + 'px', py: s.padY + 'px', px: s.padX + 'px', h: s.height + 'px',
        gap: c.gap + 'px', radius: c.radius + 'px', bw: c.borderWidth + 'px', bc: c.borderColor,
        w: String(c.weight), ws: String(c.selectedWeight), italic: c.italic ? 'italic' : 'normal',
        'n-text': k.normal.text, 'n-bg': k.normal.bg, 'h-text': k.hover.text, 'h-bg': k.hover.bg,
        's-text': k.selected.text, 's-bg': k.selected.bg, 's-acc': k.selected.accent
      };
      Object.keys(v).forEach(function (n) { el.style.setProperty('--px-' + n, v[n]); });
    }

    function draw () {
      const c = item.control;
      const b = item.box;
      const choices = shown();
      const style = effectiveStyle(c, choices.length, m.stepperOnly);
      const text = root.ExtText ? function (t) { return root.ExtText.fill(t); } : String;
      const name = text(item.label.text) || p.name;
      el.innerHTML = '';
      el.className = 'pxc-item pxc-lab-' + item.label.position + (b.divider ? ' has-divider' : '');
      vars();
      el.style.padding = b.padding + 'px';
      el.style.backgroundColor = b.bgOpacity > 0 ? core.rgba(b.bgColor, b.bgOpacity / 100) : '';
      el.style.borderRightColor = b.divider ? b.dividerColor : '';

      const ic = item.icon;
      if (item.label.show || (ic.show && (ic.source === 'builtin' || ic.dataUrl))) {
        const head = mk('div', 'pxc-label');
        if (ic.show && ic.source === 'builtin' && S.iconHtml) {
          const slot = mk('span', 'pxc-icon');
          slot.innerHTML = S.iconHtml(ic.builtinId, ic.color, ic.size).html;
          head.appendChild(slot);
        } else if (ic.show && ic.dataUrl) {
          const img = mk('img', 'pxc-icon', { alt: '' });
          img.src = ic.dataUrl;
          img.style.height = ic.size + 'px';
          img.addEventListener('load', schedulePlace);
          head.appendChild(img);
        }
        if (item.label.show) {
          const t = mk('span', 'pxc-label-text');
          t.textContent = name;
          applyFont(t, item.label);
          head.appendChild(t);
        }
        el.appendChild(head);
      }

      const main = mk('div', 'pxc-main');
      const wrap = mk('div', 'pxc-ctl pxc-ctl--' + style + ' lay-' + c.layout, { role: 'group', 'aria-label': name });
      if (c.width > 0) wrap.style.width = c.width + 'px';
      ui = { items: [], select: null, value: null, choices: choices };
      if (style === 'dropdown') {
        const sel = mk('select', 'pxc-sel', { 'aria-label': name });
        choices.forEach(function (ch, i) {
          const o = mk('option');
          o.value = String(i);
          o.textContent = labelFor(item.options, ch.key, ch.formatted);
          sel.appendChild(o);
        });
        sel.addEventListener('change', function () { const ch = choices[Number(sel.value)]; if (ch) choose(ch); });
        ui.select = sel;
        wrap.appendChild(sel);
      } else if (style === 'stepper') {
        const go = function (dir) {
          if (m.stepperOnly) { stepBy(dir); return; }
          const i = choices.findIndex(function (x) { return x.key === selected; });
          const to = choices[i < 0 ? (dir > 0 ? 0 : choices.length - 1) : i + dir];
          if (to) choose(to);
        };
        ui.prev = mk('button', 'pxc-step', { type: 'button', 'aria-label': 'Previous value' });
        ui.prev.textContent = '◀';
        ui.next = mk('button', 'pxc-step', { type: 'button', 'aria-label': 'Next value' });
        ui.next.textContent = '▶';
        ui.value = mk('div', 'pxc-step-value', { 'aria-live': 'polite' });
        ui.prev.addEventListener('click', function () { go(-1); });
        ui.next.addEventListener('click', function () { go(1); });
        wrap.append(ui.prev, ui.value, ui.next);
      } else {
        wrap.setAttribute('role', 'radiogroup');
        choices.forEach(function (ch) {
          const label = labelFor(item.options, ch.key, ch.formatted);
          const btn = mk('button', 'pxc-opt', { type: 'button', role: 'radio', title: label });
          btn.textContent = label;
          btn.addEventListener('click', function () { choose(ch); });
          ui.items.push({ node: btn, choice: ch });
          wrap.appendChild(btn);
        });
        // Arrow keys move the focus; Enter / Space (a button's own click) select.
        wrap.addEventListener('keydown', function (e) {
          const n = ui.items.length;
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          let to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
          if (!step && to < 0) return;
          if (to < 0) to = (ui.items.findIndex(function (x) { return x.node === document.activeElement; }) + step + n) % n;
          e.preventDefault();
          ui.items.forEach(function (x, i) { x.node.tabIndex = i === to ? 0 : -1; });
          if (ui.items[to]) ui.items[to].node.focus();
        });
      }
      main.appendChild(wrap);
      const ex = item.explanation;
      if (ex.show && String(ex.text).trim()) {
        const x = mk('div', 'pxc-explain');
        x.textContent = text(ex.text);
        applyFont(x, ex);
        main.appendChild(x);
      }
      el.appendChild(main);
      paintSelection();
    }

    /** Moves the selected state without rebuilding (keeps the keyboard focus and an open list). */
    function paintSelection () {
      if (!ui) return;
      const at = ui.choices.findIndex(function (x) { return x.key === selected; });
      ui.items.forEach(function (x, i) {
        const on = i === at;
        x.node.setAttribute('aria-checked', String(on));
        x.node.classList.toggle('is-selected', on);
        x.node.tabIndex = on || (at < 0 && i === 0) ? 0 : -1;
      });
      if (ui.select) {
        const extra = ui.select.querySelector('.cur');
        if (extra) extra.remove();
        if (at < 0) { // hidden or set elsewhere: its text still shows
          const o = mk('option', 'cur');
          o.value = '-1';
          o.textContent = currentText;
          ui.select.appendChild(o);
        }
        ui.select.value = String(at);
        Array.prototype.forEach.call(ui.select.options, function (o) { o.classList.toggle('is-selected', o.value === String(at)); });
      }
      if (ui.value) {
        ui.value.textContent = currentText;
        const cur = Number(p.currentValue && p.currentValue.value);
        ui.prev.disabled = m.stepperOnly ? !(cur > m.range.min) : at === 0;
        ui.next.disabled = m.stepperOnly ? !(cur < m.range.max) : at === ui.choices.length - 1;
      }
    }

    return {
      el: el,
      /** Settings, parameter and values as they are now; rebuilt only when something visible changed. */
      update: function (nextItem, param, cells) {
        const next = buildChoices(param, cells);
        if (next.issue) return false;
        item = nextItem;
        p = param;
        m = next;
        if (!changing) readCurrent();
        const sig = JSON.stringify([item, m.choices, m.range,
          root.ExtText ? [root.ExtText.fill(item.label.text), root.ExtText.fill(item.explanation.text)] : null]);
        if (sig !== drawn) { drawn = sig; draw(); } else paintSelection();
        return true;
      },
      equalWidths: function () {
        if (!ui || !item.control.equalWidth) return;
        ui.items.forEach(function (x) { x.node.style.minWidth = ''; });
        const w = ui.items.reduce(function (a, x) { return Math.max(a, x.node.offsetWidth); }, 0);
        if (w) ui.items.forEach(function (x) { x.node.style.minWidth = w + 'px'; });
      }
    };
  }

  // ---------------------------------------------------------------------------
  // The strip: every shown control, and where it sits
  // ---------------------------------------------------------------------------
  const S = { host: null, settings: null, onLayout: null, iconHtml: null, params: null, asked: false, strip: null, msg: null, controls: {}, sig: '', raf: 0, msgTimer: 0, placing: false };
  const TITLE_ROOM = 90; // px the title keeps; with less, the controls get their own row

  function settings () { return core.merge(DEFAULTS, S.settings ? S.settings() : null); }

  function init (o) {
    S.host = o.host;
    S.settings = o.settings;
    S.onLayout = o.onLayout;
    S.iconHtml = o.iconHtml;
    if (root.ExtText) root.ExtText.init({ worksheet: o.worksheet });
    if (root.MutationObserver) {
      // The empty state hides everything in the card, and the export / picture button comes and goes.
      new MutationObserver(function () { if (S.strip) schedulePlace(); }).observe(o.host, { attributes: true, attributeFilter: ['class'], childList: true });
    }
    if (root.ResizeObserver) new ResizeObserver(function () { if (S.strip) schedulePlace(); }).observe(o.host);
    sync();
  }

  function sync () {
    if (!S.host) return;
    const list = settings().items.map(normalize).filter(function (it) { return it.show && it.name; });
    if (!list.length) { unmount(); return; }
    if (!S.params) {
      if (!S.asked && root.ExtText) { S.asked = true; root.ExtText.loadParams(); }
      return;
    }
    mount();
    const keep = {};
    const nodes = [];
    list.forEach(function (it) {
      const p = S.params.find(function (x) { return x.name === it.name; });
      if (!p || keep[it.name]) return;
      const c = S.controls[it.name] || control(fail);
      if (!c.update(it, p, cellsFor(it))) return;
      keep[it.name] = S.controls[it.name] = c;
      nodes.push(c.el);
    });
    Object.keys(S.controls).forEach(function (n) { if (!keep[n]) { S.controls[n].el.remove(); delete S.controls[n]; } });
    nodes.forEach(function (n, i) { if (S.strip.children[i] !== n) S.strip.insertBefore(n, S.strip.children[i] || null); });
    S.strip.hidden = !nodes.length;
    place();
  }

  /** Values from a worksheet field or typed in; null = the parameter's own. */
  function cellsFor (it) {
    if (it.source === 'typed') return parseTyped(it.typed);
    if (it.source !== 'field' || !root.ExtText) return null;
    const table = root.ExtText._state.table;
    const model = root.ExtText.model();
    const f = root.ExtText.findField(model, it.field);
    return f ? columnValues(table, columnIndex(table, model.fields.indexOf(f))) : [];
  }

  function columnIndex (table, i) { const c = table.columns[i]; return c.index != null ? c.index : i; }

  function mount () {
    if (S.strip) return;
    if (!document.getElementById('ext-params-style')) {
      const st = mk('style', '', { id: 'ext-params-style' });
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    S.strip = mk('div', 'pxc-strip', { 'data-snapshot': 'skip' });
    S.msg = mk('div', 'pxc-msg', { role: 'alert' });
    S.msg.hidden = true;
    S.strip.appendChild(S.msg);
    // A click here is not a click on the chart (which selects a mark, or clears the selection).
    ['click', 'dblclick', 'mousemove'].forEach(function (t) { S.strip.addEventListener(t, function (e) { e.stopPropagation(); }); });
    S.strip.addEventListener('keydown', function (e) { if (e.key !== 'Escape') e.stopPropagation(); });
    S.strip.addEventListener('mouseenter', function () { S.host.dispatchEvent(new MouseEvent('mouseleave')); }); // closes the card's own tooltip
  }

  function unmount () {
    if (!S.strip) return;
    clearTimeout(S.msgTimer);
    S.strip.remove();
    S.strip = null;
    S.controls = {};
    S.host.classList.remove('pxc-zone');
    changedLayout('');
  }

  function fail (text) {
    if (!S.strip) return;
    clearTimeout(S.msgTimer);
    S.msg.textContent = text;
    S.msg.hidden = false;
    S.msgTimer = setTimeout(function () { S.msg.hidden = true; }, 8000);
  }

  function schedulePlace () {
    if (S.raf) return;
    S.raf = requestAnimationFrame(function () { S.raf = 0; place(); });
  }

  function changedLayout (sig) {
    if (sig === S.sig) return;
    S.sig = sig;
    // After the paint that called sync() has finished; a paint in the middle of a paint draws twice.
    if (S.onLayout) requestAnimationFrame(function () { S.onLayout(); });
  }

  function setClass (cls) { if (S.strip.className !== cls) S.strip.className = cls; }

  /** Header when it is there and wide enough, otherwise a row of its own. */
  function place () {
    const strip = S.strip;
    if (!strip || strip.hidden || !S.host.clientWidth) { if (strip) changedLayout(''); return; }
    const o = settings();
    const host = S.host;
    const zone = host === document.body;
    const head = zone ? null : host.querySelector('.head');
    const empty = host.classList.contains('is-empty');
    strip.style.setProperty('--px-strip-gap', o.gap + 'px');
    strip.style.marginRight = '';
    strip.style.marginTop = '';
    let inHead = false;
    if (o.place === 'header' && head && !empty && head.offsetWidth) {
      setClass('pxc-strip pxc-in-head pxc-v-' + o.vAlign);
      if (strip.parentNode !== head) head.appendChild(strip);
      each('equalWidths');
      const cs = getComputedStyle(head);
      const hr = head.getBoundingClientRect();
      const right = hr.right - (parseFloat(cs.paddingRight) || 0);
      const btn = cornerButton();
      const reserve = btn ? Math.max(0, right - btn.left + 8) : 0;
      inHead = strip.offsetWidth + reserve + TITLE_ROOM <= right - hr.left;
      if (inHead) {
        strip.style.marginRight = reserve + 'px';
        // Level with the export button, without making the header taller.
        if (btn && o.vAlign === 'top' && strip.offsetHeight <= 40) {
          const up = hr.top + strip.offsetHeight / 2 - (btn.top + btn.height / 2);
          strip.style.marginTop = -Math.max(0, Math.min(up, hr.top - host.getBoundingClientRect().top - 2)) + 'px';
        }
      }
    }
    if (!inHead) {
      const bottom = o.place === 'bottom';
      setClass('pxc-strip pxc-row pxc-al-' + (o.align || 'right') + (bottom ? ' pxc-bottom' : ''));
      host.classList.toggle('pxc-zone', zone);
      if (zone) {
        const first = host.querySelector('#row');
        const ref = bottom ? host.querySelector('#hint').nextSibling : first;
        if (strip.nextSibling !== ref || strip.parentNode !== host) host.insertBefore(strip, ref);
      } else {
        const top = head && (head.closest('.topbar') || head);
        const ref = bottom ? host.querySelector(':scope > .hint') : (top ? top.nextSibling : host.firstChild);
        if (strip !== ref && (strip.nextSibling !== ref || strip.parentNode !== host)) host.insertBefore(strip, ref);
      }
      each('equalWidths');
      if (!bottom) { // the row is at the very top when there is no header: stay clear of the button
        const btn = zone ? null : cornerButton();
        const r = strip.getBoundingClientRect();
        if (btn && r.top < btn.bottom && r.right > btn.left) strip.style.marginRight = (r.right - btn.left + 8) + 'px';
      }
    }
    changedLayout([strip.className, strip.offsetHeight, head ? head.offsetHeight : 0].join('|'));
  }

  function each (fn) { Object.keys(S.controls).forEach(function (n) { S.controls[n][fn](); }); }

  /** The export or picture button floating in the card's top-right corner, when there is one. */
  function cornerButton () {
    const b = S.host.querySelector(':scope > .xp-tools, :scope > .tools, :scope > .ext-snap-btn');
    if (!b || !b.offsetWidth || getComputedStyle(b).position !== 'absolute') return null;
    return b.getBoundingClientRect();
  }

  /** Called by ExtText: parameters read (again), or new summary data. */
  function onParams (list) { S.params = list || []; sync(); }
  function onTable () {
    if (S.strip && settings().items.some(function (it) { return it.source === 'field'; })) sync();
  }

  // ---------------------------------------------------------------------------
  // For the Format dialog, which can't read the worksheet
  // ---------------------------------------------------------------------------
  function dialogInfo () {
    const T = root.ExtText;
    const table = T && T._state.table;
    const short = function (c) { return { key: c.key, label: c.formatted }; };
    return {
      params: ((T && T._state.objects) || []).map(function (p) {
        const m = buildChoices(p, null);
        const cv = p.currentValue || {};
        return { name: p.name, dataType: p.dataType, value: String(cv.formattedValue != null ? cv.formattedValue : cv.value), open: !!m.issue, stepperOnly: m.stepperOnly, choices: m.choices.map(short) };
      }),
      fields: !table ? [] : T.model().fields.map(function (f, i) {
        return f.kind !== 'dimension' || /^measure names$/i.test(f.name) ? null
          : { name: f.name, values: columnValues(table, columnIndex(table, i)).slice(0, 200).map(function (c) { return { key: String(c.raw), label: c.formatted }; }) };
      }).filter(Boolean)
    };
  }

  // Same look as parameter-switcher/chart.css, under its own class names so no chart's CSS is touched.
  const CSS = `
.pxc-strip{display:flex;gap:6px var(--px-strip-gap,10px);align-items:center;min-width:0;max-width:100%;position:relative;z-index:4;user-select:none;line-height:normal}
.pxc-strip[hidden],.pxc-msg[hidden]{display:none!important}
.pxc-in-head{grid-column:3;grid-row:1 / span 2;width:max-content;max-width:none}
.no-icon .pxc-in-head{grid-column:2}
.pxc-v-top{align-self:start}.pxc-v-middle{align-self:center}.pxc-v-bottom{align-self:end}
.pxc-row{flex:none;flex-wrap:wrap;margin:6px 0}
.pxc-bottom{margin:6px 0 0}
.pxc-al-left{justify-content:flex-start}.pxc-al-center{justify-content:center}.pxc-al-right{justify-content:flex-end}
.card.is-empty>.pxc-strip.pxc-strip.pxc-strip:not([hidden]){display:flex!important}
body.pxc-zone{display:flex;flex-direction:column}
.pxc-zone>.row,.pxc-zone>.zone-hint{flex:1 1 0;height:auto;min-height:0}
.pxc-zone>.pxc-row{margin:8px 15px 0}.pxc-zone>.pxc-bottom{margin:0 15px 8px}
.pxc-item{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;border-radius:6px;font-family:var(--px-font);font-size:var(--px-fs);font-style:var(--px-italic);font-weight:var(--px-w)}
.pxc-item.pxc-lab-top{flex-direction:column;align-items:flex-start;gap:3px}
.pxc-item.has-divider{border-right:1px dashed transparent;border-radius:0;padding-right:var(--px-strip-gap,10px)!important}
.pxc-label{display:flex;align-items:center;gap:5px;flex:none;max-width:100%}
.pxc-label-text,.pxc-explain{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pxc-icon{flex:none;display:block;line-height:0}
.pxc-main{min-width:0;max-width:100%}
.pxc-explain{margin-top:2px}
.pxc-ctl{display:flex;min-width:0;max-width:100%;gap:var(--px-gap)}
.pxc-ctl.lay-horizontal{overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
.pxc-ctl.lay-wrap{flex-wrap:wrap}
.pxc-ctl.lay-vertical{flex-direction:column}
.pxc-ctl.lay-vertical>.pxc-opt{text-align:left}
.pxc-opt{flex:1 0 auto;margin:0;max-width:100%;min-height:var(--px-h);padding:var(--px-py) var(--px-px);font:inherit;font-weight:var(--px-w);color:var(--px-n-text);background:transparent;border:0;border-radius:var(--px-radius);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;cursor:pointer;appearance:none;transition:color .12s,background-color .12s,border-color .12s}
.pxc-opt:hover{color:var(--px-h-text)}
.pxc-opt.is-selected{color:var(--px-s-text);font-weight:var(--px-ws)}
.pxc-opt:focus-visible,.pxc-step:focus-visible,.pxc-sel:focus-visible{outline:2px solid var(--px-s-acc);outline-offset:-2px}
.pxc-ctl--tabs{gap:0}
.pxc-ctl--tabs.lay-horizontal{box-shadow:inset 0 calc(-1*var(--px-bw)) 0 var(--px-bc)}
.pxc-ctl--tabs .pxc-opt{border-radius:0;border-bottom:2px solid transparent}
.pxc-ctl--tabs .pxc-opt:hover{background:var(--px-h-bg)}
.pxc-ctl--tabs .pxc-opt.is-selected{border-bottom-color:var(--px-s-acc)}
.pxc-ctl--tabs.lay-wrap{gap:0 var(--px-gap)}
.pxc-ctl--tabs.lay-vertical{border-left:var(--px-bw) solid var(--px-bc)}
.pxc-ctl--tabs.lay-vertical .pxc-opt{border-bottom:0;border-left:2px solid transparent}
.pxc-ctl--tabs.lay-vertical .pxc-opt.is-selected{border-left-color:var(--px-s-acc)}
.pxc-ctl--segmented{gap:0;border:var(--px-bw) solid var(--px-bc);border-radius:var(--px-radius);background:var(--px-n-bg);overflow:hidden}
.pxc-ctl--segmented .pxc-opt{border-radius:0;background:var(--px-n-bg)}
.pxc-ctl--segmented .pxc-opt+.pxc-opt{border-left:var(--px-bw) solid var(--px-bc)}
.pxc-ctl--segmented.lay-vertical .pxc-opt+.pxc-opt{border-left:0;border-top:var(--px-bw) solid var(--px-bc)}
.pxc-ctl--segmented .pxc-opt:hover{background:var(--px-h-bg)}
.pxc-ctl--segmented .pxc-opt.is-selected{background:var(--px-s-bg)}
.pxc-ctl--segmented.lay-wrap{gap:var(--px-gap);border:0;background:transparent}
.pxc-ctl--segmented.lay-wrap .pxc-opt{border:var(--px-bw) solid var(--px-bc);border-radius:var(--px-radius)}
.pxc-ctl--pills .pxc-opt{border:var(--px-bw) solid var(--px-bc);border-radius:999px;background:var(--px-n-bg)}
.pxc-ctl--pills .pxc-opt:hover{background:var(--px-h-bg)}
.pxc-ctl--pills .pxc-opt.is-selected{background:var(--px-s-bg);border-color:var(--px-s-acc)}
.pxc-ctl--toggle{gap:2px;padding:2px;border:var(--px-bw) solid var(--px-bc);border-radius:999px;background:var(--px-n-bg)}
.pxc-ctl--toggle .pxc-opt{border-radius:999px;min-height:calc(var(--px-h) - 6px);padding-top:0;padding-bottom:0}
.pxc-ctl--toggle .pxc-opt:hover{background:var(--px-h-bg)}
.pxc-ctl--toggle .pxc-opt.is-selected{background:var(--px-s-bg);box-shadow:inset 0 0 0 1px var(--px-s-acc)}
.pxc-ctl--toggle.lay-vertical{border-radius:calc(var(--px-h)/2)}
.pxc-ctl.pxc-ctl--dropdown{flex-direction:row;overflow:visible}
.pxc-sel{flex:1 1 auto;min-width:0;max-width:100%;height:var(--px-h);margin:0;padding:0 calc(var(--px-px) - 4px) 0 var(--px-px);font:inherit;font-weight:var(--px-ws);color:var(--px-s-text);background-color:var(--px-n-bg);border:var(--px-bw) solid var(--px-bc);border-radius:var(--px-radius);cursor:pointer;text-overflow:ellipsis}
.pxc-sel:hover{background-color:var(--px-h-bg)}
.pxc-sel option{color:var(--px-n-text);background-color:var(--px-n-bg);font-weight:var(--px-w)}
.pxc-sel option.is-selected,.pxc-sel option:checked{color:var(--px-s-text);font-weight:var(--px-ws)}
.pxc-ctl.pxc-ctl--stepper{flex-direction:row;align-items:stretch;gap:0;border:var(--px-bw) solid var(--px-bc);border-radius:var(--px-radius);background:var(--px-n-bg);overflow:hidden}
.pxc-step{flex:none;min-width:var(--px-h);margin:0;padding:0 6px;font:inherit;font-size:.8em;color:var(--px-n-text);background:transparent;border:0;cursor:pointer}
.pxc-step:hover:not(:disabled){color:var(--px-h-text);background:var(--px-h-bg)}
.pxc-step:disabled{opacity:.35;cursor:default}
.pxc-step-value{flex:1 1 auto;min-width:50px;padding:var(--px-py) var(--px-px);text-align:center;color:var(--px-s-text);font-weight:var(--px-ws);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-left:var(--px-bw) solid var(--px-bc);border-right:var(--px-bw) solid var(--px-bc)}
.pxc-msg{position:absolute;top:calc(100% + 4px);right:0;z-index:20;width:max-content;max-width:260px;padding:6px 9px;border:1px solid #f0c9cf;border-radius:6px;background:#fff;box-shadow:0 4px 14px rgba(38,50,68,.14);font:12px/1.35 "Lato",-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#b4233a}
`;

  const api = {
    DEFAULTS: DEFAULTS, ITEM: ITEM, normalize: normalize,
    init: init, sync: sync, dialogInfo: dialogInfo, onParams: onParams, onTable: onTable,
    keyOf: keyOf, coerce: coerce, parseTyped: parseTyped, columnValues: columnValues, buildChoices: buildChoices,
    labelFor: labelFor, effectiveStyle: effectiveStyle, valueCandidates: valueCandidates, changeValue: changeValue,
    _state: S
  };
  root.ExtParams = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
