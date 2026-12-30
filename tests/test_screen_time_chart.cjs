const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/metrics.js', 'utf8');
const activitySeries = vm.runInNewContext([
  source.match(/^  const mean = .*$/m)[0],
  source.slice(source.indexOf('  function weekThrough('), source.indexOf('  function weightSeries(')),
  source.slice(source.indexOf('  function activitySeries('), source.indexOf('  function categoryTotals(')),
  'activitySeries'
].join('\n'));

function record(day, social, other) {
  return {day, seconds: social + other, apps: [
    {category: 'Social media', seconds: social},
    {category: 'Education', seconds: other}
  ]};
}

// The first visible date includes earlier exports from the same week, even across a year boundary.
const history = [
  record('2024-12-26', 3600, 0),
  record('2024-12-27', 600, 600),
  record('2024-12-29', 1200, 600),
  record('2025-01-01', 1800, 1200),
  record('2025-01-02', 0, 1200),
  record('2025-01-09', 300, 900)
];
const [first, later] = activitySeries(history, 'Social media').filter(row => row.day >= '2025-01-02');
assert.equal(first.filtered, 0);
assert.equal(first.remaining, 1200);
assert.equal(first.averageCount, 4);
assert.equal(first.totalAverage, 1800);
assert.equal(first.filteredAverage, 900);
assert.equal(first.remainingAverage, 900);
assert.equal(later.averageCount, 1);
assert.equal(later.filteredAverage, 300);
assert.equal(later.remainingAverage, 900);
