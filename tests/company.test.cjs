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
  assert.equal(playTwo(null), 7);
  assert.equal(playTwo({ bus: 'A', hour: 1, post: 0 }), 14);
});

test('выбор брони в первой ночи дает два выполнимых плана за 7 и 5 кредитов', () => {
  const c = C.create();
  for (const [hour, bill, cash] of [[0, 7, 9], [1, 5, 11]]) {
    const { run, result } = plan(c, { bus: 'A', hour, post: 0 });
    assert.ok(result.outcomes.every(bus => bus.ready));
    assert.ok(run.best.entries.some(e => e.bus === 'A' && e.hour === hour && e.power === 2));
    assert.equal(result.energy, bill);
    assert.equal(result.closing, cash);
  }
});

test('во вторую ночь горячий поиск окупается до смены приоритета, после нее выгоднее сберечь кассу', () => {
  const company = { ...C.create(), night: 2, cash: 11 };
  const cold = plan(company);
  const hot = plan(company, null, true);
  assert.deepEqual(cold.run.initial, hot.run.initial);
  assert.deepEqual(cold.run.history[0].move, hot.run.history[0].move);
  assert.equal(cold.run.history[0].accepted, false);
  assert.equal(hot.run.history[0].accepted, true);
  const price = C.HOT_PRICE + C.HOT_RECOVERY;
  assert.equal(hot.result.closing - cold.result.closing - price, 1);
  const pin = { bus: 'A', hour: 1, post: 0 };
  const pinned = plan(company, pin);
  assert.equal(pinned.result.energy, hot.result.energy);
  assert.ok(plan(company, pin, true).result.closing - pinned.result.closing - price < 0);
});

test('в четвертую ночь симплекс переносит 1 кВт A в дешевый час на тех же бронях', () => {
  const company = { ...C.create(), night: 4, cash: 11, assets: ['post'] };
  const { p, run } = plan(company);
  const bookings = [...run.best.entries].sort((a, b) => a.hour - b.hour || a.bus.localeCompare(b.bus));
  const upgraded = { ...p, limit: 4 };
  const improved = D.evaluate(upgraded, bookings);
  assert.equal(run.best.cost, 9);
  assert.equal(improved.cost, 7);
  assert.deepEqual(bookings.map(entry => entry.power), [2, 1, 2]);
  assert.deepEqual(improved.entries.map(entry => entry.power), [1, 2, 2]);
  assert.ok(improved.trace.some(pivot => pivot.phase === 2 && pivot.before === 9 && pivot.after === 7));
  assert.equal(D.executeHour(upgraded, improved)[0].power, 1);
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
  assert.equal(C.finish(upgraded, result).reached, false);
  const city = { ...upgraded, night: 7 };
  assert.equal(C.finish(city, plan(city).result).reached, true);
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
  assert.equal(c.reached, false);
  assert.equal(C.finish(c, plan(c).result).reached, true);
  assert.equal(c.cash, 7);
  const reckless = { ...C.create(), night: 4, cash: 1, assets: ['busC','routeC','busD','routeD','post'] };
  assert.ok(C.finish(reckless, plan(reckless).result).cash < 0);
});

const Dispatch = require('../docs/prototype-v2/dispatch.js');

test('настройка отжига меняет траекторию и сохраняет лучший план', () => {
  const c = { ...C.create(), night: 2 };
  const p = C.makeProblem(c);
  const seed = C.contractInfo(c).seed;
  const cold = Dispatch.tune(p, seed, 8, .6);
  const warm = Dispatch.tune(p, seed, 8, .8);
  assert.equal(cold.passed, false);
  assert.equal(warm.passed, true);
  assert.equal(warm.run.history[4].current.cost, 19);
  assert.equal(warm.run.history[4].best.cost, 13);
  assert.equal(warm.run.best.cost, 8);
});

test('пульт отклоняет перегрузку и лишние расходы на одних бронях', () => {
  const c = {...C.create(),night:4,assets:['post']};
  const {p,run} = plan(c);
  const entries = [{bus:'A',hour:0,post:0,power:2},{bus:'A',hour:1,post:0,power:1},
    {bus:'B',hour:1,post:1,power:2}];
  assert.ok(Dispatch.check(p,entries,run.best).plan);
  const grid = {...p,limit:4};
  assert.match(Dispatch.check(grid,entries,run.best).message,/симплекс/);
  entries[0].power--;
  entries[1].power++;
  assert.match(Dispatch.check(p,entries,run.best).message,/подстанции/);
  assert.equal(Dispatch.check(grid,entries,run.best).plan.cost,7);
});

test('финал после задержки сохраняет заряд и отсекает случайные комбинации', () => {
  const c = {...C.create(),night:7,assets:['post','grid','busC','routeC','busD','routeD']};
  const p = C.makeProblem(c,[[{bus:'A',hour:0,post:0,power:2}]],null,[],'delay');
  assert.equal(p.buses.find(b=>b.id==='B').need,2);
  const best = D.search(p,C.contractInfo(c).seed).best;
  let passed=0, total=0;
  function enumerate(i,entries) {
    if (i===4) {
      total++;
      const checked=Dispatch.check(p,entries,best);
      if (checked.plan) {
        passed++;
        assert.ok(D.forecast(p,checked.plan).every(b=>b.ready));
      }
      return;
    }
    const hour=1+Math.floor(i/2),post=i%2;
    enumerate(i+1,entries);
    for(const b of p.buses.filter(b=>b.arrival<=hour && hour<b.departure))
      for(const power of [0,1,2]) enumerate(i+1,[...entries,{bus:b.id,hour,post,power}]);
  }
  enumerate(0,[]);
  assert.equal(total,1600);
  assert.equal(passed,4);
});
