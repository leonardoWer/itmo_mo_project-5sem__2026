const assert = require('node:assert/strict');
const test = require('node:test');
const D = require('../docs/prototype-v2/model.js');
const minimize = require('../docs/prototype-v2/simplex.js');

const booking = (bus, hour, post = 0) => ({ bus, hour, post });

test('браузерный симплекс решает контрольную задачу из МетОпт', () => {
  const constraints = [
    { name: 'общая мощность', bound: 25, coefficients: [1, 1] },
    { name: 'минимум A', bound: -20, coefficients: [-1, 0] },
    { name: 'минимум B', bound: -5, coefficients: [0, -1] }
  ];
  const result = minimize([2, 4], constraints, ['A', 'B']);
  assert.deepEqual(result.values, [20, 5]);
  assert.equal(result.cost, 60);
  assert.ok(result.pivots.some(pivot => pivot.phase === 1 && pivot.before !== pivot.after));
});

test('отжиг получает оценки из симплекса и принимает ход по температуре', () => {
  const p = D.makeProblem(1, 1, false);
  const variants = [[0, 1], [0, 2], [1, 2], [1, 0]];
  assert.deepEqual(variants.map(([a, b]) => D.evaluate(p, [booking('A', a), booking('B', b)]).cost), [7, 11, 7, 5]);
  assert.equal(D.acceptance(4, .5, .3).accepted, false);
  assert.equal(D.acceptance(4, 8, .3).accepted, true);

  const cold = D.search(p, 252);
  const hot = D.search(p, 252, D.STAFF.regular, true);
  assert.equal(cold.history.length, 24);
  assert.equal(hot.history.length, 24);
  assert.equal(cold.best.cost, 7);
  assert.equal(hot.best.cost, 5);
  assert.equal(cold.history[0].random, hot.history[0].random);
  assert.equal(cold.history[0].accepted, false);
  assert.equal(hot.history[0].accepted, true);
  assert.deepEqual(hot, D.search(p, 252, D.STAFF.regular, true));
});

function exhaustiveCost(p) {
  // Независимый перебор занятости постов и целых мощностей 0, 1, 2.
  // В контрольных примерах сетевая модель даёт целочисленный оптимум.
  const offered = p.buses.map(bus => ({ ...bus, remaining: bus.need - p.charge[bus.id] }));
  let best = Infinity;
  function enumerate(hour, consumed, cost) {
    if (cost >= best) return;
    if (hour === p.tariffs.length) {
      if (offered.every((bus, i) => consumed[i] >= bus.remaining)) best = cost;
      return;
    }
    const available = offered.map(bus => hour >= bus.arrival && hour < bus.departure ? [0, 1, 2] : [0]);
    function choose(i, powers, load, posts) {
      if (i === offered.length) {
        enumerate(hour + 1, consumed.map((amount, j) => amount + powers[j]), cost + load * p.tariffs[hour]);
        return;
      }
      for (const power of available[i]) {
        if (load + power > p.limit || posts + Number(power > 0) > p.availability[hour]) continue;
        if (consumed[i] + power > offered[i].remaining) continue;
        choose(i + 1, [...powers, power], load + power, posts + Number(power > 0));
      }
    }
    choose(0, [], 0, 0);
  }
  enumerate(p.start, offered.map(() => 0), 0);
  return best;
}

test('четыре решения второй смены и их касса совпадают с независимым перебором', () => {
  for (const [posts, urgent, cost, increase] of [[1, false, 5, 3], [1, true, 13, 4], [2, true, 9, 3], [2, false, 3, 0]]) {
    const p = D.makeProblem(2, posts, urgent);
    const plan = D.search(p, 42).best;
    assert.equal(exhaustiveCost(p), cost);
    assert.equal(plan.cost, cost);
    assert.equal(D.settle(p, plan, 10 - (posts === 2 ? 5 : 0), 0, D.STAFF.regular, false).closing, 10 + increase);
  }
});

test('те же брони в городском контракте дают 9 и 7 кр. при разных лимитах', () => {
  const p = D.makeProblem(3, 2, false);
  const base = D.search(p, 42).best;
  assert.equal(exhaustiveCost(D.makeProblem(3, 1, false)), Infinity);
  assert.equal(base.cost, exhaustiveCost(p));
  assert.equal(base.cost, 9);
  const reinforced = { ...p, limit: 4 };
  const alternative = D.evaluate(reinforced, base.entries);
  assert.equal(alternative.cost, exhaustiveCost(reinforced));
  assert.equal(alternative.cost, 7);
  assert.notDeepEqual(base.entries.map(entry => entry.power), alternative.entries.map(entry => entry.power));
});

test('при поломке выполненные интервалы и их стоимость фиксируются', () => {
  const p = D.makeProblem(2, 2, true);
  const base = D.search(p, 42).best;
  const first = D.executeHour(p, base);
  assert.deepEqual(first, [{ ...booking('A', 0), power: 2 }]);
  const after = D.makeProblem(2, 2, true, [first], 'break');
  const newPlan = D.search(after, 42).best;
  assert.equal(newPlan.cost, exhaustiveCost(after));
  assert.equal(newPlan.cost, 7);
  assert.equal(D.settle(after, newPlan, 5, 6, D.STAFF.regular, false).closing, 9);
  assert.throws(() => D.executeHour(after, base), /Брони/);
  const bad = { entries: [{ ...booking('A', 0), power: 2 }, { ...booking('B', 0, 1), power: 2 }] };
  assert.throws(() => D.executeHour(p, bad), /лимит подстанции/);
});

test('частичный план соблюдает ограничения, а срыв влияет на выручку, штраф и банкротство', () => {
  const first = [{ ...booking('A', 0, 1), power: 2 }];
  const p = D.makeProblem(3, 2, false, [first], 'delay');
  const plan = D.search(p, 42).best;
  assert.equal(plan.deficit, 2);
  assert.equal(plan.cost, 1);
  assert.ok(plan.score > 3 * (3 + 1));
  assert.equal(D.executeHour(p, plan).length, 1);
  const result = D.settle(p, plan, 0, 6, D.STAFF.regular, false);
  assert.equal(result.revenue, 7);
  assert.equal(result.penalty, 2);
  assert.equal(result.closing, -4);
});

test('сравнение найма даёт разные решения при обычном и дорогом тарифе', () => {
  const regular = D.makeProblem(1, 1, false);
  const expensive = { ...regular, tariffs: [5, 1, 7] };
  function closing(p, seed, staff) {
    return D.settle(p, D.search(p, seed, staff).best, 8 - staff.hire, 0, staff, false).closing;
  }
  assert.ok(closing(regular, 252, D.STAFF.regular) > closing(regular, 252, D.STAFF.explorer));
  assert.ok(closing(expensive, 4020695695, D.STAFF.regular) < closing(expensive, 4020695695, D.STAFF.explorer));
});
