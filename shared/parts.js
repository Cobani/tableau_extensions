'use strict';

/**
 * ExtParts — a line of text made of parts, each with its own color: the custom text at the bottom
 * of kpi-card and kpi-card-multi (Format → Bottom → Custom text). Covered by tests/parts.test.js.
 *
 * A part's text can hold {Field} and <Parameter> (shared/text.js) and the card's own values
 * ({Big number}, {% Change}, {Latest date}, {Card title}: ctx.tokens). Its color is
 *   single       one color
 *   posneg       by the sign of a value
 *   conditional  the first matching rule (numbers, or = / ≠ with a text)
 *   field        a color code such as #2E9E6A that a field or parameter returns
 * The value comes from `source` ('{Field}', '<Parameter>', '{Big number}'…); '' = the first one
 * used in the part's own text.
 *
 *   normalize(list)            saved parts with every setting filled in
 *   segments(list, ctx)        → [{ text, color, bold, newLine, pill, pillDot }]; ctx: { model, tokens: { lowercase name: { t, n } }, base }
 *   pill(text, color, o)       a pill element (class ext-pill, styled in the card's css); o: { base: text color it is mixed with, dot }
 *   render(node, list, ctx)    draws them into a node (text only, never HTML)
 *   editor(o)                  the Format dialog's controls; o: { panel, path, kit, get, changed, rebuild, tokens, color, tag }
 */
(function (root) {
  const core = root.ExtCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const text = function () { return root.ExtText || (typeof require !== 'undefined' ? require('./text.js') : null); };

  const PART = {
    text: '',
    bold: false,
    newLine: false, // starts on a new line
    pill: false, // on a rounded tint of its color, as in data-table
    pillDot: true, // with a dot in front
    color: { mode: 'single', color: '#263244', source: '', pos: '#2E9E6A', neg: '#E35263', zero: '#68707D', rules: [], other: '#263244' }
  };
  const RULE = { op: 'gt', v: '0', v2: '0', color: '#E35263' };
  const OPS = [['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'], ['eq', '='], ['ne', '≠'], ['between', 'between']];
  const TOKEN = /\{[^{}]+\}|<[^<>]+>/;

  function normalize (list) {
    return (Array.isArray(list) ? list : []).filter(function (p) { return p && typeof p === 'object'; }).map(function (p) {
      const out = core.merge(PART, p);
      out.color.rules = (Array.isArray(out.color.rules) ? out.color.rules : []).map(function (r) { return core.merge(RULE, r); });
      return out;
    });
  }

  function num (s) {
    const t = String(s == null ? '' : s).replace(/,/g, '').trim();
    return t === '' ? NaN : Number(t);
  }

  /** The value behind a token: { n: number or NaN, t: text }. */
  function valueOf (token, ctx) {
    const c = ctx || {};
    const m = /^\{([^{}|]+)/.exec(token || '');
    const own = m && c.tokens && c.tokens[m[1].trim().toLowerCase()];
    if (own) return own;
    return (token && text().valueOf(token, c)) || { n: NaN, t: '' };
  }

  function matches (r, val) {
    const a = num(r.v);
    const b = num(r.v2);
    if ((r.op === 'eq' || r.op === 'ne') && !(isFinite(a) && isFinite(val.n))) {
      const same = String(r.v == null ? '' : r.v).trim().toLowerCase() === String(val.t).trim().toLowerCase();
      return r.op === 'eq' ? same : !same;
    }
    if (!isFinite(val.n)) return false;
    switch (r.op) {
      case 'gt': return val.n > a;
      case 'gte': return val.n >= a;
      case 'lt': return val.n < a;
      case 'lte': return val.n <= a;
      case 'eq': return val.n === a;
      case 'ne': return val.n !== a;
      case 'between': return val.n >= Math.min(a, b) && val.n <= Math.max(a, b);
    }
    return false;
  }

  function colorOf (part, ctx) {
    const c = part.color;
    if (c.mode === 'single') return c.color;
    const val = valueOf(c.source || (TOKEN.exec(part.text) || [''])[0], ctx);
    if (c.mode === 'posneg') return val.n > 0 ? c.pos : val.n < 0 ? c.neg : c.zero;
    if (c.mode === 'conditional') {
      const hit = c.rules.find(function (r) { return matches(r, val); });
      return hit ? hit.color : c.other;
    }
    return core.normalizeHex(String(val.t).trim()) || c.other;
  }

  function segments (list, ctx) {
    const c = ctx || {};
    const plain = {};
    Object.keys(c.tokens || {}).forEach(function (k) { plain[k] = c.tokens[k].t; });
    return normalize(list).map(function (p) {
      return { text: text().fill(p.text, { model: c.model, tokens: plain }), color: colorOf(p, c), bold: p.bold, newLine: p.newLine, pill: p.pill, pillDot: p.pillDot };
    });
  }

  /** Same look as the pills of data-table: a light tint of the color, the text in a deeper tone of it. */
  function pill (label, color, o) {
    const el = document.createElement('span');
    el.className = 'ext-pill';
    el.style.background = core.rgba(color, 0.14);
    el.style.color = core.mix(color, (o && o.base) || '#263244', 0.4);
    if (!o || o.dot !== false) {
      const dot = document.createElement('i');
      dot.style.background = color;
      el.appendChild(dot);
    }
    const tx = document.createElement('span');
    tx.textContent = label;
    el.appendChild(tx);
    return el;
  }

  function render (node, list, ctx) {
    node.textContent = '';
    segments(list, ctx).forEach(function (s, i) {
      if (s.newLine && i) node.appendChild(document.createElement('br'));
      if (s.pill && s.text.trim()) {
        // Spaces at the ends keep the pill away from its neighbours instead of widening it.
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s.text);
        const p = pill(m[2], s.color, { base: ctx && ctx.base, dot: s.pillDot });
        if (s.bold) p.style.fontWeight = '700';
        node.append(m[1], p, m[3]);
        return;
      }
      const span = document.createElement('span');
      span.textContent = s.text;
      span.style.color = s.color;
      if (s.bold) span.style.fontWeight = '700';
      node.appendChild(span);
    });
  }

  // ---------------------------------------------------------------------------
  // Format dialog
  // ---------------------------------------------------------------------------
  function editor (o) {
    const X = text();
    const kit = o.kit;
    const h = kit.h;
    const data = X.dialogData();
    const parts = o.get(o.path);
    const known = {};
    o.tokens.forEach(function (t) { known[t.toLowerCase()] = null; });
    const own = o.tokens.map(function (t) { return ['{' + t + '}', t]; });
    const fields = data.fields.filter(function (f) { return !/^measure names$/i.test(f.name); }).map(function (f) { return ['{' + f.name + '}', f.name]; });
    const params = data.params.map(function (p) { return ['<' + p.name + '>', p.name]; });
    const labelled = own.map(function (x) { return [x[0], 'Card: ' + x[1]]; })
      .concat(fields.map(function (x) { return [x[0], 'Field: ' + x[1]]; }), params.map(function (x) { return [x[0], 'Parameter: ' + x[1]]; }));
    const button = function (label, title, fn, off) {
      const b = h('button', { type: 'button', className: 'btn', textContent: label, title: title });
      b.disabled = !!off;
      b.addEventListener('click', function () { fn(); o.changed(); o.rebuild(); });
      return b;
    };

    parts.forEach(function (part, i) {
      const at = o.path + '.' + i;
      const g = kit.group(o.panel, 'Part ' + (i + 1));
      if (o.tag) g.firstChild.appendChild(o.tag());

      const r = kit.row('Text');
      const input = h('input', { type: 'text', value: part.text, placeholder: i ? 'e.g.  vs last month' : 'e.g. Target {Plan|M|1}' });
      r.appendChild(input);
      g.appendChild(r);
      const warn = h('span', { className: 'help tok-preview is-warn' });
      const check = function () {
        const bad = data.known ? X.unknown(input.value, { tokens: known }).filter(function (t) { return !(t.slice(1, -1).split('|')[0].trim().toLowerCase() in known); }) : [];
        warn.textContent = bad.length ? '(nothing called ' + bad.join(', ') + ')' : '';
      };
      const put = function () { part.text = input.value; o.changed(); check(); };
      input.addEventListener('input', put);
      const line = h('div', { className: 'inline tok-tools' });
      [['Insert card value…', own], ['Insert field…', fields], ['Insert parameter…', params]].forEach(function (p) {
        if (!p[1].length) return;
        const sel = h('select', { className: 'tok-insert' });
        sel.appendChild(h('option', { value: '', textContent: p[0] }));
        p[1].forEach(function (it) { sel.appendChild(h('option', { value: it[0], textContent: it[1] })); });
        sel.addEventListener('change', function () {
          const a = input.selectionStart != null ? input.selectionStart : input.value.length;
          const b = input.selectionEnd != null ? input.selectionEnd : a;
          input.value = input.value.slice(0, a) + sel.value + input.value.slice(b);
          const end = a + sel.value.length;
          sel.value = '';
          put();
          input.focus();
          input.setSelectionRange(end, end);
        });
        line.appendChild(sel);
      });
      line.appendChild(warn);
      const tools = h('div', { className: 'row tok-row' });
      tools.append(h('span'), line);
      g.appendChild(tools);
      check();

      g.appendChild(kit.checkboxRow('Bold', at + '.bold'));
      if (i) g.appendChild(kit.checkboxRow('Start on a new line', at + '.newLine'));

      g.appendChild(kit.checkboxRow('Show as a pill', at + '.pill', function () {
        if (part.pill && !part.bold) { part.bold = true; o.changed(); } // as in the data table; can be unticked
        o.rebuild();
      }));
      if (part.pill) g.appendChild(kit.checkboxRow('Dot in the pill', at + '.pillDot'));

      const c = part.color;
      const cp = at + '.color';
      g.appendChild(kit.segRow('Color', cp + '.mode', [['single', 'Constant'], ['posneg', '+ / −'], ['conditional', 'Rules'], ['field', 'From a field']], o.rebuild));
      if (c.mode === 'single') {
        g.appendChild(kit.colorRow(part.pill ? 'Pill color' : 'Text color', cp + '.color'));
      } else {
        const src = [['', 'The value in this part']].concat(labelled);
        if (c.source && !src.some(function (x) { return x[0] === c.source; })) src.push([c.source, c.source + ' (not on the sheet)']);
        g.appendChild(kit.selectRow('Based on', cp + '.source', src));
      }
      if (c.mode === 'posneg') {
        g.appendChild(kit.colorRow('Positive', cp + '.pos'));
        g.appendChild(kit.colorRow('Negative', cp + '.neg'));
        g.appendChild(kit.colorRow('Zero / no value', cp + '.zero'));
      } else if (c.mode === 'conditional') {
        ruleRows(g, c, o, kit);
        g.appendChild(kit.colorRow(c.rules.length ? 'Otherwise' : 'Text color', cp + '.other'));
        g.appendChild(kit.help('The first matching rule wins. Rules compare the value in the data: 5% is 0.05 for a 0–1 ratio, and K / M / B are not applied. {% Change} compares the number shown: 5 for 5%. With = and ≠ you can also write a text, e.g. On track.'));
      } else if (c.mode === 'field') {
        g.appendChild(kit.colorRow('If there’s no color', cp + '.other'));
        g.appendChild(kit.help('Pick a field or parameter that returns a color code, e.g. a calculation such as IF SUM([Sales]) >= SUM([Plan]) THEN "#2E9E6A" ELSE "#E35263" END.'));
      }

      g.appendChild(h('div', { className: 'inline' }, [
        button('↑', 'Move this part earlier', function () { parts.splice(i - 1, 0, parts.splice(i, 1)[0]); }, i === 0),
        button('↓', 'Move this part later', function () { parts.splice(i + 1, 0, parts.splice(i, 1)[0]); }, i === parts.length - 1),
        button('Remove', 'Remove this part', function () { parts.splice(i, 1); })
      ]));
    });
    const foot = h('div', { className: 'inline' }, [button(parts.length ? 'Add another part' : 'Add text', 'A piece of text with its own color', function () { parts.push(create(o.color)); })]);
    foot.style.marginBottom = '16px';
    o.panel.appendChild(foot);
  }

  function ruleRows (g, c, o, kit) {
    const h = kit.h;
    c.rules.forEach(function (rule, i) {
      const r = kit.row(i === 0 ? 'If value' : 'Else if');
      const wrap = h('div', { className: 'inline rule' });
      const op = h('select', { className: 'rule-op' });
      OPS.forEach(function (x) { op.appendChild(h('option', { value: x[0], textContent: x[1] })); });
      op.value = rule.op;
      op.addEventListener('change', function () { rule.op = op.value; o.changed(); o.rebuild(); });
      wrap.appendChild(op);
      const box = function (key) {
        const inp = h('input', { type: 'text', value: rule[key], className: 'rule-num' });
        inp.addEventListener('input', function () { rule[key] = inp.value; o.changed(); });
        return inp;
      };
      wrap.appendChild(box('v'));
      if (rule.op === 'between') { wrap.appendChild(h('span', { className: 'rule-and', textContent: 'and' })); wrap.appendChild(box('v2')); }
      const pick = h('input', { type: 'color', value: core.normalizeHex(rule.color) || '#000000' });
      pick.addEventListener('input', function () { rule.color = pick.value.toUpperCase(); o.changed(); });
      wrap.appendChild(pick);
      const del = h('button', { type: 'button', className: 'rule-del', title: 'Remove rule', textContent: '×' });
      del.addEventListener('click', function () { c.rules.splice(i, 1); o.changed(); o.rebuild(); });
      wrap.appendChild(del);
      r.appendChild(wrap);
      g.appendChild(r);
    });
    const add = h('button', { type: 'button', className: 'btn', textContent: '+ Add rule' });
    add.addEventListener('click', function () { c.rules.push(core.merge(RULE, null)); o.changed(); o.rebuild(); });
    const line = kit.row('');
    line.appendChild(h('div', { className: 'inline' }, [add]));
    g.appendChild(line);
  }

  /** A new, empty part in the given color. */
  function create (color) {
    const p = normalize([{}])[0];
    if (color) p.color.color = p.color.other = color;
    return p;
  }

  const api = { PART: PART, pill: pill, RULE: RULE, OPS: OPS, normalize: normalize, valueOf: valueOf, matches: matches, colorOf: colorOf, segments: segments, render: render, create: create, editor: editor };
  root.ExtParts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
