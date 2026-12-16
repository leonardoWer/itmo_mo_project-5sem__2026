'use strict';

(() => {
  const N=Network, $=id=>document.getElementById(id);
  const demo=new URLSearchParams(window.location.search).has('demo');
  if (demo) document.documentElement.classList.add('demo');
  const key='night-city-v2-1';
  let city=N.create(), selected=-1, draft, result, powers=[], timer;
  const names=N.districts.map(d=>d.name);
  const levels=['I','II','III'];
  const labels={buy:'Купить район',post:'Второй пост',grid:'Сеть 4 кВт',bus:'Электробус D',level:'Нанять Льва',expert:'Нанять Марка'};
  const clock=h=>String(h).padStart(2,'0')+':00';
  const cash=n=>n.toLocaleString('ru-RU')+' ϟ';
  const icon=(i,staff=false)=>'<i class="portrait '+(staff?'worker':'')+'" style="--x:'+i*50+'%" aria-hidden="true"></i>';
  const button=(name,text,cls='',disabled=false)=>'<button data-do="'+name+'" class="'+cls+'" '+(disabled?'disabled':'')+'>'+text+'</button>';
  let saveFailed=false;
  function notify(message) {
    const warning='Не удалось сохранить город. Оставь вкладку открытой.';
    $('toast').textContent=saveFailed ? [message,warning].filter(Boolean).join(' ') : message;
    $('toast').hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>$('toast').hidden=true,4200);
  }
  try {
    const saved=!demo && JSON.parse(localStorage.getItem(key));
    if (saved?.sites?.length===3 && Number.isFinite(saved.cash)) city=saved;
  } catch { notify('Хранилище недоступно. Оставь вкладку открытой.'); }
  // Старые победы сохраняем отдельно. Новые требуют итоговой смены.
  if(city.victory && !city.finalResult) {
    city.previousVictory=city.victory;
    delete city.victory;
  }
  const trial=$('trial');
  let pausedAt,stage,pivot,answer,heat;
  function pending() {
    if(city.sites[0].posts===2 && !city.gridPassed) return 'grid';
    if(city.sites[1].owned && !city.heatPassed) return 'heat';
    if(N.qualified(city) && !N.won(city)) return 'final';
    return '';
  }
  const trialNames={grid:'Предел мощности',heat:'Диспетчер застрял',final:'Последняя ночь',done:'Городской контракт выполнен'};
  const act=(id,text)=>'<button data-trial="'+id+'">'+text+'</button>';
  function showTrial(name) {
    if(!name || trial.open) return;
    stage=name;pivot=0;answer=false;heat=null;pausedAt=Date.now();
    trial.showModal();drawTrial();
  }
  function drawTrial() {
    let html='';
    if(stage==='grid') {
      const {p,entries,steps}=Trials.simplex();
      const last=pivot===steps.length, step=steps[Math.min(pivot,steps.length-1)];
      const values=last?step.afterValues:step.beforeValues;
      const previous=pivot?steps[pivot-1].beforeValues:values;
      html='<p>Ася нашла допустимый план на двух постах. Брони фиксированы. Снижай счёт, сохраняя заряд каждого автобуса.</p>'+
        '<strong>Шаг '+pivot+' / '+steps.length+' · '+cash(last?step.after:step.before)+'</strong><div class="hours">'+
        p.tariffs.map((rate,h)=>'<div><b>'+clock(h)+'</b><small>'+rate+' ϟ/кВт·ч</small>'+
          entries.map((e,i)=>e.hour===h?'<p class="'+(values[i]!==previous[i]?'good':'')+'">'+e.bus+' · '+(values[i]!==previous[i]?previous[i]+' → ':'')+values[i]+' кВт</p>':'').join('')+
          '<small>'+values.reduce((sum,v,i)=>sum+(entries[i].hour===h?v:0),0)+' / 3 кВт</small></div>').join('')+'</div>'+
        (pivot===1?'<p>B перешёл из 02:00 в 00:00. Сэкономили 2 ϟ. В 01:00 ещё свободен 1 кВт.</p>':'')+
        (last?'<p>Перенесли 1 кВт A в 01:00. Симплекс остановился, потому что на этих бронях нет допустимого шага, снижающего счёт. Что мешает перенести туда ещё 1 кВт A?</p>'+
          act('post','Предел поста A')+act('network','Лимит общей сети')+act('battery','Ёмкость A'):
          act('next','Следующий шаг →'));
      if(answer) html+='<p class="good">Да. A получает 1 кВт, C берёт 2. При 4 кВт перенесём ещё 1 кВт A, и счёт снизится с 9 до 7 ϟ</p>'+act('pass','Утвердить расчёт');
    } else if(stage==='heat') {
      const cold=Trials.station(.5),hot=Trials.station(8);
      const a=cold.history[0], b=hot.history[0];
      html='<p>Вокзал · 24 пробы, охлаждение 0,95. Первый шаг ухудшает оценку на '+a.delta+'. Чтобы выйти из тупика, нужно принять этот шаг. Выбери температуру.</p>'+
        '<p>Шанс exp(−Δ/T) должен превысить бросок '+(a.random*100).toFixed(1)+'%. При T = 0,5 шанс '+(a.probability*100).toFixed(1)+'%, при T = 8 он '+(b.probability*100).toFixed(1)+'%.</p>'+
        act('cold','Оставить T = 0,5')+act('hot','Подстегнуть · T = 8');
      if(heat) html+=Trials.chart(heat)+'<p>Лучший счёт · '+cash(heat.best.cost)+'</p>'+
        (answer?'<p>Временное ухудшение принято. Что передать на исполнение после поиска?</p>'+act('last','Последний проверенный план')+act('best','Лучший допустимый план'):
          '<p class="warn">Холодный поиск отклонил шаг. Сравни шанс с броском и повтори.</p>');
    } else if(stage==='final') {
      html='<p>В двух депо выпуск подтверждён. В порту B задержался до 01:00, а A после объезда нужно 3 кВт·ч. В 02:00 C и D требуют по 2 кВт на один час. Сеть ограничена до 3 кВт.</p>'+
        '<p>Получишь 37 ϟ. Содержание стоит 2 ϟ. Оставь минимум 7 ϟ за эту смену. На поиск есть 8 проб, охлаждение 0,95.</p>'+
        '<label>Питание<select id="supply"><option value="0">Сеть 3 кВт</option><option value="1">4 кВт с генератором за 8 ϟ</option></select></label>'+
        '<label>Температура<select id="temp"><option value="8">8</option><option value="0.5">0,5</option></select></label>'+
        '<label>Заряд A в 00:00 и 01:00 · тарифы 2 и 6 ϟ<select id="split"><option value="1">1 и 2 кВт</option><option value="2">2 и 1 кВт</option></select></label>'+
        act('try','Проверить выпуск')+'<div id="analysis"></div>';
    } else {
      const r=city.finalResult;
      html='<p class="good">12 автобусов на линии · '+city.victory.route+'</p>'+schedule(r.entries,Trials.port(.5,true).p)+
        '<p>Твой счёт '+cash(r.cost)+' · симплекс '+cash(r.benchmark)+'</p><h3>37 − '+r.cost+' − 8 − 2 = +'+cash(r.income)+'</h3>'+
        '<p>Касса при победе '+cash(city.victory.cash)+' · смен по городу '+city.victory.shifts+'</p>'+
        '<p>Отжиг добавил бронь A в 00:00. Симплекс перенёс туда 2 кВт. Резерв обеспечил одновременную зарядку C и D.</p>'+act('close','К сводке компании');
    }
    trial.innerHTML='<small>НОЧНАЯ СМЕНА / '+({grid:'01',heat:'02',final:'03',done:'ИТОГИ'})[stage]+'</small><h2 id="trial-title">'+trialNames[stage]+'</h2>'+html+
      '<p id="feedback" role="status" class="warn"></p>'+(stage==='done'?'':act('close','Вернуться в депо'));
    trial.scrollTop=0;
  }
  trial.addEventListener('close',()=>{
    for(const s of city.sites) if(s.active) s.next+=Date.now()-pausedAt;
    save();visit(stage==='done'?-1:selected);
  });
  trial.addEventListener('click',e=>{
    const action=e.target.dataset.trial;
    if(!action) return;
    if(action==='close') return trial.close();
    if(action==='next') pivot++;
    if(action==='network') answer=true;
    if(action==='post'||action==='battery'||action==='last') {
      $('feedback').textContent=action==='last'?'Последняя проба может быть дороже или отклонена. Какой план поиск хранит отдельно?':
        action==='post'?'Пост A выдаёт 1 из 2 кВт. Проверь сумму по часу.':'Общий заряд A при переносе не изменится. Проверь нагрузку в 01:00.';
      return;
    }
    if(action==='cold'||action==='hot') {
      heat=Trials.station(action==='hot'?8:.5);answer=heat.history[0].accepted;
    }
    if(action==='pass'||action==='best') {
      if(action==='pass') city.gridPassed=true;
      else {
        city.heatPassed=true;
        const s=city.sites[1];
        if(!s.active && s.count===2) Object.assign(s,{temperature:8,cooling:.95,anchor:-1});
      }
      return trial.close();
    }
    if(action==='try') {
      const t=Number($('temp').value), reserve=$('supply').value==='1';
      const r=Trials.check(t,reserve,Number($('split').value));
      if(r.error) {
        $('feedback').textContent=r.error;
        $('analysis').innerHTML=Trials.chart(Trials.port(t,reserve).run);
        $('feedback').scrollIntoView({block:'nearest'});return;
      }
      if(!N.finish(city,r)) return trial.close();
      save();stage='done';
    }
    drawTrial();
  });
  function save() {
    if(!city.victory && N.won(city)) city.victory={
      route:city.sites.every(s=>s.level===3 && s.standby)?'Автоматизация':'Заявки города',
      cash:city.cash, shifts:city.sites.reduce((v,s)=>v+s.ticks,0)
    };
    if (demo) return;
    try {
      localStorage.setItem(key,JSON.stringify(city));
      saveFailed=false;
    } catch {
      saveFailed=true;
      notify('');
    }
  }

  const expanded=()=>city.expanded || city.sites.slice(1).some(s=>s.owned) ||
    (city.sites[0].count===4 && city.sites[0].active);
  const opening=()=>selected===0 && city.sites[0].count===2 && !city.sites[0].active;
  function objective() {
    const home=city.sites[0];
    if(pending()) return [-1,trialNames[pending()],0];
    if (N.won(city)) return [-1,'Городской контракт выполнен',0];
    if (!expanded()) {
      if (home.count===2) return [0,home.active?'Завершить три смены · '+home.ticks+'/3':'Выбрать очередь для A и B',0];
      if (!home.active) return [0,home.incident?'Восстановить выпуск':'Проверить новый план',0];
      if(home.count===4) return [0,'Выпустить четыре рейса',0];
      const key=home.posts===1?'post':home.limit===3?'grid':'bus';
      return [0,labels[key],N.quote(home,key)];
    }
    const s=city.sites.find(x=>x.incident) || city.sites.find(x=>x.owned&&!x.active);
    if (s) return [s.id,s.incident?'Восстановить работу':'Запустить автопилот',0];
    if(city.sites.every(x=>x.count===4)) {
      const area=city.sites.find(x=>(x.contracts||0)<2);
      if(area) return [area.id,'Заявки '+(area.contracts||0)+'/2 или полная автоматизация',0];
    }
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
      +'<div class="wallet"><b>ϟ</b><strong>'+city.cash.toLocaleString("ru-RU")+'</strong><small>+'+earning+' за цикл</small></div>'
      +'<div class="goal"><small>ЦЕЛЬ '+(id>=0?' / '+names[id]:'')+'</small><strong>'+task+(price?' · '+cash(price):'')+'</strong>'
      +(price?'<progress max="'+price+'" value="'+Math.min(city.cash,price)+'"></progress>':'')+'</div>'
      +'<div class="score"><small>ПАРК</small><strong>'+total+' / '+(expanded()?12:4)+'</strong></div><div class="pace">'+button('speed','×'+(city.sites[0].speed||1),'quiet')+
      (city.sites.some(s=>s.active)?button('skip','До выплаты ›','quiet'):'')+'</div>'+button('help','?','quiet');
  }

  function status(s) {
    if (!s.owned) return cash(N.districts[s.id].price);
    if (s.incident) return 'Сбой · выехать';
    if (!s.active) return 'Настроить';
    return '+'+cash(s.rate)+' · <span data-clock="'+s.id+'"></span>';
  }
  function map() {
    const done=city.sites.filter(s=>s.active && s.level===3 && s.standby).length;
    $('city').innerHTML='<section class="atlas"><div class="map-title"><small>НОЧНАЯ СМЕНА / ГОРОД</small><h1>'+(N.won(city)?'Город работает!':'Городская сеть')+'</h1></div>'
      +city.sites.map(s=>button('visit:'+s.id,'<b>'+(s.incident?'!':s.owned?'0'+(s.id+1):'+')+'</b><span>'+names[s.id]+'<small>'+status(s)+'</small></span>',
        'pin point'+s.id+(s.incident?' fault':s.active?' running':s.owned?' ready':''))).join('')
      +'<div class="legend"><div><small>АВТОПИЛОТ III</small><h2>'+done+' / 3</h2></div><p>'+(N.won(city)?'Все 12 автобусов на линии. Город продлил контракт.':
        city.sites.some(s=>s.incident)?'Красный знак на карте · открой район и восстанови доход.':
        !city.sites[0].ticks&&!city.sites[0].active?'Начни с Литейного депо. Настрой поиск и подай ток на два автобуса.':
        'Выведи 12 автобусов. Развивай автопилот или выполняй заявки.')+'</p>'+button('help','Как играть','quiet')+'</div></section>'+summary();
  }

  function offer(s,k,copy) {
    const price=N.quote(s,k);
    if (price===null) return '';
    if (['post','grid','bus'].includes(k)) {
      const after={...s};
      N.buy({cash:price},after,k);
      const old=N.solve(s), next=N.solve(after);
      const change=next.rate-(s.active?s.rate:old.rate);
      copy+=' · '+(next.rate>0 && !next.plan.deficit ? 'доход '+cash(next.rate)+(!old.plan.deficit?' ('+(change>=0?'+':'')+change+')':'')+' за цикл'+(change>0&&!old.plan.deficit?' · окупится за '+Math.ceil(price/change)+' смен':'') :
        'потребуется новая настройка поиска');
    }
    return '<div class="offer"><span><strong>'+labels[k]+'</strong><small>'+copy+'</small></span>'
      +button('buy:'+k,cash(price),'cost',city.cash<price)+'</div>';
  }

  function orderCard(s) {
    if(s.count<3) return '';
    const stats='<p>Выполнено заявок · '+(s.contracts||0)+'/2</p>';
    if(s.order) return '<div class="order"><small>ЗАЯВКА ПРИНЯТА</small><p>До выплаты нельзя менять оборудование и график. В резерве '+cash(s.order.reserve)+'.</p>'+stats+'</div>';
    if(!s.active) return stats;
    const backup=s.id===2 && s.count===4?N.preview(s,true):null;
    const o=N.preview(s), reserve=Math.max(0,-o.bad);
    return '<div class="order"><small>ЗАЯВКА НА ОДНУ НОЧЬ</small><h3>'+o.name+'</h3>'+
      '<p>По графику +'+cash(o.reward)+'. Риск '+o.risk*100+'% · '+o.event+'.</p>'+
      '<p class="'+(o.bad<0?'warn':'good')+'">При сбое '+(o.bad>=0?'+':'')+cash(o.bad)+' · в среднем '+cash(+o.expected.toFixed(2))+'</p>'+
      '<details><summary>План на случай сбоя</summary>'+schedule(o.plan.entries,o.p)+
      '<p>'+(o.plan.deficit?'Не хватает '+o.plan.deficit+' кВт·ч. Штраф '+cash(o.fine)+'.':
      'Из премии вычитается перерасход относительно '+cash(N.solve(s).goal)+'. Новый счёт '+cash(o.plan.cost))+'</p></details>'+
      button('order',reserve?'Принять · залог '+cash(reserve):'Принять заявку','primary',city.cash<reserve)+
      (backup?'<hr><h3>Резервный генератор</h3><p>Ещё 1 кВт при сбое. Аренда 8 ϟ из премии даже без сбоя. Худший исход '+cash(Math.min(backup.bad,backup.reward))+' · в среднем '+cash(+backup.expected.toFixed(2))+'</p>'+
        button('order:backup','Принять с резервом','quiet',city.cash<Math.max(0,-backup.bad)):'')+
      '<small>Без заявки останется обычная выплата. Залог возвращается при успехе.</small>'+stats+'</div>';
  }
  function specialty(s) {
    if(s.count<3 || s.order) return '';
    return '<div class="order"><h3>Старший смены</h3><p>Бесплатный выбор перед запуском. Смена старшего остановит выпуск до пересчёта.</p>'+
      [['service','Механик · −1 к содержанию'],['search','Диспетчер · +24 пробы']].map(([id,label])=>
        button('role:'+id,label,s.specialist===id?'chosen':'quiet',s.specialist===id)).join('')+'</div>';
  }
  function audit(s) {
    if(s.posts!==2 || s.count!==3) return '';
    const p=N.problem({...s,anchor:-1}), peak=N.districts[s.id].peak;
    const [cheap,high]=[0,1,2].filter(h=>h!==peak).sort((a,b)=>p.tariffs[a]-p.tariffs[b]);
    const slots=[['C',peak,0],['A',cheap,0],['B',high,0],['B',cheap,1],['A',peak,1]]
      .map(([bus,hour,post])=>({bus,hour,post}));
    const low=Depot.evaluate({...p,limit:3},slots), highPlan=Depot.evaluate({...p,limit:4},slots);
    const step=low.trace.find(x=>x.phase===2 && x.before>x.after);
    const movement=step?slots.map((e,i)=>step.beforeValues[i]===step.afterValues[i]?'':e.bus+' в '+clock(e.hour)+' · '+step.beforeValues[i]+' → '+step.afterValues[i]+' кВт').filter(Boolean).join(', '):'';
    const delta=low.cost-highPlan.cost;
    return '<section class="order"><small>АСЯ / ОПЫТ С СЕТЬЮ</small><h3>Как использовать ещё 1 кВт?</h3>'+
      '<p>Пробный план на двух постах. При 3 кВт счёт '+cash(low.cost)+'.</p>'+schedule(low.entries,p)+
      '<p>Кто может взять ещё 1 кВт в '+clock(peak)+' при лимите 4 кВт на тех же бронях?</p>'+
      ['A','B','C'].map(id=>button('predict:'+id,id,'quiet')).join(' ')+
      '<div id="prediction" hidden><p id="why"></p>'+schedule(highPlan.entries,p)+
      '<p>Счёт '+cash(low.cost)+' → '+cash(highPlan.cost)+' После содержания выгода '+cash(delta-1)+' за ночь.'+
      (delta>1?' Окупаемость сети · '+Math.ceil(11/(delta-1))+' ночей.':' Сеть нужна для D.')+'</p>'+
      (step?'<p>Шаг симплекс-метода при 3 кВт. '+movement+'. Счёт '+cash(step.before)+' → '+cash(step.after)+' Брони прежние, меняются только мощности.</p>':'')+'</div></section>';
  }
  function summary() {
    return '<section class="paper ledger"><h2>'+(N.won(city)?'Городской контракт выполнен':'Сводка компании')+'</h2>'+
      (city.victory?'<p class="good">Первая победа · '+city.victory.route+' · касса '+cash(city.victory.cash)+' · смен по всем районам '+city.victory.shifts+'</p>':'')+
      '<p>Выпусти 12 автобусов. Для допуска к финалу нужно автоматизировать три района или выполнить по две заявки в каждом.</p>'+
      city.sites.filter(s=>s.owned).map(s=>'<p><b>'+names[s.id]+'</b> · смен '+s.ticks+' · доход '+cash(s.income||0)+' · упущено '+cash(s.lost||0)+' · заявки '+(s.contracts||0)+'/2</p>').join('')+
      '<small>Упущенная прибыль считается относительно контрольного расписания. Доход указан до покупки техники и оплаты поиска.</small></section>';
  }

  function staff(s) {
    if (s.count===2 && !s.id) return '<aside class="equipment mentor"><div class="person">'+icon(0,true)+'<div><small>ЭНЕРГЕТИК</small><h2>Ася</h2></div></div><p>'+
      (s.active?'Две машины успевают. После третьего выпуска нам передадут ещё один автобус. Проверим, хватит ли места.':
      'За оба рейса получим 10 ϟ. Каждый час пост обслуживает одну машину. Кому отдать дешёвый час, если A нужно вдвое больше энергии?')+
      '</p><hr><small>СЛЕДУЮЩАЯ ПОКУПКА</small><h3>Второй пост · 9 ϟ</h3><p>Откроется с третьим автобусом.</p></aside>';
    const advice=s.order?'Заявка принята. Дождёмся утреннего расчёта.':
      s.missed && s.active?'Теряем '+cash(s.missed)+' за ночь. Предлагаю пересчитать очередь.':
      s.level===3 && s.active && s.standby?'Я подготовил запасной график. При смене тарифа переключусь сам.':
      s.level===2?'Я проверю ещё один старт с дешёвого часа. Сравним с исходным планом.':
      s.limit===3 && s.posts===2?'Смотри опыт под пультом. Хватит ли 3 кВт на обе машины?':
      s.id===1?'Экспресс не ждёт. Проверь, что будет, если A вернётся в два.':
      s.id===2?'У парома C и D нужен один и тот же час. Проверь резерв сети.':'Сначала оставь место тем, у кого короткое окно.';
    const titles=['Ася · энергетик','Лев · механик','Марк · диспетчер'];
    const skill=[24,48,72].map((n,i)=>(n+(s.specialist==='search'?24:0))+' проб на старт. '+[
      'Расчёт кВт симплексом.','Второй старт с дешёвого часа.','Проверка всех часов A и автоматическая смена тарифа.'
    ][i]);
    return '<aside class="equipment"><h2>Развитие</h2><div class="person">'+icon(s.level-1,true)+'<div><small>КОМАНДА '+levels[s.level-1]+'</small><h3>'+titles[s.level-1]+'</h3><p>'+skill[s.level-1]+'</p></div></div><p class="advice">'+advice+'</p>'
      +(s.count===2?'<p>После третьей выплаты прибудет C и откроются улучшения.</p>':'')
      +offer(s,'post','Ещё одно место в каждом часу')+offer(s,'grid','Два поста по 2 кВт одновременно')
      +offer(s,'bus','Ещё один рейс в час прибытия C')+offer(s,'level',skill[1])+offer(s,'expert',skill[2])
      +(s.count===3 && (s.posts<2 || s.limit<4)?'<small>Для D нужны второй пост и 4 кВт. Покупка автобуса стоит 16 ϟ</small>':'')
      +orderCard(s)+specialty(s)+'<small>Покупка останавливает автопилот до проверки нового плана.</small></aside>';
  }
  function location(s) {
    const d=N.districts[s.id];
    const note=demo?'Зарядите обе машины к 03:00':!s.id&&!expanded() ? (s.count===2?'Выпусти оба рейса к 03:00. Сравни прибыль двух очередей.':'Подготовь два поста и сеть 4 кВт для четвёртого рейса.') : d.note;
    const scene='<div class="scene-city district'+s.id+'"><div><small>'+(expanded()?'РАЙОН 0'+(s.id+1):'СМЕНА '+(s.ticks+1))+' / '+(s.owned?s.posts+(s.posts===1?' пост · ':' поста · ')+s.limit+' кВт':'Участок свободен')+'</small><h1>'+d.name+'</h1><p>'+note+'</p></div></div>';
    if (!s.owned) {
      $('city').innerHTML='<section class="property">'+scene+'<div class="paper"><h2>Новый филиал</h2><p>Два автобуса, один пост, сеть 3 кВт и энергетик Ася. Оплата первых двух рейсов '+cash(d.pay)+'.</p><p>Тарифы по часам · '+d.rates.join(' / ')+' ϟ за кВт·ч</p>'+offer(s,'buy',city.cash<d.price?'Накопи ещё '+cash(d.price-city.cash):'Средства готовы')+'</div></section>';
      return;
    }
    const p=N.problem(s);
    const milestones=[['Первый выпуск',s.ticks>0],['Рейс C',s.count>=3],['Два поста',s.posts===2],['4 кВт',s.limit===4],['Рейс D',s.count===4]];
    $('city').innerHTML='<div class="district">'+scene+
      '<div class="road">'+milestones.map(([t,done])=>'<span class="'+(done?'complete':'')+'">'+(done?'✓ ':'')+t+'</span>').join('')+'</div>'+
      (expanded() && !s.id && !city.sites[1].owned && !city.sites[2].owned ? '<div class="invitation"><div><small>НОВЫЙ КОНТРАКТ</small><h2>Вокзал ищет оператора</h2><p>Твоё депо продолжит работу. Посмотри, где можно открыть филиал за 35 ϟ</p></div>'+button('map','Посмотреть предложение','primary')+'</div>':'')+
      (N.won(city)?'<div class="invitation"><h2>12 рейсов на линии. Город продлил контракт.</h2>'+button('map','Итоги','primary')+'</div>':'')+
      (s.report?'<div class="receipt">'+s.report+'</div>':'')+
      (s.incident?'<div class="incident"><b>!</b><div><strong>Доход остановлен</strong><p>'+s.incident+'</p></div></div>':'')
      +'<div class="fleet-row">'+p.buses.map((b,i)=>'<div>'+icon([1,0,2,1][i])+'<span><strong>'+b.id+' · '+b.need+' кВт·ч</strong><small>'+clock(b.arrival)+' - '+clock(b.departure)+'</small></span></div>').join('')+'</div>'
      +'<div class="workshop"><section class="paper" id="console"></section>'+staff(s)+'</div>'+audit(s)+'</div>';
    if (draft && opening()) lesson();
    else if (draft) panel();
    else $('console').innerHTML='<small class="good">АВТОПИЛОТ ВКЛЮЧЁН</small><h2>+'+cash(s.rate)+' через <span data-clock="'+s.id+'"></span></h2>'
      +'<p>'+(s.count===2?'До прибытия C · выплат осталось '+(3-s.ticks):s.level===3?'Команда проверяет новый тариф автоматически.':'До смены тарифа · выплат осталось '+(5-s.ticks%5))+'</p>'
      +'<small>В эту ночь · '+cash(s.rate)+' прибыли. Всего за смены · '+cash(s.income||0)+'</small>'
      +'<div class="trip"><span>Депо</span><i data-bus="'+s.id+'"></i><span>Линия</span></div>'
      +'<div class="arrival-bar"><i data-progress="'+s.id+'"></i></div>'
      +'<p>Ночь '+(s.ticks+1)+' · <b data-hour></b> · 06:00 расчёт</p>'
      +(s.missed?'<p class="warn">Переплата '+cash(s.missed)+' каждую ночь. Проверь расписание.</p>':'')
      +schedule(s.entries,p)+(s.standby?'<details><summary>Запасной план на смену тарифа</summary>'+schedule(s.standby,N.problem({...s,reverse:!s.reverse}))+'</details>':'')+button('edit','Перенастроить','quiet',!!s.order);
  }
  function schedule(entries,p) {
    return '<div class="hours">'+p.tariffs.map((t,h)=>'<div><strong>'+clock(h)+'</strong><small>'+t+' ϟ/кВт·ч</small>'+entries.filter(e=>e.hour===h).map(e=>'<p>'+e.bus+' · '+e.power+' кВт</p>').join('')+'</div>').join('')+'</div>';
  }
  function select(key,label,values,format) {
    return '<label>'+label+'<select id="'+key+'">'+values.map(x=>'<option value="'+x+'" '+(draft[key]===x?'selected':'')+'>'+format(x)+'</option>').join('')+'</select></label>';
  }
  function lesson() {
    const alternatives=[0,1].map(anchor=>N.solve({...draft,anchor}));
    const choice=draft.anchor;
    $('console').innerHTML='<small>01 / ОЧЕРЕДЬ НА ПОСТ</small><h2>Кто зарядится первым?</h2>'
      +'<p>00:00 · '+cash(3)+' за кВт·ч &nbsp; / &nbsp; 01:00 · '+cash(1)+' за кВт·ч</p>'
      +'<div class="queues">'+alternatives.map((r,i)=>button('queue:'+i,
        '<small>00:00 → 01:00</small><strong>'+(i?'B → A':'A → B')+'</strong><span>'+(demo?'Зарядка ':'Счёт ')+cash(r.plan.cost)+(demo?'':' · прибыль '+cash(r.rate))+'</span>',choice===i?'chosen':'')).join('')+'</div>'
      +(choice===-1?'<p class="dim">Выбери порядок зарядки. До запуска решение можно менять.</p>':
        '<p class="'+(choice?'good':'warn')+'">'+(choice?'A берёт 2 кВт·ч в дешёвый час. Расходы снизились с 7 до 5 ϟ':'Оба успеют, но на A уйдёт 6 ϟ. Проверь другую очередь.')+'</p>');
    if (demo) {
      const fleet=document.querySelector('.fleet-row');
      fleet.before(demoWallet(city.cash,alternatives,choice));
      const buses=alternatives[0].p.buses;
      [...fleet.children].forEach((card,i)=>{
        const bus=buses[i];
        card.querySelector('span').innerHTML='<strong>Автобус '+bus.id+'</strong>'+
          '<span class="energy-need">Нужно '+bus.need+' кВт·ч</span>'+
          '<small class="energy-state">'+clock(bus.arrival)+' - '+clock(bus.departure)+'</small>';
      });
      $('console').querySelector('p:last-child').textContent=choice<0?'Выберите очередь':
        choice?'Дешёвый час достался A · Экономия 2 ϟ':'На зарядку A уйдёт 6 ϟ · Попробуйте поменять очередь';
    }
    if(choice<0) return;
    result=alternatives[choice];
    powers=result.plan.entries.map(()=>0);
    $('console').innerHTML+='<hr><small>02 / МОЩНОСТЬ</small><h2>Дай ток обоим автобусам</h2><p>За час 1 кВт даёт 1 кВт·ч. Нужно ровно столько, сколько указано на карточках.</p>'+
      '<div class="queues">'+[0,1].map(h=>{
        const i=result.plan.entries.findIndex(e=>e.hour===h);
        const bus=result.plan.entries[i].bus;
        return '<div><b>'+clock(h)+' · '+bus+'</b><div class="switches">'+[0,1,2].map(n=>button('power:'+i+'-'+n,n+' кВт',n?'':'chosen')).join('')+'</div><small id="load'+h+'"></small></div>';
      }).join('')+'</div><div id="balance" aria-live="polite"></div>'+button('apply','Выпустить на линию','primary');
    if (demo) $('console').querySelector('h2:last-of-type + p').textContent='За час 1 кВт даёт 1 кВт·ч';
    balance();
  }

  function compareSearch(p,seed) {
    // Одинаковый генератор и начальный план, отличается только температура.
    const [cold,hot]=[.5,8].map(temperature=>Depot.search(p,seed,{temperature,cooling:.95,attempts:24}));
    const i=cold.history.findIndex((a,k)=>{
      const b=hot.history[k];
      return b && a.delta>0 && a.accepted!==b.accepted && a.random===b.random && a.delta===b.delta;
    });
    const describe=r=>r.best.deficit?'не хватает '+r.best.deficit+' кВт·ч':cash(r.best.cost);
    const a=cold.history[i],b=hot.history[i];
    return '<details class="experiment"><summary>Опыт · всегда ли помогает нагрев?</summary>'+
      '<p>По 24 пробы с охлаждением 0,95. Стартовые брони и случайные числа одинаковые.</p>'+
      (a?'<p>Шаг '+(i+1)+' · ухудшение на '+a.delta+'. Бросок '+(a.random*100).toFixed(1)+'%. Шанс в холодном поиске '+(100*a.probability).toFixed(1)+'%, в горячем '+(100*b.probability).toFixed(1)+'%. Только горячий принимает ход.</p>':'')+
      '<p>Лучший план при T = 0,5 · '+describe(cold)+'<br>При T = 8 · '+describe(hot)+'</p>'+
      '<p>'+(cold.best.score<hot.best.score?'Горячий поиск потратил попытки на обход. При том же лимите холодный нашёл лучший план.':
      cold.best.score>hot.best.score?'Принятое ухудшение изменило маршрут поиска. Лучший результат хранится отдельно.':'Итог одинаковый. Доплачивать за повтор этого поиска незачем.')+'</p></details>';
  }
  function panel() {
    if (draft.id===1 && draft.count===2) draft.anchor=-1;
    result=N.solve(draft);
    const {p,plan,goal,run,ok,pay,upkeep,rate}=result;
    const trial=city.sites[selected];
    const fee=(trial.searches||0)>=2?1:0;
    const previous=trial.lastCost;
    const test=run.seed===6 || (draft.id===1 && draft.count===2);
    const example=test ? compareSearch(p,run.seed) : '';
    const free=2-Math.min(2,trial.searches||0);
    const express=draft.id===1 && draft.count===2;
    const hint=express?'Сравни нагрев при одинаковом охлаждении. Чтобы преодолеть дорогой промежуточный ход, удержи высокую температуру дольше.':p.pin && plan.deficit ? 'Приоритет A занимает пост даже при 0 кВт. Попробуй освободить час прибытия C.' :
      'Перенеси A на самый дешёвый доступный час. Сравни T = 0,5 и 8 при охлаждении 0,8.';
    const worse=run.history.find(h=>h.delta>0 && h.accepted) || run.history.find(h=>h.delta>0);
    const old=Depot.evaluate(p,run.initial);
    powers=plan.entries.map(e=>draft.level<2?0:
      draft.entries?.find(old=>old.bus===e.bus && old.hour===e.hour)?.power ?? 0);
    $('console').innerHTML='<small>01 / ОТЖИГ</small><h2>Ориентир · '+cash(goal)+'</h2>'
      +'<p>Отжиг меняет очередь. '+(express?'Чтобы выйти из тупика, поиск может временно принять более дорогой план.':'Приоритет удерживает место A даже при нулевой мощности.')+' Чем выше температура и ближе коэффициент охлаждения к 1, тем чаще поиск пробует дорогие ходы.</p>'
      +'<div class="controls">'+select('temperature','Температура',[.5,2,4,8],String)+select('cooling','Охлаждение',[.6,.8,.95],String)
      +(express?'<small>Экспресс · ручная бронь недоступна. Настрой отжиг.</small>':select('anchor','Приоритет A',[-1,0,1,2],v=>v===-1?'Свободно':clock(v)))+'</div>'
      +'<div class="actions">'+button('run','Пересчитать · '+(fee?'1 ϟ':'бесплатно'),'quiet',fee>city.cash)+
      button('heat','Подстегнуть · T 8','quiet',fee>city.cash)+'</div>'+
      '<small>Бесплатных пересчётов до выплаты · '+free+'. Далее 1 ϟ за запуск. Подстегнуть задаёт T = 8 и охлаждение 0,95. Текущий план действует до пересчёта.</small>'+
      (previous!=null?'<p>Прошлый счёт '+cash(previous)+' · сейчас '+cash(plan.cost)+'</p>':'')
      +'<p class="'+(ok?'good':'warn')+'">'+(plan.deficit?'Дефицит '+plan.deficit+' кВт·ч. Сними конфликтующую бронь или добавь пост.':
        'Энергия · '+(old.deficit?'был дефицит':cash(old.cost))+' → '+cash(plan.cost)+(ok?' · бюджет соблюдён':(express?' · теряем 5 ϟ за цикл. Измени температуру и охлаждение.':' · попробуй поднять T или закрепить A в другой час.')))+'</p>'
      +example
      +(!ok?'<details><summary>Что можно изменить?</summary><p>'+hint+'</p></details>':'')
      +'<details><summary>Как сработал поиск · '+run.history.length+' ходов</summary><p>Чем ближе охлаждение к 1, тем дольше сохраняется высокая температура. Симплекс пересчитывает цену каждой перестановки.</p>'
      +(worse?'<p>Ход '+(run.history.indexOf(worse)+1)+' · Δ +'+worse.delta+', T '+worse.temperature.toFixed(2)+'. Шанс '+(worse.probability*100).toFixed(1)+'%, бросок '+(worse.random*100).toFixed(1)+'%. Ход '+(worse.accepted?'принят':'отклонён')+'. Оценка учитывает недозаряд.</p>':'')
      +Trials.chart(run)
      +'<p>Первый запуск · '+cash(result.original.best.cost)+'. Лучший план сохраняется отдельно.</p></details>'
      +'<hr><small>02 / СИМПЛЕКС</small><h2>Распредели мощность</h2><p>'+(draft.level>=2?'Команда сохранила кВт совпавших броней. ':'')+'Дай каждому рейсу нужный заряд. Один пост выдаёт до 2 кВт за час. Начни с дешёвого часа.</p>'
      +'<div class="actions">'+button('delegate','Поручить Асе','quiet',!!plan.deficit)+button('restore','Штатный план','quiet')+'</div>'
      +'<div class="hours">'+p.tariffs.map((t,h)=>'<div><strong>'+clock(h)+'</strong><small>'+t+' ϟ/кВт·ч</small>'+plan.entries.map((e,i)=>e.hour===h?'<label>'+e.bus+'<select aria-label="'+e.bus+' '+clock(h)+' кВт" data-power="'+i+'">'+[0,1,2].map(n=>'<option value="'+n+'">'+n+' кВт</option>').join('')+'</select></label>':'').join('')+'<small id="load'+h+'"></small></div>').join('')+'</div>'
      +'<div id="balance" aria-live="polite"></div><p>Рейсы '+cash(pay)+' − энергия '+cash(plan.cost)+' − содержание '+cash(upkeep)+' · прогноз команды '+cash(rate)+'</p>'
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
    const ready=forecast.every(b=>b.total===b.need) && result.pay-bill-result.upkeep>0 &&
      p.tariffs.every((_,h)=>entries.filter(e=>e.hour===h).reduce((a,e)=>a+e.power,0)<=p.limit);
    document.querySelectorAll('.fleet-row>div').forEach((el,i)=>{
      const b=forecast[i];
      el.classList.toggle('charged',b.total===b.need);
      if(demo) {
        el.querySelector('.energy-state').textContent='По плану '+b.total+' из '+b.need+' кВт·ч';
        return;
      }
      el.querySelector('strong').textContent=b.id+' · '+b.total+'/'+b.need+' кВт·ч';
    });
    const apply=document.querySelector('[data-do="apply"]');
    apply.disabled=!ready;
    document.querySelectorAll('[data-power]').forEach(el=>el.value=powers[Number(el.dataset.power)]);
    const issue=forecast.find(b=>b.total!==b.need);
    apply.textContent=result.plan.deficit?'Сначала исправь брони':issue?issue.id+' · '+(issue.total<issue.need?'добавь ':'убери ')+Math.abs(issue.need-issue.total)+' кВт·ч':
      !ready?'Проверь сеть и прибыль':opening()?'Выпустить на линию':'Включить автопилот';
    if(demo) {
      $('balance').textContent=ready?'Оба автобуса готовы к выезду':'';
      return;
    }
    $('balance').innerHTML=forecast.map(b=>'<b class="'+(b.total===b.need?'good':b.total>b.need?'bad':'')+'">'+b.id+' '+b.total+'/'+b.need+'</b>').join(' ')+' · Счёт '+cash(bill)+
      (ready?'<p><b>К утру +'+cash(result.pay-bill-result.upkeep)+'</b>'+
      (bill>result.goal?' · переплата '+cash(bill-result.goal)+' за ночь':' · цель достигнута')+'</p>':'');
  }
  function clocks() {
    document.querySelectorAll('[data-progress]').forEach(el=>{
      const site=city.sites[el.dataset.progress];
      const percent=Math.max(0,100-100*(site.next-Date.now())*(site.speed||1)/N.period);
      const phase=document.querySelector('[data-hour]');
      if(phase) phase.textContent=clock(Math.min(5,Math.floor(percent*.06)))+(percent<50?' зарядка':' на линии');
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
    const task=pending();
    if(task || N.won(city)) $('city').insertAdjacentHTML('afterbegin','<div class="invitation mission"><strong>'+trialNames[task||'done']+'</strong>'+button('trial',task?'Начать испытание':'Итоги','primary')+'</div>');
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
  // В показе завершаем ровно одну смену и оставляем итог до перезапуска слайда
  function demoTrip(site) {
    const panel=$('console');
    const problem=N.problem(site);
    const cost=site.entries.reduce((sum,e)=>sum+e.power*problem.tariffs[e.hour],0);
    const plan=schedule(site.entries,problem);
    panel.innerHTML='<small>ПЕРВАЯ СМЕНА</small><h2>Автобусы выходят на линию</h2>'+
      '<div class="trip"><span>Депо</span><i></i><span>Линия</span></div>'+plan;
    const bus=panel.querySelector('.trip i');
    const duration=2000;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bus.animate([{left:'12%'},{left:'81%'}],{duration,fill:'forwards'});
    }
    setTimeout(()=>{
      const {earned}=N.tick(city,site.next);
      showDemoReport('<small>ЛИТЕЙНОЕ · ОТЧЁТ ЗА СМЕНУ · 06:00</small><h2 class="good">Оба автобуса на линии</h2>'+
        plan+'<p>Выручка · '+cash(result.pay)+'</p><p>Зарядка · '+cash(cost)+'</p>'+
        '<h2 class="good">Прибыль +'+cash(earned)+'</h2>');
      document.querySelector('.lab .paper').prepend(demoWallet(city.cash));
    },duration);
  }
  function settle() {
    if (demo) return;
    if(trial.open) return;
    const oldTask=pending();
    const {earned,changes}=N.tick(city,Date.now());
    if (earned) {
      save();
      if (changes.includes(selected)) visit(selected);
      else if (selected<0 || !city.sites[selected].owned) render();
      else {
        hud();
        document.querySelectorAll('.cost').forEach(b=>b.disabled=city.cash<N.quote(city.sites[selected],b.dataset.do.split(':')[1]));
        if (!draft) {
          const open=[...document.querySelectorAll('#city details[open]')].map(e=>e.querySelector('summary').textContent);
          const prediction=$('prediction')&&!$('prediction').hidden?$('why').textContent:null;
          location(city.sites[selected]);
          document.querySelectorAll('#city details').forEach(e=>e.open=open.includes(e.querySelector('summary').textContent));
          if(prediction && $('prediction')) {$('prediction').hidden=false;$('why').textContent=prediction;}
        }
      }
      if(oldTask!==pending()) {render();if(pending()==='final') showTrial('final');}
      if(changes.length) notify('Нужен новый план · '+changes.map(i=>names[i]).join(', '));
      else $('hud').querySelector('.wallet').classList.add('paid');
    }
    clocks();
  }
  document.addEventListener('change',e=>{
    if (!draft) return;
    if (e.target.dataset.power!==undefined) {
      powers[Number(e.target.dataset.power)]=Number(e.target.value);
      balance();
    } else if (['temperature','cooling','anchor'].includes(e.target.id)) {
      notify('Нажми «Пересчитать», чтобы применить новые настройки.');
    }
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-do]');
    if (!b) return;
    const [action,arg]=b.dataset.do.split(':');
    const before=city.sites[selected]?.ticks;
    settle();
    if(before!==city.sites[selected]?.ticks && !b.isConnected) return;
    const s=city.sites[selected];
    if((action==='run'||action==='heat') && draft && !opening()) {
      const fee=(s.searches||0)>=2?1:0;
      if(city.cash<fee) return notify('Для пересчёта нужен 1 ϟ. Верни штатный план.');
      city.cash-=fee;
      s.searches=(s.searches||0)+1;
      s.lastCost=result.plan.deficit?null:result.plan.cost;
      draft.temperature=action==='heat'?8:Number($('temperature').value);
      draft.cooling=action==='heat' ? .95:Number($('cooling').value);
      draft.anchor=$('anchor')?Number($('anchor').value):-1;
      if(!s.active) Object.assign(s,{temperature:draft.temperature,cooling:draft.cooling,anchor:draft.anchor});
      save();hud();panel();return;
    }
    if(action==='restore' && draft) {
      Object.assign(draft,{temperature:.5,cooling:.8,anchor:-1});
      panel();return;
    }
    if(action==='delegate' && draft) {
      powers=result.plan.entries.map(e=>e.power);balance();return;
    }
    if (action==='queue' && opening()) {
      if(draft.anchor===Number(arg)) return;
      draft.anchor=Number(arg);location(s);
      if(draft.anchor>=0) $('console').scrollIntoView({block:'nearest'});
      return;
    }
    if (action==='power' && opening()) {
      const [i,n]=arg.split('-').map(Number);
      powers[i]=n;
      for(const item of b.parentElement.children) item.classList.toggle('chosen',item===b);
      balance();return;
    }
    if(action==='trial') return showTrial(pending()||(N.won(city)?'done':''));
    if(action==='speed') {
      const current=city.sites[0].speed||1;
      N.speed(city,current===1?3:current===3?5:1,Date.now());
      save();hud();clocks();return;
    }
    if(action==='skip') {
      const active=city.sites.filter(x=>x.active);
      const delta=Math.max(0,Math.min(...active.map(x=>x.next))-Date.now());
      active.forEach(x=>x.next-=delta);
      settle();return;
    }
    if(action==='order' && N.accept(city,s,Math.random,arg==='backup')) {save();visit(selected);return;}
    if(action==='role' && !s.order) {
      s.specialist=arg;s.active=false;save();visit(selected);return;
    }
    if(action==='predict') {
      $('prediction').hidden=false;
      $('why').textContent=(arg==='A'?'Верно. ':'Проверь брони. ')+'C уже получает предел поста, у B здесь нет брони. A переносит 1 кВт из более дорогого часа. При 3 кВт этому мешал общий лимит.';
      return;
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
      if(pending()) return showTrial(pending());
      notify((arg==='buy'?names[selected]:labels[arg])+' · покупка завершена. Проверь новый план.');
      return;
    }
    if (action==='edit' && !s.order) {draft={...s};location(s);return;}
    if (action==='cancel') return visit(selected);
    if (action==='apply' && draft) {
      if(['grid','heat'].includes(pending())) return showTrial(pending());
      const candidate={...s,temperature:draft.temperature,cooling:draft.cooling,anchor:draft.anchor};
      const message=N.commission(candidate,powers,Date.now());
      if (message) return notify(message);
      Object.assign(s,candidate);
      if (demo) return demoTrip(s);
      if(expanded()) city.expanded=true;
      save();
      visit(selected);
      if(pending()==='final') return showTrial('final');
      notify(N.won(city)?'Город продлил контракт! 12 автобусов на линии.':names[s.id]+' · +'+cash(s.rate)+' за цикл');
    }
  });
  window.addEventListener('storage',e=>{
    if (demo || e.key!==key || !e.newValue) return;
    const updated=JSON.parse(e.newValue);
    if (updated.sites?.length!==3) return;
    const old=city.sites[selected];
    city=updated;
    if(trial.open) {pausedAt=Date.now();trial.close();return;}
    if (old && draft && !city.sites[selected].order && old.specialist===city.sites[selected].specialist && old.count===city.sites[selected].count && old.reverse===city.sites[selected].reverse &&
        old.posts===city.sites[selected].posts && old.limit===city.sites[selected].limit && old.level===city.sites[selected].level) hud();
    else visit(selected);
  });
  visit(city.sites[city.last]?.owned ? city.last : 0);
  settle();
  setInterval(settle,250);
})();
