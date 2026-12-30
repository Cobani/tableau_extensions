'use strict';

/**
 * Status Cards — Tableau Viz Extension.
 *
 * Marks card tiles (declared in extension.json):
 *   card      Card: 0–1 discrete dimension, one card per member
 *   values    Values: 1–12 measures; without a Card dimension one card per measure
 *   compare   Compare with: 0–12 measures, paired with the values by position (or per card in Format)
 *   date      Date: 0–4 date levels, for the trend line and "latest"
 * Tableau allows four tiles at most, so the status field goes on Tableau's own Tooltip tile: its text
 * fields are the statuses, paired with the cards by position (or per card in Format, also from Detail).
 *
 * A grid of cards: title and status pill, big number, change and trend line, comparison, link row.
 * The link row can open the details window (detail.html).
 * The arithmetic is in model.js (ScModel) and periods.js (ScPeriods).
 */
(function () {
  // Shared helpers (shared/core.js); tested in tests/core.test.js.
  const isMN = ExtCore.isMN, isNumericCol = ExtCore.isNumericCol, cleanName = ExtCore.cleanName, findColumn = ExtCore.findColumn;

  const NAME = 'Status Cards';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const MAX_CARDS = 60; // drawn at most (a note says so)
  const TILES = { card: 1, date: 4, values: 12, compare: 12, tooltip: 30, detail: 30 }; // the last two are Tableau's own
  const HOW_TO = 'Drop measures on <b>Values</b> (one card each), or one measure on <b>Values</b> and a dimension on <b>Card</b>.<br>' +
    'Add targets on <b>Compare with</b>, a date on <b>Date</b> for the trend line and, if you have one, a field with the status text on <b>Tooltip</b>.';

  const el = {};
  let worksheet = null;
  let cfg = null;
  let model = null; // see extract()
  let drawn = []; // cards as drawn: { c, f, o, node, … }, see figuresOf()
  let renderToken = 0;
  let selected = null; // key of the card selected in Tableau

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  // Handshake timeout: 4 s on the first load, +2 s per reload (4, 6, 8, 10 s → about 28 s
  // before giving up). A late answer still draws the cards, even after giving up.
  const INIT_TIMEOUT = 4000;
  const INIT_TIMEOUT_STEP = 2000;

  function init () {
    ['card', 'grid', 'note', 'hint', 'tooltip'].forEach(function (id) { el[id] = document.getElementById(id); });

    el.grid.addEventListener('mousemove', onHover);
    el.grid.addEventListener('mouseleave', onLeave);
    el.grid.addEventListener('click', onClick);
    el.grid.addEventListener('dblclick', function (e) {
      const d = cardFromEvent(e);
      if (d && !e.target.closest('.link')) openDialog({ tab: 'each', card: d.c.key });
    });
    document.addEventListener('click', function (e) { if (selected && !el.grid.contains(e.target)) clearPick(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && selected) clearPick(); });

    // Handshake recovery: the frame is reloaded (fresh handshake, up to 3 times in all) when
    // Tableau rejects the handshake, or when it hasn't answered within the timeout. Tableau
    // answers every extension through one queue for the whole dashboard, so each reload waits
    // a little longer; if the answer arrives before the reload fires, the reload is cancelled.
    const boot = window.ExtBoot || { attempt: 0, retry: function () { return false; }, ok: function () {} };
    let initDone = false;
    const hintTimer = setTimeout(function () { if (!initDone) showEmpty('Loading…'); }, 2500);
    const initTimeout = INIT_TIMEOUT + INIT_TIMEOUT_STEP * boot.attempt;
    const watchdog = setTimeout(function () {
      if (initDone) return;
      if (!boot.retry('no handshake after ' + initTimeout / 1000 + ' s')) showRetry('Tableau has not answered yet.');
    }, initTimeout);

    // Right-click: only "Format Extension…" (the standard for every extension; shared/core.js).
    let menuCard = null;
    ExtCore.formatMenu({
      open: function () { openDialog(menuCard ? { tab: 'each', card: menuCard } : null); },
      enabled: function () { return initDone && !!cfg && cfg.interaction.rightClickMenu !== false; },
      before: function (e) { const d = cardFromEvent(e); menuCard = d ? d.c.key : null; hideTooltip(); }
    });

    if (window.ExtTiming) ExtTiming.mark('initializeAsync start', boot.attempt ? 'reload #' + boot.attempt : '');
    return tableau.extensions.initializeAsync({ configure: function () { return openDialog(null); } }).then(function () {
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      boot.ok();
      if (window.ExtTiming) ExtTiming.mark('initializeAsync done (Tableau handshake)');
      worksheet = tableau.extensions.worksheetContent.worksheet;
      cfg = Sc.read();

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
      // The ! panel's Reload: re-read the data in place (a frame reload loses Tableau's handshake).
      if (boot.onReload) boot.onReload(refresh);
      tableau.extensions.settings.addEventListener(tableau.TableauEventType.SettingsChanged, function () {
        cfg = Sc.read();
        if (limitChanged() || (model && model.combine !== cfg.value.combine)) refresh();
        else paint();
      });

      ExtParams.init({
        worksheet: worksheet,
        host: el.card,
        settings: function () { return cfg && cfg.paramControls; },
        onLayout: function () { paint(); },
        iconHtml: Sc.iconHtml
      });
      if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
      else window.addEventListener('resize', schedule);
      // Widths change when the web font arrives: draw again, so the numbers are fitted to it.
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
      return refresh();
    }).catch(function (err) {
      if (initDone) {
        console.error(NAME + ' failed to start:', err);
        showEmpty('Could not initialize the extension. Click the ! mark in the corner for details.');
        return;
      }
      initDone = true;
      clearTimeout(watchdog);
      clearTimeout(hintTimer);
      console.error(NAME + ' failed to initialize:', err);
      if (!boot.retry('handshake failed')) showRetry();
    });
  }

  /** A click reloads the extension. */
  function showRetry (why) {
    // In Tableau Desktop a reload can't reconnect (ExtBoot.canReload), so there the message says what to do instead.
    const boot = window.ExtBoot;
    const reload = !boot || boot.canReload();
    showEmpty(boot ? boot.retryHint(why, 'Click to reload.') : (why || 'Could not connect to Tableau.') + '<br><u>Click to reload.</u>');
    el.hint.style.cursor = reload ? 'pointer' : '';
    el.hint.onclick = reload ? function () { if (boot) boot.reload(); else location.reload(); } : null;
  }

  let queued = false;
  function schedule () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; paint(); });
  }

  /**
   * Opens the Format dialog. `focus` ({ tab, card }) preselects a tab and a card. The dialog gets what
   * it needs to know about the data as payload, because it can't read the worksheet itself.
   */
  function openDialog (focus) {
    const url = window.location.href.split(/[?#]/)[0].replace(/[^/]*$/, '') + 'configure.html' +
      (/[?&]mock\b/.test(location.search) ? '?mock' : '');
    const payload = JSON.stringify({
      focus: focus || null,
      cards: model ? ScModel.order(model.cards, cfg.cardOrder).slice(0, 200).map(function (c) { return c.key; }) : [],
      split: !!(model && model.split), // cards are members of a dimension, not measures
      hasDate: !!(model && model.hasDate),
      compare: model ? model.compare.map(function (c) { return c.name; }) : [],
      status: model ? model.status.map(function (c) { return c.name; }) : [], // found by themselves
      texts: model ? model.texts.map(function (c) { return c.name; }) : [] // can be chosen
    });
    const options = { width: 620, height: 760 };
    // Modal keeps the Format window in front of Tableau until Done; the cards behind it still update live.
    if (tableau.DialogStyle && tableau.DialogStyle.Modal) options.dialogStyle = tableau.DialogStyle.Modal;
    return ExtText.ready(worksheet).then(function () { return tableau.extensions.ui.displayDialogAsync(url, ExtText.addInfo(payload), options); }).catch(function (err) {
      const closed = tableau.ErrorCodes && err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser;
      if (!closed) console.warn(NAME + ' dialog:', err && err.message);
    });
  }

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------
  async function refresh () {
    const token = ++renderToken;
    const T = window.ExtTiming || { mark: function () {}, done: function () {}, line: function () {} };
    const t0 = performance.now();
    const first = token === 1;
    if (first) T.mark('data requested');
    try {
      // Ask Tableau for the encodings and the data at the same time (one round trip instead of two).
      const results = await Promise.all([
        getEncodedFields().then(function (r) { if (first) T.mark('fields received (Marks card)'); return r; }),
        readSummaryData().then(function (r) { if (first) T.mark('data received', (r && r.data ? r.data.length : 0) + ' rows'); return r; })
          .catch(function (err) { return { error: err }; })
      ]);
      if (token !== renderToken) return;
      const fields = results[0];
      const table = results[1];
      if (!fields.values.length) {
        model = null;
        if (first) { T.mark('no fields on the Marks card'); T.done(NAME + ' load timings'); }
        showEmpty(HOW_TO);
        return;
      }
      if (table && table.error) throw table.error;
      ExtFields.follow({ cfg: function () { return cfg; }, write: Sc.write, fields: fields, table: table }); // settings of renamed fields
      model = extract(table, fields);
      paint();
      if (first) { T.mark('live result drawn'); T.done(NAME + ' load timings'); } else T.line('refresh #' + token + ': ' + Math.round(performance.now() - t0) + ' ms');
    } catch (err) {
      console.error(NAME + ' render failed:', err);
      if (first) { T.mark('render failed', err && err.message); T.done(NAME + ' load timings'); }
      if (token === renderToken) showEmpty('Could not read the worksheet data. Click the ! mark in the corner for details.');
    }
  }

  async function getEncodedFields () {
    const spec = await worksheet.getVisualSpecificationAsync();
    const marks = spec.marksSpecifications[spec.activeMarksSpecificationIndex];
    const fields = {};
    Object.keys(TILES).forEach(function (t) { fields[t] = []; });
    marks.encodings.forEach(function (enc) {
      const type = String(enc.type || '').toLowerCase(); // 'custom', or the name of one of Tableau's own tiles
      const id = type && type !== 'custom' ? type : enc.id;
      if (enc.field && fields[id]) fields[id].push(enc.field);
    });
    return fields;
  }

  /**
   * The worksheet's summary data, up to the row limit in the settings (Format → Zone → Maximum
   * rows; 0 = all). When rows were left out, a small note says so in the corner.
   */
  let lastLimit = null;
  async function readSummaryData () {
    const limit = ExtCore.rowLimit(cfg.data.maxRows);
    const table = await ExtCore.readSummary(worksheet, { limit: limit });
    ExtText.init({ worksheet: worksheet, onChange: function () { paint(); } });
    ExtText.setTable(table); // the fields the Format dialog lists for {Field}
    lastLimit = limit;
    ExtCore.rowNotice(table);
    return table;
  }

  /** True when the row limit in the settings no longer matches the data that was read. */
  function limitChanged () {
    return lastLimit != null && ExtCore.rowLimit(cfg.data.maxRows) !== lastLimit;
  }

  /**
   * Fields that couldn't be matched by id or name get the columns nobody else took, in order: dates
   * prefer date columns, dimensions and Tooltip / Detail fields text, measures numbers. This happens when a pill is
   * renamed (double-click, "//New name"): Tableau then reports the field and its column differently.
   */
  function matchLeftovers (table, reqs, taken) {
    const isDate = function (c) { return /^date/i.test(String(c.dataType || '')); };
    const likes = {
      date: [isDate, function (c) { return !isNumericCol(c); }],
      card: [function (c) { return !isNumericCol(c) && !isDate(c); }],
      tooltip: [function (c) { return !isNumericCol(c) && !isDate(c); }],
      detail: [function (c) { return !isNumericCol(c) && !isDate(c); }],
      values: [isNumericCol],
      compare: [isNumericCol]
    };
    const guessed = [];
    [0, 1, 2].forEach(function (round) {
      reqs.forEach(function (r) {
        if (r.col) return;
        const test = round < 2 ? likes[r.role][round] : function () { return true; };
        if (!test) return;
        const c = table.columns.find(function (x) { return taken.indexOf(x) < 0 && !isMN(x) && test(x); });
        if (!c) return;
        r.col = c;
        taken.push(c);
        guessed.push(r.field.name + ' → ' + c.fieldName);
      });
    });
    if (guessed.length) console.info(NAME + ': matched renamed fields by position:', guessed);
  }

  /** Summary data → { cards (model.js), split, hasDate, compare, status, texts: [{ index, name }] }. */
  function extract (table, fields) {
    const taken = [];
    const reqs = [];
    Object.keys(TILES).forEach(function (role) {
      fields[role].slice(0, TILES[role]).forEach(function (f) { reqs.push({ field: f, role: role, col: null }); });
    });
    reqs.forEach(function (r) {
      r.col = findColumn(table, r.field, taken);
      if (r.col) taken.push(r.col);
    });
    // The same field on two tiles comes as one column.
    reqs.forEach(function (r) { if (!r.col) r.col = findColumn(table, r.field, []); });
    matchLeftovers(table, reqs, taken);

    const named = function (role) {
      const used = Object.create(null);
      return reqs.filter(function (r) { return r.role === role && r.col; }).map(function (r) {
        const n = cleanName(r.field.name);
        used[n] = (used[n] || 0) + 1;
        return { index: r.col.index, fieldName: r.col.fieldName, dataType: r.col.dataType, name: used[n] > 1 ? n + ' (' + used[n] + ')' : n }; // SUM(x) and AVG(x)
      });
    };
    const card = named('card')[0] || null;
    const values = named('values');
    const compare = named('compare');
    const onTooltip = named('tooltip');
    const texts = onTooltip.concat(named('detail')).filter(function (f, n, a) { return a.findIndex(function (o) { return o.index === f.index; }) === n; });
    // Numbers and dates on the Tooltip tile are there for the tooltip; they count as a status only when chosen in Format.
    const status = onTooltip.filter(function (f) { return !isNumericCol(f) && !/^date/i.test(String(f.dataType || '')); });
    const date = named('date');
    const index = function (c) { return c.index; };
    return {
      cards: values.length ? ScModel.build(table.data || [], {
        card: card, values: values, dates: date, combine: cfg.value.combine,
        numbers: values.concat(compare).map(index).filter(function (i, n, a) { return a.indexOf(i) === n; }),
        texts: texts.map(index)
      }) : [],
      columns: table.columns, truncated: !!table.truncated, split: !!card, hasDate: date.length > 0, compare: compare, status: status, texts: texts, combine: cfg.value.combine
    };
  }

  // ---------------------------------------------------------------------------
  // One card: what it says
  // ---------------------------------------------------------------------------
  function today () {
    const n = new Date();
    return ScPeriods.num(n.getFullYear(), n.getMonth(), n.getDate());
  }

  /** The field a card uses from a tile: chosen by name in Format, else the one at the card's position. */
  function fieldFor (list, choice, nth) {
    if (/^m:/.test(choice)) return list.find(function (f) { return 'm:' + f.name === choice; }) || null;
    return list[nth] || null;
  }

  function figuresOf (c) {
    const o = Sc.forCard(cfg, c.key);
    const fromField = o.compare !== 'none' && o.compare !== 'previous';
    const cmp = fromField ? fieldFor(model.compare, o.compare, c.nth) : null;
    const useField = cfg.status.source !== 'change' && o.status !== 'change' && o.status !== 'none';
    const sf = useField ? fieldFor(/^m:/.test(o.status) ? model.texts : model.status, o.status, c.nth) : null;
    const f = ScModel.figures(c, {
      mode: o.mode,
      compare: cmp ? cmp.index : null,
      previous: o.compare === 'previous' || (!cmp && !o.compare && cfg.compare.fallback === 'previous'),
      status: sf ? sf.index : null
    });
    if ((o.mode === 'month' || o.mode === 'year') && o.kind !== 'level') { // a balance is never added up
      const p = ScPeriods.toDate(c, {
        id: o.mode, compare: cmp ? cmp.index : null, kind: o.kind, target: o.target, full: cfg.compare.period === 'full', today: today(),
        previous: o.compare === 'previous' || (!cmp && !o.compare && cfg.compare.fallback === 'previous')
      });
      if (p) { // without real dates: the latest value, as before
        f.v = p.v;
        f.ref = p.ref;
        f.fv = f.refFv = null;
        f.prevLabel = p.prevLabel;
        f.date = p.label;
        f.diff = f.ref == null ? null : f.v - f.ref;
        f.pct = f.ref ? f.diff / Math.abs(f.ref) : null;
      }
    }
    let st = null;
    if (cfg.status.show && o.status !== 'none') {
      if (sf) st = ScModel.status(cfg.status.levels, { text: f.statusText });
      else if (cfg.status.source !== 'field' || o.status === 'change') st = ScModel.status(cfg.status.levels, { pct: f.pct, lowerIsBetter: o.lowerIsBetter });
    }
    if (st && !st.color) st.color = cfg.status.otherColor;

    const d = { c: c, o: o, f: f, status: st, cmp: cmp, fmt: function (v, fv) { return Sc.formatNumber(v, o.format, { fv: fv }); } };
    d.value = d.fmt(f.v, f.fv);
    d.change = fmtChange(f, o);
    d.tokens = {
      card: o.name,
      value: d.value,
      change: d.change || '—',
      comparison: d.fmt(f.ref, f.refFv),
      'comparison name': cmp ? cmp.name : f.prevLabel || 'previous',
      date: f.date
    };
    d.title = fill(o.name, d);
    return d;
  }

  /** {Field} is the card's own rows, not the whole sheet. */
  function fill (text, d) {
    if (!/[{<]/.test(text)) return text;
    if (!d.c.text) d.c.text = ExtText.buildModel({ columns: model.columns, data: d.c.rows });
    return ExtText.fill(text, { model: d.c.text, tokens: d.tokens });
  }

  function fmtChange (f, o) {
    const ch = cfg.change;
    const v = ch.kind === 'diff' ? f.diff : f.pct;
    if (v == null) return '';
    const own = { decimals: ch.decimals, plusSign: ch.plusSign };
    return Sc.formatNumber(v, Object.assign({}, o.format, own, ch.kind === 'diff' ? {} : { scale: 'percent', pctFromRatio: true, unit: '' }), { signed: true });
  }

  function changeColor (d) {
    const ch = cfg.change;
    // A change that shows as 0 is no change.
    if (!d.f.diff || !/[1-9]/.test(d.change)) return ch.neutralColor;
    return (d.f.diff > 0) !== d.o.lowerIsBetter ? ch.goodColor : ch.badColor;
  }

  function trendColor (d) {
    if (d.o.trend === 'fixed') return d.o.trendColor;
    if (d.o.trend === 'status' && d.status) return d.status.color;
    return changeColor(d);
  }

  // ---------------------------------------------------------------------------
  // Paint
  // ---------------------------------------------------------------------------
  function make (tag, cls, text) {
    const n = document.createElement(tag);
    n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function applyFont (node, f) {
    node.style.fontFamily = Sc.fontStack(f.font);
    node.style.fontSize = f.size + 'px';
    node.style.fontWeight = String(f.weight);
    node.style.fontStyle = f.italic ? 'italic' : 'normal';
    if (f.color) node.style.color = f.color;
  }

  function paint () {
    ExtParams.sync(); // parameter controls first: they take room from the cards
    if (!cfg || !model) return;
    if (!model.cards.length) { showEmpty('No data to show.'); return; }
    let cards = ScModel.order(model.cards, cfg.cardOrder).filter(function (c) { return !Sc.own(cfg, c.key).hide; });
    if (!cards.length) { showEmpty('Every card is hidden. Show at least one in Format → Each card.'); return; }
    const total = cards.length;
    cards = cards.slice(0, MAX_CARDS);

    el.card.classList.remove('is-empty');
    hideTooltip();
    const z = cfg.card;
    el.card.style.padding = z.padding + 'px';
    el.card.style.backgroundColor = z.bgOpacity > 0 ? Sc.rgba(z.bgColor, z.bgOpacity / 100) : 'transparent';
    el.card.style.borderRadius = ExtCore.cardRadius(z);

    const scroll = el.grid.scrollTop;
    drawn = cards.map(figuresOf);
    const frag = document.createDocumentFragment();
    drawn.forEach(function (d, i) { frag.appendChild(cardNode(d, i)); });
    el.grid.textContent = '';
    el.grid.appendChild(frag);
    el.note.textContent = total > MAX_CARDS ? 'Showing the first ' + MAX_CARDS + ' of ' + total + ' cards.' : '';
    el.note.style.display = total > MAX_CARDS ? '' : 'none';
    arrange();
    el.grid.scrollTop = scroll;
    syncPictureButton();
  }

  function cardNode (d, i) {
    const t = cfg.tile;
    const n = make('div', 'tile' + (selected === d.c.key ? ' is-selected' : ''));
    n.dataset.i = i;
    n.style.padding = t.padding + 'px';
    n.style.backgroundColor = Sc.rgba(t.bgColor, t.bgOpacity / 100);
    n.style.border = t.borderWidth > 0 ? t.borderWidth + 'px solid ' + t.borderColor : '0';
    n.style.borderRadius = t.radius + 'px';
    n.style.boxShadow = t.shadow ? '0 2px 8px rgba(20, 20, 63, 0.08)' : '';
    if (cfg.interaction.selectInTableau && d.c.sel.length) n.classList.add('is-clickable');

    d.top = make('div', 'top');
    const title = make('div', 'title', d.title);
    title.style.webkitLineClamp = String(Math.max(1, cfg.title.lines));
    applyFont(title, cfg.title);
    d.top.appendChild(title);
    if (d.status) d.top.appendChild(pill(d.status));
    n.appendChild(d.top);

    d.big = make('div', 'value', d.value);
    applyFont(d.big, cfg.value);
    n.appendChild(d.big);

    d.mid = make('div', 'mid');
    const ch = make('div', 'change', cfg.change.show ? d.change : '');
    applyFont(ch, cfg.change);
    ch.style.color = changeColor(d);
    d.mid.appendChild(ch);
    d.trend = d.o.trend !== 'none' && model.hasDate ? (cfg.trend.points > 0 ? d.f.trend.slice(-cfg.trend.points) : d.f.trend) : [];
    if (d.trend.length > 1) {
      d.svg = document.createElementNS(SVGNS, 'svg');
      d.svg.setAttribute('class', 'trend');
      d.svg.setAttribute('aria-hidden', 'true');
      d.svg.style.width = cfg.trend.width + '%';
      d.mid.appendChild(d.svg);
    }
    n.appendChild(d.mid);

    if (cfg.compare.show && d.f.ref != null) {
      const text = fill(d.o.text, d);
      const c = make('div', 'compare', text);
      c.title = text;
      applyFont(c, cfg.compare);
      n.appendChild(c);
    }
    if (d.o.link) {
      const l = make('button', 'link');
      l.type = 'button';
      l.style.borderTopColor = t.borderColor;
      applyFont(l, cfg.link);
      l.appendChild(make('span', 'link-text', fill(d.o.linkText, d)));
      if (cfg.link.arrow) l.appendChild(arrow(cfg.link.size));
      n.appendChild(l);
    }
    d.node = n;
    return n;
  }

  function pill (st) {
    const s = cfg.status;
    const p = make('span', 'pill');
    applyFont(p, s);
    p.style.color = st.color;
    p.style.backgroundColor = Sc.rgba(st.color, s.tint / 100);
    if (s.dot) {
      const i = make('i', '');
      i.style.backgroundColor = st.color;
      p.appendChild(i);
    }
    p.appendChild(make('span', '', st.text));
    return p;
  }

  function svg (tag, attrs) {
    const n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }

  function arrow (size) {
    const s = svg('svg', { 'class': 'arrow', viewBox: '0 0 16 16', width: size + 3, height: size + 3, 'aria-hidden': 'true' });
    s.appendChild(svg('path', { d: 'M1.5 8h12.5M10.2 4.2L14 8l-3.8 3.8', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return s;
  }

  /**
   * Columns, row heights and text sizes. A zone too low for the full cards first gives up empty space
   * (the title's spare line, the gap above the number, a lower trend line), then the cards scroll.
   */
  function arrange () {
    const t = cfg.tile;
    const g = el.grid;
    const W = g.clientWidth;
    const cols = t.columns > 0 ? Math.min(t.columns, drawn.length) : ScModel.columns(drawn.length, W, t.minWidth, t.gap);
    g.style.gap = t.gap + 'px';
    g.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    g.style.gridAutoRows = t.fit ? 'minmax(min-content, 1fr)' : 'minmax(min-content, ' + t.height + 'px)';
    g.style.alignContent = t.fit ? 'stretch' : 'start';

    const lineH = cfg.title.size * 1.2;
    const space = cfg.value.space;
    const steps = [ // spare: keep room for the title's empty lines
      { spare: true, space: space }, { spare: true, space: Math.min(12, space) }, { spare: true, space: Math.min(4, space) },
      { spare: false, space: Math.min(6, space) }, { spare: false, space: Math.min(2, space), tight: true }
    ];
    for (let s = 0; s < steps.length; s++) {
      const st = steps[s];
      drawn.forEach(function (d) {
        d.top.style.minHeight = st.spare ? Math.ceil(lineH * Math.max(1, cfg.title.lines)) + 'px' : '';
        d.big.style.marginTop = st.space + 'px';
        d.big.style.fontSize = cfg.value.size + 'px';
        d.trendH = d.svg ? (st.tight ? Math.min(24, cfg.trend.height) : cfg.trend.height) : 0;
        d.mid.style.minHeight = Math.max(d.trendH, Math.ceil(cfg.change.size * 1.3)) + 'px';
        if (d.svg) d.svg.style.height = d.trendH + 'px';
        d.node.style.paddingTop = d.node.style.paddingBottom = (st.tight ? Math.min(8, t.padding) : t.padding) + 'px';
      });
      // Titles of one row take the height of the tallest, so the numbers stay on one line.
      for (let i = 0; i < drawn.length; i += cols) {
        const row = drawn.slice(i, i + cols);
        const h = Math.max.apply(null, row.map(function (d) { return d.top.offsetHeight; }));
        row.forEach(function (d) { d.top.style.minHeight = h + 'px'; });
      }
      if (!t.fit || g.scrollHeight <= g.clientHeight + 1) break;
    }
    drawn.forEach(function (d) {
      const w = d.big.clientWidth;
      const need = d.big.scrollWidth;
      if (need > w && w > 0) d.big.style.fontSize = Math.max(9, Math.floor(cfg.value.size * w / need * 10) / 10) + 'px';
      if (d.svg) drawTrend(d);
    });
  }

  function drawTrend (d) {
    const w = d.svg.getBoundingClientRect().width;
    const h = d.trendH;
    const tr = cfg.trend;
    d.svg.textContent = '';
    if (w < 12) return;
    d.svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    const pad = Math.max(tr.thickness, tr.dot ? tr.thickness * 1.6 + 1 : 0) + 1;
    const vals = d.trend.map(function (p) { return p.v; });
    const lo = Math.min.apply(null, vals);
    const hi = Math.max.apply(null, vals);
    const color = trendColor(d);
    d.xy = vals.map(function (v, i) {
      return [pad + i * (w - 2 * pad) / (vals.length - 1), hi === lo ? h / 2 : pad + (hi - v) / (hi - lo) * (h - 2 * pad)];
    });
    const line = d.xy.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
    if (tr.area) d.svg.appendChild(svg('path', { d: 'M' + line + 'L' + (w - pad) + ' ' + h + 'L' + pad + ' ' + h + 'Z', fill: Sc.rgba(color, 0.12) }));
    d.svg.appendChild(svg('path', { d: 'M' + line, fill: 'none', stroke: color, 'stroke-width': tr.thickness, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    const end = d.xy[d.xy.length - 1];
    if (tr.dot) d.svg.appendChild(svg('circle', { cx: end[0], cy: end[1], r: tr.thickness * 1.6, fill: color }));
    d.mark = svg('circle', { 'class': 'at', r: Math.max(3, tr.thickness * 1.4), fill: color, stroke: cfg.tile.bgColor, 'stroke-width': 1.5, visibility: 'hidden' });
    d.svg.appendChild(d.mark);
  }

  // Save as picture (Format → Zone → Export): the cards are HTML, so PNG only.
  let picBtn = null;
  function syncPictureButton () {
    const on = !!(cfg.export && cfg.export.picture) && window.ExtSnapshot;
    if (!on) {
      if (picBtn) { picBtn.destroy(); picBtn = null; }
      return;
    }
    if (!picBtn) {
      picBtn = ExtSnapshot.button({
        host: el.card, element: el.card,
        title: function () { return (worksheet && worksheet.name) || NAME; },
        onError: function (err) { console.error(err); }
      });
      if (picBtn && picBtn.el) picBtn.el.setAttribute('data-snapshot', 'skip');
    }
    picBtn.refresh();
  }

  // ---------------------------------------------------------------------------
  // Interaction
  // ---------------------------------------------------------------------------
  function cardFromEvent (e) {
    const n = e.target && e.target.closest ? e.target.closest('.tile') : null;
    return n ? drawn[Number(n.dataset.i)] || null : null;
  }

  /** Click a card: select it in Tableau (dashboard actions run), click again to clear. The link row has its own action. */
  function onClick (e) {
    const d = cardFromEvent(e);
    if (d && e.target.closest('.link')) { followLink(d); return; }
    if (e.detail > 1 || !cfg.interaction.selectInTableau) return; // second click of a double-click
    if (!d || selected === d.c.key) { clearPick(); return; }
    pick(d);
  }

  function pick (d) {
    if (!d.c.sel.length) return;
    ExtCore.select(worksheet, d.c.sel, NAME);
    markSelected(d.c.key);
  }

  function clearPick () {
    if (!selected) return;
    ExtCore.clearSelection(worksheet);
    markSelected(null);
  }

  /** Only the outline changes: drawing everything again would lose the button's focus and the hover. */
  function markSelected (key) {
    selected = key;
    drawn.forEach(function (d) { d.node.classList.toggle('is-selected', d.c.key === key); });
  }

  function followLink (d) {
    if (d.o.action === 'popup') { openDetail(d); return; }
    if (d.o.action !== 'url') { pick(d); return; } // also when it is selected already: back from a "Go to sheet"
    const url = webAddress(d);
    if (!url) {
      console.warn(NAME + ': no valid web address for "' + d.title + '"');
      notify(d, 'No web address yet. Set one that starts with https:// in Format → Each card.');
      return;
    }
    window.open(url, '_blank', 'noopener');
  }

  /**
   * The details window: a Tableau dialog (detail.html), so it is not limited to this zone. It can't read
   * the worksheet: the numbers and the filled-in texts go along as payload, the look comes from the settings.
   */
  let detailOpen = false;
  function openDetail (d) {
    if (detailOpen) return;
    const w = cfg.detail;
    const bold = {}; // the card's own values are bold in the texts: marked here, see detail.js
    Object.keys(d.tokens).forEach(function (k) { bold[k] = '\u0002' + d.tokens[k] + '\u0003'; });
    const say = function (text) { return fill(String(text || ''), Object.assign({}, d, { tokens: bold })); };
    const hasRef = d.f.ref != null;
    const payload = JSON.stringify({
      key: d.c.key, title: d.title, status: d.status,
      subtitle: say(w.subtitle),
      intro: hasRef || !/\{comparison/i.test(w.intro) ? say(w.intro) : say('On the card: {Value}'),
      note: say(w.note),
      detail: ScPeriods.detail(d.c, { compare: d.cmp ? d.cmp.index : null, kind: d.o.kind, target: d.o.target, today: today() }),
      card: { value: d.value, change: d.change, name: d.tokens['comparison name'], comparison: hasRef ? d.tokens.comparison : '' },
      hasDate: model.hasDate, truncated: model.truncated
    });
    const url = window.location.href.split(/[?#]/)[0].replace(/[^/]*$/, '') + 'detail.html' + (/[?&]mock\b/.test(location.search) ? '?mock' : '');
    const options = { width: w.width, height: w.height };
    if (tableau.DialogStyle && tableau.DialogStyle.Modal) options.dialogStyle = tableau.DialogStyle.Modal;
    detailOpen = true;
    hideTooltip();
    tableau.extensions.ui.displayDialogAsync(url, payload, options).catch(function (err) {
      const closed = tableau.ErrorCodes && err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser;
      if (closed) return;
      console.error(NAME + ' details window:', err);
      notify(d, 'The details window could not be opened. Click the ! mark in the corner for details.');
    }).then(function () { detailOpen = false; });
  }

  /** The link's address with its {Field} and <Parameter> values, encoded; only http(s), null otherwise. */
  function webAddress (d) {
    const text = String(d.o.url || '').trim().replace(/\{[^{}]+\}|<[^<>]+>/g, function (tok, at) {
      const v = fill(tok, d);
      return at === 0 ? v : encodeURIComponent(v); // a field that holds the whole address stays as it is
    });
    try {
      const u = new URL(text);
      return /^https?:$/.test(u.protocol) ? u.href : null;
    } catch (err) {
      return null;
    }
  }

  // Tableau's own tooltip (Format → Zone): the summary-data row of the date under the mouse, or of the
  // card's latest date, as sent by Tableau (0-based).
  let hoverRow = -2; // last row sent to Tableau (-2 = nothing sent yet)
  let tableauTipBroken = false; // this Tableau has no hoverTupleAsync: use our own tooltip

  function useTableauTip () { return !!(cfg && cfg.interaction.tableauTooltip) && !tableauTipBroken; }

  function sendHoverRow (row, e) {
    if (row === hoverRow) return;
    hoverRow = row;
    if (!ExtCore.hoverTooltip(worksheet, row, { x: e.clientX, y: e.clientY })) {
      tableauTipBroken = true;
      hoverRow = -2;
    }
  }

  function onLeave () {
    hideTooltip();
    showMark(null);
    if (hoverRow !== -2 && hoverRow !== null && useTableauTip()) ExtCore.hoverTooltip(worksheet, null);
    hoverRow = -2;
  }

  /** The dot on the trend line under the mouse; `at` null hides it. */
  function showMark (d, at) {
    drawn.forEach(function (o) {
      if (!o.mark) return;
      const on = o === d && at != null;
      o.mark.setAttribute('visibility', on ? 'visible' : 'hidden');
      if (on) { o.mark.setAttribute('cx', o.xy[at][0]); o.mark.setAttribute('cy', o.xy[at][1]); }
    });
  }

  function onHover (e) {
    if (!cfg) return;
    const d = cardFromEvent(e);
    let at = null;
    if (d && d.svg && d.xy) {
      const r = d.svg.getBoundingClientRect();
      if (e.clientX >= r.left - 4 && e.clientX <= r.right + 4 && e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6) {
        at = Math.max(0, Math.min(d.xy.length - 1, Math.round((e.clientX - r.left - d.xy[0][0]) / ((d.xy[d.xy.length - 1][0] - d.xy[0][0]) / (d.xy.length - 1)))));
      }
    }
    showMark(d, at);
    if (useTableauTip()) {
      hideTooltip();
      sendHoverRow(d ? (at != null ? d.trend[at].ri : d.f.ri) : null, e);
      if (useTableauTip()) return; // else: this Tableau cannot do it, fall through to our tooltip
    }
    if (!cfg.interaction.tooltip || !d) { hideTooltip(); return; }
    const p = at != null ? d.trend[at] : null;
    const rows = p ? [[p.label, d.fmt(p.v, p.fv)]]
      : [[d.f.date && d.o.mode === 'latest' ? d.f.date : { latest: 'Value', month: 'Month to date', year: 'Year to date', sum: 'Total', average: 'Average' }[d.o.mode], d.value]];
    if (!p && d.f.ref != null) {
      rows.push([d.tokens['comparison name'], d.tokens.comparison]);
      if (d.change) rows.push(['Change', d.change]);
    }
    showTooltip(d.title, rows, e.clientX, e.clientY);
  }

  function showTooltip (title, rows, x, y) {
    const tt = el.tooltip;
    tt.textContent = '';
    tt.appendChild(make('div', 'tt-title', title));
    rows.forEach(function (r) {
      const n = make('div', 'tt-row');
      n.append(make('span', 'nm', r[0]), make('span', 'vl', r[1]));
      tt.appendChild(n);
    });
    tt.style.fontFamily = Sc.fontStack(cfg.compare.font);
    tt.style.display = 'block';
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const size = ExtCore.fitTooltip(tt);
    let top = y - size.h - 12;
    if (top < 4) top = Math.min(y + 16, vh - size.h - 4);
    tt.style.left = Math.max(4, Math.min(x + 12, vw - size.w - 4)) + 'px';
    tt.style.top = Math.max(4, top) + 'px';
  }

  function notify (d, text) {
    const r = d.node.getBoundingClientRect();
    showTooltip(text, [], r.left, r.bottom - 30);
  }

  function hideTooltip () { if (el.tooltip) el.tooltip.style.display = 'none'; }

  function showEmpty (html) {
    el.card.classList.add('is-empty');
    hideTooltip();
    el.hint.innerHTML = html;
  }

  window.StatusCards = { init: init };
})();
