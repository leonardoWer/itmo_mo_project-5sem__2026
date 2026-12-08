(() => {
  const { levels, campaign, hour, initialPlan, evaluate, moveBooking, annealingChance, defaultPower, settleHour } = Depot;
  const byId = id => document.getElementById(id);
  const scene = byId('scene');
  const inspector = byId('inspector');
  const fleet = byId('fleet');
  const coach = byId('coach');
  const lessons = DepotTutorial;
  const segment = [[0, 0], [8, 0], [8, 12]];
  const turnSeconds = 24;
  const chargeDuration = 2200;
  let state;
  let tick;
  let chargeFrame;
  let gesture;
  let lesson = null;
  let draggedPointer = false;
  const plural = (number, words) => {
    const digits = number % 100;
    const last = digits % 10;
    return words[digits >= 11 && digits <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
  };
  const formatCost = cost => `${cost} ${plural(cost, ['кредит', 'кредита', 'кредитов'])}`;
  const formatCharge = amount => `${amount} ${plural(amount, ['единица', 'единицы', 'единиц'])} заряда`;
  const canEdit = () => state.phase === 'plan' || state.phase === 'live';
  const icon = bus => `<span aria-hidden="true" class="route-icon ${bus.color}">${bus.icon}</span>`;
  const readyCount = forecast => forecast.departures.filter(item => !item.deficit).length;
  const recordKey = level => `depot-best-${level.id}-live-v1`;

  function loadRecord(level) {
    try { return JSON.parse(localStorage.getItem(recordKey(level))); }
    catch { return null; }
  }

  function showMenu(focus = true) {
    clearInterval(tick);
    cancelAnimationFrame(chargeFrame);
    endGesture();
    lesson = null;
    scene.dataset.view = 'menu';
    scene.classList.remove('dawn');
    byId('start-menu').hidden = false;
    byId('result').hidden = true;
    inspector.hidden = true;
    renderCoach();
    if (focus) byId('start-menu').querySelector('button').focus({ preventScroll: true });
  }

  function start(index = 0, returnFocus = false) {
    clearInterval(tick);
    cancelAnimationFrame(chargeFrame);
    endGesture();
    const training = lesson !== null;
    const level = (training ? levels : campaign)[index];
    const plan = initialPlan(level);
    const cost = evaluate(level, plan).cost;
    state = {
      index, level, plan, slot: training && level.id === 'grid' ? 1 : 0, post: 0,
      bus: null, panel: null, panelTrigger: null, phase: training ? 'plan' : 'briefing', time: 0, vertex: null,
      history: [cost], best: cost, lastIncrease: null, record: loadRecord(level), outages: [],
    };
    scene.dataset.view = 'yard';
    byId('start-menu').hidden = true;
    fleet.replaceChildren();
    byId('result').replaceChildren();
    render();
    if (returnFocus) findFocusable(training ? lessons[lesson].target : 'gate')?.focus({ preventScroll: true });
  }

  function advanceLesson() {
    const forecast = evaluate(state.level, state.plan);
    if (!lessons[lesson].guide(state, forecast).next) return;
    if (lesson === lessons.length - 1) {
      lesson = null;
      start(0, true);
      return;
    }
    lesson += 1;
    const step = lessons[lesson];
    if (step.level !== state.index) start(step.level, true);
    else {
      state.panel = null;
      render(step.target);
    }
  }

  function renderCoach(forecast) {
    const active = lesson !== null;
    scene.classList.toggle('is-coaching', active);
    byId('coach-dim').hidden = !active;
    coach.hidden = !active;
    const targets = new Set();
    if (active) {
      const step = lessons[lesson];
      const guide = step.guide(state, forecast);
      const target = lesson === 2 ? (state.time ? 'gate' : 'finish-hour') : step.target;
      const focus = lesson === 4 ? guide.bus && findFocusable(`bus-${guide.bus}`) : findFocusable(target);
      if (focus) targets.add(focus);
      if (lesson === 0 || (lesson === 4 && guide.bus)) targets.add(findFocusable('post-0'));
      if ((lesson === 1 && !inspector.hidden) || lesson === 2) targets.add(fleet.querySelector('[data-id="A"]'));
      if (lesson === 2 && state.phase === 'charging') targets.add(scene.querySelector('.post[data-post="0"]'));
      if (lesson >= 2) targets.add(scene.querySelector('.shift-readings'));
      if (!inspector.hidden) targets.add(inspector);
      coach.dataset.step = lesson;
      coach.dataset.align = lesson === 4 && guide.bus === 'A' ? 'right' : '';
      byId('coach-progress').value = lesson + 1;
      byId('coach-count').textContent = `${lesson + 1} из ${lessons.length}`;
      if (byId('coach-title').textContent !== step.title) byId('coach-title').textContent = step.title;
      if (byId('coach-text').textContent !== guide.text) byId('coach-text').textContent = guide.text;
      const task = byId('coach-task');
      if (task.textContent !== (guide.task || '')) task.textContent = guide.task || '';
      task.hidden = !guide.task;
      const next = byId('coach-next');
      next.hidden = !guide.next;
      next.textContent = guide.next || '';
    }
    for (const element of scene.querySelectorAll('.world-item, .shift-readings, #mission, #inspector')) {
      element.classList.toggle('coach-target', targets.has(element));
      element.inert = active && (!targets.has(element) || ((lesson === 1 || lesson === 2) && element.matches('.bus')));
    }
  }

  function render(focus, { keepInspector = false } = {}) {
    const { level, slot, time, phase, panel } = state;
    const forecast = evaluate(level, state.plan);
    const currentHour = Math.min(slot, level.tariffs.length - 1);
    const issue = forecast.issues.find(item => item.slot === slot) || forecast.issues[0] || state.delivery?.issues[0];
    scene.dataset.phase = phase;
    scene.classList.toggle('dawn', time >= level.tariffs.length - 1);
    byId('mission').textContent = level.title;
    byId('mission').disabled = phase === 'charging';
    byId('mission').setAttribute('aria-expanded', panel === 'mission');
    renderBoard(forecast, issue);
    const station = byId('station');
    station.disabled = phase === 'briefing' || phase === 'charging';
    station.classList.toggle('is-error', forecast.loads[currentHour] > level.limits[currentHour] || Boolean(state.delivery?.issues.length));
    station.setAttribute('aria-expanded', panel === 'station');
    renderFleet(forecast, currentHour);
    renderPosts(forecast, currentHour);
    renderGate(forecast);
    renderHint(forecast, issue);
    if (!keepInspector) renderInspector(forecast);
    updatePostStatus(forecast);
    renderCoach(forecast);
    positionInspector();
    if (phase === 'done' && !byId('result').hasChildNodes()) renderResult(forecast);
    byId('result').hidden = phase !== 'done' || Boolean(panel);
    if (focus) findFocusable(focus)?.focus({ preventScroll: true });
  }

  function renderBoard(forecast, issue) {
    const { level, phase, time, slot } = state;
    const practice = lesson === 2;
    const training = lesson !== null;
    const charging = phase === 'charging';
    const displayedCost = training && !practice ? forecast.cost : forecast.costs[time];
    byId('objective').textContent = practice ? 'Пробный час зарядки' : training ? '' : level.objective;
    byId('clock').textContent = hour(training && !practice ? slot : time);
    const balance = `${displayedCost} / ${level.budget}`;
    byId('cost').setAttribute('aria-live', charging ? 'off' : 'polite');
    if (byId('cost').textContent !== balance) byId('cost').textContent = balance;
    byId('cost-label').textContent = training && !practice ? 'План и бюджет · кредитов' : 'Потрачено / бюджет · кредитов';
    byId('cost').classList.toggle('bad', displayedCost > level.budget);
    const history = byId('trial-history');
    history.hidden = lesson !== 4;
    if (!history.hidden) history.textContent = `Ходы по стоимости ${state.history.slice(-5).join(' → ')}`;
    const editing = phase === 'live' || (practice && time === 0 && !charging);
    byId('board-live').hidden = !editing && !charging;
    byId('clock-label').textContent = charging ? 'Этот час выполняется' : 'Время в депо';
    if (!editing && !charging) return;
    const cost = forecast.costs[time + 1] - displayedCost;
    const button = byId('finish-hour');
    const bar = byId('turn-progress');
    const progress = byId('charge-progress');
    const booked = state.plan.some(row => row[time]);
    const currentStep = charging ? 2 : booked ? 1 : 0;
    [...byId('turn-steps').children].forEach((item, index) => {
      if (index === currentStep) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      item.classList.toggle('complete', index < currentStep);
    });
    byId('tariff').textContent = `За единицу заряда — ${formatCost(level.tariffs[time])}`;
    byId('hour-preview').textContent = issue ? 'Слишком большая нагрузка' : `Расход за час +${cost}`;
    byId('hour-preview').classList.toggle('bad', Boolean(issue) || displayedCost + cost > level.budget);
    button.hidden = charging;
    bar.hidden = practice && !charging;
    progress.hidden = !charging;
    if (charging) {
      progress.textContent = state.delivery.issues.length ? 'Посты отключились из-за перегрузки' : cost ? 'Автобусы заряжаются…' : 'Час проходит без зарядки';
      bar.max = 100;
      bar.value = 0;
      bar.setAttribute('aria-label', 'Ход зарядки');
    } else {
      button.textContent = issue ? 'Закончить час при перегрузке' : cost ? 'Зарядить сейчас' : 'Пропустить час';
      button.classList.toggle('is-skip', !issue && !cost);
      button.classList.toggle('is-warning', Boolean(issue));
      bar.setAttribute('aria-label', 'Время на решение');
      if (phase === 'live') updateCountdown();
    }
  }

  function findFocusable(key) {
    return [...scene.querySelectorAll('[data-focus]')].find(item => item.dataset.focus === key && !item.disabled)
      || byId(key);
  }

  function positionInspector() {
    if (inspector.hidden || !state?.panel || !matchMedia('(min-width: 761px)').matches) {
      inspector.removeAttribute('data-placement');
      return;
    }
    const anchor = findFocusable(state.panelTrigger);
    if (!anchor) return;
    inspector.dataset.placement = '';
    const bounds = scene.getBoundingClientRect();
    const target = (anchor.querySelector('.prop-art, .bus-art') || anchor).getBoundingClientRect();
    const coachBox = coach.hidden ? null : coach.querySelector('.coach-card').getBoundingClientRect();
    const nearby = [...scene.querySelectorAll('.world-item:not([hidden]), .shift-readings')].filter(item => item !== anchor)
      .flatMap(item => {
        const art = item.querySelector('.prop-art, .bus-art') || item;
        const meter = item.querySelector('.vehicle-meter');
        const protectedArea = item.matches('.coach-target, .shift-readings, .is-error');
        const boxes = [{ box: art.getBoundingClientRect(), weight: protectedArea ? 1 : .3 }];
        if (meter) boxes.push({ box: meter.getBoundingClientRect(), weight: protectedArea ? 2 : 1 });
        return boxes;
      });
    const width = inspector.offsetWidth;
    const height = inspector.offsetHeight;
    const centerX = (target.left + target.right) / 2;
    const centerY = (target.top + target.bottom) / 2;
    const gap = 14;
    const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
    const overlap = (x, y, box) => Math.max(0, Math.min(x + width, box.right) - Math.max(x, box.left))
      * Math.max(0, Math.min(y + height, box.bottom) - Math.max(y, box.top));
    const choices = [
      ['right', target.right + gap, centerY - height / 2],
      ['left', target.left - gap - width, centerY - height / 2],
      ['below', centerX - width / 2, target.bottom + gap],
      ['above', centerX - width / 2, target.top - gap - height],
      ['above', centerX - width * .83, target.top - gap - height],
      ['above', centerX - width * .17, target.top - gap - height],
      ['left', target.left - gap - width, centerY - height * .82],
      ['right', target.right + gap, centerY - height * .82],
    ].map(([side, left, top]) => {
      const x = clamp(left, Math.max(12, bounds.left + 12), Math.min(innerWidth, bounds.right) - width - 12);
      const y = clamp(top, Math.max(12, bounds.top + 12), Math.min(innerHeight, bounds.bottom) - height - 12);
      const distance = Math.abs(x - left) + Math.abs(y - top);
      const occupied = overlap(x, y, target) * 2 + (coachBox ? overlap(x, y, coachBox) : 0)
        + nearby.reduce((sum, item) => sum + overlap(x, y, item.box) * item.weight, 0);
      return { side, x, y, score: distance + occupied, vertical: side === 'right' || side === 'left' };
    });
    const best = choices.reduce((first, second) => first.score <= second.score ? first : second);
    inspector.dataset.placement = best.side;
    inspector.style.setProperty('--panel-x', `${best.x - bounds.left}px`);
    inspector.style.setProperty('--panel-y', `${best.y - bounds.top}px`);
    const pin = best.vertical ? clamp(centerY - best.y, 13, height - 13) : clamp(centerX - best.x, 13, width - 13);
    inspector.style.setProperty('--panel-pin', `${pin}px`);
  }

  function renderFleet(forecast, at) {
    const { level, plan, phase, time, bus: selected } = state;
    for (const { bus, charge, deficit } of forecast.departures) {
      let button = fleet.querySelector(`[data-id="${bus.id}"]`);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'bus world-item';
        button.dataset.action = 'bus';
        button.dataset.id = bus.id;
        button.dataset.focus = `bus-${bus.id}`;
        button.setAttribute('aria-controls', inspector.id);
        const art = level.id === 'anneal' && bus.id === 'A' ? 'lavender' : bus.color;
        button.innerHTML = `<span class="bus-art ${art}" aria-hidden="true"></span>
          <span class="vehicle-meter" aria-hidden="true">
            <span class="vehicle-caption"><strong>${icon(bus)} Рейс ${bus.number}</strong><span>Выезд ${hour(bus.departure)}</span></span>
            <span class="vehicle-row"><span class="battery"><b></b><i></i></span><span class="route-charge"></span></span>
            <span class="charge-caption"></span>
          </span>`;
        fleet.append(button);
      }
      const post = plan.findIndex(row => row[at]?.id === bus.id);
      if (post >= 0) button.dataset.berth = post;
      const departing = phase !== 'plan' && !deficit && time === bus.departure;
      const departed = phase !== 'plan' && !deficit && time > bus.departure;
      const current = forecast.energy[bus.id][time];
      const forecastOnly = phase === 'plan' && lesson >= 3;
      const shown = forecastOnly ? charge : current;
      const target = bus.initial + bus.need;
      const setting = (phase === 'live' || phase === 'plan' && lesson < 3) && post >= 0 && plan[post][at].power > 0;
      const charging = phase === 'charging' && forecast.energy[bus.id][time + 1] > current;
      const planned = (charging || setting) && !forecast.issues.some(issue => issue.slot === time) ? forecast.energy[bus.id][time + 1] : shown;
      paintCharge(button, shown, planned, target);
      button.querySelector('.charge-caption').textContent = charging ? 'Заряжается'
        : shown >= target ? 'Заряжен'
          : planned > shown ? `После зарядки ${planned} из ${target}`
            : time >= bus.departure ? 'Не хватило заряда' : '';
      button.classList.toggle('is-docked', post >= 0 && !departing);
      button.classList.toggle('is-charging', charging);
      button.classList.toggle('is-full', shown >= target);
      button.classList.toggle('leaving', departing);
      button.hidden = departed || (phase !== 'plan' && time < bus.arrival);
      button.disabled = !canEdit() || (phase === 'live' && time >= bus.departure);
      button.setAttribute('aria-pressed', String(selected === bus.id));
      button.setAttribute('aria-label', `Рейс ${bus.number}, ${bus.destination}, заряд ${shown} из ${target}, выезд в ${hour(bus.departure)}`);
    }
  }

  function paintCharge(button, current, planned, target) {
    const number = button.querySelector('.route-charge');
    const reading = `${Math.floor(current)} / ${target}`;
    if (number.textContent !== reading) number.textContent = reading;
    button.style.setProperty('--charge', Math.min(100, 100 * current / target) + '%');
    button.style.setProperty('--expected', Math.min(100, 100 * planned / target) + '%');
  }

  function suggestedDrop(post, id, wanted = state.slot) {
    const { level, plan } = state;
    const bus = level.buses.find(item => item.id === id);
    if (level.id === 'anneal') return plan[0].findIndex(item => !item);
    if (state.phase === 'live') return !plan[post][state.time] && state.time >= bus.arrival && state.time < bus.departure ? state.time : -1;
    const eligible = at => at >= bus.arrival && at < bus.departure
      && (!plan[post][at] || plan[post][at].id === id);
    if (eligible(wanted) && plan[post][wanted]?.id !== id) return wanted;
    return plan[post].findIndex((booking, at) => !booking && eligible(at)
      && plan.every(row => row[at]?.id !== id));
  }

  function renderPosts(forecast, at) {
    const { level, plan, phase, panel, post } = state;
    byId('posts').innerHTML = plan.map((row, index) => {
      const current = row[at];
      const issue = [...forecast.issues, ...(state.delivery?.issues || [])].some(item => item.posts.includes(index) && item.slot === at);
      const delivering = phase === 'charging' && current?.power > 0;
      const classes = ['prop post world-item', current ? 'is-on' : '', issue ? 'is-error' : '', delivering ? 'is-delivering' : ''];
      const bus = state.bus || gesture?.id;
      if (canEdit() && bus && suggestedDrop(index, bus) >= 0) classes.push('can-drop');
      return `<button class="${classes.join(' ')}" type="button" data-action="post" data-post="${index}" data-focus="post-${index}"
        aria-controls="inspector" aria-expanded="${panel === 'post' && post === index}" ${!canEdit() ? 'disabled' : ''}>
        <span class="prop-art" aria-hidden="true"></span><span class="prop-label"><i aria-hidden="true"></i> Пост ${index + 1}${current && phase === 'live' ? ' · Настроить' : ''}</span></button>`;
    }).join('');
  }

  function renderGate(forecast) {
    const { phase, time, panel } = state;
    const gate = byId('gate');
    const unsafe = forecast.issues.some(issue => issue.slot === state.slot);
    gate.disabled = phase === 'charging';
    gate.classList.toggle('is-ready', phase === 'briefing');
    gate.classList.toggle('is-error', canEdit() && unsafe);
    gate.classList.toggle('needs-charge', phase === 'plan' && !unsafe);
    gate.setAttribute('aria-expanded', panel === 'gate');
    byId('gate-text').textContent = phase === 'briefing' ? 'Начать смену' : phase === 'done' ? 'Итог смены' : 'Табло выездов';
    const departureBoard = byId('departures');
    const justLeft = time === 0 || phase === 'plan' ? [] : forecast.departures.filter(item => item.bus.departure === time);
    departureBoard.hidden = !justLeft.length;
    departureBoard.textContent = justLeft.map(item => `${item.bus.number} · ${item.deficit ? 'задержан' : item.bus.destination}`).join(' / ');
  }

  function renderHint(forecast, issue) {
    const { level, phase, time, bus } = state;
    const el = byId('message');
    const planning = phase === 'plan';
    let message = '';
    if (planning && issue) message = `${hour(issue.slot)} · ${issue.message}`;
    else if (planning && bus) message = level.id === 'anneal' ? 'Перенеси рейс в свободный час.' : 'Поставь автобус на подсвеченный пост.';
    else if (planning && state.feedback) message = state.feedback;
    else if (planning && level.id === 'intro') {
      const { deficit } = forecast.departures[0];
      message = !deficit ? 'Автобус готов. Нажми на пульт у ворот.'
        : state.plan[0].some(Boolean) ? `Рейсу 24 не хватает ${deficit} кВт·ч. Проверь мощность на посту.`
        : 'Перетащи автобус 24 на зарядный пост.';
    }
    else if (planning && level.id === 'intro') {
      const { deficit } = forecast.departures[0];
      message = !deficit ? 'Автобус готов к выезду. Нажми на пульт у ворот, чтобы начать смену.'
        : state.plan[0].some(Boolean) ? `Рейсу 24 не хватает ${deficit} кВт·ч. Проверь ползунок мощности на посту.`
        : 'Перетащи автобус 24 на зарядный пост (или нажми на автобус, а затем на пост).'; // <-- Уточнили инструкцию
    }
    else if (planning && forecast.cost <= level.budget && readyCount(forecast) === level.buses.length) message = 'План готов. Открой ворота.';
    else if (planning && level.id === 'grid') message = 'Открой пост. Перенеси зарядку на дешёвый час.';
    else if (planning) message = 'Перетащи автобус на пост, чтобы занять свободный час.';
    else if (phase === 'briefing') message = 'Нажми «Начать смену» у ворот. Дальше табло покажет шаги каждого часа.';
    else if (phase === 'charging') message = state.delivery.issues.length ? 'Посты не выдержали нагрузку. В этот час заряд не прибавится.'
      : forecast.loads[time] ? 'Сейчас заряд и расход растут. После этого начнётся новый час.' : 'Автобусы ждут. Расход остаётся прежним.';
    else if (phase === 'live') {
      const cost = forecast.costs[time + 1];
      if (issue) message = 'Слишком большая нагрузка. Уменьши заряд на одном из постов, пока час не закончился.';
      else if (state.feedback || state.lastEvent) message = state.feedback || state.lastEvent;
      else if (bus) message = 'Поставь автобус на подсвеченный пост.';
      else if (cost > level.budget) message = 'Эта зарядка выведет смену за бюджет. Уменьши заряд или дождись более низкой цены.';
      else if (forecast.loads[time]) message = 'Проверь заряд на стойке. Когда всё готово, нажми «Зарядить сейчас».';
      else if (level.tariffs[time] > Math.min(...level.tariffs.slice(time))) message = 'Сейчас дорогой час. Поставь автобус на пост или подожди более низкую цену.';
      else message = 'Перетащи автобус на пост. Если он уже на посту, нажми на стойку и задай заряд.';
    }
    if (message !== el.textContent) el.textContent = message;
    el.classList.toggle('bad', Boolean(issue && canEdit()));
  }

  function panelMarkup(title, content) {
    return `<div class="inspector-header"><h2 id="inspector-title">${title}</h2>
      <button type="button" class="close" data-action="close" data-focus="close" aria-label="Закрыть">×</button></div>${content}`;
  }

  function renderInspector(forecast) {
    const { level, panel, phase, bus: selected } = state;
    inspector.hidden = !panel;
    if (!panel) return;
    inspector.dataset.kind = panel;
    switch (panel) {
      case 'post':
        inspector.innerHTML = renderPostDetail(forecast);
        break;
      case 'station':
        inspector.innerHTML = renderStation(forecast);
        break;
      case 'bus': {
        const { bus, charge } = forecast.departures.find(item => item.bus.id === selected);
        const current = phase === 'plan' ? charge : forecast.energy[bus.id][state.time];
        const missing = bus.initial + bus.need - current;
        inspector.innerHTML = panelMarkup(`${icon(bus)} ${bus.number} · ${bus.destination}`,
          `<p>Выезд в ${hour(bus.departure)} · заряд ${current} из ${bus.initial + bus.need}</p>
          <p class="meta">${missing > 0 ? `До цели ещё ${formatCharge(missing)}.` : 'Заряда хватит до выезда.'}</p>`);
        break;
      }
      case 'gate': {
        const rows = forecast.departures.map(({ bus, deficit }) => {
          const label = phase !== 'plan' && state.time < bus.arrival ? `Вернётся в ${hour(bus.arrival)}`
            : phase !== 'plan' && state.time >= bus.departure && !deficit ? '✓ Рейс вышел'
            : deficit ? `△ Не хватает: ${formatCharge(deficit)}` : '✓ Заряда хватит';
          return `<div class="departure-row"><strong>${icon(bus)} ${bus.number} · ${bus.destination}</strong><time>${hour(bus.departure)}</time>
            <small class="${deficit ? 'warning' : 'positive'}">${label}</small></div>`;
        }).join('');
        inspector.innerHTML = panelMarkup('Табло у ворот', rows);
        break;
      }
      case 'mission':
        inspector.innerHTML = panelMarkup('Выбор уровня', `<div class="choices">${campaign.map((item, index) =>
          `<button class="choice" type="button" data-action="level" data-level="${index}" data-focus="level-${index}"
          ${item === level ? 'aria-current="true"' : ''}>${item.title}</button>`).join('')}</div>
          ${state.record ? `<p class="meta">Лучший выезд: ${state.record.ready} из ${level.buses.length} за ${formatCost(state.record.cost)}.</p>` : ''}
          <div class="mission-actions">
            <button type="button" class="text-button" data-action="repeat">Начать заново</button>
            <button type="button" class="text-button" data-action="menu">Главное меню</button>
          </div>`);
        break;
    }
  }

  function linkedReservation(post, slot, bus) {
    if (state.phase !== 'plan' || state.level.id !== 'grid' || slot !== 1) return null;
    const paidSlot = bus.id === 'A' ? 2 : 3;
    const fixedPost = bus.id === 'A' ? 0 : 1;
    const booking = state.plan[post][slot];
    const later = state.plan[post][paidSlot];
    if (post === fixedPost && later?.id === bus.id && later.power + booking.power === bus.need) {
      return { paidSlot, later };
    }
    return null;
  }

  function powerControl(amount, maximum) {
    return `<div class="power-control">
      <div class="power-heading"><label for="power">Сколько добавить за час</label><output id="power-readout" for="power">+${amount}</output></div>
      <div class="power-row">
        <button type="button" class="dial power-step" data-action="adjust" data-amount="-1" aria-label="Уменьшить заряд на 1">−</button>
        <input type="range" id="power" min="0" max="${maximum}" step="1" value="${amount}">
        <button type="button" class="dial power-step" data-action="adjust" data-amount="1" aria-label="Увеличить заряд на 1">+</button>
      </div>
    </div>`;
  }

  function renderPostDetail(forecast) {
    const { level, plan, post, slot, phase, bus: selected, lastIncrease } = state;
    const anneal = level.id === 'anneal';
    const row = plan[post];
    const booking = row[slot];
    const bus = level.buses.find(item => item.id === booking?.id);
    if (phase === 'live') {
      if (!booking) return panelMarkup(`Пост ${post + 1} свободен`, '<p>Перетащи сюда автобус или выбери автобус и нажми на пост.</p>');
      const current = forecast.energy[bus.id][state.time];
      const maximum = Math.min(bus.maxPower, Math.max(0, bus.initial + bus.need - current));
      return panelMarkup(`Пост ${post + 1} · рейс ${bus.number}`, `<p>Сейчас заряд ${current} из ${bus.initial + bus.need} · выезд в ${hour(bus.departure)}</p>
        ${powerControl(booking.power, maximum)}
        <p class="post-status" id="post-status" role="status"></p>
        <button type="button" class="text-button" data-action="remove">Освободить пост</button>`);
    }
    if (phase !== 'plan') return panelMarkup(`Пост ${post + 1}`, '<p>Смена завершена.</p>');
    const hours = row.map((item, at) => {
      const error = forecast.issues.some(issue => issue.slot === at && issue.posts.includes(post));
      const vehicle = level.buses.find(candidate => candidate.id === item?.id);
      const description = vehicle ? (anneal ? vehicle.number : `${item.power} кВт`) : 'Свободно';
      return `<button type="button" class="choice hour ${level.tariffs[at] === Math.min(...level.tariffs) ? 'cheap' : ''} ${error ? 'bad' : ''}"
        data-action="hour" data-post="${post}" data-slot="${at}" data-focus="hour-${at}" aria-pressed="${at === slot}"
        style="--power-level:${item ? 100 * item.power / vehicle.maxPower : 0}%" ${lesson === 1 ? 'disabled' : ''}
        aria-label="${hour(at)}, тариф ${level.tariffs[at]} кредита, ${vehicle ? 'рейс ' + vehicle.number + ', ' + item.power + ' кВт' : 'свободно'}">
        <span>${hour(at)} · цена ${level.tariffs[at]}</span><strong>${vehicle ? icon(vehicle) + ' ' : ''}${description}</strong></button>`;
    }).join('');
    const linked = booking && linkedReservation(post, slot, bus);
    const power = phase === 'plan' && booking && !anneal
      ? `${powerControl(booking.power, linked ? Math.min(bus.maxPower, bus.need) : bus.maxPower)}
        ${linked ? `<p class="meta power-note">Перенос зарядки из ${hour(linked.paidSlot)} в ${hour(slot)}</p>` : ''}
        ${lesson === null ? '<button type="button" class="text-button" data-action="remove">Снять бронь</button>' : ''}` : '';
    const annealHint = lastIncrease > 0
      ? `<p class="meta">Ход дороже на ${formatCost(lastIncrease)}. Шанс принять его: ${Math.round(100 * annealingChance(lastIncrease, 4))}% при высокой температуре и ${Math.round(100 * annealingChance(lastIncrease, .5))}% при низкой.</p>`
      : '';
    const exercise = anneal
      ? `<p>${state.history.slice(-5).join(' → ')} · лучший план ${formatCost(state.best)}</p>
         ${annealHint || '<p class="meta">Выбери рейс, затем свободный час. Временное удорожание может освободить дешёвое окно.</p>'}`
      : (!booking && phase === 'plan' ? `<p class="meta">${selected ? 'Нажми на свободный час, чтобы поставить автобус.' : 'Выбери автобус, чтобы занять этот час.'}</p>` : '');
    const status = anneal ? '' : '<p class="post-status" id="post-status" role="status"></p>';
    return panelMarkup(`Пост ${post + 1}`, `<div class="hours" aria-label="Расписание поста">${hours}</div>${power}${status}${exercise}`);
  }

  function updatePostStatus(forecast) {
    if (state.panel !== 'post') return;
    const { level, slot, post, plan } = state;
    const status = byId('post-status');
    const booking = plan[post][slot];
    const issue = forecast.issues.find(item => item.slot === slot && item.posts.includes(post));
    const departure = forecast.departures.find(item => item.bus.id === booking?.id);
    for (const cell of inspector.querySelectorAll('.hour')) {
      cell.classList.toggle('bad', forecast.issues.some(item => item.slot === Number(cell.dataset.slot) && item.posts.includes(post)));
    }
    if (!status) return;
    if (state.phase === 'live') {
      const cost = booking.power * level.tariffs[slot];
      const load = forecast.loads[slot];
      const limit = level.limits[slot];
      const overBudget = forecast.costs[slot + 1] > level.budget;
      const after = forecast.energy[departure.bus.id][slot + 1];
      const target = departure.bus.initial + departure.bus.need;
      const message = issue ? `! Сеть выдержит ${limit}, посты просят ${load}. Убавь заряд, чтобы посты не отключились.`
        : !booking.power ? 'Этот пост пока не заряжает.'
        : `${overBudget ? '△ Сверх бюджета. ' : ''}После зарядки ${after} из ${target}. Расход +${formatCost(cost)}.`;
      if (status.textContent !== message) status.textContent = message;
      status.dataset.tone = issue ? 'bad' : overBudget ? 'warn' : booking.power ? 'good' : 'muted';
      return;
    }
    const load = `${forecast.loads[slot]}/${level.limits[slot]} кВт`;
    const message = issue ? `! ${issue.message} ${load}`
      : departure?.deficit ? `△ Рейсу ${departure.bus.number} не хватает ${departure.deficit} кВт·ч · сеть ${load}`
      : departure ? `✓ Рейс ${departure.bus.number} готов · сеть ${load}` : `Сеть ${load}`;
    if (status.textContent !== message) status.textContent = message;
    status.dataset.tone = issue ? 'bad' : departure?.deficit ? 'warn' : departure ? 'good' : 'muted';
  }

  function renderStation(forecast) {
    const { level, slot, vertex, phase } = state;
    const at = phase === 'plan' ? slot : Math.min(state.time, level.tariffs.length - 1);
    const load = forecast.loads[at];
    const limit = level.limits[at];
    const gauge = `<p>${phase === 'plan' ? `${hour(at)} · ${load} / ${limit} кВт` : `Посты просят ${load} из ${limit} единиц за час`}</p><div class="gauge ${load > limit ? 'bad' : ''}"
      role="meter" aria-label="Нагрузка подстанции" aria-valuetext="${load} из ${limit} кВт" aria-valuenow="${Math.min(load, limit)}" aria-valuemin="0" aria-valuemax="${limit}">
      <i style="--load:${Math.min(100, load / limit * 100)}%"></i></div>`;
    if (level.id !== 'grid' || phase !== 'plan') return panelMarkup('Подстанция', gauge);
    if (vertex === null) return panelMarkup('Подстанция', gauge +
      '<button type="button" class="text-button" data-action="vertex" data-step="0">Разобрать дешёвый час</button>');
    const position = [['0%', '0%'], ['80%', '0%'], ['80%', '60%']][vertex];
    const explanations = [
      'Оба автобуса заряжаются в дорогих окнах. Кому выгоднее дать дешёвый час первым?',
      'Рейс 24 берёт в 01:00 весь нужный заряд и экономит 16 кредитов.',
      'Рейс 61 получает 12 кВт·ч. Общая мощность 8 + 12 = 20 кВт, доступный лимит исчерпан.',
    ];
    return panelMarkup('Симплекс · дешёвый час', gauge +
      `<div class="simplex-plot" role="img" aria-label="Допустимая область распределений мощности" data-step="${vertex}">
        <span class="area"></span><span class="path-x"></span><span class="path-y"></span>
        <span class="point" style="--px:${position[0]};--py:${position[1]}"></span><span class="axis-x">24</span><span class="axis-y">61</span></div>
        <div class="lesson-controls"><span>${formatCost(forecast.cost)}</span>
        ${vertex < 2 ? `<button type="button" class="dial" data-action="vertex" data-step="${vertex + 1}" data-focus="vertex-next">Следующий ход</button>`
          : lesson === null ? '<button type="button" class="dial" data-action="close">Вернуться во двор</button>' : ''}</div>
        <p>${explanations[vertex]}</p>`);
  }

  function renderResult(forecast) {
    const { level, index, outages } = state;
    const ready = readyCount(forecast);
    const overflow = forecast.cost - level.budget;
    const success = ready === level.buses.length && overflow <= 0;
    const hasNext = index + 1 < campaign.length;
    const result = byId('result');
    result.dataset.outcome = success ? 'success' : 'failure';
    const remaining = level.budget - forecast.cost;
    const reasons = forecast.departures.map(({ bus, charge, deficit }) =>
      `<li class="${deficit ? 'warning' : 'positive'}">${deficit ? '△' : '✓'} Рейс ${bus.number} · ${deficit
        ? `остался в депо, заряд ${charge} из ${bus.initial + bus.need}` : `вышел вовремя в ${hour(bus.departure)}`}</li>`).join('');
    const note = overflow > 0 ? `Сверх бюджета на ${formatCost(overflow)}.`
      : success && remaining ? `Бюджет соблюдён. Осталось ${formatCost(remaining)}.` : 'Бюджет соблюдён.';
    const cheapest = Math.min(...level.tariffs);
    const cheapCharge = forecast.loads.reduce((total, load, at) => level.tariffs[at] === cheapest ? total + load : total, 0);
    const takeaway = success ? (cheapCharge ? `По самой низкой цене набрано ${formatCharge(cheapCharge)}.` : '')
      : outages.length ? 'В следующий раз убавь заряд на одном из постов, как только сеть перегрузится.'
        : overflow > 0 ? 'Проверь цену на табло. Если до выезда есть время, перенеси часть зарядки на более дешёвый час.'
          : 'Проверь время выезда у ворот и начни с рейса, который отправляется раньше.';
    result.innerHTML = `<span class="result-mark" aria-hidden="true">${success ? '✓' : '!'}</span>
      <h2 tabindex="-1" id="result-title">${success ? 'Отличная смена!' : ready === level.buses.length ? 'Бюджет превышен' : 'Не все рейсы вышли'}</h2>
      ${success ? '<img src="art/station.webp" alt="Утренняя остановка у вокзала">' : ''}
      <div class="result-stats"><div><strong>${ready} из ${level.buses.length}</strong><span>рейсов вышло</span></div>
        <div><strong>${forecast.cost} из ${level.budget}</strong><span>кредитов потрачено</span></div></div>
      <ul class="result-routes">${reasons}</ul>
      <p class="${overflow > 0 ? 'warning' : 'meta'}">${note}</p>
      ${outages.length ? `<p class="warning">В ${outages.map(hour).join(', ')} посты отключились из-за перегрузки.</p>` : ''}
      ${takeaway ? `<p class="result-takeaway">${takeaway}</p>` : ''}
      <div class="actions">
        <button type="button" class="primary" data-action="${success ? (hasNext ? 'next' : 'menu') : 'repeat'}">${success
          ? (hasNext ? 'Следующий уровень' : 'В главное меню') : 'Попробовать снова'}</button>
        ${!success || hasNext ? '<button type="button" class="text-button" data-action="menu">Главное меню</button>' : ''}
      </div>`;
  }

  function bookBus(id, post, slot) {
    if (slot < 0 || !canEdit() || (state.phase === 'live' && slot !== state.time)) return false;
    if (lesson === 4 && lessons[lesson].guide(state).bus !== id) return false;
    const { plan, level } = state;
    const bus = level.buses.find(item => item.id === id);
    const old = plan[post][slot];
    if (old && old.id !== id || slot >= bus.departure || slot < bus.arrival) return false;
    if (level.id === 'anneal') {
      const from = plan[0].findIndex(item => item?.id === id);
      if (!moveBooking(plan, from, slot)) return false;
      const cost = evaluate(level, plan).cost;
      const increase = cost - state.history.at(-1);
      state.lastIncrease = increase > 0 ? increase : null;
      state.history.push(cost);
      state.best = Math.min(state.best, cost);
    } else if (!old) {
      const origin = plan.findIndex(row => row[slot]?.id === id);
      const previous = origin >= 0 ? plan[origin][slot] : null;
      if (previous) plan[origin][slot] = null;
      const power = previous ? previous.power : state.phase === 'live' ? defaultPower(level, plan, post, slot, bus) : level.id === 'intro' ? bus.need : 0;
      plan[post][slot] = { id, power };
      state.vertex = null;
    }
    state.slot = slot;
    state.post = post;
    state.bus = null;
    state.feedback = '';
    state.lastEvent = '';
    state.panel = state.phase === 'live' ? 'post' : null;
    if (state.panel) state.panelTrigger = `post-${post}`;
    if (lesson === 0) lesson = 1;
    return true;
  }

  function runShift() {
    if (state.phase !== 'briefing') return;
    state.phase = 'live';
    state.panel = null;
    openHour();
    render('bus-A');
  }

  function updateCountdown() {
    if (state.phase !== 'live') return;
    const remaining = Math.max(0, (state.deadline - performance.now()) / 1000);
    const label = `До конца часа ${Math.ceil(remaining)} сек.`;
    if (byId('clock-label').textContent !== label) byId('clock-label').textContent = label;
    byId('turn-progress').max = turnSeconds;
    byId('turn-progress').value = remaining;
  }

  function openHour() {
    clearInterval(tick);
    state.deadline = performance.now() + turnSeconds * 1000;
    tick = setInterval(() => {
      if (performance.now() >= state.deadline) advanceHour();
      else updateCountdown();
    }, 125);
  }

  function advanceHour() {
    const practice = lesson === 2 && state.phase === 'plan' && state.time === 0;
    if (state.phase !== 'live' && !practice) return;
    clearInterval(tick);
    const closing = state.time;
    const { next, issues, spent } = settleHour(state.level, state.plan, closing);
    const forecast = evaluate(state.level, state.plan);
    const hadGesture = Boolean(gesture?.ghost);
    endGesture();
    if (hadGesture) draggedPointer = true;
    const delivery = { practice, next, issues, spent, forecast, panel: state.panel, returnFocus: document.activeElement?.id };
    state.delivery = delivery;
    state.phase = 'charging';
    state.panel = null;
    state.bus = null;
    render('charge-progress');
    const started = performance.now();
    const previous = forecast.costs[closing];
    const duration = spent > previous ? chargeDuration : 720;
    const buses = state.level.buses.map(bus => ({
      button: findFocusable(`bus-${bus.id}`) || fleet.querySelector(`[data-id="${bus.id}"]`),
      from: forecast.energy[bus.id][closing], to: forecast.energy[bus.id][next], target: bus.initial + bus.need,
    })).filter(bus => bus.from !== bus.to);
    function animate(now) {
      if (state.delivery !== delivery || scene.dataset.view !== 'yard') return;
      const progress = Math.min(1, (now - started) / duration);
      byId('turn-progress').value = 100 * progress;
      const cost = Math.floor(previous + (spent - previous) * progress);
      const balance = `${cost} / ${state.level.budget}`;
      if (byId('cost').textContent !== balance) byId('cost').textContent = balance;
      byId('cost').classList.toggle('bad', cost > state.level.budget);
      for (const bus of buses) paintCharge(bus.button, bus.from + (bus.to - bus.from) * progress, bus.to, bus.target);
      if (progress === 1) completeHour(delivery);
      else chargeFrame = requestAnimationFrame(animate);
    }
    chargeFrame = requestAnimationFrame(animate);
  }

  function completeHour({ practice, next, issues, spent, forecast, panel, returnFocus }) {
    const closing = state.time;
    state.time = next;
    state.slot = next;
    state.feedback = '';
    state.lastEvent = '';
    state.delivery = null;
    if (practice) {
      state.phase = 'plan';
      render('gate');
      return;
    }
    if (issues.length) {
      state.outages.push(closing);
      state.lastEvent = `В ${hour(closing)} посты отключились. На этот час зарядка сорвалась.`;
    } else {
      const arrived = state.level.buses.find(bus => bus.arrival === next);
      const missed = forecast.departures.find(({ bus, deficit }) => deficit && bus.departure === next);
      if (missed) state.lastEvent = `Рейс ${missed.bus.number} остался у ворот. Заряда не хватило.`;
      else if (arrived) state.lastEvent = `Рейс ${arrived.number} вернулся. Поставь его на зарядку до ${hour(arrived.departure)}.`;
    }
    if (next === state.level.tariffs.length) {
      state.phase = 'done';
      state.panel = null;
      state.bus = null;
      const ready = readyCount(forecast);
      if (!state.record || ready > state.record.ready || (ready === state.record.ready && spent < state.record.cost)) {
        state.record = { ready, cost: spent };
        try { localStorage.setItem(recordKey(state.level), JSON.stringify(state.record)); } catch {}
      }
      render('result-title');
    } else {
      state.phase = 'live';
      if (panel === 'post' && state.plan[state.post][next]) state.panel = 'post';
      openHour();
      render(returnFocus === 'power' && state.panel ? 'power' : 'finish-hour');
    }
  }

  function openPanel(kind, trigger, keyboard) {
    state.panel = state.panel === kind && state.panelTrigger === trigger ? null : kind;
    state.panelTrigger = trigger;
    render(keyboard && state.panel ? 'close' : trigger);
  }

  function closePanel() {
    const trigger = state.panelTrigger;
    state.panel = null;
    state.bus = null;
    render(trigger);
  }

  function focusAfterBooking(fallback, keyboard) {
    if (!keyboard || lesson !== 4) return fallback;
    const nextBus = lessons[lesson].guide(state).bus;
    return nextBus ? `bus-${nextBus}` : 'coach-next';
  }

  scene.addEventListener('click', event => {
    if (draggedPointer && event.detail > 0) {
      draggedPointer = false;
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) {
      if (scene.dataset.view === 'yard' && state.panel && !inspector.contains(event.target) && !event.target.closest('.result, .coach')) closePanel();
      return;
    }
    const { action, id, focus } = button.dataset;
    if (action === 'menu') { showMenu(); return; }
    if (action === 'tutorial') { lesson = 0; start(lessons[0].level, true); return; }
    if (action === 'new') { lesson = null; start(1, true); return; }
    if (action === 'lesson-next' && lesson !== null) { advanceLesson(); return; }
    if (scene.dataset.view !== 'yard' || state.phase === 'charging') return;
    const post = Number(button.dataset.post);
    const slot = Number(button.dataset.slot);
    const keyboard = event.detail === 0;
    state.feedback = '';
    const trigger = focus || button.id;
    switch (action) {
      case 'mission':
      case 'station':
        state.bus = null;
        openPanel(action, trigger, keyboard);
        break;
      case 'gate': {
        if (state.phase === 'done') closePanel();
        else if (state.phase === 'briefing') runShift();
        else {
          state.bus = null;
          openPanel('gate', trigger, keyboard);
        }
        break;
      }
      case 'bus': {
        if (!canEdit()) return;
        const bookedPost = state.plan.findIndex(row => row[state.slot]?.id === id);
        if (state.bus === id) { closePanel(); return; }
        state.bus = id;
        if (state.level.id === 'anneal' || bookedPost >= 0) {
          state.post = Math.max(0, bookedPost);
          if (state.level.id === 'anneal') state.slot = state.plan[0].findIndex(item => item?.id === id);
          state.panel = null;
          openPanel('post', trigger, keyboard);
        } else openPanel('bus', trigger, false);
        break;
      }
      case 'post':
        if (!canEdit()) return;
        if (state.bus && bookBus(state.bus, post, suggestedDrop(post, state.bus))) render(focusAfterBooking(trigger, keyboard));
        else {
          state.post = post;
          state.bus = null;
          openPanel('post', trigger, keyboard);
        }
        break;
      case 'hour': {
        state.slot = slot;
        const booked = state.bus && !state.plan[post][slot] && bookBus(state.bus, post, slot);
        state.panel = booked && state.level.id === 'anneal' ? null : 'post';
        state.panelTrigger = `post-${post}`;
        render(booked ? focusAfterBooking(focus, keyboard) : focus);
        break;
      }
      case 'vertex': {
        const step = Number(button.dataset.step);
        const [x, y] = segment[step];
        state.plan = initialPlan(state.level);
        state.plan[0][1].power = x;
        state.plan[0][2].power = 8 - x;
        state.plan[1][1].power = y;
        state.plan[1][3].power = 18 - y;
        state.slot = 1;
        state.vertex = step;
        render(keyboard ? (step < 2 ? 'vertex-next' : lesson === null ? 'close' : 'coach-next') : undefined);
        break;
      }
      case 'remove':
        state.plan[state.post][state.slot] = null;
        state.vertex = null;
        render(state.phase === 'live' ? 'close' : `hour-${state.slot}`);
        break;
      case 'adjust': {
        const range = byId('power');
        if (!canEdit() || !range) break;
        const amount = range.valueAsNumber + Number(button.dataset.amount);
        range.value = Math.max(0, Math.min(Number(range.max), amount));
        setPower(range.valueAsNumber);
        break;
      }
      case 'close': closePanel(); break;
      case 'hour-next': advanceHour(); break;
      case 'repeat': start(state.index, true); break;
      case 'level': start(Number(button.dataset.level), true); break;
      case 'next': start(state.index + 1, true); break;
    }
  });

  inspector.addEventListener('input', event => {
    if (event.target.id === 'power' && canEdit()) setPower(event.target.valueAsNumber);
  });

  function setPower(amount) {
    const booking = state.plan[state.post][state.slot];
    const bus = state.level.buses.find(item => item.id === booking.id);
    const linked = linkedReservation(state.post, state.slot, bus);
    booking.power = amount;
    if (linked) linked.later.power = bus.need - booking.power;
    state.vertex = null;
    byId('power-readout').textContent = `+${booking.power}`;
    const changed = linked ? [state.slot, linked.paidSlot] : [state.slot];
    for (const at of changed) {
      const cell = inspector.querySelector(`[data-slot="${at}"]`);
      if (!cell) continue;
      const power = state.plan[state.post][at].power;
      cell.querySelector('strong').innerHTML = icon(bus) + ' ' + power + ' кВт';
      cell.style.setProperty('--power-level', (100 * power / bus.maxPower) + '%');
    }
    render(undefined, { keepInspector: true });
  }
  inspector.addEventListener('change', event => {
    if (event.target.id === 'power') render('power');
  });

  function dropAt(x, y, bus) {
    for (const node of document.elementsFromPoint(x, y)) {
      if (node.closest('.version-switch')) return null;
      const target = node.closest('[data-action="post"], [data-action="hour"]');
      if (!target) continue;
      const post = Number(target.dataset.post);
      const slot = target.dataset.action === 'hour' ? Number(target.dataset.slot) : suggestedDrop(post, bus);
      const booking = state.plan[post][slot];
      const route = state.level.buses.find(item => item.id === bus);
      const available = slot >= route.arrival && slot < route.departure && !booking;
      if (available) return { target, post, slot };
    }
    return null;
  }

  function showTargets(id) {
    for (const post of scene.querySelectorAll('.post')) {
      post.classList.toggle('can-drop', suggestedDrop(Number(post.dataset.post), id) >= 0);
    }
    const bus = state.level.buses.find(item => item.id === id);
    for (const cell of inspector.querySelectorAll('.hour')) {
      const slot = Number(cell.dataset.slot);
      const post = Number(cell.dataset.post);
      cell.classList.toggle('can-drop', slot >= bus.arrival && slot < bus.departure && !state.plan[post][slot]);
    }
  }

  function endGesture() {
    if (!gesture) return;
    gesture.ghost?.remove();
    gesture.button.classList.remove('is-dragging');
    scene.classList.remove('is-dragging-scene');
    scene.querySelectorAll('.can-drop, .is-over').forEach(item => item.classList.remove('can-drop', 'is-over'));
    if (gesture.button.hasPointerCapture(gesture.pointerId)) gesture.button.releasePointerCapture(gesture.pointerId);
    gesture = null;
  }

  scene.addEventListener('pointerdown', () => { draggedPointer = false; }, { capture: true });
  fleet.addEventListener('pointerdown', event => {
    const button = event.target.closest('.bus');
    if (!button || button.disabled || !canEdit() || !event.isPrimary || event.button !== 0) return;
    gesture = { button, id: button.dataset.id, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    button.setPointerCapture(event.pointerId);
  });

  fleet.addEventListener('pointermove', event => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (!gesture.ghost) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 7) return;
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.width = `${gesture.button.getBoundingClientRect().width}px`;
      ghost.append(gesture.button.querySelector('.bus-art').cloneNode(true));
      scene.append(ghost);
      gesture.ghost = ghost;
      gesture.button.classList.add('is-dragging');
      if (state.panel === 'bus') { state.panel = null; inspector.hidden = true; }
      scene.classList.add('is-dragging-scene');
      showTargets(gesture.id);
    }
    gesture.ghost.style.left = `${event.clientX}px`;
    gesture.ghost.style.top = `${event.clientY}px`;
    const drop = dropAt(event.clientX, event.clientY, gesture.id);
    scene.querySelector('.is-over')?.classList.remove('is-over');
    drop?.target.classList.add('is-over');
  });

  fleet.addEventListener('pointerup', event => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dragging = Boolean(gesture.ghost);
    const id = gesture.id;
    const target = dragging ? dropAt(event.clientX, event.clientY, id) : null;
    endGesture();
    if (!dragging) return;
    draggedPointer = true;
    if (target && bookBus(id, target.post, target.slot)) render();
    else {
      if (lesson === null) {
        state.feedback = 'Бронь не изменилась. Отпусти автобус на подсвеченном посту или свободном часе.';
        renderHint(evaluate(state.level, state.plan));
      }
      if (state.bus) showTargets(state.bus);
    }
  });

  fleet.addEventListener('pointercancel', endGesture);
  fleet.addEventListener('lostpointercapture', event => {
    if (gesture?.pointerId === event.pointerId) endGesture();
  });
  scene.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gesture?.ghost) endGesture();
    if (event.key === 'Escape' && scene.dataset.view === 'yard' && state.panel) closePanel();
  });
  fleet.addEventListener('dragstart', event => event.preventDefault());
  window.addEventListener('resize', positionInspector);
  window.addEventListener('scroll', positionInspector, { passive: true });
  showMenu(false);
})();
