'use strict';

(() => {
  const N=Network, $=id=>document.getElementById(id);
  const key='night-city-v2-1';
  let city=N.create(), selected=-1, draft, result, powers=[], timer;
  const names=N.districts.map(d=>d.name);
  const levels=['I','II','III'];
  const labels={buy:'Купить район',post:'Второй пост',grid:'Сеть 4 кВт',bus:'Электробус D',level:'Нанять Льва',expert:'Нанять Марка'};
  const clock=h=>String(h).padStart(2,'0')+':00';
  const cash=n=>n.toLocaleString('ru-RU')+' кр.';
  const icon=(i,staff=false)=>'<i class="portrait '+(staff?'worker':'')+'" style="--x:'+i*50+'%" aria-hidden="true"></i>';
  const button=(name,text,cls='',disabled=false)=>'<button data-do="'+name+'" class="'+cls+'" '+(disabled?'disabled':'')+'>'+text+'</button>';
  function notify(message) {
    $('toast').textContent=message;
    $('toast').hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>$('toast').hidden=true,4200);
  }
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    if (saved?.sites?.length===3 && Number.isFinite(saved.cash)) city=saved;
  } catch { notify('Хранилище недоступно. Оставь вкладку открытой.'); }
  function save() {
    try { localStorage.setItem(key,JSON.stringify(city)); }
    catch { notify('Не удалось сохранить город. Оставь вкладку открытой.'); }
  }

  const expanded=()=>city.expanded || city.sites.slice(1).some(s=>s.owned) ||
    (city.sites[0].count===4 && city.sites[0].active);
  const opening=()=>selected===0 && city.sites[0].count===2 && !city.sites[0].active;
  function objective() {
    const home=city.sites[0];
    if (!expanded()) {
      if (home.count===2) return [0,home.active?'Завершить три смены · '+home.ticks+'/3':'Зарядить A и B за 5 кр.',0];
      if (!home.active) return [0,home.incident?'Восстановить выпуск':'Проверить новый план',0];
      const key=home.posts===1?'post':home.limit===3?'grid':'bus';
      return [0,labels[key],N.quote(home,key)];
    }
    const s=city.sites.find(x=>x.incident) || city.sites.find(x=>x.owned&&!x.active);
    if (s) return [s.id,s.incident?'Восстановить работу':'Запустить автопилот',0];
    const locked=city.sites.find(x=>!x.owned);
    if (locked) return [locked.id,'Купить район',N.districts[locked.id].price];
    for (const site of city.sites) {
      for (const k of ['post','grid','bus','level','expert']) {
        const price=N.quote(site,k);
        if (price) return [site.id,labels[k],price];
      }
    }
    return [-1,N.won(city)?'Весь город на автопилоте':'Ждём новый транспорт',0];
  }

  function hud() {
    const [id,task,price]=objective();
    const earning=city.sites.reduce((v,s)=>v+(s.active?s.rate:0),0);
    const total=city.sites.reduce((v,s)=>v+(s.owned?s.count:0),0);
    const alerts=city.sites.filter(s=>s.incident).length;
    document.body.classList.toggle('local',!expanded());
    document.querySelectorAll('.late').forEach(el=>el.hidden=!expanded());
    $('hud').innerHTML=(selected<0 || !expanded()?'<a href="index.html">‹ Меню</a>':button('map','‹ Карта'+(alerts?' · ! '+alerts:''),'quiet'))
      +'<div class="wallet"><b>ϟ</b><strong>'+cash(city.cash)+'</strong><small>+'+earning+' за цикл</small></div>'
      +'<div class="goal"><small>ЦЕЛЬ '+(id>=0?' / '+names[id]:'')+'</small><strong>'+task+(price?' · '+cash(price):'')+'</strong>'
      +(price?'<progress max="'+price+'" value="'+Math.min(city.cash,price)+'"></progress>':'')+'</div>'
      +'<div class="score"><small>ПАРК</small><strong>'+total+' / '+(expanded()?12:4)+'</strong></div>'+button('help','?','quiet');
  }

  function status(s) {
    if (!s.owned) return cash(N.districts[s.id].price);
    if (s.incident) return 'Сбой · выехать';
    if (!s.active) return 'Настроить';
    return '+'+cash(s.rate)+' · <span data-clock="'+s.id+'"></span>';
  }
  function map() {
    const done=city.sites.filter(s=>s.active && s.level===3).length;
    $('city').innerHTML='<section class="atlas"><div class="map-title"><small>НОЧНАЯ СМЕНА / ГОРОД</small><h1>'+(N.won(city)?'Город работает!':'Городская сеть')+'</h1></div>'
      +city.sites.map(s=>button('visit:'+s.id,'<b>'+(s.incident?'!':s.owned?'0'+(s.id+1):'+')+'</b><span>'+names[s.id]+'<small>'+status(s)+'</small></span>',
        'pin point'+s.id+(s.incident?' fault':s.active?' running':s.owned?' ready':''))).join('')
      +'<div class="legend"><div><small>АВТОПИЛОТ III</small><h2>'+done+' / 3</h2></div><p>'+(N.won(city)?'Все 12 автобусов на линии. Команды сами меняют план при смене тарифа.':
        city.sites.some(s=>s.incident)?'Красный знак на карте · открой район и восстанови доход.':
        !city.sites[0].ticks&&!city.sites[0].active?'Начни с Литейного депо. Настрой поиск и подай ток на два автобуса.':
        'Купи три района, собери 12 автобусов и обучи все команды до III уровня.')+'</p>'+button('help','Как играть','quiet')+'</div></section>';
  }

  function offer(s,k,copy) {
    const price=N.quote(s,k);
    if (price===null) return '';
    if (['post','grid','bus'].includes(k)) {
      const after={...s};
      N.buy({cash:price},after,k);
      const old=N.solve(s), next=N.solve(after);
      const change=next.rate-old.rate;
      copy+=' · '+(next.ok ? 'доход '+cash(next.rate)+(old.ok?' ('+(change>=0?'+':'')+change+')':'')+' за цикл' :
        'потребуется новая настройка поиска');
    }
    return '<div class="offer"><span><strong>'+labels[k]+'</strong><small>'+copy+'</small></span>'
      +button('buy:'+k,cash(price),'cost',city.cash<price)+'</div>';
  }

  function staff(s) {
    if (s.count===2 && !s.id) return '<aside class="equipment mentor"><div class="person">'+icon(0,true)+'<div><small>ЭНЕРГЕТИК</small><h2>Ася</h2></div></div><p>'+
      (s.active?'Две машины успевают. После третьего выпуска нам передадут ещё один автобус. Проверим, хватит ли места.':
      'За оба рейса получим 10 кр. Каждый час пост обслуживает одну машину. Кому отдать дешёвый час, если A нужно вдвое больше энергии?')+
      '</p><hr><small>СЛЕДУЮЩАЯ ПОКУПКА</small><h3>Второй пост · 9 кр.</h3><p>Откроется с третьим автобусом.</p></aside>';
    const titles=['Ася · энергетик','Лев · механик','Марк · диспетчер'];
    const skill=['24 попытки отжига, расчёт кВт симплексом.','48 попыток и второй старт с дешёвого часа.','72 попытки на старт, проверка всех часов A и автоматическая смена тарифа.'];
    return '<aside class="equipment"><h2>Развитие</h2><div class="person">'+icon(s.level-1,true)+'<div><small>КОМАНДА '+levels[s.level-1]+'</small><h3>'+titles[s.level-1]+'</h3><p>'+skill[s.level-1]+'</p></div></div>'
      +(s.count===2?'<p>После третьей выплаты прибудет C и откроются улучшения.</p>':'')
      +offer(s,'post','Ещё одно место в каждом часу')+offer(s,'grid','Два поста по 2 кВт одновременно')
      +offer(s,'bus','Ещё один рейс в час прибытия C')+offer(s,'level',skill[1])+offer(s,'expert',skill[2])
      +(s.count===3 && (s.posts<2 || s.limit<4)?'<small>Для D нужны второй пост и 4 кВт. Покупка автобуса стоит 16 кр.</small>':'')
      +'<small>Покупка останавливает автопилот до проверки нового плана.</small></aside>';
  }
  function location(s) {
    const d=N.districts[s.id];
    const note=!s.id&&!expanded() ? (s.count===2?'До 03:00 выпусти оба рейса и оставь 5 кр. прибыли.':'Подготовь два поста и сеть 4 кВт для четвёртого рейса.') : d.note;
    const scene='<div class="scene-city district'+s.id+'"><div><small>'+(expanded()?'РАЙОН 0'+(s.id+1):'СМЕНА '+(s.ticks+1))+' / '+(s.owned?s.posts+(s.posts===1?' пост · ':' поста · ')+s.limit+' кВт':'Участок свободен')+'</small><h1>'+d.name+'</h1><p>'+note+'</p></div></div>';
    if (!s.owned) {
      $('city').innerHTML='<section class="property">'+scene+'<div class="paper"><h2>Новый филиал</h2><p>Два автобуса, один пост, сеть 3 кВт и энергетик Ася. Оплата первых двух рейсов '+cash(d.pay)+'.</p><p>Тарифы по часам · '+d.rates.join(' / ')+' кр. за кВт·ч</p>'+offer(s,'buy',city.cash<d.price?'Накопи ещё '+cash(d.price-city.cash):'Средства готовы')+'</div></section>';
      return;
    }
    const p=N.problem(s);
    const milestones=[['Первый выпуск',s.ticks>0],['Рейс C',s.count>=3],['Два поста',s.posts===2],['4 кВт',s.limit===4],['Рейс D',s.count===4]];
    $('city').innerHTML='<div class="district">'+scene+
      '<div class="road">'+milestones.map(([t,done])=>'<span class="'+(done?'complete':'')+'">'+(done?'✓ ':'')+t+'</span>').join('')+'</div>'+
      (expanded() && !s.id && !city.sites[1].owned && !city.sites[2].owned ? '<div class="invitation"><div><small>НОВЫЙ КОНТРАКТ</small><h2>Вокзал ищет оператора</h2><p>Твоё депо продолжит работу. Посмотри, где можно открыть филиал за 35 кр.</p></div>'+button('map','Посмотреть предложение','primary')+'</div>':'')+
      (N.won(city)?'<div class="invitation"><h2>12 рейсов на линии. Все три команды работают автономно.</h2>'+button('map','Итоги','primary')+'</div>':'')+
      (s.incident?'<div class="incident"><b>!</b><div><strong>Доход остановлен</strong><p>'+s.incident+'</p></div></div>':'')
      +'<div class="fleet-row">'+p.buses.map((b,i)=>'<div>'+icon([1,0,2,1][i])+'<span><strong>'+b.id+' · '+b.need+' кВт·ч</strong><small>'+clock(b.arrival)+' - '+clock(b.departure)+'</small></span></div>').join('')+'</div>'
      +'<div class="workshop"><section class="paper" id="console"></section>'+staff(s)+'</div></div>';
    if (draft && opening()) lesson();
    else if (draft) panel();
    else $('console').innerHTML='<small class="good">АВТОПИЛОТ ВКЛЮЧЁН</small><h2>+'+cash(s.rate)+' через <span data-clock="'+s.id+'"></span></h2>'
      +'<p>'+(s.count===2?'До прибытия C · выплат осталось '+(3-s.ticks):s.level===3?'Команда проверяет новый тариф автоматически.':'До смены тарифа · выплат осталось '+(5-s.ticks%5))+'</p>'
      +'<div class="trip"><span>Депо</span><i data-bus="'+s.id+'"></i><span>Линия</span></div>'
      +'<div class="arrival-bar"><i data-progress="'+s.id+'"></i></div>'
      +(!expanded() && !s.id && s.ticks<5 ? button('skip','До следующего выпуска →','primary'):'')
      +schedule(s.entries,p)+(s.standby?'<details><summary>Запасной план на смену тарифа</summary>'+schedule(s.standby,N.problem({...s,reverse:!s.reverse}))+'</details>':'')+button('edit','Перенастроить','quiet');
  }
  function schedule(entries,p) {
    return '<div class="hours">'+p.tariffs.map((t,h)=>'<div><strong>'+clock(h)+'</strong><small>'+t+' кр./кВт·ч</small>'+entries.filter(e=>e.hour===h).map(e=>'<p>'+e.bus+' · '+e.power+' кВт</p>').join('')+'</div>').join('')+'</div>';
  }
  function select(key,label,values,format) {
    return '<label>'+label+'<select id="'+key+'">'+values.map(x=>'<option value="'+x+'" '+(draft[key]===x?'selected':'')+'>'+format(x)+'</option>').join('')+'</select></label>';
  }
  function lesson() {
    const alternatives=[0,1].map(anchor=>N.solve({...draft,anchor}));
    const choice=draft.anchor;
    $('console').innerHTML='<small>01 / ОЧЕРЕДЬ НА ПОСТ</small><h2>Кто зарядится первым?</h2>'
      +'<p>00:00 · 3 кр. за кВт·ч &nbsp; / &nbsp; 01:00 · 1 кр. за кВт·ч</p>'
      +'<div class="queues">'+alternatives.map((r,i)=>button('queue:'+i,
        '<small>00:00 → 01:00</small><strong>'+(i?'B → A':'A → B')+'</strong><span>Счёт '+cash(r.plan.cost)+' · прибыль '+cash(r.rate)+'</span>',choice===i?'chosen':'')).join('')+'</div>'
      +(choice===-1?'<p class="dim">Выбери порядок зарядки. До запуска решение можно менять.</p>':
        '<p class="'+(choice?'good':'warn')+'">'+(choice?'A берёт 2 кВт·ч в дешёвый час. Расходы снизились с 7 до 5 кр.':'Оба успеют, но на A уйдёт 6 кр. Проверь другую очередь.')+'</p>');
    if(choice!==1) return;
    result=alternatives[1];
    powers=result.plan.entries.map(()=>0);
    $('console').innerHTML+='<hr><small>02 / МОЩНОСТЬ</small><h2>Дай ток обоим автобусам</h2><p>За час 1 кВт даёт 1 кВт·ч. Нужно ровно столько, сколько указано на карточках.</p>'+
      '<div class="queues">'+[0,1].map(h=>{
        const i=result.plan.entries.findIndex(e=>e.hour===h);
        const bus=result.plan.entries[i].bus;
        return '<div><b>'+clock(h)+' · '+bus+'</b><div class="switches">'+[0,1,2].map(n=>button('power:'+i+'-'+n,n+' кВт',n?'':'chosen')).join('')+'</div><small id="load'+h+'"></small></div>';
      }).join('')+'</div><div id="balance" aria-live="polite"></div>'+button('apply','Выпустить на линию','primary');
    balance();
  }

  function panel() {
    if (draft.id===1 && draft.count===2) draft.anchor=-1;
    result=N.solve(draft);
    const {p,plan,goal,run,ok,pay,upkeep,rate}=result;
    const express=draft.id===1 && draft.count===2;
    const hint=express?'Сравни нагрев при одинаковом охлаждении. Чтобы преодолеть дорогой промежуточный ход, удержи высокую температуру дольше.':p.pin && plan.deficit ? 'Приоритет A занимает пост даже при 0 кВт. Попробуй освободить час прибытия C.' :
      'Перенеси A на самый дешёвый доступный час. Сравни T = 0,5 и 8 при охлаждении 0,8.';
    const worse=run.history.find(h=>h.delta>0 && h.accepted) || run.history.find(h=>h.delta>0);
    const old=Depot.evaluate(p,run.initial);
    powers=plan.entries.map(e=>draft.level<2?0:
      draft.entries?.find(old=>old.bus===e.bus && old.hour===e.hour)?.power ?? 0);
    $('console').innerHTML='<small>01 / ОТЖИГ</small><h2>Найди брони до '+cash(goal)+'</h2>'
      +'<p>Отжиг меняет очередь. '+(express?'Чтобы выйти из тупика, поиск может временно принять более дорогой план.':'Приоритет удерживает место A даже при нулевой мощности.')+' Чем выше температура и ближе коэффициент охлаждения к 1, тем чаще поиск пробует дорогие ходы.</p>'
      +'<div class="controls">'+select('temperature','Температура',[.5,2,4,8],String)+select('cooling','Охлаждение',[.6,.8,.95],String)
      +(express?'<small>Экспресс · ручная бронь недоступна. Настрой отжиг.</small>':select('anchor','Приоритет A',[-1,0,1,2],v=>v===-1?'Свободно':clock(v)))+'</div>'
      +'<p class="'+(ok?'good':'warn')+'">'+(plan.deficit?'Дефицит '+plan.deficit+' кВт·ч. Сними конфликтующую бронь или добавь пост.':
        'Энергия · '+(old.deficit?'был дефицит':cash(old.cost))+' → '+cash(plan.cost)+(ok?' · бюджет соблюдён':(express?' · теряем 5 кр. за цикл. Измени температуру и охлаждение.':' · попробуй поднять T или закрепить A в другой час.')))+'</p>'
      +(!ok?'<details><summary>Что можно изменить?</summary><p>'+hint+'</p></details>':'')
      +'<details><summary>Как сработал поиск · '+run.history.length+' ходов</summary><p>Чем ближе охлаждение к 1, тем дольше сохраняется высокая температура. Симплекс пересчитывает цену каждой перестановки.</p>'
      +(worse?'<p>Ход '+(run.history.indexOf(worse)+1)+' · Δ +'+worse.delta+', T '+worse.temperature.toFixed(2)+'. Шанс '+(worse.probability*100).toFixed(1)+'%, бросок '+(worse.random*100).toFixed(1)+'%. Ход '+(worse.accepted?'принят':'отклонён')+'. Оценка учитывает недозаряд.</p>':'')
      +'<p>Первый запуск · '+cash(result.original.best.cost)+'. Лучший план сохраняется отдельно.</p></details>'
      +'<hr><small>02 / СИМПЛЕКС</small><h2>Распредели мощность</h2><p>'+(draft.level>=2?'Команда сохранила кВт совпавших броней. ':'')+'Дай каждому рейсу нужный заряд. Один пост выдаёт до 2 кВт за час. Начни с дешёвого часа.</p>'
      +'<div class="hours">'+p.tariffs.map((t,h)=>'<div><strong>'+clock(h)+'</strong><small>'+t+' кр./кВт·ч</small>'+plan.entries.map((e,i)=>e.hour===h?'<label>'+e.bus+'<select aria-label="'+e.bus+' '+clock(h)+' кВт" data-power="'+i+'">'+[0,1,2].map(n=>'<option value="'+n+'">'+n+' кВт</option>').join('')+'</select></label>':'').join('')+'<small id="load'+h+'"></small></div>').join('')+'</div>'
      +'<div id="balance" aria-live="polite"></div><p>Рейсы '+cash(pay)+' − энергия '+cash(plan.cost)+' − содержание '+cash(upkeep)+(ok?' = <b class="good">+'+cash(rate)+' за цикл</b>':'')+'</p>'
      +button('apply','Запустить автопилот','primary',!ok)+(city.sites[selected].active?button('cancel','Отмена','quiet'):'');
    balance();
  }

  function balance() {
    const entries=result.plan.entries.map((e,i)=>({...e,power:powers[i]}));
    const {p}=result;
    p.tariffs.forEach((_,h)=>{
      const load=entries.filter(e=>e.hour===h).reduce((a,e)=>a+e.power,0);
      if (!$('load'+h)) return;
      $('load'+h).textContent=load+' / '+p.limit+' кВт';
      $('load'+h).className=load>p.limit?'bad':'';
    });
    const bill=entries.reduce((a,e)=>a+e.power*p.tariffs[e.hour],0);
    const forecast=Depot.forecast(p,{entries});
    const ready=forecast.every(b=>b.total===b.need) && bill===result.plan.cost &&
      p.tariffs.every((_,h)=>entries.filter(e=>e.hour===h).reduce((a,e)=>a+e.power,0)<=p.limit);
    document.querySelectorAll('.fleet-row>div').forEach((el,i)=>{
      const b=forecast[i];
      el.classList.toggle('charged',b.total===b.need);
      el.querySelector('strong').textContent=b.id+' · '+b.total+'/'+b.need+' кВт·ч';
    });
    const apply=document.querySelector('[data-do="apply"]');
    apply.disabled=!result.ok || !ready;
    const issue=forecast.find(b=>b.total!==b.need);
    apply.textContent=!result.ok?'Сначала исправь брони':issue?issue.id+' · '+(issue.total<issue.need?'добавь ':'убери ')+Math.abs(issue.need-issue.total)+' кВт·ч':
      !ready?'Проверь сеть и стоимость':opening()?'Выпустить на линию':'Включить автопилот';
    $('balance').innerHTML=forecast.map(b=>'<b class="'+(b.total===b.need?'good':b.total>b.need?'bad':'')+'">'+b.id+' '+b.total+'/'+b.need+'</b>').join(' ')+' · Счёт '+cash(bill);
  }
  function clocks() {
    document.querySelectorAll('[data-progress]').forEach(el=>{
      const percent=Math.max(0,100-100*(city.sites[el.dataset.progress].next-Date.now())/N.period);
      el.style.width=percent+'%';
      const bus=document.querySelector('[data-bus]');
      if(bus) bus.style.left=(12+percent*.69)+'%';
    });
    document.querySelectorAll('[data-clock]').forEach(el=>{
      el.textContent=Math.max(0,Math.ceil((city.sites[el.dataset.clock].next-Date.now())/1000))+' с';
    });
  }
  function render() {
    hud();
    if (selected<0) map(); else location(city.sites[selected]);
    clocks();
  }
  function visit(id) {
    if (id<0 && !expanded()) id=0;
    selected=id;
    if(id>=0 && city.sites[id].owned) city.last=id;
    const s=city.sites[id];
    draft=s?.owned&&!s.active?{...s}:null;
    render();
    window.scrollTo(0,0);
  }
  function settle() {
    const {earned,changes}=N.tick(city,Date.now());
    if (earned) {
      save();
      if (changes.includes(selected)) visit(selected);
      else if (selected<0 || !city.sites[selected].owned) render();
      else {
        hud();
        document.querySelectorAll('.cost').forEach(b=>b.disabled=city.cash<N.quote(city.sites[selected],b.dataset.do.split(':')[1]));
        if (!draft) location(city.sites[selected]);
      }
      notify('+'+cash(earned)+(changes.length?' · Сбой! '+changes.map(i=>names[i]).join(', '):' · выручка за вычетом расходов'));
    }
    clocks();
  }
  document.addEventListener('change',e=>{
    if (!draft) return;
    if (e.target.dataset.power!==undefined) {
      powers[Number(e.target.dataset.power)]=Number(e.target.value);
      balance();
    } else if (['temperature','cooling','anchor'].includes(e.target.id)) {
      const id=e.target.id;
      draft[id]=Number(e.target.value);
      panel();
      $(id).focus({preventScroll:true});
    }
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-do]');
    if (!b) return;
    const [action,arg]=b.dataset.do.split(':');
    settle();
    const s=city.sites[selected];
    if (action==='queue' && opening()) {
      if(draft.anchor===Number(arg)) return;
      draft.anchor=Number(arg);location(s);
      if(draft.anchor===1) $('console').scrollIntoView({block:'nearest'});
      return;
    }
    if (action==='power' && opening()) {
      const [i,n]=arg.split('-').map(Number);
      powers[i]=n;
      for(const item of b.parentElement.children) item.classList.toggle('chosen',item===b);
      balance();return;
    }
    if (action==='skip' && !expanded() && s?.active && s.ticks<5 && !draft) {
      s.next=Date.now();settle();return;
    }
    if (action==='reset') {
      if (confirm('Начать заново? Прогресс основной игры будет сброшен. Кампания сохранится.')) {
        city=N.create();save();$('guide').close();visit(-1);
      }
      return;
    }
    if (action==='help') return $('guide').showModal();
    if (action==='map') return visit(-1);
    if (action==='visit') return visit(Number(arg));
    if (action==='buy' && N.buy(city,s,arg)) {
      save();visit(selected);
      notify((arg==='buy'?names[selected]:labels[arg])+' · покупка завершена. Проверь новый план.');
      return;
    }
    if (action==='edit') {draft={...s};location(s);return;}
    if (action==='cancel') return visit(selected);
    if (action==='apply' && draft) {
      const candidate={...s,temperature:draft.temperature,cooling:draft.cooling,anchor:draft.anchor};
      const message=N.commission(candidate,powers,Date.now());
      if (message) return notify(message);
      Object.assign(s,candidate);
      if(expanded()) city.expanded=true;
      save();
      visit(selected);
      notify(N.won(city)?'Город автоматизирован! 12 автобусов на линии.':names[s.id]+' · +'+cash(s.rate)+' за цикл');
    }
  });
  window.addEventListener('storage',e=>{
    if (e.key!==key || !e.newValue) return;
    const updated=JSON.parse(e.newValue);
    if (updated.sites?.length!==3) return;
    const old=city.sites[selected];
    city=updated;
    if (old && draft && old.count===city.sites[selected].count && old.reverse===city.sites[selected].reverse &&
        old.posts===city.sites[selected].posts && old.limit===city.sites[selected].limit && old.level===city.sites[selected].level) hud();
    else visit(selected);
  });
  visit(city.sites[city.last]?.owned ? city.last : 0);
  settle();
  setInterval(settle,1000);
})();
