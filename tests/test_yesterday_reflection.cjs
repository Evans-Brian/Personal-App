const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const plans = require('../static/plans.js');

const source = fs.readFileSync('static/app.js', 'utf8');
const load = source.slice(source.indexOf('async function load()'), source.indexOf('function mayLeave()'));
const prompt = '### What would I do differently if I replayed today?';
const metadata = plans.serializeHabits({caffeine_last_intake: '16:00'}) + plans.serializeJO({jo: false});

async function morningReflection(evening) {
  const context = vm.createContext({
    JournalPlans: plans,
    period: 'morning',
    controls() {},
    el: id => id === 'date' ? {value: '2026-12-02'} : null,
    request: async url => {
      if (url.endsWith('2026-12-01')) return {sections: {evening}};
      return {date: '2026-12-02', sections: {morning: ''}};
    },
    render() {},
    status(message, error) { if (error) throw Error(message); },
    recoverDraft() {},
    loadOuraDay() {}
  });
  await vm.runInContext(load + '\nload();', context);
  return context.yesterdayReflection;
}

(async () => {
  const reflection = 'Take a short break.\n\n- Go for a walk.';
  const entry = prompt + '\n\n' + reflection + '\n' + metadata;
  assert.equal(await morningReflection(entry), reflection);
  assert.equal(await morningReflection(entry.replaceAll('\n', '\r\n')), reflection.replaceAll('\n', '\r\n'));
  assert.equal(await morningReflection(prompt + '\n' + metadata), '');
  assert.equal(await morningReflection(prompt + '\n\nTake a break.\n\n### An older prompt\n\nOther text.'), 'Take a break.');
  console.log('Morning reflection shows only the saved prior answer.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
