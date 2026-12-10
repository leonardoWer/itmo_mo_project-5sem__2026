const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../docs/prototype-v2/company.js');
const D = require('../docs/prototype-v2/model.js');

function plan(company, pin = null, hot = false) {
  const p = C.makeProblem(company, [], pin);
  const run = D.search(p, C.contractInfo(company).seed, D.STAFF[company.staff], hot);
  return { p, run, result: C.settlement(company, p, run.best) };
}

test('закреплённая бронь меняет реальный план и ускоряет накопление за первые две ночи', () => {
  const playTwo = pin => {
    let c = C.create();
    for (let night = 1; night <= 2; night++) {
      const current = plan(c, pin);
      if (pin) assert.ok(current.run.best.entries.some(e => e.bus === pin.bus && e.hour === pin.hour && e.post === pin.post));
      assert.ok(current.result.outcomes.every(bus => bus.ready));
      c = { ...C.finish(c, current.result), night: c.night + 1 };
    }
    return c.cash;
  };
  assert.equal(playTwo(null), 8);
  assert.equal(playTwo({ bus: 'A', hour: 1, post: 0 }), 14);
});

test('покупки списываются один раз, лицензия требует автобус, простой сохраняет содержание', () => {
  const start = { ...C.create(), night: 2, cash: 12 };
  assert.equal(C.buy(start, 'routeC'), null);
  const owned = C.buy(start, 'busC');
  assert.equal(owned.cash, 6);
  assert.equal(C.buy(owned, 'busC'), null);
  assert.equal(C.buy(owned, 'busD'), null);
  assert.equal(C.fleetSize(owned), 3);
  assert.equal(C.upkeep(owned), 3);
  const operating = C.buy(owned, 'routeC');
  assert.equal(C.makeProblem(operating).buses.length, 3);
  assert.equal(C.makeProblem(operating, [], null, ['C']).buses.length, 2);
  assert.equal(C.upkeep(operating), 3);
});

test('двум дополнительным рейсам нужны и два поста, и сеть 4 кВт', () => {
  const c = { ...C.create(), night: 4, cash: 20, assets: ['busC','routeC','busD','routeD'] };
  for (const hardware of [[], ['post'], ['grid']]) {
    const scenario = { ...c, assets: [...c.assets, ...hardware] };
    const {p, run, result} = plan(scenario, null, true);
    assert.ok(C.windowGap(p).gap > 0);
    assert.ok(run.best.deficit > 0);
    assert.ok(result.outcomes.some(bus => !bus.ready));
    assert.ok(result.penalty >= 5);
  }
  const upgraded = { ...c, assets: [...c.assets, 'post','grid'] };
  const {p, result} = plan(upgraded);
  assert.equal(C.windowGap(p), null);
  assert.ok(result.outcomes.every(bus => bus.ready));
  assert.equal(C.finish(upgraded, result).reached, true);
  assert.equal(C.finish(c, plan(c).result).reached, false);
});

test('разогрев оплачивается сразу и блокируется на две следующие ночи', () => {
  let c = C.heat({ ...C.create(), night: 2 });
  assert.equal(c.cash, 6);
  const hot = plan(c, null, true);
  assert.equal(hot.result.recovery, 0);
  c = { ...C.finish(c, hot.result), night: 3 };
  for (let n = 0; n < 2; n++) {
    assert.equal(C.heat(c), null);
    const rest = plan(c);
    assert.equal(rest.result.recovery, 1);
    c = { ...C.finish(c, rest.result), night: c.night + 1 };
  }
  assert.equal(c.fatigue, 0);
  assert.ok(C.heat(c));
});

test('кампания окупает разумное развитие, а дорогие срывы приводят к банкротству', () => {
  let c = C.create();
  const purchases = { 2: ['audit'], 3: ['busD', 'routeD'], 4: ['post'], 5: ['grid'], 6: ['busC', 'routeC'] };
  for (let night = 1; night <= 6; night++) {
    for (const asset of purchases[night] ?? []) {
      c = C.buy(c, asset);
      assert.ok(c);
    }
    const pin = night < 3 ? {bus: 'A', hour: 1, post: 0} : null;
    const {result} = plan(c, pin);
    assert.ok(result.outcomes.every(bus => bus.ready));
    c = { ...C.finish(c, result), night: night + 1 };
  }
  assert.equal(c.reached, true);
  assert.equal(c.cash, 7);
  const reckless = { ...C.create(), night: 4, cash: 1, assets: ['busC','routeC','busD','routeD','post'] };
  assert.ok(C.finish(reckless, plan(reckless).result).cash < 0);
});
