'use strict';
// shared/formula.js: the calculated-KPI formula engine of kpi-card and kpi-card-multi.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../shared/formula.js');

function run (text, vals, ctx) {
  const f = F.compile(text);
  assert.equal(f.error, '', text);
  return f.run(function (n) { return vals[F.norm(n)]; }, ctx);
}

test('arithmetic follows the usual order', function () {
  assert.equal(run('1 + 2 * 3', {}), 7);
  assert.equal(run('(1 + 2) * 3', {}), 9);
  assert.equal(run('-2 * -3', {}), 6);
  assert.equal(run('10 / 4 - 0.5', {}), 2);
  assert.equal(run('.5 + 1e2', {}), 100.5);
});

test('fields are matched by name without aggregation, any capitals', function () {
  const v = { 'loan amount': 1000, loans: 4 };
  assert.equal(run('[Loan Amount] / [Loans]', v), 250);
  assert.equal(run('[SUM(Loan Amount)] / [loans]', v), 250);
  assert.equal(run('SUM([Loan Amount]) / SUM([Loans])', v), 250);
  assert.deepEqual(F.compile('[A] + [b] * [A]').refs, ['A', 'b']);
  assert.equal(F.norm('  AVG(Balance) '), 'balance');
});

test('nulls and division by zero give null, ZN and IFNULL rescue them', function () {
  assert.equal(run('[A] / [B]', { a: 1, b: 0 }), null);
  assert.equal(run('[A] + [B]', { a: 1 }), null);
  assert.equal(run('[A] + ZN([B])', { a: 1 }), 1);
  assert.equal(run('IFNULL([B], 7)', {}), 7);
  assert.equal(run('ABS([B])', {}), null);
});

test('functions', function () {
  assert.equal(run('ROUND(2.345, 2)', {}), 2.35);
  assert.equal(run('ROUND(2.5)', {}), 3);
  assert.equal(run('MIN(3, 1, 2) + MAX(4, 9)', {}), 10);
  assert.equal(run('ABS(-4)', {}), 4);
  assert.equal(run('[A] / DAYS()', { a: 90 }, { days: 9 }), 10);
  assert.equal(run('DAYS()', {}, {}), null);
});

test('mistakes give a plain message and never throw', function () {
  [
    ['[A', /closing \]/],
    ['([A] + 1', /closing \)/],
    ['FOO([A])', /Unknown function FOO/],
    ['Loan Amount / 2', /Unknown function LOAN/],
    ['[A] +', /ends too early/],
    ['[A] [B]', /Unexpected/],
    ['ROUND()', /ROUND takes 1 to 2 values/],
    ['IFNULL([A])', /IFNULL takes 2 values/],
    ['1 % 2', /Unexpected "%"/],
    ['[]', /Empty field/]
  ].forEach(function (c) {
    const f = F.compile(c[0]);
    assert.match(f.error, c[1], c[0]);
    assert.equal(f.run(function () { return 1; }), null);
  });
  const blank = F.compile('  ');
  assert.equal(blank.error, '');
  assert.ok(blank.empty);
});

test('missing names the field and lists the ones you can use', function () {
  const f = F.compile('[Loan Amount] / [Loans]');
  assert.equal(F.missing(f, ['Loan Amount', 'Loans']), '');
  assert.equal(F.missing(f, ['loan amount', 'SUM(Loans)']), '');
  assert.match(F.missing(f, ['Loan Amount']), /^\[Loans\] isn’t on the worksheet\. Fields you can use: \[Loan Amount\]$/);
});

test('rollup adds each field up over the period first, then applies the formula', function () {
  const f = F.compile('[Amount] / [Loans]');
  const days = [
    { parts: { amount: 100, loans: 1 } }, // 100 per loan
    { parts: { amount: 900, loans: 9 } } // 100 per loan
  ];
  assert.equal(F.rollup(f, days, 'sum', { days: 2 }), 100); // average of daily ratios would also be 100
  const uneven = [
    { parts: { amount: 300, loans: 1 } }, // 300
    { parts: { amount: 900, loans: 9 } } // 100
  ];
  assert.equal(F.rollup(f, uneven, 'sum'), 120); // 1200 / 10, not (300 + 100) / 2 = 200
  assert.equal(F.rollup(f, uneven, 'avg'), 120); // same days for both fields: same ratio
  assert.equal(F.rollup(F.compile('[Amount] / DAYS()'), uneven, 'sum', { days: 2 }), 600);
  // A field missing on one day is added up over the other days; missing everywhere → null.
  assert.equal(F.rollup(f, [{ parts: { amount: 50 } }, { parts: { amount: 50, loans: 2 } }], 'sum'), 50);
  assert.equal(F.rollup(f, [{ parts: { amount: 50 } }], 'sum'), null);
});
