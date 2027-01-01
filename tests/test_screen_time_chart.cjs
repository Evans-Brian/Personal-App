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

const html = fs.readFileSync('static/index.html','utf8');
assert.ok(html.indexOf('id="screen-time-setup"') > html.indexOf('id="screen-time-apps"'));
function rangeFor(page) {
  const field = () => ({addEventListener(){}});
  const fields = {start:field(),end:field(),range:{...field(),add(option){this.extra=option;}}};
  const form = {...field(),elements:fields};
  const $ = id => id==='metrics-range' ? {content:{firstElementChild:{cloneNode:()=>form}}} : {append(){}};
  class Clock extends Date {constructor(...args){super(...(args.length?args:[2027,0,4,8]));}}
  const rangeForm = vm.runInNewContext([
    source.slice(source.indexOf('  const dayKey ='), source.indexOf('  const dayLabel =')),
    source.slice(source.indexOf('  function rangeForm('),source.indexOf('  let unit =')), 'rangeForm'
  ].join('\n'),{$,Date:Clock,Option:class {constructor(name,value){this.value=value;}}});
  const preset = source.match(new RegExp("rangeForm\\('"+page+"','(\\d+)'"))[1];
  return rangeForm(page,preset,()=>{});
}
const screen = rangeFor('screen-time'), weight = rangeFor('weight');
assert.equal(screen.range.extra.value,'7');
assert.equal(screen.range.value,'7');
assert.equal(screen.start.value,'2026-12-28');
assert.equal(screen.end.value,'2027-01-03');
assert.equal(weight.range.value,'90');
assert.equal(weight.end.value,'2027-01-04');
