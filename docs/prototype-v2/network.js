'use strict';

const Network = (() => {
  const D = typeof module === 'undefined' ? Depot : require('./model.js');
  const C = typeof module === 'undefined' ? Company : require('./company.js');
  const period = 20000;
  const districts = [
    { name:'Литейное депо', price:0, rates:[3,1,5], peak:1, seed:4055616904, pay:10, note:'Перенеси длинную зарядку в дешёвый час.' },
    { name:'Вокзал', price:35, rates:[6,1,7], peak:1, seed:4055616904, pay:15, note:'Утренний экспресс занимает дешёвый час. Распредели остальные рейсы заранее.' },
    { name:'Морской порт', price:68, rates:[2,6,1], peak:2, seed:42, pay:13, note:'Паром приходит к двум. Пик нагрузки приходится на последний час.' }
  ];
  const prices = { post:9, grid:11, bus:16, level:12, expert:22 };
  function create() {
    return { cash:12, sites:districts.map((_,id)=>({
      id, owned:id===0, count:2, posts:1, limit:3, level:1, temperature:.5, cooling:.8,
      anchor:-1, active:false, incident:'', ticks:0, next:0, rate:0, reverse:false
    })) };
  }
  function problem(s) {
    const d = districts[s.id];
    const tariffs = [...d.rates];
    const other = [0,1,2].filter(h=>h!==d.peak);
    if (s.reverse) [tariffs[other[0]],tariffs[other[1]]] = [tariffs[other[1]],tariffs[other[0]]];
    const p = D.makeProblem(1,s.posts,false);
    for (const id of ['C','D'].slice(0,s.count-2)) {
      p.buses.push({id,arrival:d.peak,departure:d.peak+1,need:2,capacity:3});
      p.charge[id]=0;
    }
    const pin = s.anchor<0 ? null : {bus:'A',hour:s.anchor,post:0};
    return {...p,tariffs,limit:s.limit,pin};
  }

  // Контрольный счёт для заданных окон. C и D занимают час прихода,
  // A и B получают самые дешёвые оставшиеся места с учётом лимита сети.
  function target(p) {
    const free=p.tariffs.map(()=>p.limit);
    const slots=p.tariffs.map(()=>p.posts);
    let cost=0;
    for (const b of [...p.buses.slice(2),...p.buses.slice(0,2)]) {
      const hours=p.tariffs.map((_,i)=>i).filter(i=>i>=b.arrival && i<b.departure && slots[i] && free[i]>=b.need);
      const h=hours.sort((a,b)=>p.tariffs[a]-p.tariffs[b])[0];
      if (h===undefined) return null;
      cost+=b.need*p.tariffs[h];
      free[h]-=b.need;
      slots[h]--;
    }
    return cost;
  }

  function solve(s) {
    const p=problem(s), d=districts[s.id];
    const profile={temperature:s.temperature,cooling:s.cooling,attempts:s.level*24};
    let run=D.search(p,d.seed,profile);
    const original=run;
    // Повторные старты сохраняют результат более короткого поиска.
    if (s.level>=2) {
      const hours=[0,1,2].sort((a,b)=>p.tariffs[a]-p.tariffs[b]);
      for (const hour of hours.slice(0,s.level===3 ? 3 : 1)) {
        const candidate={...p,pin:p.pin || {bus:'A',hour,post:0},shift:2};
        const extra=D.search(p,d.seed,profile,false,D.startingBookings(candidate));
        if (extra.best.score<run.best.score) run=extra;
      }
    }
    const plan=run.best;
    const goal=target(p);
    const gap=C.windowGap(p);
    const pay=d.pay+(s.count>=3?9:0)+(s.count===4?15:0);
    const upkeep=s.posts-1+Number(s.limit===4);
    const rate=pay-plan.cost-upkeep;
    const ok=goal!==null && plan.deficit<D.EPS && plan.cost<=goal+D.EPS && rate>0;
    return {p,run,original,plan,gap,goal,rate,pay,upkeep,ok};
  }

  function commission(s, powers, now) {
    const result=solve(s);
    if (!result.ok) return 'Сначала устрани дефицит и уложись в бюджет.';
    const entries=result.plan.entries.map((e,i)=>({...e,power:powers[i]}));
    try { D.executeHour(result.p,{entries}); } catch (e) { return e.message; }
    if (D.forecast(result.p,{entries}).some(b=>Math.abs(b.total-b.need)>D.EPS))
      return 'Сверь заряд каждого автобуса с потребностью.';
    const cost=entries.reduce((a,e)=>a+e.power*result.p.tariffs[e.hour],0);
    if (Math.abs(cost-result.plan.cost)>D.EPS) return 'Симплекс нашёл меньший счёт на тех же бронях.';
    if (s.level===3) {
      // Обе тарифные сетки используют те же цены в другом порядке.
      // Проверяем резервное расписание до включения автономного режима.
      const standby=solve({...s,anchor:-1,reverse:!s.reverse});
      if (!standby.ok || standby.rate!==result.rate)
        return 'Не найден запасной план. Сними приоритет A или измени температуру.';
      s.standby=standby.plan.entries;
    }
    Object.assign(s,{active:true,incident:'',rate:result.rate,next:now+period,entries});
    return '';
  }

  function quote(s,key) {
    if (!s.owned) return key==='buy' ? districts[s.id].price : null;
    if (key==='post' && s.count>=3 && s.posts===1) return prices.post;
    if (key==='grid' && s.posts===2 && s.limit===3) return prices.grid;
    if (key==='bus' && s.count===3 && s.posts===2 && s.limit===4) return prices.bus;
    if (key==='level' && s.level===1 && s.count>=3) return prices.level;
    if (key==='expert' && s.level===2 && s.count===4) return prices.expert;
    return null;
  }
  function buy(city,s,key) {
    const cost=quote(s,key);
    if (cost===null || city.cash<cost) return false;
    city.cash-=cost;
    if (key==='buy') s.owned=true;
    if (key==='post') s.posts=2;
    if (key==='grid') s.limit=4;
    if (key==='bus') s.count=4;
    if (key==='level' || key==='expert') s.level++;
    if (key==='expert') s.anchor=-1;
    s.active=false;
    s.incident='';
    return true;
  }
  function tick(city,now) {
    let earned=0;
    const changes=[];
    for (const s of city.sites) {
      if (!s.active || now<s.next) continue;
      const due=1+Math.floor((now-s.next)/period);
      // Останавливаем выплаты точно на событии даже при закрытой вкладке.
      const count=s.count===2 ? Math.min(due,3-s.ticks) :
        s.level<3 ? Math.min(due,5-s.ticks%5) : due;
      earned+=s.rate*count;
      s.next+=period*count;
      const rotations=Math.floor((s.ticks+count)/5)-Math.floor(s.ticks/5);
      s.ticks+=count;
      if (s.level===3 && rotations%2) {
        s.reverse=!s.reverse;
        [s.entries,s.standby]=[s.standby,s.entries];
      }
      if (s.count===2 && s.ticks===3) {
        s.count=3;
        s.incident='Прибыл городской автобус C. Ему нужны 2 кВт на один час. Старый план обслуживает только A и B.';
      } else if (s.level<3 && s.ticks%5===0) {
        s.reverse=!s.reverse;
        s.incident='Смена тарифа. Два непиковых часа поменялись ценами. Проверь приоритет A и счёт.';
      }
      if (s.incident) { s.active=false; changes.push(s.id); }
    }
    city.cash+=earned;
    return {earned,changes};
  }
  function won(city) {return city.sites.every(s=>s.active && s.count===4 && s.level===3);}
  return {create,problem,solve,commission,quote,buy,tick,won,districts,period};
})();
if (typeof module!=='undefined') module.exports=Network;
