const test = require('node:test');
const assert = require('node:assert/strict');
const Network = require('../docs/prototype-v2/network.js');

test('FR-01: обе очереди допустимы, дешёвый час для A даёт ещё 2 за выпуск', () => {
  for (const [anchor, cost, rate] of [[0, 7, 3], [1, 5, 5]]) {
    const site = {...Network.create().sites[0], anchor};
    const {plan} = Network.solve(site);
    assert.equal(plan.cost, cost);
    assert.equal(plan.deficit, 0);
    assert.equal(Network.commission(site, plan.entries.map(e => e.power), 0), '');
    assert.equal(site.rate, rate);
  }
});

test('NFR-02: повторный поиск в трёх районах сохраняет seed, историю и план', () => {
  for (const site of Network.create().sites) {
    const first = Network.solve({...site}).run;
    assert.equal(first.seed, Network.districts[site.id].seed);
    assert.ok(first.history.length > 0);
    assert.deepEqual(Network.solve({...site}).run, first);
  }
});

test('FR-02: при нулевом доходе район остаётся в режиме планирования', t => {
  const city = Network.create();
  const site = city.sites[0];
  const {plan, upkeep} = Network.solve(site);
  // Граничная оплата ровно покрывает затраты на выпуск.
  const district = Network.districts[0];
  const original = district.pay;
  t.after(() => { district.pay = original; });
  district.pay = plan.cost + upkeep;
  assert.match(Network.commission(site, plan.entries.map(e => e.power), 0), /положительный доход/);
  assert.equal(site.active, false);
  assert.equal(city.cash, 12);
});
