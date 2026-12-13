const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../docs/prototype-v2/trials.js');
const N=require('../docs/prototype-v2/network.js');
const D=require('../docs/prototype-v2/model.js');

test('шаги симплекса допустимы и снижают фактический счёт',()=>{
  const {p,entries,steps}=T.simplex();
  assert.deepEqual(steps.map(x=>[x.before,x.after]),[[13,11],[11,9]]);
  for(const step of steps) for(const key of ['before','after']) {
    const plan={entries:entries.map((e,i)=>({...e,power:step[key+'Values'][i]}))};
    D.executeHour(p,plan);
    assert.ok(D.forecast(p,plan).every(b=>b.ready));
    assert.equal(plan.entries.reduce((v,e)=>v+e.power*p.tariffs[e.hour],0),step[key]);
  }
});
test('на Вокзале первый ход и бросок совпадают, решения разные',()=>{
  const [a,b]=[.5,8].map(t=>T.station(t).history[0]);
  assert.equal(a.random,b.random);
  assert.equal(a.delta,b.delta);
  assert.equal(a.accepted,false);
  assert.equal(b.accepted,true);
});
test('из восьми вариантов финала только один выполняет договор',()=>{
  for(const t of [.5,8]) for(const reserve of [false,true]) for(const first of [1,2]){
    const result=T.check(t,reserve,first);
    assert.equal(!result.error,t===.5 && reserve && first===2);
    if(!result.error) {
      assert.equal(result.cost,20);
      assert.equal(result.income,7);
      assert.equal(result.cost,result.benchmark);
    }
  }
});
test('покупки не дают победу, повторный расчёт не дублирует выплату',()=>{
  const city=N.create(),r=T.check(.5,true,2);
  for(const s of city.sites) Object.assign(s,{owned:true,active:true,count:4,contracts:2});
  assert.ok(N.qualified(city));
  assert.ok(!N.won(city));
  assert.ok(!N.finish(city,r));
  city.gridPassed=city.heatPassed=true;
  assert.ok(!N.finish(city,T.check(8,true,2)));
  assert.ok(N.finish(city,r));
  assert.ok(N.won(city));
  assert.ok(!N.finish(city,r));
  assert.equal(city.cash,19);
});
