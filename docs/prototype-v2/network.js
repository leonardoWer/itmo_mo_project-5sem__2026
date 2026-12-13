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
    const profile={temperature:s.temperature,cooling:s.cooling,attempts:s.level*24+(s.specialist==="search"?24:0)};
    // На двух постах в Литейном есть пример, где перегрев за 24 пробы мешает.
    const seed=s.id===0 && s.posts===2 && s.limit===3 && s.count===3 && !s.reverse ? 6 : d.seed;
    let run=D.search(p,seed,profile);
    const original=run;
    // Повторные старты сохраняют результат более короткого поиска.
    if (s.level>=2) {
      const hours=[0,1,2].sort((a,b)=>p.tariffs[a]-p.tariffs[b]);
      for (const hour of hours.slice(0,s.level===3 ? 3 : 1)) {
        const candidate={...p,pin:p.pin || {bus:'A',hour,post:0},shift:2};
        const extra=D.search(p,seed,profile,false,D.startingBookings(candidate));
        if (extra.best.score<run.best.score) run=extra;
      }
    }
    const plan=run.best;
    const goal=target(p);
    const gap=C.windowGap(p);
    const pay=d.pay+(s.count>=3?9:0)+(s.count===4?15:0);
    const upkeep=Math.max(0,s.posts-1+Number(s.limit===4)-(s.specialist==="service"?1:0));
    const rate=pay-plan.cost-upkeep;
    const ok=goal!==null && plan.deficit<D.EPS && plan.cost<=goal+D.EPS && rate>0;
    return {p,run,original,plan,gap,goal,rate,pay,upkeep,ok};
  }

  function commission(s, powers, now) {
    const result=solve(s);
    if (result.plan.deficit>D.EPS) return 'Не всем автобусам хватит заряда.';
    const entries=result.plan.entries.map((e,i)=>({...e,power:powers[i]}));
    try { D.executeHour(result.p,{entries}); } catch (e) { return e.message; }
    if (D.forecast(result.p,{entries}).some(b=>Math.abs(b.total-b.need)>D.EPS))
      return 'Сверь заряд каждого автобуса с потребностью.';
    const cost=entries.reduce((a,e)=>a+e.power*result.p.tariffs[e.hour],0);
    const rate=result.pay-cost-result.upkeep;
    if (rate<=0) return 'Для постоянной работы нужен положительный доход.';
    if(s.order) return 'Дождись расчёта по заявке.';
    delete s.standby;
    s.backupMissed=0;
    if (s.level===3) {
      const standby=solve({...s,anchor:-1,reverse:!s.reverse});
      if (!standby.plan.deficit && standby.rate>0) {
        s.standby=standby.plan.entries;
        s.standbyRate=standby.rate;
        s.backupMissed=Math.max(0,standby.plan.cost-standby.goal);
      }
    }
    Object.assign(s,{active:true,incident:'',rate,next:now+period/(s.speed||1),entries,
      missed:Math.max(0,cost-result.goal)});
    return '';
  }

  function quote(s,key) {
    if (s.order) return null;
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
  // Дополнительный рейс выполняется по отдельной заявке после обычной смены.
  const orders=[
    {name:'Школьный маршрут',risk:.25,reward:6,fine:4,event:'A вернётся в 01:00'},
    {name:'Ночной экспресс',risk:.4,reward:12,fine:9,event:'A вернётся в 02:00'},
    {name:'Паром',risk:.5,reward:15,fine:12,event:'сеть ограничат до 3 кВт'}
  ];
  function preview(s,secure=false) {
    const order=orders[s.id], p=problem({...s,anchor:-1});
    if (s.id===2) p.limit=secure?4:Math.min(3,p.limit);
    else p.buses[0].arrival=s.id+1;
    const run=D.search(p,districts[s.id].seed,{temperature:s.temperature,cooling:s.cooling,
      attempts:24*(s.level+(s.specialist==='search'?1:0))});
    const plan=run.best;
    const extra=Math.max(0,plan.cost-target(problem(s)));
    const rental=secure && s.id===2?8:0;
    const reward=order.reward-rental;
    const bad=plan.deficit ? -order.fine-rental : reward-extra;
    return {...order,reward,rental,bad,plan,p,expected:(1-order.risk)*reward+order.risk*bad};
  }
  function accept(city,s,random=Math.random,secure=false) {
    if(!s.active || s.count<3 || s.order || !s.owned) return false;
    if(secure && (s.id!==2 || s.count!==4)) return false;
    const o=preview(s,secure);
    if(city.cash<Math.max(0,-o.bad)) return false;
    const changed=random()<o.risk;
    const amount=changed?o.bad:o.reward;
    const reserve=Math.max(0,-o.bad);
    city.cash-=reserve;
    s.order={reserve,amount,success:!changed||!o.plan.deficit,
      reason:(secure?'Аренда 1 кВт · ':'')+(!changed?'По графику':o.event+(o.plan.deficit?' · недозаряд '+o.plan.deficit+' кВт·ч':' · новый счёт '+o.plan.cost+' кр.'))};
    return true;
  }
  function speed(city,value,now) {
    if(![1,3,5].includes(value)) return;
    for(const s of city.sites) {
      if(s.active) s.next=now+Math.max(0,s.next-now)*(s.speed||1)/value;
      s.speed=value;
    }
  }
  function tick(city,now) {
    let earned=0;
    const changes=[];
    for(const s of city.sites) {
      if (!s.active || now<s.next) continue;
      const duration=period/(s.speed||1);
      const due=1+Math.floor((now-s.next)/duration);
      const auto=s.level===3 && s.standby;
      const count=s.count===2 ? Math.min(due,3-s.ticks) :
        !auto ? Math.min(due,5-s.ticks%5) : due;
      const rotations=Math.floor((s.ticks+count)/5)-Math.floor(s.ticks/5);
      // В каждом блоке из десяти смен по пять выплат каждого тарифа.
      const offset=s.ticks%5;
      const alternate=n=>5*Math.floor(n/10)+Math.max(0,n%10-5);
      const other=auto?alternate(offset+count):0;
      const backup=s.standbyRate??s.rate;
      const income=s.rate*(count-other)+backup*other;
      earned+=income;
      s.income=(s.income||0)+income;
      s.lost=(s.lost||0)+(s.missed||0)*(count-other)+(s.backupMissed||0)*other;
      if(s.order) {
        const {reserve,amount,reason,success}=s.order;
        earned+=reserve+amount;
        s.income+=amount;
        s.contracts=(s.contracts||0)+Number(success);
        s.report='Ночь '+(s.ticks+1)+' · '+orders[s.id].name+' · '+reason+' · '+(amount>=0?'+':'')+amount+' кр.';
        delete s.order;
      }
      s.next+=duration*count;
      s.ticks+=count;
      s.searches=0;
      delete s.lastCost;
      if(auto && rotations%2) {
        s.reverse=!s.reverse;
        [s.entries,s.standby]=[s.standby,s.entries];
        [s.rate,s.standbyRate]=[backup,s.rate];
        [s.missed,s.backupMissed]=[s.backupMissed||0,s.missed||0];
      }
      if(s.count===2 && s.ticks===3) {
        s.count=3;
        s.incident='Прибыл C. Ему нужны 2 кВт на один час. Освободи пост или купи второй.';
      } else if(!auto && s.ticks%5===0) {
        s.reverse=!s.reverse;
        s.incident='Смена тарифа. Два часа поменялись ценами. Проверь приоритет A и новый счёт.';
      }
      if(s.incident){s.active=false; changes.push(s.id);}
    }
    city.cash+=earned;
    return {earned,changes};
  }
  function qualified(city) {
    return city.sites.every(s=>s.active && s.count===4) &&
      (city.sites.every(s=>s.level===3 && s.standby) || city.sites.every(s=>s.contracts>=2));
  }
  function won(city) {return Boolean(city.finalResult);}
  function finish(city,result) {
    if(!qualified(city)||!city.gridPassed||!city.heatPassed||won(city)||!result || result.error) return false;
    city.finalResult=result;
    city.cash+=result.income;
    return true;
  }
  return {finish,preview,accept,speed,create,problem,solve,commission,quote,buy,tick,qualified,won,districts,period};
})();
if (typeof module!=='undefined') module.exports=Network;
