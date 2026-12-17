'use strict';
// shared/boot.js: start-up recovery. A reload helps in Tableau Server / Cloud (the extension is an
// iframe) but disconnects it in Tableau Desktop, which puts its bridge
// (window.__tableauDesktopDispatcher) into a page only when it creates it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'shared', 'boot.js'), 'utf8');

/**
 * Runs boot.js in a stand-in page. `where`: 'server' (an iframe), 'desktop' (bridge present),
 * 'desktop-reloaded' (top-level page that had the bridge before its reload). Timers are captured,
 * not run, and location.reload is counted.
 */
function page (where, opts) {
  const o = opts || {};
  const timers = [];
  const session = {};
  if (where === 'desktop-reloaded') session.extDesktopPage = '1';
  const hint = { textContent: o.hintText || '', innerHTML: '' };
  const win = {
    console: { warn: function () {}, error: function () {}, log: function () {} },
    setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout: function () {},
    Promise: Promise,
    Math: Math,
    Date: Date,
    JSON: JSON,
    String: String,
    location: { search: '', hash: o.hash || '', pathname: '/bar-chart/index.html', origin: 'https://example.test', reloads: 0, reload: function () { this.reloads++; } },
    history: { replaceState: function () {} },
    navigator: { userAgent: 'node' },
    sessionStorage: { getItem: function (k) { return session[k] || null; }, setItem: function (k, v) { session[k] = String(v); } },
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {}, key: function () { return null; }, length: 0 },
    document: {
      currentScript: { dataset: { name: 'Test Chart' } },
      getElementById: function (id) { return id === 'hint' ? hint : null; },
      addEventListener: function () {},
      createElement: function () { return { style: {}, setAttribute: function () {}, appendChild: function () {}, addEventListener: function () {} }; },
      body: null
    },
    addEventListener: function () {}
  };
  win.window = win;
  win.top = where === 'server' ? {} : win;
  if (where === 'desktop') win.__tableauDesktopDispatcher = Promise.resolve(function () {});
  vm.runInContext(SRC, vm.createContext(win), { filename: 'shared/boot.js' });
  return { win: win, boot: win.ExtBoot, timers: timers, hint: hint, session: session };
}

test('Tableau Server: a slow handshake schedules a reload, up to 3 times, and the message offers a click', () => {
  const p = page('server');
  assert.equal(p.boot.canReload(), true);
  assert.equal(p.boot.retry('no handshake after 4 s'), true);
  p.timers[p.timers.length - 1].fn();
  assert.equal(p.win.location.reloads, 1);
  assert.equal(page('server', { hash: '#extRetry=3' }).boot.retry('no handshake after 8 s'), false);
  assert.match(p.boot.retryHint('Tableau has not answered yet.', 'Click to reload this card.'), /<u>Click to reload this card\.<\/u>/);
});

test('Tableau Desktop: a slow handshake is waited for, never reloaded', () => {
  const p = page('desktop', { hintText: 'Loading…' });
  assert.equal(p.boot.desktop(), true);
  assert.equal(p.boot.canReload(), false);
  assert.equal(p.boot.retry('no handshake after 4 s'), true);
  assert.equal(p.boot.retry('no handshake after 6 s'), true);
  p.timers.forEach(function (t) { t.fn(); });
  assert.equal(p.win.location.reloads, 0);
  assert.match(p.hint.innerHTML, /Waiting for Tableau Desktop/);
  assert.equal(p.session.extDesktopPage, '1', 'remembers it is a Desktop page');
});

test('Tableau Desktop: a rejected handshake gives the message, which says to reopen the workbook', () => {
  const p = page('desktop');
  assert.equal(p.boot.retry('handshake failed'), false);
  const html = p.boot.retryHint(null, 'Click to reload.');
  assert.doesNotMatch(html, /Click to reload/);
  assert.match(html, /reopen the workbook/);
  assert.equal(p.boot.reload(), false);
  assert.equal(p.win.location.reloads, 0);
});

test('a Desktop page that lost its bridge (already reloaded) does not reload again', () => {
  const p = page('desktop-reloaded');
  assert.equal(p.boot.desktop(), false);
  assert.equal(p.boot.canReload(), false);
  assert.equal(p.boot.retry('no handshake after 4 s'), false);
  assert.equal(p.boot.reload(), false);
  assert.equal(p.win.location.reloads, 0);
  assert.match(p.boot.retryHint('Tableau has not answered yet.'), /reopen the workbook/);
});

test('every extension builds its retry message with ExtBoot.retryHint and only reloads when it can', () => {
  const root = path.join(__dirname, '..');
  const slugs = fs.readdirSync(root).filter(function (d) {
    return fs.statSync(path.join(root, d)).isDirectory() && fs.readdirSync(path.join(root, d)).some(function (f) { return f.endsWith('.trex'); });
  });
  assert.ok(slugs.length >= 16);
  slugs.forEach(function (slug) {
    const file = ['chart.js', 'card.js'].map(function (f) { return path.join(root, slug, f); }).find(fs.existsSync);
    const src = fs.readFileSync(file, 'utf8');
    const body = src.slice(src.indexOf('function showRetry'), src.indexOf('function showRetry') + 700);
    assert.match(body, /retryHint\(/, slug + ': showRetry uses retryHint');
    assert.match(body, /canReload\(\)/, slug + ': showRetry checks canReload');
    const html = fs.readFileSync(path.join(root, slug, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /if \(n < 3\) \{ location/, slug + ': the boot.js fallback must not reload in Desktop');
  });
});

test('Reload after the handshake refreshes in place (no frame reload) and forgets the errors, in Server and Desktop', () => {
  ['server', 'desktop'].forEach(function (where) {
    const p = page(where);
    let refreshed = 0;
    p.boot.report(new Error('boom'), 'test');
    assert.equal(p.boot.errors.length, 1);
    p.boot.onReload(function () { refreshed++; });
    assert.equal(p.boot.reload(), true);
    assert.equal(refreshed, 1, where + ': the extension re-read its data');
    assert.equal(p.win.location.reloads, 0, where + ': the frame was not reloaded');
    assert.equal(p.boot.errors.length, 0, where + ': the old errors are cleared');
  });
});

test('Reload before the handshake still reloads the frame in Server, and a failing refresh is reported', () => {
  const p = page('server');
  assert.equal(p.boot.reload(), true);
  assert.equal(p.win.location.reloads, 1);
  p.boot.onReload(function () { throw new Error('refresh failed'); });
  p.boot.reload();
  assert.equal(p.boot.errors.length, 1);
  assert.equal(p.win.location.reloads, 1);
});

test('every extension registers its data refresh for the ! panel\u2019s Reload', () => {
  const root = path.join(__dirname, '..');
  fs.readdirSync(root).filter(function (d) {
    return fs.statSync(path.join(root, d)).isDirectory() && fs.readdirSync(path.join(root, d)).some(function (f) { return f.endsWith('.trex'); });
  }).forEach(function (slug) {
    const file = ['chart.js', 'card.js'].map(function (f) { return path.join(root, slug, f); }).find(fs.existsSync);
    assert.match(fs.readFileSync(file, 'utf8'), /boot\.onReload\(/, slug + ': calls boot.onReload after the handshake');
  });
});

test('the error panel is opened and closed through style.display (inline display:flex beats the hidden attribute)', () => {
  assert.doesNotMatch(SRC, /panel\.hidden/, 'Close must not rely on panel.hidden');
  assert.match(SRC, /mk\('Close', function \(\) \{ setPanel\(false\); \}\)/);
});
