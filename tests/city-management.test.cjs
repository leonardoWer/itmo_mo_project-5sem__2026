const N = require('../docs/prototype-v2/network.js');
const D = require('../docs/prototype-v2/model.js');
const test = require('node:test');
const assert = require('node:assert/strict');

function launch(s) {
  const plan=N.solve(s).plan;
  assert.equal(N.commission(s,plan.entries.map(e=>e.power),0),'');
}

test('дорогая очередь работает, потерянная прибыль учитывается отдельно',()=>{
  const city=N.create(), s=city.sites[0];
  launch(s);
  assert.equal(s.rate,3);
  N.tick(city,60000);
  assert.equal(city.cash,21);
  assert.equal(s.lost,6);
  assert.equal(s.income,9);
});
test('на одних бронях можно потратить больше, перегрузка запрещена',()=>{
  const city=N.create(),s=city.sites[0];
  Object.assign(s,{posts:2,count:3,limit:4});
  const r=N.solve(s);
  assert.ok(N.commission(s,r.plan.entries.map(()=>3),0));
  const other=r.plan.trace.find(x=>x.phase===2 && x.before>r.plan.cost);
  assert.ok(other);
  assert.equal(N.commission(s,other.beforeValues,0),'');
  assert.equal(s.rate,r.pay-r.upkeep-other.before);
});
test('авария в порту списывает залог один раз даже после загрузки',()=>{
  let c=N.create(),s=c.sites[2];
  Object.assign(s,{owned:true,posts:2,count:4,limit:4});
  launch(s);
  const o=N.preview(s);
  assert.equal(o.bad,-12);
  assert.equal(o.plan.deficit,1);
  assert.equal(N.accept(c,s,()=>0),true);
  assert.equal(c.cash,0);
  assert.equal(N.accept(c,s),false);
  c=JSON.parse(JSON.stringify(c));
  N.tick(c,N.period);
  assert.equal(c.cash,25);
  assert.equal(c.sites[2].income,13);
  assert.equal(N.tick(c,N.period).earned,0);
  assert.equal(c.sites[2].contracts,0);
});
test('ускорение сохраняет долю смены, резерв возвращается при успехе',()=>{
  const c=N.create(),s=c.sites[2];
  Object.assign(s,{owned:true,posts:2,count:4,limit:4});
  launch(s);
  N.accept(c,s,()=>.9);
  N.speed(c,5,10000);
  assert.equal(s.next,12000);
  assert.equal(N.tick(c,11999).earned,0);
  N.tick(c,12000);
  assert.equal(c.cash,12+25+15);
  assert.equal(s.contracts,1);
});
test('обе стратегии дают победу, для заявок достаточно первой команды',()=>{
  const c=N.create();
  for(const s of c.sites){
    Object.assign(s,{owned:true,posts:2,count:4,limit:4});
    launch(s);
  }
  for(let i=1;i<=2;i++){
    assert.ok(!N.qualified(c));
    for(const s of c.sites) assert.ok(N.accept(c,s,()=>.99));
    N.tick(c,N.period*i);
  }
  assert.ok(N.qualified(c));
});
test('пакетный расчёт совпадает с отдельными сменами при разных тарифных доходах',()=>{
  const c=N.create(),s=c.sites[0];
  Object.assign(s,{posts:2,count:4,limit:4,level:3,ticks:3});
  launch(s);
  s.rate-=2;s.missed=2;
  const copy=JSON.parse(JSON.stringify(c));
  N.tick(c,127*N.period);
  for(let i=1;i<=127;i++) N.tick(copy,i*N.period);
  assert.deepEqual(c,copy);
});
test('нагрев при одинаковом лимите попыток даёт противоположные результаты',()=>{
  const c=N.create();
  for(const [s,expected] of [[{...c.sites[0],posts:2,count:3},[9,13]],[c.sites[1],[13,8]]]){
    assert.deepEqual([.5,8].map(temperature=>N.solve({...s,temperature,cooling:.95}).plan.cost),expected);
  }
});
test('штатный план доступен без денег при каждом этапе развития',()=>{
  for(const s of N.create().sites) for(const reverse of [false,true])
    for(const [posts,limit,count] of [[1,3,2],[1,3,3],[2,3,3],[2,4,3],[2,4,4]]) {
      const site={...s,posts,limit,count,reverse,owned:true};
      launch(site);
      D.executeHour(N.problem(site),site);
      assert.ok(site.rate>0);
    }
});


test('резерв в порту сохраняет контракт и уменьшает премию на цену аренды',()=>{
  for(const draw of [0,.9]){
    const c=N.create(),s=c.sites[2];
    Object.assign(s,{owned:true,posts:2,count:4,limit:4});
    launch(s);
    assert.equal(N.preview(s,true).plan.deficit,0);
    assert.ok(N.accept(c,s,()=>draw,true));
    N.tick(c,N.period);
    assert.equal(s.contracts,1);
    assert.equal(c.cash,12+25+7);
  }
});
