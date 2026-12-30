'use strict';
// Repo-wide rules from AGENTS.md that are easy to forget: file set, manifests, versions,
// cache-busting, changelogs, no localhost manifests, no browser cache of chart data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('./helpers.js');

const TOP = path.resolve(h.ROOT, '..'); // tableau-extensions/ on Forum's Mac (absent in CI)

h.extensions().forEach(function (slug) {
  const t = h.trex(slug);

  test(slug + ': has the standard files', function () {
    ['extension.json', 'index.html', 'configure.html', 'configure.js', 'configure.css', 'config.js', 'README.md', 'CHANGELOG.md', 'dev/preview.html', 'dev/mock.js'].forEach(function (f) {
      assert.ok(h.exists(slug + '/' + f), 'missing ' + slug + '/' + f);
    });
  });

  test(slug + ': manifest id, hosted URL, Format menu item', function () {
    assert.equal(t.id, 'com.ilyascoban.vizext.' + slug.replace(/-/g, ''));
    assert.match(t.text, new RegExp('<url>https://cobani\\.github\\.io/tableau_extensions/' + slug + '/</url>'));
    assert.match(t.text, /<configure-context-menu-item\s*\/>/);
    assert.doesNotMatch(t.text, /localhost|127\.0\.0\.1/);
    assert.match(t.version, /^\d+\.\d+\.\d+$/);
  });

  test(slug + ': right-click shows only "Format Extension…" (ExtCore.formatMenu, no menu of its own)', function () {
    const js = fs.readdirSync(path.join(h.ROOT, slug)).filter(function (f) { return f.endsWith('.js') && f !== 'icons.js'; })
      .map(function (f) { return h.read(slug + '/' + f); }).join('\n');
    assert.match(js, /ExtCore\.formatMenu\(\{/, 'call ExtCore.formatMenu at start-up');
    assert.doesNotMatch(js, /addEventListener\(\s*'contextmenu'/, 'no own right-click menu: use ExtCore.formatMenu');
    assert.doesNotMatch(js, /function onContextMenu\b/);
  });

  test(slug + ': extension.json names this .trex, id and version (tools/manifest.py writes the .trex from it)', function () {
    const m = JSON.parse(h.read(slug + '/extension.json'));
    assert.equal(m.file, t.file);
    assert.equal(m.id, t.id);
    assert.equal(m.version, t.version, 'edit extension.json, then run python3 release.py');
  });

  // bullet-gauge and cohort-grid: known, see KNOWN in tools/manifest.py.
  test(slug + ': at most four tiles, no icon on two of them (Tableau rejects the .trex otherwise)', { todo: ['bullet-gauge', 'cohort-grid'].indexOf(slug) >= 0 }, function () {
    const tiles = (t.text.match(/<encoding id=/g) || []).length;
    const icons = t.text.match(/<encoding-icon token="[^"]+"/g) || [];
    assert.ok(tiles <= 4, tiles + ' tiles');
    assert.equal(new Set(icons).size, icons.length, icons.join(', '));
  });

  test(slug + ': CHANGELOG.md starts with the .trex version', function () {
    const first = /^## (\d+\.\d+\.\d+)/m.exec(h.read(slug + '/CHANGELOG.md'));
    assert.ok(first, 'no "## x.y.z" heading');
    assert.equal(first[1], t.version, 'add a "## ' + t.version + '" entry to ' + slug + '/CHANGELOG.md');
  });

  ['index.html', 'configure.html'].forEach(function (page) {
    test(slug + '/' + page + ': shared scripts first, every local file exists and is stamped', function () {
      const html = h.read(slug + '/' + page);
      const boot = html.indexOf('../shared/boot.js');
      const core = html.indexOf('../shared/core.js');
      const cfg = html.indexOf('./config.js');
      assert.ok(boot >= 0 && core > boot && cfg > core, 'order must be boot.js, core.js, config.js');
      assert.match(html, new RegExp('data-ext-version="' + t.version.replace(/\./g, '\\.') + '"'), 'run python3 stamp-versions.py');
      assert.doesNotMatch(html, /document\.write/);
      assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, 'no outside hosts (CDNs are blocked by the bank proxy)');
      const re = /(?:src|href|data-lib|data-mock)="(\.{1,2}\/[^"?#]+\.(?:js|css))(\?v=([0-9a-f]+))?"/g;
      let m;
      let n = 0;
      while ((m = re.exec(html))) {
        n++;
        assert.ok(h.exists(path.join(slug, m[1])), page + ' → ' + m[1] + ' does not exist');
        assert.ok(m[3], m[1] + ' has no ?v= stamp: run python3 stamp-versions.py');
      }
      assert.ok(n >= 4);
    });
  });

  test(slug + ': chart data is never kept in the browser', function () {
    ['chart.js', 'card.js'].filter(function (f) { return h.exists(slug + '/' + f); }).forEach(function (f) {
      assert.doesNotMatch(h.read(slug + '/' + f), /lastRender|writeCache|readCacheEntry/, 'the last-render cache was removed on purpose (AGENTS.md)');
    });
  });

  test(slug + ': Format dialog opens on top of Tableau (Modal)', function () {
    const f = ['chart.js', 'card.js'].find(function (x) { return h.exists(slug + '/' + x); });
    assert.match(h.read(slug + '/' + f), /DialogStyle\.Modal|DS\.Modal/);
  });

  test(slug + ': top-level .trex copy is in sync', { skip: !fs.existsSync(path.join(TOP, 'AGENTS.md')) && !fs.existsSync(path.join(TOP, 'CLAUDE.md')) }, function () {
    const copy = path.join(TOP, t.file);
    assert.ok(fs.existsSync(copy), 'copy ' + slug + '/' + t.file + ' to the top-level folder (python3 release.py does it)');
    assert.equal(fs.readFileSync(copy, 'utf8'), t.text, t.file + ' differs from the top-level copy: run python3 release.py');
  });
});

test('own tooltips are sized by ExtCore.fitTooltip, so they stay inside the zone', function () {
  h.extensions().forEach(function (slug) {
    fs.readdirSync(path.join(h.ROOT, slug)).filter(function (f) { return f.endsWith('.js'); }).forEach(function (f) {
      assert.doesNotMatch(h.read(slug + '/' + f), /\btt\.offset(Width|Height)/, slug + '/' + f + ': use the size ExtCore.fitTooltip returns');
    });
  });
});

test('no .trex anywhere points at localhost', function () {
  const walk = function (dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
      if (e.name === 'node_modules' || e.name === '.git') return;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.trex')) {
        assert.doesNotMatch(fs.readFileSync(p, 'utf8'), /localhost|127\.0\.0\.1/, p);
        assert.doesNotMatch(e.name, /localhost/i, p);
      }
    });
  };
  walk(h.ROOT);
});

test('the landing page lists every extension', function () {
  const html = h.read('index.html');
  h.extensions().forEach(function (slug) { assert.ok(html.indexOf('./' + slug + '/') >= 0, slug + ' missing from index.html'); });
});
