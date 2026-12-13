'use strict';

const Trials = (() => {
  const D=typeof module==='undefined'?Depot:require('./model.js');
  const N=typeof module==='undefined'?Network:require('./network.js');
  const slots=rows=>rows.map(([bus,hour,post])=>({bus,hour,post}));
  const scenario=(id,count,limit)=>N.problem({...N.create().sites[id],posts:2,count,limit});
  function simplex() {
    const p=scenario(0,3,3);
    const entries=slots([['C',1,0],['A',0,0],['B',2,0],['B',0,1],['A',1,1]]);
    const plan=D.evaluate(p,entries);
    return {p,entries,steps:plan.trace.filter(x=>x.phase===2 && x.before>x.after)};
  }
  function station(t) {
    return N.solve({...N.create().sites[1],temperature:t,cooling:.95}).run;
  }
  function port(temperature,reserve) {
    const p=scenario(2,4,reserve?4:3);
    p.buses[1].arrival=1;
    p.buses[0].need=3;
    // После объезда прежнего окна A уже не хватает. Время на восемь проб.
    const initial=slots([['C',2,0],['D',2,1],['A',1,0],['B',1,1]]);
    const run=D.search(p,63,{temperature,cooling:.95,attempts:8},false,initial);
    return {p,run};
  }
  function check(temperature,reserve,first) {
    const {p,run}=port(temperature,reserve);
    if(!reserve) return {error:'C и D требуют 4 кВт вместе. Перестановка не добавит мощности. Подключи резерв.'};
    if(run.best.deficit) return {error:'Остался недозаряд '+run.best.deficit+' кВт·ч. За восемь проб поиск не восстановил график. Попробуй меньше нагревать.'};
    const entries=run.best.entries.map(e=>e.bus==='A'?{...e,power:e.hour===0?first:3-first}:e);
    D.executeHour(p,{entries});
    if(!D.forecast(p,{entries}).every(b=>b.ready)) return {error:'Проверь заряд всех машин.'};
    const cost=entries.reduce((v,e)=>v+e.power*p.tariffs[e.hour],0);
    const income=37-cost-8-2;
    if(income<7) return {error:'Все успели, но прибыль '+income+' кр. Перенеси 1 кВт A из часа по 6 кр. в час по 2 кр.'};
    return {cost,income,benchmark:run.best.cost,entries};
  }
  function chart(run) {
    const h=run.history;
    if(!h.length) return '';
    const data=[{current:h[0].before,best:h[0].before,temperature:h[0].temperature},...h];
    const max=Math.max(...data.map(x=>x.current.score),1);
    const x=i=>12+316*i/h.length, y=v=>100-90*v/max;
    const line=(color,f,dash='')=>'<polyline fill="none" stroke="'+color+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+data.map((d,i)=>x(i)+','+f(d)).join(' ')+'"/>';
    return '<figure class="trace"><figcaption>Оценка плана · '+h.length+' проб</figcaption>'+
      '<svg viewBox="0 0 340 112" role="img" aria-label="Оценка с учётом недозаряда, лучший результат и относительная температура">'+
      '<path stroke="#395570" d="M12 10H328 M12 55H328 M12 100H328"/>'+
      line('#90befa',d=>y(d.current.score))+line('#50ebc6',d=>y(d.best.score))+
      line('#ffbc74',d=>100-90*d.temperature/data[0].temperature,'5 4')+
      data.map((d,i)=>d.accepted&&d.delta>0?'<circle cx="'+x(i)+'" cy="'+y(d.current.score)+'" r="3.6" fill="#ff839a"/>':'').join('')+
      '</svg><small><b style="color:#90befa">Текущая</b> · <b style="color:#50ebc6">лучшая</b> · <b style="color:#ffbc74">T / T₀</b> · <b style="color:#ff839a">● принятое ухудшение</b></small>'+
      '<small>Слева направо идут пробы. Чем ниже оценка, тем лучше. В неё входит штраф за недозаряд. Минимум '+run.best.score+'.</small></figure>';
  }
  return {simplex,station,port,check,chart};
})();
if(typeof module!=='undefined') module.exports=Trials;
