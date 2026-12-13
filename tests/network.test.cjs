const N = require('../docs/prototype-v2/network.js');
const D = require('../docs/prototype-v2/model.js');
const assert = require('node:assert/strict');
const test = require('node:test');

function start(s,now) {
  const r = N.solve(s);
  assert.ok(r.ok, JSON.stringify(s));
  assert.equal(N.commission(s,r.plan.entries.map(e=>e.power),now),'');
}
test('отжиг меняет реальные расходы, пустой пульт не запускает доход',()=>{
  const c=N.create(), s=c.sites[0];
  assert.equal(N.solve(s).plan.cost,7);
  s.temperature=8;
  assert.equal(N.solve(s).plan.cost,5);
  assert.ok(N.commission(s,[0,0],0));
  assert.equal(N.tick(c,100000).earned,0);
  start(s,0);
  assert.equal(N.tick(c,19999).earned,0);
  assert.equal(N.tick(c,20000).earned,5);
  assert.equal(N.tick(c,20000).earned,0);
});
test('сохранение ограничивает офлайн-доход первым инцидентом, остальные точки продолжают работу',()=>{
  let c=N.create();
  c.cash=35;
  assert.ok(N.buy(c,c.sites[1],'buy'));
  assert.ok(!N.buy(c,c.sites[1],'buy'));
  for(const s of c.sites.slice(0,2)) {s.temperature=8;start(s,s.id*20000);}
  c=JSON.parse(JSON.stringify(c));
  assert.deepEqual(N.tick(c,60000),{earned:29,changes:[0]});
  assert.equal(c.sites[0].count,3);
  assert.ok(c.sites[1].active);
  assert.deepEqual(N.tick(c,9000000),{earned:7,changes:[1]});
  assert.equal(N.tick(c,9900000).earned,0);
});
test('все районы можно восстановить с одним постом при обеих сетках тарифа',()=>{
  for (const site of N.create().sites) for (const reverse of [false,true]) {
    const s={...site,count:3,reverse,owned:true};
    assert.ok([-1,0,1,2].some(anchor=>N.solve({...s,anchor}).ok));
    assert.equal(N.quote(s,'bus'),null);
    assert.equal(N.quote({...s,posts:2},'bus'),null);
    assert.equal(N.quote({...s,posts:2,limit:4},'bus'),16);
  }
});
test('город проходит с начальной кассы, III уровень меняет брони без остановки',()=>{
  const c=N.create();
  let time=0;
  function wait(n) { time+=n*N.period; N.tick(c,time); }
  for(const s of c.sites) {
    if (s.id) assert.ok(N.buy(c,s,'buy'));
    s.temperature=8;
    if (s.id===2) s.anchor=1;
    start(s,time);
    wait(3);
    assert.ok(s.incident && !s.active);
    s.anchor=-1;
    s.temperature=.5;
    for(const k of ['post','grid']) assert.ok(N.buy(c,s,k));
    start(s,time);
    wait(2);
    assert.ok(s.incident && !s.active);
    assert.ok(N.buy(c,s,'bus'));
    start(s,time);
    wait(1);
    assert.ok(N.buy(c,s,'level'));
    start(s,time);
    wait(2);
    assert.ok(N.buy(c,s,'expert'));
    start(s,time);
    const before=s.entries;
    wait(2);
    assert.ok(s.active);
    assert.notDeepEqual(before,s.entries);
    const p=N.problem(s);
    D.executeHour(p,s);
    assert.ok(D.forecast(p,s).every(b=>b.ready));
    assert.equal(s.entries.reduce((a,e)=>a+e.power*p.tariffs[e.hour],0),N.solve(s).goal);
  }
  assert.ok(N.qualified(c));
  assert.equal(N.tick(c,time+N.period*100).earned,5900);
});
