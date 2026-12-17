'use strict';

/**
 * ExtBoot — start-up, recovery and error reporting shared by every extension.
 *
 * In index.html (head, before any other script):
 *   <script src="../shared/boot.js" data-lib="../shared/lib/tableau.extensions.1.17.0.min.js"
 *           data-mock="./dev/mock.js" data-name="Bar Chart" data-ext-version="1.2.0"></script>
 * and at the end of body:
 *   <script>ExtBoot.start(function () { return window.BarChart && BarChart.init(); });</script>
 *
 * What it does:
 *   - Loads the dev mock (only with ?mock in the URL) and then the Tableau
 *     Extensions API library, with ordinary script elements, then calls init.
 *   - Recovery: when a file doesn't arrive, Tableau rejects the handshake, or
 *     the handshake isn't answered in time (the extension calls retry()), the
 *     frame is reloaded, at most 3 times. The count rides in the URL hash.
 *     Not in Tableau Desktop: a reload there loses Tableau's bridge for good,
 *     so a slow handshake is waited for and the message (retryHint) says to
 *     reopen the workbook instead of offering "Click to reload".
 *   - Reload from the warning mark: once Tableau has answered the handshake, the extension
 *     registers its data-refresh function (onReload) and "Reload" clears the errors and re-reads
 *     the data and settings in place. The frame itself is not reloaded then: Tableau Server does
 *     not reliably answer a second handshake from a frame reloaded in place (Desktop never does),
 *     so a frame reload left a working extension stuck. Before the handshake, Reload reloads the frame.
 *   - Errors: uncaught errors, rejected promises, everything logged with
 *     console.error and anything passed to report() are kept and shown behind a small warning mark in the corner
 *     with copyable details (extension, version, API version, time, error),
 *     because people viewing a dashboard on Tableau Server can't open a console.
 *
 * stamp-versions.py fills in ?v= on data-lib / data-mock and data-ext-version
 * from the .trex.
 */
(function () {
  const script = document.currentScript;
  const data = (script && script.dataset) || {};
  // shared/dev/mock-tableau.js, found from this script's own address (same ?v= stamp).
  const MOCK_CORE = script && script.src ? script.src.replace(/boot\.js(\?[^#]*)?$/, 'dev/mock-tableau.js$1') : '../shared/dev/mock-tableau.js';
  const NAME = data.name || document.title || 'Extension';
  const VERSION = data.extVersion || '';
  const MAX_RELOADS = 3;

  // ---- reload recovery -------------------------------------------------------
  const m = /(?:ext|kpi)Retry=(\d+)/.exec(location.hash);
  const attempt = m ? +m[1] : 0;
  const base = location.pathname + location.search;
  let pending = 0;

  // ---- where the extension runs ----------------------------------------------
  // Tableau Desktop shows each extension in a browser page of its own and puts a bridge into it
  // (window.__tableauDesktopDispatcher) when it creates the page; the API library reaches Tableau
  // only through it. A page reloaded from inside (location.reload) does not get the bridge back, so
  // in Desktop a reload never reconnects: it disconnects the extension until the workbook is opened
  // again. Desktop also answers extensions only when it is free (after slow filter queries, say),
  // so there a slow handshake is waited for. Tableau Server and Cloud show the extension in an
  // iframe and answer a reloaded page normally: reloads stay the recovery there.
  const DESKTOP_KEY = 'extDesktopPage';
  const DESKTOP_NOTE_AFTER = 30000;
  function desktop () {
    if (!window.__tableauDesktopDispatcher) return false;
    try { window.sessionStorage.setItem(DESKTOP_KEY, '1'); } catch (e) { /* storage not available */ }
    return true;
  }
  /** A page that has lost the Desktop bridge (reloaded in Desktop), or one opened outside Tableau. */
  function detached () {
    if (desktop()) return false;
    let was = false;
    try { was = window.sessionStorage.getItem(DESKTOP_KEY) === '1'; } catch (e) { /* storage not available */ }
    return was || window.top === window;
  }
  /** Whether a reload can help: only in Tableau Server / Cloud (and the dev preview). */
  function canReload () { return !desktop() && !detached(); }

  /** The message under a failed start, as HTML. `label` is the extension's own "Click to reload." text. */
  function retryHint (why, label) {
    const head = why || 'Could not connect to Tableau.';
    if (canReload()) return head + '<br><u>' + (label || 'Click to reload.') + '</u>';
    return head + '<br>Tableau Desktop can\u2019t reconnect an extension from inside it. Close and reopen the workbook to load it again.';
  }

  function go (k) {
    if (!canReload()) return false;
    try { history.replaceState(null, '', base + (k ? '#extRetry=' + k : '')); } catch (e) { /* ignore */ }
    location.reload();
    return true;
  }

  let waiting = 0;
  /** Desktop: say that we are still waiting, under the extension's "Loading…" text. */
  function noteWaiting () {
    if (waiting) return;
    waiting = setTimeout(function () {
      const hint = document.getElementById('hint');
      if (!hint || !String(hint.textContent || '').trim()) return; // the extension is showing something else
      hint.innerHTML = 'Waiting for Tableau Desktop\u2026<br>It answers extensions once it has finished its other work (slow filter queries, for example).';
    }, DESKTOP_NOTE_AFTER);
  }

  /**
   * Called when the start failed. Schedules a reload and returns true (Server / Cloud), keeps waiting
   * and returns true (Desktop, handshake only slow: a reload would disconnect the extension), or
   * returns false: the caller then shows its message (retryHint).
   */
  function retry (why) {
    if (pending || waiting) return true;
    if (desktop()) {
      if (!/^no handshake/.test(String(why))) return false;
      console.warn(NAME + ': ' + why + '; Tableau Desktop is busy, still waiting (a reload would disconnect the extension)');
      noteWaiting();
      return true;
    }
    if (!canReload() || attempt >= MAX_RELOADS) return false;
    console.warn(NAME + ': ' + why + ', reloading (attempt ' + (attempt + 1) + ' of ' + MAX_RELOADS + ')');
    pending = setTimeout(function () { go(attempt + 1); }, 200 + Math.random() * 1300);
    return true;
  }

  // ---- reload in place (after the handshake) ----------------------------------
  let refresher = null;
  /** The extension's "read the data and settings again and redraw" function; set after the handshake. */
  function onReload (fn) { refresher = typeof fn === 'function' ? fn : null; }

  /**
   * The Reload asked for by the person (the warning mark's panel, "Click to reload"). Connected:
   * forget the errors and refresh in place. Not connected yet: reload the frame where that helps.
   */
  function reloadNow () {
    if (!refresher) return go(0);
    errors.length = 0;
    setPanel(false);
    if (badge) { badge.remove(); badge = null; }
    try {
      const r = refresher();
      if (r && typeof r.then === 'function') r.then(null, function (e) { report(e, 'reload'); });
    } catch (e) { report(e, 'reload'); }
    return true;
  }

  /** The handshake succeeded: cancel a scheduled reload and tidy the URL. */
  function ok () {
    clearTimeout(pending);
    pending = 0;
    clearTimeout(waiting);
    waiting = 0;
    if (attempt) { try { history.replaceState(null, '', base); } catch (e) { /* ignore */ } }
  }

  // ---- error reporting -------------------------------------------------------
  const errors = [];
  let badge = null;
  let panel = null;

  // The panel is shown with display:flex in its inline style, which beats the hidden attribute,
  // so it is opened and closed through style.display (setting .hidden alone left it on screen).
  function panelOpen () { return !!panel && panel.style.display !== 'none'; }
  function setPanel (open) { if (panel) panel.style.display = open ? 'flex' : 'none'; }

  function describe (err) {
    if (!err) return 'Unknown error';
    if (typeof err === 'string') return err;
    const parts = [];
    if (err.errorCode) parts.push('[' + err.errorCode + ']');
    parts.push(err.message || String(err));
    if (err.stack) parts.push('\n' + String(err.stack).split('\n').slice(0, 6).join('\n'));
    return parts.join(' ');
  }

  function details () {
    let api = '';
    try { api = (window.tableau && tableau.extensions && tableau.extensions.environment && tableau.extensions.environment.apiVersion) || ''; } catch (e) { /* ignore */ }
    let tv = '';
    try { tv = tableau.extensions.environment.tableauVersion || ''; } catch (e) { /* ignore */ }
    const head = [
      NAME + (VERSION ? ' ' + VERSION : ''),
      'Extensions API: ' + (api || 'not connected') + (tv ? ' · Tableau ' + tv : ''),
      'Page: ' + location.origin + location.pathname,
      'Browser: ' + navigator.userAgent
    ];
    return head.concat(errors.map(function (e) { return '\n' + e.time + ' · ' + e.where + '\n' + e.text; })).join('\n');
  }

  function showBadge () {
    if (!document.body) { document.addEventListener('DOMContentLoaded', showBadge); return; }
    if (!badge) {
      badge = document.createElement('button');
      badge.type = 'button';
      badge.id = 'ext-error-badge';
      badge.setAttribute('aria-label', 'Show error details');
      badge.textContent = '!';
      badge.style.cssText = 'position:fixed;right:6px;bottom:6px;z-index:9998;width:20px;height:20px;padding:0;border-radius:50%;' +
        'border:1px solid #F59E0B;background:#FFFBEB;color:#B45309;font:700 12px/18px sans-serif;cursor:pointer';
      badge.addEventListener('click', togglePanel);
      document.body.appendChild(badge);
    }
    badge.title = errors.length + ' problem' + (errors.length === 1 ? '' : 's') + ' — click for details';
    if (panelOpen()) panel.querySelector('textarea').value = details();
  }

  function togglePanel () {
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'ext-error-panel';
      panel.style.cssText = 'position:fixed;left:6px;right:6px;bottom:32px;z-index:9999;max-height:70%;display:flex;flex-direction:column;gap:6px;' +
        'padding:10px;border-radius:8px;border:1px solid #E5E7EB;background:#fff;box-shadow:0 6px 24px rgba(0,0,0,.18);font:12px/1.4 sans-serif;color:#1F2933';
      const title = document.createElement('div');
      title.textContent = 'Something went wrong in this extension. Copy these details for support:';
      const ta = document.createElement('textarea');
      ta.readOnly = true;
      ta.style.cssText = 'flex:1;min-height:90px;width:100%;box-sizing:border-box;font:11px/1.4 ui-monospace,Menlo,Consolas,monospace;border:1px solid #E5E7EB;border-radius:4px;padding:6px;resize:none';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:6px;justify-content:flex-end';
      const mk = function (label, fn) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.style.cssText = 'font:12px sans-serif;padding:3px 10px;border:1px solid #D1D5DB;border-radius:4px;background:#F9FAFB;cursor:pointer';
        b.addEventListener('click', fn);
        row.appendChild(b);
        return b;
      };
      const copy = mk('Copy', function () {
        ta.select();
        let done = false;
        try { done = document.execCommand('copy'); } catch (e) { /* ignore */ }
        if (!done && navigator.clipboard) navigator.clipboard.writeText(ta.value).catch(function () {});
        copy.textContent = 'Copied';
        setTimeout(function () { copy.textContent = 'Copy'; }, 1500);
      });
      // Connected: Reload refreshes in place (works everywhere). Not connected: a frame reload,
      // only where it can help (in Tableau Desktop a frame reload disconnects the extension).
      const reloadBtn = mk('Reload', function () { reloadNow(); });
      reloadBtn.id = 'ext-error-reload';
      mk('Close', function () { setPanel(false); });
      panel.appendChild(title);
      panel.appendChild(ta);
      panel.appendChild(row);
      document.body.appendChild(panel);
      setPanel(false);
    }
    const open = !panelOpen();
    setPanel(open);
    const rb = panel.querySelector('#ext-error-reload');
    if (rb) rb.style.display = (refresher || canReload()) ? '' : 'none';
    if (open) panel.querySelector('textarea').value = details();
  }

  /** Records an error (shown behind the warning mark). `where` says what was being done. */
  function report (err, where) {
    try {
      const text = describe(err);
      // Not errors: a dialog the user closed, the browser's ResizeObserver notice, cross-origin noise.
      if (/dialog.*closed|closed.*by.*user|ResizeObserver loop|^Script error\.?$/i.test(text)) return;
      const last = errors[errors.length - 1];
      if (last && last.text === text) return;
      errors.push({ time: new Date().toISOString(), where: where || 'error', text: text });
      if (errors.length > 20) errors.shift();
      showBadge();
    } catch (e) { /* reporting must never throw */ }
  }

  // Everything the extensions log with console.error is an error worth showing: it is recorded
  // here, so no call site has to remember to report it.
  const consoleError = console.error;
  console.error = function () {
    consoleError.apply(console, arguments);
    const args = Array.prototype.slice.call(arguments);
    const err = args.find(function (a) { return a && typeof a === 'object'; });
    const label = args.filter(function (a) { return typeof a === 'string'; }).join(' ').replace(/[:\s]+$/, '');
    report(err || label, err ? label : 'error');
  };

  window.addEventListener('error', function (e) {
    // Script / stylesheet load failures arrive here too (no e.error): those are handled by start().
    if (e && (e.error || e.message)) report(e.error || e.message, 'uncaught error' + (e.filename ? ' in ' + String(e.filename).split('/').pop() + ':' + e.lineno : ''));
  });
  window.addEventListener('unhandledrejection', function (e) { report(e && e.reason, 'unhandled promise rejection'); });

  // ---- old browser caches ---------------------------------------------------
  // Versions before November 2026 kept the last drawn chart (with its data) in localStorage.
  // That cache is gone; this removes what those versions left behind in this browser.
  setTimeout(function () {
    try {
      const ls = window.localStorage;
      for (let i = ls.length - 1; i >= 0; i--) {
        const k = ls.key(i);
        if (k && k.indexOf(':last' + 'Render:') > 0) ls.removeItem(k);
      }
    } catch (e) { /* storage not available */ }
  }, 5000);

  // ---- loading ---------------------------------------------------------------
  function load (src) {
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('could not load ' + src.split('?')[0])); };
      document.head.appendChild(s);
    });
  }

  /**
   * Loads the dev mock (with ?mock) and the Tableau API library (unless a mock
   * already defined it), then calls init(). init returns false when the
   * extension's own files are missing.
   */
  function start (init, opts) {
    const o = opts || {};
    const steps = [];
    if (data.mock && /[?&]mock\b/.test(location.search)) {
      // Dev preview: the shared stand-in for Tableau (shared/dev/mock-tableau.js, next to this file),
      // then the extension's own sample data (<slug>/dev/mock.js), which calls ExtMock.install.
      steps.push(function () { return load(MOCK_CORE); });
      steps.push(function () { return load(data.mock); });
    }
    steps.push(function () {
      if (window.tableau && window.tableau.extensions) return null;
      return data.lib ? load(data.lib) : Promise.reject(new Error('no API library configured'));
    });
    return steps.reduce(function (p, step) { return p.then(step); }, Promise.resolve()).then(function () {
      if (window.ExtTiming) window.ExtTiming.mark('Tableau API library loaded');
      if (!(window.tableau && window.tableau.extensions)) throw new Error('the Tableau API library did not start');
      const r = init();
      if (r === false) throw new Error('a file did not load');
      return r;
    }).catch(function (err) {
      console.error(NAME + ':', err);
      if (o.dialog || !retry((err && err.message) || 'a file did not load')) {
        report(err, 'loading');
        const hint = document.getElementById(o.hint || 'hint');
        if (hint) hint.textContent = 'Could not load the ' + NAME + ' files. ' + (canReload() ? 'Refresh the page' : 'Close and reopen the workbook') + ' to try again.';
      }
    });
  }

  window.ExtBoot = {
    name: NAME,
    version: VERSION,
    attempt: attempt,
    retry: retry,
    reload: reloadNow,
    onReload: onReload,
    canReload: canReload,
    desktop: desktop,
    retryHint: retryHint,
    ok: ok,
    report: report,
    errors: errors,
    details: details,
    load: load,
    start: start
  };
  window.KpiBoot = window.ExtBoot; // older name used by the KPI cards
})();
