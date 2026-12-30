'use strict';

/**
 * Status Cards — the details window (detail.html), opened by the link row of a card.
 *
 * It is a Tableau dialog window, so it can be larger than the extension zone. It can't read the
 * worksheet: the card sends the numbers (ScPeriods.detail) and the filled-in texts as payload, see
 * openDetail in chart.js. Look and number format are read from the workbook's settings.
 */
(function () {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const NAMES = {
    latest: { title: 'Latest value', actual: 'Actual' },
    day: { title: 'Daily performance', actual: 'Daily actual' },
    month: { title: 'Monthly performance', actual: 'MTD actual', whole: 'Month actual', forecast: 'Month-end forecast', prev: 'same days last month', prevWhole: 'last month' },
    year: { title: 'Annual performance', actual: 'YTD actual', whole: 'Year actual', forecast: 'Year-end forecast', prev: 'same days last year', prevWhole: 'last year' }
  };
  let cfg = null;
  let own = null; // the card's settings (Sc.forCard)
  let data = null; // the payload

  function init () {
    return tableau.extensions.initializeDialogAsync().then(function (payload) {
      cfg = Sc.read();
      try { data = JSON.parse(payload || '{}'); } catch (e) { data = {}; }
      own = Sc.forCard(cfg, data.key || '');
      look();
      render();
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
      let queued = false;
      window.addEventListener('resize', function () {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () { queued = false; drawChart(); });
      });
    }).catch(function (err) {
      console.error('Status Cards: the details window failed to start', err);
    });
  }

  function close () { tableau.extensions.ui.closeDialog(''); }

  function look () {
    const s = document.documentElement.style;
    s.setProperty('--bg', cfg.tile.bgColor);
    s.setProperty('--strong', cfg.title.color);
    s.setProperty('--text', cfg.compare.color);
    s.setProperty('--line', cfg.tile.borderColor);
    s.setProperty('--soft', Sc.rgba(cfg.link.color, 0.06));
    s.setProperty('--track', Sc.rgba(cfg.link.color, 0.1));
    s.setProperty('--font', Sc.fontStack(cfg.title.font));
  }

  // ---------------------------------------------------------------------------
  // Small builders
  // ---------------------------------------------------------------------------
  function make (tag, cls, kids) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    (Array.isArray(kids) ? kids : kids == null ? [] : [kids]).forEach(function (k) { if (k != null) n.append(k); });
    return n;
  }

  /** Text with the card's own values, marked \u0002…\u0003 by the card, in bold. */
  function rich (tag, cls, text) {
    return make(tag, cls, String(text || '').split(/(\u0002[^\u0003]*\u0003)/).map(function (t) {
      return t.charAt(0) === '\u0002' ? make('b', '', t.slice(1, -1)) : t;
    }));
  }

  function svg (tag, attrs, text) {
    const n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text != null) n.textContent = text;
    return n;
  }

  const fmt = function (v) { return Sc.formatNumber(v, own.format); };
  const pct = function (v, signed) {
    return Sc.formatNumber(v, Object.assign({}, own.format, { scale: 'percent', pctFromRatio: true, decimals: 1, unit: '', plusSign: true }), { signed: signed });
  };

  /** An achievement has the color of the status its distance from the target gives. */
  function reached (a) {
    const st = a == null ? null : ScModel.status(cfg.status.levels, { pct: a - 1, lowerIsBetter: own.lowerIsBetter });
    return (st && st.color) || cfg.change.neutralColor;
  }

  function changed (v) {
    if (!v) return cfg.change.neutralColor;
    return (v > 0) !== own.lowerIsBetter ? cfg.change.goodColor : cfg.change.badColor;
  }

  function figure (label, value, color, below) {
    const big = make('div', 'big', value);
    if (color) big.style.color = color;
    return make('div', '', [make('div', '', label), big, below ? make('div', '', below) : null]);
  }

  // ---------------------------------------------------------------------------
  // The window
  // ---------------------------------------------------------------------------
  function render () {
    const root = document.getElementById('root');
    const w = cfg.detail;
    const d = data.detail;
    root.textContent = '';
    document.title = data.title || 'Details';

    const x = make('button', 'close');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    const cross = svg('svg', { viewBox: '0 0 12 12', width: 12, height: 12 });
    cross.appendChild(svg('path', { d: 'M2 2l8 8M10 2l-8 8', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
    x.appendChild(cross);
    x.addEventListener('click', close);
    root.appendChild(make('div', 'head', [make('h1', '', data.title || ''), x]));

    const sub = make('div', 'sub');
    const items = [];
    if (d) items.push(d.grain === 'day' || d.grain === 'week' ? ScPeriods.text(d.sections[0].to) : monthOf(d));
    if (data.status) {
      const st = make('span', 'st', data.status.text);
      st.style.color = data.status.color;
      items.push(st);
    }
    if (data.subtitle) items.push(rich('span', '', data.subtitle));
    items.forEach(function (k, i) { if (i) sub.append(' · '); sub.append(k); });
    root.appendChild(sub);
    if (data.intro) root.appendChild(rich('p', 'intro', data.intro));
    if (data.truncated) root.appendChild(make('div', 'warn', 'The worksheet has more rows than this extension reads, so these totals are incomplete. Raise Maximum rows in Format Extension → Zone.'));

    if (!d) { simple(root); return; }
    const shown = d.sections.filter(function (s) { return s.id === 'latest' || w[s.id]; });
    shown.forEach(function (s) { root.appendChild(sectionNode(s, d)); });
    if (d.changes.length) root.appendChild(changesNode(d));
    // The chart belongs to the year; without that section it stands alone at the end.
    if (w.chart && d.chart.actual.length > 1) {
      const host = root.querySelector('[data-id="year"]') || root.appendChild(make('section', 'sec', make('h2', '', d.chart.cumulative ? 'Year to date' : 'This year')));
      const at = host.querySelector('.box');
      const c = svg('svg', { 'class': 'chart', id: 'chart', role: 'img', 'aria-label': 'Actual, target and forecast over the year' });
      host.insertBefore(c, at);
      host.insertBefore(legendNode(d.chart), at);
    }
    if (data.note && d.kind === 'flow') root.appendChild(rich('p', 'foot', data.note));
    drawChart();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawChart);
  }

  function monthOf (d) {
    const p = ScPeriods.parts(d.asOf);
    return d.grain === 'year' ? String(p.y) : ScPeriods.MONTHS[p.m] + ' ' + p.y;
  }

  /** No real dates on the sheet: what the card knows. */
  function simple (root) {
    const c = data.card || {};
    root.appendChild(make('section', 'sec', make('div', 'pair', [
      figure('Value', c.value || '—', '', c.comparison ? (c.name || 'Comparison') + ': ' + c.comparison : ''),
      c.change ? figure('Change', c.change) : null
    ])));
    root.appendChild(make('p', 'foot', data.hasDate
      ? 'Day, month and year to date need dates with a year: an exact date, a truncated date such as “May 2026”, or YEAR and MONTH together on the Date tile.'
      : 'Put a date on the Date tile of the worksheet to see day, month and year to date.'));
  }

  function sectionNode (s, d) {
    const n = NAMES[s.id];
    const whole = d.grain !== 'day' && s.id !== 'latest' && s.id !== 'day' && s.forecast == null;
    const box = make('section', 'sec');
    box.dataset.id = s.id;
    box.appendChild(make('h2', '', n.title));
    const left = figure(whole ? n.whole : n.actual, fmt(s.actual), '', s.target != null ? 'Target: ' + fmt(s.target) : '');
    let right = null;
    if (s.achievement != null) right = figure('Achievement (actual / target)', pct(s.achievement), reached(s.achievement));
    else if (s.prevChange != null) {
      const vs = s.id === 'day' ? ScPeriods.span(s.prevFrom, s.prevTo) : whole ? n.prevWhole : n.prev;
      right = figure('Against ' + vs, pct(s.prevChange, true), changed(s.prevChange), (s.id === 'day' || whole ? '' : ScPeriods.span(s.prevFrom, s.prevTo) + ': ') + fmt(s.prev));
    }
    box.appendChild(make('div', 'pair', [left, right]));
    if (s.achievement != null) {
      const bar = make('i');
      bar.style.width = Math.max(0, Math.min(100, s.achievement * 100)) + '%';
      bar.style.backgroundColor = reached(s.achievement);
      box.appendChild(make('div', 'bar', bar));
    }
    if (s.partial) box.appendChild(make('div', 'pace', 'The data starts on ' + ScPeriods.text(s.from) + ': actual, target and pace count from there.'));
    if (s.rate != null && s.id !== 'day') box.appendChild(make('div', 'pace', [s.forecast != null ? 'Current daily run rate: ' : 'Average per day: ', make('b', '', fmt(s.rate)), ' / day']));
    if (cfg.detail.forecast && s.forecast != null) {
      box.appendChild(make('div', 'box', make('div', 'pair', [
        figure(n.forecast, fmt(s.forecast), '', s.full != null ? 'Full-period target: ' + fmt(s.full) : ''),
        s.forecastAchievement != null ? figure('Forecasted achievement', pct(s.forecastAchievement), reached(s.forecastAchievement)) : null
      ])));
    }
    return box;
  }

  function changesNode (d) {
    const label = { previous: 'Previous date', month: 'End of last month', year: 'End of last year' };
    const t = make('table', 'since', d.changes.map(function (c) {
      const p = make('td', '', make('b', '', c.pct == null ? '—' : pct(c.pct, true)));
      p.firstChild.style.color = changed(c.diff);
      return make('tr', '', [make('td', '', label[c.id] + ' (' + ScPeriods.text(c.day, true) + ')'), make('td', '', fmt(c.v)), p]);
    }));
    return make('section', 'sec', [make('h2', '', 'Change since'), t]);
  }

  // ---------------------------------------------------------------------------
  // The chart
  // ---------------------------------------------------------------------------
  function lines (c) {
    const w = cfg.detail;
    return [
      { id: 'target', name: 'Target', color: w.targetColor, pts: c.target },
      { id: 'forecast', name: 'Forecast', color: w.forecastColor, pts: w.forecast ? c.forecast : [], dash: true },
      { id: 'actual', name: 'Actual', color: w.actualColor, pts: c.actual }
    ].filter(function (l) { return l.pts.length > 1; });
  }

  function legendNode (c) {
    const all = lines(c);
    return make('div', 'legend', ['actual', 'target', 'forecast'].map(function (id) {
      const l = all.find(function (o) { return o.id === id; });
      if (!l) return null;
      const s = make('span', '', [make('i', l.dash ? 'dash' : ''), l.name]);
      s.style.color = l.color;
      return s;
    }));
  }

  /** The smallest round step (1, 2, 2.5, 5 × a power of ten) that is at least x. */
  function niceStep (x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    return [1, 2, 2.5, 5, 10].find(function (k) { return k * p >= x * (1 - 1e-9); }) * p;
  }

  function drawChart () {
    const el = document.getElementById('chart');
    if (!el || !data.detail) return;
    const c = data.detail.chart;
    const all = lines(c);
    const W = el.clientWidth;
    const H = 172;
    el.textContent = '';
    el.style.height = H + 'px';
    if (W < 80 || !all.length) return;
    el.setAttribute('viewBox', '0 0 ' + W + ' ' + H);

    const vals = all.reduce(function (a, l) { return a.concat(l.pts.map(function (p) { return p[1]; })); }, []);
    let lo = Math.min.apply(null, vals);
    let hi = Math.max.apply(null, vals);
    if (c.cumulative) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    if (lo === hi) { hi += Math.abs(hi) * 0.1 || 1; lo -= c.cumulative ? 0 : Math.abs(lo) * 0.1; }
    const step = niceStep((hi - lo) / 4);
    lo = Math.floor(lo / step + 1e-9) * step;
    hi = Math.ceil(hi / step - 1e-9) * step;
    const top = Math.max(Math.abs(lo), Math.abs(hi));
    const axis = Object.assign({}, own.format, { unit: '' });
    if (axis.scale === 'auto' || axis.scale === 'workbook') { axis.scale = top >= 1e6 ? 'dynamic' : 'auto'; axis.decimals = 1; }
    const ticks = [];
    for (let k = 0; lo + k * step <= hi + step / 1e6; k++) {
      const v = Number((lo + k * step).toPrecision(12));
      ticks.push([v, v === 0 ? '0' : Sc.formatNumber(v, axis)]);
    }

    const texts = ticks.map(function (t) { return el.appendChild(svg('text', { 'text-anchor': 'end' }, t[1])); });
    const left = Math.max.apply(null, texts.map(function (t) { return t.getComputedTextLength(); })) + 8;
    const x0 = left;
    const x1 = W - 10;
    const y0 = 8;
    const y1 = H - 26;
    const sx = function (day) { return x0 + (day - c.from) / (c.to - c.from) * (x1 - x0); };
    const sy = function (v) { return y1 - (v - lo) / (hi - lo) * (y1 - y0); };
    ticks.forEach(function (t, i) {
      texts[i].setAttribute('x', left - 8);
      texts[i].setAttribute('y', sy(t[0]) + 4);
      el.appendChild(svg('line', { x1: x0, x2: x1, y1: sy(t[0]), y2: sy(t[0]), stroke: cfg.tile.borderColor, 'stroke-width': 1, 'shape-rendering': 'crispEdges' }));
    });

    // Month names in the middle of their month, as many as fit.
    const every = [1, 2, 3, 6].find(function (n) { return (x1 - x0) / 12 * n >= 34; }) || 6;
    const y = ScPeriods.parts(c.to).y;
    for (let m = 0; m < 12; m += every) {
      const mid = (ScPeriods.num(y, m, 1) + ScPeriods.num(y, m + 1, 0)) / 2;
      if (mid >= c.from) el.appendChild(svg('text', { x: sx(mid), y: H - 6, 'text-anchor': 'middle' }, ScPeriods.MONTHS[m].slice(0, 3)));
    }

    all.forEach(function (l) {
      const path = 'M' + l.pts.map(function (p) { return sx(p[0]).toFixed(1) + ' ' + sy(p[1]).toFixed(1); }).join('L');
      const n = svg('path', { d: path, fill: 'none', stroke: l.color, 'stroke-width': 2.3, 'stroke-linejoin': 'round', 'stroke-linecap': l.dash ? 'butt' : 'round' });
      if (l.dash) n.setAttribute('stroke-dasharray', '5 4');
      el.appendChild(n);
      if (l.id === 'actual') {
        const e = l.pts[l.pts.length - 1];
        el.appendChild(svg('circle', { cx: sx(e[0]), cy: sy(e[1]), r: 4.5, fill: l.color }));
      }
    });
    const guide = el.appendChild(svg('line', { y1: y0, y2: y1, stroke: cfg.compare.color, 'stroke-width': 1, 'stroke-dasharray': '3 3', visibility: 'hidden' }));
    const hit = el.appendChild(svg('rect', { x: x0, y: 0, width: Math.max(0, x1 - x0), height: y1, fill: 'transparent' }));
    hit.addEventListener('mousemove', function (e) {
      const day = Math.round(c.from + (e.clientX - el.getBoundingClientRect().left - x0) / (x1 - x0) * (c.to - c.from));
      showTip(e, Math.max(c.from, Math.min(c.to, day)), all, guide, sx);
    });
    hit.addEventListener('mouseleave', function () { document.getElementById('tip').style.display = 'none'; guide.setAttribute('visibility', 'hidden'); });
  }

  /** A line's value on a day: running totals between two points in proportion, levels as last known. */
  function valueAt (pts, day, cumulative) {
    if (day < pts[0][0] || (cumulative && day > pts[pts.length - 1][0])) return null;
    let i = pts.length - 1;
    while (i > 0 && pts[i][0] > day) i--;
    const a = pts[i];
    const b = pts[i + 1];
    if (!cumulative || !b) return a[1];
    return a[1] + (b[1] - a[1]) * (day - a[0]) / (b[0] - a[0]);
  }

  function showTip (e, day, all, guide, sx) {
    const c = data.detail.chart;
    const tip = document.getElementById('tip');
    const end = c.actual[c.actual.length - 1][0];
    tip.textContent = '';
    tip.appendChild(make('b', '', ScPeriods.text(day, true)));
    ['actual', 'target', 'forecast'].forEach(function (id) {
      const l = all.find(function (o) { return o.id === id; });
      if (!l || (id === 'actual' && day > end) || (id === 'forecast' && day <= end)) return;
      // Actuals are shown as they are in the data: the last one up to that day.
      const v = id === 'actual' ? valueAt(l.pts, day, false) : valueAt(l.pts, day, c.cumulative);
      if (v == null) return;
      const name = make('span', '', l.name);
      name.style.color = l.color;
      tip.appendChild(make('div', '', [name, make('b', '', fmt(v))]));
    });
    tip.style.display = 'block';
    guide.setAttribute('x1', sx(day));
    guide.setAttribute('x2', sx(day));
    guide.setAttribute('visibility', 'visible');
    const W = document.documentElement.clientWidth;
    tip.style.left = Math.max(4, Math.min(e.clientX + 14, W - tip.offsetWidth - 6)) + 'px';
    tip.style.top = Math.max(4, e.clientY - tip.offsetHeight - 10) + 'px';
  }

  window.StatusCardsDetail = { init: init };
})();
