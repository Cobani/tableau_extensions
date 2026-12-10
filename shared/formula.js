'use strict';

/**
 * ExtFormula — a small, safe formula engine for calculated KPIs (no eval, no Function).
 *
 * Used by kpi-card and kpi-card-multi (Format → Calculated KPI) and covered by
 * tests/formula.test.js. A change here changes every calculated KPI in every workbook.
 *
 * What a dashboard builder can write:
 *   [Field]                  a measure on the worksheet, by its pill name without SUM / AVG …
 *                            (any capitals; 'SUM(Loan Amount)' works too)
 *   12  0.5  1,000 is NOT a number (commas separate function arguments)
 *   + - * /  ( )             the usual order: * and / before + and -
 *   ABS(x)  ROUND(x[, d])  MIN(a, b, …)  MAX(a, b, …)
 *   ZN(x)                    null → 0
 *   IFNULL(x, y)             x, or y when x is null
 *   DAYS()                   number of days in the period being rolled up (1 for a single day,
 *                            9 for month to date on the 9th); null when the card has no dates
 *   SUM(x)                   accepted out of Tableau habit: each [Field] is already the period's total
 *
 * Rules: any null input gives null (except ZN / IFNULL), dividing by 0 gives null, so a card
 * shows "no value" instead of Infinity or a wrong number.
 *
 * Why the card must roll up the fields first and only then apply the formula: Average loan size
 * for a month is SUM(amount) ÷ SUM(loans) over the month, not the average of each day's average.
 *
 *   const f = ExtFormula.compile('[Loan Amount] / [Loans]');
 *   f.error   → message (plain words) or ''
 *   f.refs    → ['Loan Amount', 'Loans']  (as typed, each once)
 *   f.run(function (name) { return number | null }, { days: 9 }) → number | null
 *   ExtFormula.norm('SUM(Loan Amount)') → 'loan amount'   (how names are matched)
 */
(function (root) {
  var FUNCS = {
    ABS: { min: 1, max: 1, f: function (a) { return Math.abs(a); } },
    SUM: { min: 1, max: 1, f: function (a) { return a; } },
    MIN: { min: 1, max: 99, f: function () { return Math.min.apply(null, arguments); } },
    MAX: { min: 1, max: 99, f: function () { return Math.max.apply(null, arguments); } },
    ROUND: { min: 1, max: 2, f: function (x, d) { var p = Math.pow(10, d || 0); return Math.round(x * p) / p; } },
    ZN: { min: 1, max: 1, nullOk: true, f: function (x) { return x === null ? 0 : x; } },
    IFNULL: { min: 2, max: 2, nullOk: true, f: function (x, y) { return x === null ? y : x; } },
    DAYS: { min: 0, max: 0, ctx: true, f: function (ctx) { return ctx && isFinite(ctx.days) && ctx.days > 0 ? ctx.days : null; } }
  };

  /** Name as matched: without an aggregation wrapper, trimmed, lower case. */
  function norm (name) {
    return String(name == null ? '' : name).trim().replace(/^[A-Z_]+\((.*)\)$/i, '$1').trim().toLowerCase();
  }

  function tokenize (text) {
    var out = [];
    var i = 0;
    var s = String(text || '');
    while (i < s.length) {
      var ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '[') {
        var end = s.indexOf(']', i + 1);
        if (end < 0) throw new Error('A field name is missing its closing ]');
        var name = s.slice(i + 1, end).trim();
        if (!name) throw new Error('Empty field name []');
        out.push({ t: 'ref', v: name });
        i = end + 1;
        continue;
      }
      var num = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
      if (num) { out.push({ t: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue; }
      var word = /^[A-Za-z_]+/.exec(s.slice(i));
      if (word) { out.push({ t: 'fn', v: word[0].toUpperCase() }); i += word[0].length; continue; }
      if ('+-*/(),'.indexOf(ch) >= 0) { out.push({ t: ch }); i++; continue; }
      throw new Error('Unexpected "' + ch + '". Put field names in [square brackets]');
    }
    return out;
  }

  /** Recursive-descent parser → a tree of { k: 'num'|'ref'|'neg'|'op'|'call', … }. */
  function parse (tokens) {
    var pos = 0;
    function peek () { return tokens[pos]; }
    function take (t) {
      var tok = tokens[pos];
      if (!tok || tok.t !== t) throw new Error(t === ')' ? 'A ( is missing its closing )' : 'Expected "' + t + '"');
      pos++;
      return tok;
    }
    function expr () {
      var left = term();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        var op = tokens[pos++].t;
        left = { k: 'op', op: op, a: left, b: term() };
      }
      return left;
    }
    function term () {
      var left = unary();
      while (peek() && (peek().t === '*' || peek().t === '/')) {
        var op = tokens[pos++].t;
        left = { k: 'op', op: op, a: left, b: unary() };
      }
      return left;
    }
    function unary () {
      if (peek() && peek().t === '-') { pos++; return { k: 'neg', a: unary() }; }
      if (peek() && peek().t === '+') { pos++; return unary(); }
      return atom();
    }
    function atom () {
      var tok = peek();
      if (!tok) throw new Error('The formula ends too early');
      if (tok.t === 'num') { pos++; return { k: 'num', v: tok.v }; }
      if (tok.t === 'ref') { pos++; return { k: 'ref', v: tok.v }; }
      if (tok.t === '(') { pos++; var e = expr(); take(')'); return e; }
      if (tok.t === 'fn') {
        var fn = FUNCS[tok.v];
        if (!fn) throw new Error('Unknown function ' + tok.v + '. Use ABS, ROUND, MIN, MAX, ZN, IFNULL, DAYS, or put field names in [square brackets]');
        pos++;
        take('(');
        var args = [];
        if (peek() && peek().t !== ')') {
          args.push(expr());
          while (peek() && peek().t === ',') { pos++; args.push(expr()); }
        }
        take(')');
        if (args.length < fn.min || args.length > fn.max) {
          throw new Error(tok.v + ' takes ' + (fn.min === fn.max ? fn.min : fn.min + ' to ' + (fn.max > 9 ? 'any number of' : fn.max)) + ' value' + (fn.max === 1 ? '' : 's'));
        }
        return { k: 'call', fn: tok.v, args: args };
      }
      throw new Error('Unexpected "' + tok.t + '"');
    }
    var tree = expr();
    if (pos < tokens.length) throw new Error('Unexpected "' + (tokens[pos].v || tokens[pos].t) + '"');
    return tree;
  }

  function evaluate (n, lookup, ctx) {
    switch (n.k) {
      case 'num': return n.v;
      case 'ref': {
        var v = lookup(n.v);
        return typeof v === 'number' && isFinite(v) ? v : null;
      }
      case 'neg': {
        var a = evaluate(n.a, lookup, ctx);
        return a === null ? null : -a;
      }
      case 'op': {
        var x = evaluate(n.a, lookup, ctx);
        var y = evaluate(n.b, lookup, ctx);
        if (x === null || y === null) return null;
        if (n.op === '+') return x + y;
        if (n.op === '-') return x - y;
        if (n.op === '*') return x * y;
        return y === 0 ? null : x / y;
      }
      case 'call': {
        var fn = FUNCS[n.fn];
        if (fn.ctx) return fn.f(ctx);
        var args = n.args.map(function (a) { return evaluate(a, lookup, ctx); });
        if (!fn.nullOk && args.some(function (a) { return a === null; })) return null;
        var r = fn.f.apply(null, args);
        return typeof r === 'number' && isFinite(r) ? r : null;
      }
    }
    return null;
  }

  function collectRefs (n, out) {
    if (!n) return out;
    if (n.k === 'ref' && out.indexOf(n.v) < 0) out.push(n.v);
    if (n.a) collectRefs(n.a, out);
    if (n.b) collectRefs(n.b, out);
    (n.args || []).forEach(function (a) { collectRefs(a, out); });
    return out;
  }

  /** → { error, refs, run(lookup, ctx) }. A blank formula has error '' and refs [] and runs to null. */
  function compile (text) {
    var src = String(text == null ? '' : text).trim();
    if (!src) return { error: '', refs: [], empty: true, run: function () { return null; } };
    var tree;
    try {
      tree = parse(tokenize(src));
    } catch (e) {
      return { error: e.message, refs: [], run: function () { return null; } };
    }
    var refs = collectRefs(tree, []);
    return {
      error: '',
      refs: refs,
      run: function (lookup, ctx) {
        var r = evaluate(tree, lookup, ctx || {});
        return typeof r === 'number' && isFinite(r) ? r : null;
      }
    };
  }

  /**
   * Checks a compiled formula against the field names that are available (as shown, e.g. 'Loan
   * Amount'): → '' or a message naming the first missing field and the ones that exist.
   */
  function missing (compiled, available) {
    var have = (available || []).map(norm);
    for (var i = 0; i < compiled.refs.length; i++) {
      if (have.indexOf(norm(compiled.refs[i])) < 0) {
        return '[' + compiled.refs[i] + '] isn’t on the worksheet' +
          (available && available.length ? '. Fields you can use: ' + available.map(function (n) { return '[' + n + ']'; }).join(', ') : '');
      }
    }
    return '';
  }

  /**
   * Rolls several periods up and applies the formula: `rows` = [{ parts: { normName: number|null } }],
   * `how` = 'sum' | 'avg' for each field, ctx.days = how many days the rows cover.
   * A field with no value on some days is added up over the days that have it (like SUM in Tableau);
   * a field with no value on any day is null.
   */
  function rollup (compiled, rows, how, ctx) {
    var totals = {};
    var counts = {};
    rows.forEach(function (r) {
      Object.keys(r.parts || {}).forEach(function (k) {
        var v = r.parts[k];
        if (typeof v !== 'number' || !isFinite(v)) return;
        totals[k] = (totals[k] || 0) + v;
        counts[k] = (counts[k] || 0) + 1;
      });
    });
    return compiled.run(function (name) {
      var k = norm(name);
      if (!counts[k]) return null;
      return how === 'avg' ? totals[k] / counts[k] : totals[k];
    }, ctx);
  }

  /**
   * Format dialog control (kpi-card, kpi-card-multi): a formula box, one button per field that
   * inserts [Field] at the cursor, and a line that says what is wrong in plain words.
   *   ExtFormula.editor({ value, fields: ['Loan Amount', 'Loans'], onChange: function (text) {} }) → element
   * Styles: .formula-editor in shared/dialog.css (+ the dialog's own .help and .btn).
   */
  function editor (opts) {
    var doc = root.document;
    var wrap = doc.createElement('div');
    wrap.className = 'formula-editor';
    var ta = doc.createElement('textarea');
    ta.rows = 3;
    ta.spellcheck = false;
    ta.placeholder = '[Loan Amount] / [Loans]';
    ta.value = opts.value || '';
    ta.setAttribute('aria-label', 'Formula');
    ta.style.cssText = 'width:100%;box-sizing:border-box;font-family:Menlo,Consolas,monospace;font-size:12px;resize:vertical;';
    var chips = doc.createElement('div');
    chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin:6px 0;';
    var status = doc.createElement('div');
    status.className = 'help';
    var fields = opts.fields || [];

    function check () {
      var f = compile(ta.value);
      var msg = f.empty
        ? 'Blank: the card shows the Measure tile as it is.'
        : (f.error || missing(f, fields));
      var bad = !f.empty && !!msg;
      status.textContent = bad ? msg : f.empty ? msg : 'OK. Each field is added up over the period first, then the formula is applied.';
      status.classList.toggle('is-warn', bad);
    }
    ta.addEventListener('input', function () { check(); opts.onChange(ta.value); });

    if (fields.length) {
      var lab = doc.createElement('span');
      lab.className = 'help';
      lab.textContent = 'Insert:';
      lab.style.margin = '0';
      chips.appendChild(lab);
    }
    fields.forEach(function (name) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = name;
      b.addEventListener('click', function () {
        var at = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
        var to = ta.selectionEnd == null ? at : ta.selectionEnd;
        var ins = '[' + name + ']';
        ta.value = ta.value.slice(0, at) + ins + ta.value.slice(to);
        ta.focus();
        ta.selectionStart = ta.selectionEnd = at + ins.length;
        check();
        opts.onChange(ta.value);
      });
      chips.appendChild(b);
    });
    wrap.appendChild(ta);
    wrap.appendChild(chips);
    wrap.appendChild(status);
    check();
    return wrap;
  }

  var api = { compile: compile, norm: norm, missing: missing, rollup: rollup, editor: editor, FUNCTIONS: Object.keys(FUNCS) };
  root.ExtFormula = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
