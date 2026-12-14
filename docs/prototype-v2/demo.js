'use strict';

// Прогноз не меняет кассу до выплаты за рейсы
function demoWallet(balance, alternatives, choice) {
  const box=document.createElement('div');
  box.className='demo-wallet';
  box.setAttribute('role','status');
  box.innerHTML='<div><small>Касса депо</small><strong>'+balance+' ϟ</strong></div>';
  if (alternatives) {
    const preview=document.createElement('div');
    preview.className='wallet-preview';
    if (choice<0) preview.textContent='Выберите очередь для прогноза';
    else {
      const gain=alternatives[choice].rate;
      const diff=gain-alternatives[1-choice].rate;
      preview.innerHTML='<strong>+'+gain+' ϟ → '+(balance+gain)+' ϟ к утру</strong>'+
        '<small>На '+Math.abs(diff)+' ϟ '+(diff>0?'больше':'меньше')+', чем при '+(choice?'A → B':'B → A')+'</small>';
    }
    box.append(preview);
  }
  return box;
}

// Независимые игровые ситуации после ручного выпуска, без доступа к сохранению
function showDemoReport(report) {
  const root=document.getElementById('city');
  root.innerHTML='<div class="lab"><div class="paper">'+report+
    '<div class="lab-tabs"><button id="anneal">Вокзал · отжиг</button>'+
    '<button id="pivot">Литейное · симплекс</button></div></div>'+
    '<section class="paper" id="experiment"></section></div>';
  const get=id=>document.getElementById(id);
  const panel=get('experiment');
  const num=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let view=0;

  function station(hot=false) {
    const current=++view;
    const city=Network.create();
    const site=city.sites[1];
    Object.assign(site,{owned:true,temperature:hot?8:.5,cooling:.95});
    const {plan,run}=Network.solve(site);
    const first=run.history[0];
    const baseline=hot?Trials.station(.5).best.cost:null;
    const slots=plan.entries.slice().sort((a,b)=>a.hour-b.hour)
      .map(e=>e.bus+' · 0'+e.hour+':00 · '+e.power+' кВт').join(' → ');
    panel.innerHTML='<small>ВОКЗАЛ / ДРУГОЙ ТАРИФ · 6, 1, 7 ϟ за кВт·ч</small>'+
      '<div class="lab-actions"><h2>Отжиг · T <span id="temp"></span></h2>'+
      '<button class="shout" id="shout">'+(hot?'Вернуть T = 0,5':'Наорать!')+'</button></div>'+
      '<p>Первый ход дороже на '+first.delta+' ϟ · шанс принять '+num(first.probability*100)+'% · '+
      (first.accepted?'принят':'отклонён')+'</p>'+
      '<div id="plot"></div><div id="found" hidden><b class="good">Лучший счёт '+(hot?baseline+' → ':'')+plan.cost+' ϟ</b> · '+slots+
      '<div class="lab-actions"><button class="primary" id="auto">Включить автопилот</button>'+
      '<span id="income" role="status">Брони и кВт подобраны</span></div></div>';
    get('shout').onclick=()=>station(!hot);
    get('auto').onclick=async()=>{
      const error=Network.commission(site,plan.entries.map(e=>e.power),Date.now());
      if(error){get('income').textContent=error;return;}
      get('auto').disabled=true;
      get('auto').textContent='Автопилот включён';
      for(let i=1;i<=2;i++){
        await wait(800);
        if(current!==view)return;
        Network.tick(city,site.next);
        get('income').textContent=i+' / 2 смены · прибыль +'+site.income+' ϟ';
      }
    };
    // Проигрываем фактическую историю поиска, сохраняя общую шкалу графика
    get('plot').innerHTML=Trials.chart(run);
    const graph=get('plot').querySelector('svg');
    function step(i) {
      if(current!==view)return;
      get('temp').textContent=(i>1?num(first.temperature)+' → ':'')+num(run.history[i-1].temperature);
      graph.style.clipPath='inset(0 '+(100-100*i/run.history.length)+'% 0 0)';
      if(i<run.history.length) setTimeout(()=>step(i+1),90);
      else get('found').hidden=false;
    }
    step(hot?1:run.history.length);
  }

  function simplex() {
    ++view;
    const {entries,steps}=Trials.simplex();
    const states=[steps[0].beforeValues,...steps.map(s=>s.afterValues)];
    const bills=[steps[0].before,...steps.map(s=>s.after)];
    panel.innerHTML='<small>ЛИТЕЙНОЕ / 2 ПОСТА · ЛИМИТ 3 кВт</small>'+
      '<h2>Брони те же, меняются кВт</h2>'+
      '<table><thead><tr><th>Бронь</th><th>Старт</th><th>Шаг 1</th><th>Шаг 2</th></tr></thead><tbody>'+
      entries.map((e,i)=>'<tr><th>'+e.bus+' · 0'+e.hour+':00</th>'+
        states.map((v,k)=>'<td class="'+(k&&states[k-1][i]!==v[i]?'good':'')+'">'+v[i]+' кВт</td>').join('')+'</tr>').join('')+
      '<tr class="good"><th>Счёт</th>'+bills.map(v=>'<th>'+v+' ϟ</th>').join('')+'</tr></tbody></table>'+
      '<p>Сначала B переносит зарядку с 02:00 на 00:00, затем A переносит 1 кВт на дешёвый час в 01:00</p>';
  }
  get('anneal').onclick=()=>station();
  get('pivot').onclick=simplex;
  station();
}
