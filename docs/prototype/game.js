(() => {
  const { levels, hour, initialPlan, evaluate, moveBooking, annealingChance } = Depot;
  const byId = id => document.getElementById(id);
  const scene = byId('scene');
  const inspector = byId('inspector');
  const fleet = byId('fleet');
  const coach = byId('coach');
  const lessons = DepotTutorial;
  const segment = [[0, 0], [8, 0], [8, 12]];
  let state;
  let tick;
  let gesture;
  let lesson = null;
  let draggedPointer = false;
  const formatCost = cost => `${cost} кр.`;
  const icon = bus => `<span aria-hidden="true" class="route-icon ${bus.color}">${bus.icon}</span>`;
  const readyCount = forecast => forecast.departures.filter(item => !item.deficit).length;
  const recordKey = level => `depot-best-${level.id}-v1`;

  function loadRecord(level) {
    try { return JSON.parse(localStorage.getItem(recordKey(level))); }
    catch { return null; }
  }

  function showMenu(focus = true) {
    clearInterval(tick);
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
    endGesture();
    const level = levels[index];
    const plan = initialPlan(level);
    const cost = evaluate(level, plan).cost;
    state = {
      index, level, plan, slot: level.id === 'grid' ? 1 : 0, post: 0,
      bus: null, panel: null, panelTrigger: null, phase: 'plan', time: 0, vertex: null,
      history: [cost], best: cost, lastIncrease: null, record: loadRecord(level),
    };
    scene.dataset.view = 'yard';
    byId('start-menu').hidden = true;
    fleet.replaceChildren();
    byId('result').replaceChildren();
    render();
    if (returnFocus) findFocusable(lesson === null ? 'mission' : lessons[lesson].target)?.focus({ preventScroll: true });
  }

  function advanceLesson() {
    const forecast = evaluate(state.level, state.plan);
    if (!lessons[lesson].guide(state, forecast).next) return;
    if (lesson === lessons.length - 1) {
      lesson = null;
      start(0);
      findFocusable('bus-A')?.focus({ preventScroll: true });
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
      const focus = lesson === 4 ? guide.bus && findFocusable(`bus-${guide.bus}`) : findFocusable(step.target);
      if (focus) targets.add(focus);
      if (lesson === 0 || (lesson === 4 && guide.bus)) targets.add(findFocusable('post-0'));
      if (lesson === 1 && !inspector.hidden) targets.add(findFocusable('bus-A'));
      if (lesson >= 3) targets.add(scene.querySelector('.shift-readings'));
      if (!inspector.hidden) targets.add(inspector);
      coach.dataset.step = lesson;
      byId('coach-progress').value = lesson + 1;
      byId('coach-count').textContent = `${lesson + 1} из ${lessons.length}`;
      if (byId('coach-title').textContent !== step.title) byId('coach-title').textContent = step.title;
      if (byId('coach-text').textContent !== guide.text) byId('coach-text').textContent = guide.text;
      const next = byId('coach-next');
      next.hidden = !guide.next;
      next.textContent = guide.next || '';
    }
    for (const element of scene.querySelectorAll('.world-item, .shift-readings, #mission, #inspector')) {
      element.classList.toggle('coach-target', targets.has(element));
      element.inert = active && (!targets.has(element) || (lesson === 1 && element.matches('.bus')));
    }
  }

  function render(focus, { keepInspector = false } = {}) {
    const { level, slot, time, phase, panel } = state;
    const forecast = evaluate(level, state.plan);
    const planning = phase === 'plan';
    const currentHour = planning ? slot : time;
    const issue = forecast.issues.find(item => item.slot === slot) || forecast.issues[0];
    const displayedCost = planning ? forecast.cost : forecast.costs[time];
    scene.classList.toggle('dawn', time >= level.tariffs.length - 1);
    byId('mission').textContent = level.title;
    byId('mission').disabled = phase === 'running';
    byId('mission').setAttribute('aria-expanded', panel === 'mission');
    byId('clock').textContent = hour(time);
    byId('cost').textContent = `${displayedCost} / ${level.budget}`;
    byId('cost-label').textContent = planning ? 'План / бюджет · кр.' : 'Потрачено · кр.';
    byId('cost').classList.toggle('bad', displayedCost > level.budget);
    const station = byId('station');
    station.classList.toggle('is-error', forecast.loads[currentHour] > level.limits[currentHour]);
    station.setAttribute('aria-expanded', panel === 'station');
    renderFleet(forecast, currentHour);
    renderPosts(forecast, currentHour);
    renderGate(forecast);
    renderHint(forecast, issue);
    if (!keepInspector) renderInspector(forecast, issue);
    updatePostStatus(forecast);
    renderCoach(forecast);
    positionInspector();
    if (phase === 'done' && !byId('result').hasChildNodes()) renderResult(forecast);
    byId('result').hidden = phase !== 'done' || Boolean(panel);
    if (focus) findFocusable(focus)?.focus({ preventScroll: true });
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
    const target = anchor.getBoundingClientRect();
    const coachBox = coach.hidden ? null : coach.querySelector('.coach-card').getBoundingClientRect();
    const nearby = [...scene.querySelectorAll('.world-item:not([hidden])')].filter(item => item !== anchor)
      .map(item => ({ box: item.getBoundingClientRect(), weight: item.classList.contains('coach-target') ? 1 : .06 }));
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
          <span class="route-label">${icon(bus)} ${bus.number} <span class="battery" aria-hidden="true"><i></i></span></span>`;
        fleet.append(button);
      }
      const post = plan.findIndex(row => row[at]?.id === bus.id);
      if (post >= 0) button.dataset.berth = post;
      const departing = phase !== 'plan' && !deficit && time === bus.departure;
      const departed = phase !== 'plan' && !deficit && time > bus.departure;
      const current = forecast.energy[bus.id][time];
      const shown = phase === 'plan' ? charge : current;
      const target = bus.initial + bus.need;
      button.style.setProperty('--charge', Math.min(100, 100 * shown / target) + '%');
      button.classList.toggle('is-docked', post >= 0 && !departing);
      button.classList.toggle('leaving', departing);
      button.hidden = departed;
      button.disabled = phase !== 'plan';
      button.setAttribute('aria-pressed', String(selected === bus.id));
      button.setAttribute('aria-label', `Рейс ${bus.number}, ${bus.destination}, ${shown} из ${target} кВт·ч${phase === 'plan' ? ' к выезду' : ''}, выезд в ${hour(bus.departure)}`);
    }
  }

  function suggestedDrop(post, id, wanted = state.slot) {
    const { level, plan } = state;
    const bus = level.buses.find(item => item.id === id);
    if (level.id === 'anneal') return plan[0].findIndex(item => !item);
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
      const issue = forecast.issues.some(item => item.posts.includes(index) && item.slot === at);
      const classes = ['prop post world-item', current ? 'is-on' : '', issue ? 'is-error' : ''];
      const bus = state.bus || gesture?.id;
      if (phase === 'plan' && bus && suggestedDrop(index, bus) >= 0) classes.push('can-drop');
      return `<button class="${classes.join(' ')}" type="button" data-action="post" data-post="${index}" data-focus="post-${index}"
        aria-controls="inspector" aria-expanded="${panel === 'post' && post === index}" ${phase === 'running' ? 'disabled' : ''}>
        <span class="prop-art" aria-hidden="true"></span><span class="prop-label"><i aria-hidden="true"></i> Пост ${index + 1}</span></button>`;
    }).join('');
  }

  function renderGate(forecast) {
    const { level, phase, time, panel } = state;
    const gate = byId('gate');
    const ready = readyCount(forecast) === level.buses.length && !forecast.issues.length && forecast.cost <= level.budget;
    gate.disabled = phase === 'running';
    gate.classList.toggle('is-ready', phase === 'plan' && ready);
    gate.classList.toggle('is-error', phase === 'plan' && Boolean(forecast.issues.length));
    gate.classList.toggle('needs-charge', phase === 'plan' && !ready && !forecast.issues.length);
    gate.setAttribute('aria-expanded', panel === 'gate');
    byId('gate-text').textContent = phase === 'running' ? 'Смена идёт' : phase === 'done' ? 'Итог смены' : ready ? 'Выпустить рейсы' : 'Проверить рейсы';
    const departureBoard = byId('departures');
    const justLeft = phase === 'plan' ? [] : forecast.departures.filter(item => item.bus.departure === time);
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
    else if (planning && forecast.cost <= level.budget && readyCount(forecast) === level.buses.length) message = 'План готов. Открой ворота.';
    else if (planning && level.id === 'grid') message = 'Открой пост. Перенеси зарядку на дешёвый час.';
    else if (planning) message = 'Перетащи автобус на пост, чтобы занять свободный час.';
    else if (phase === 'running') message = `На табло ${hour(time)}`;
    if (message !== el.textContent) el.textContent = message;
    el.classList.toggle('bad', Boolean(planning && issue));
  }

  function panelMarkup(title, content) {
    return `<div class="inspector-header"><h2 id="inspector-title">${title}</h2>
      <button type="button" class="close" data-action="close" data-focus="close" aria-label="Закрыть">×</button></div>${content}`;
  }

  function renderInspector(forecast, issue) {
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
        const { bus, charge, deficit } = forecast.departures.find(item => item.bus.id === selected);
        inspector.innerHTML = panelMarkup(`${icon(bus)} ${bus.number} · ${bus.destination}`,
          `<p>Выезд в ${hour(bus.departure)} · ${charge} из ${bus.initial + bus.need} кВт·ч</p>
          <p class="meta">${deficit ? `Нужно ещё ${deficit} кВт·ч.` : 'Заряда хватит до выезда.'}</p>`);
        break;
      }
      case 'gate': {
        const rows = forecast.departures.map(({ bus, deficit }) =>
          `<div class="departure-row"><strong>${icon(bus)} ${bus.number} · ${bus.destination}</strong><time>${hour(bus.departure)}</time>
          <small class="${deficit ? 'warning' : 'positive'}">${deficit ? `△ Не хватает ${deficit} кВт·ч` : '✓ Рейс готов'}</small></div>`).join('');
        inspector.innerHTML = panelMarkup('Табло у ворот', rows + (phase === 'plan' && lesson === null
          ? `${issue ? `<p class="warning">${hour(issue.slot)} · ${issue.message}</p>` : ''}
            <button type="button" id="run" class="primary" data-action="run">${issue ? 'К нарушению' : 'Запустить смену'}</button>`
          : ''));
        break;
      }
      case 'mission':
        inspector.innerHTML = panelMarkup('Задачи смены', `<div class="choices">${levels.map((item, index) =>
          `<button class="choice" type="button" data-action="level" data-level="${index}" data-focus="level-${index}"
          ${item === level ? 'aria-current="true"' : ''}>${item.title}</button>`).join('')}</div>
          <div class="mission-actions">
            <button type="button" class="text-button" data-action="repeat">Начать заново</button>
            <button type="button" class="text-button" data-action="menu">Главное меню</button>
          </div>`);
        break;
    }
  }

  function linkedReservation(post, slot, bus) {
    if (state.level.id !== 'grid' || slot !== 1) return null;
    const paidSlot = bus.id === 'A' ? 2 : 3;
    const fixedPost = bus.id === 'A' ? 0 : 1;
    const booking = state.plan[post][slot];
    const later = state.plan[post][paidSlot];
    if (post === fixedPost && later?.id === bus.id && later.power + booking.power === bus.need) {
      return { paidSlot, later };
    }
    return null;
  }

  function renderPostDetail(forecast) {
    const { level, plan, post, slot, phase, bus: selected, lastIncrease } = state;
    const anneal = level.id === 'anneal';
    const row = plan[post];
    const booking = row[slot];
    const bus = level.buses.find(item => item.id === booking?.id);
    const hours = row.map((item, at) => {
      const error = forecast.issues.some(issue => issue.slot === at && issue.posts.includes(post));
      const vehicle = level.buses.find(candidate => candidate.id === item?.id);
      const description = vehicle ? (anneal ? vehicle.number : `${item.power} кВт`) : 'Свободно';
      return `<button type="button" class="choice hour ${level.tariffs[at] === Math.min(...level.tariffs) ? 'cheap' : ''} ${error ? 'bad' : ''}"
        data-action="hour" data-post="${post}" data-slot="${at}" data-focus="hour-${at}" aria-pressed="${at === slot}"
        style="--power-level:${item ? 100 * item.power / vehicle.maxPower : 0}%" ${lesson === 1 ? 'disabled' : ''}
        aria-label="${hour(at)}, тариф ${level.tariffs[at]} кредита, ${vehicle ? 'рейс ' + vehicle.number + ', ' + item.power + ' кВт' : 'свободно'}">
        <span>${hour(at)} · ${level.tariffs[at]} кр.</span><strong>${vehicle ? icon(vehicle) + ' ' : ''}${description}</strong></button>`;
    }).join('');
    const linked = booking && linkedReservation(post, slot, bus);
    const power = phase === 'plan' && booking && !anneal
      ? `<div class="power-row"><label for="power">Мощность</label>
        <input type="range" id="power" min="0" max="${linked ? Math.min(bus.maxPower, bus.need) : bus.maxPower}" step="1" value="${booking.power}">
        <output id="power-readout" for="power">${booking.power} кВт</output></div>
        ${linked ? `<p class="meta power-note">Перенос зарядки из ${hour(linked.paidSlot)} в ${hour(slot)}</p>` : ''}
        ${lesson === null ? '<button type="button" class="text-button" data-action="remove">Снять бронь</button>' : ''}` : '';
    const annealHint = lastIncrease > 0
      ? `<p class="meta">Ход дороже на ${formatCost(lastIncrease)}. Отжиг примет его с шансом ${Math.round(100 * annealingChance(lastIncrease, 4))}% при T = 4 и ${Math.round(100 * annealingChance(lastIncrease, .5))}% при T = 0,5.</p>`
      : '';
    const exercise = anneal
      ? `<p>${state.history.slice(-5).join(' → ')} кр. · лучший ${formatCost(state.best)}</p>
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
    const gauge = `<p>${hour(at)} · ${load} / ${limit} кВт</p><div class="gauge ${load > limit ? 'bad' : ''}"
      role="meter" aria-label="Нагрузка подстанции" aria-valuetext="${load} из ${limit} кВт" aria-valuenow="${Math.min(load, limit)}" aria-valuemin="0" aria-valuemax="${limit}">
      <i style="--load:${Math.min(100, load / limit * 100)}%"></i></div>`;
    if (level.id !== 'grid' || phase !== 'plan') return panelMarkup('Подстанция', gauge);
    if (vertex === null) return panelMarkup('Подстанция', gauge +
      '<button type="button" class="text-button" data-action="vertex" data-step="0">Разобрать дешёвый час</button>');
    const position = [['0%', '0%'], ['80%', '0%'], ['80%', '60%']][vertex];
    const explanations = [
      'Оба автобуса заряжаются в дорогих окнах. Кому выгоднее дать дешёвый час первым?',
      'Рейс 24 берёт в 01:00 все нужные 8 кВт·ч и экономит 16 кр. Его заряд достиг цели.',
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
    const { level, index, record } = state;
    const ready = readyCount(forecast);
    const success = ready === level.buses.length && forecast.cost <= level.budget;
    byId('result').innerHTML = `<h2 tabindex="-1" id="result-title">${success ? 'Смена по плану' : 'Смена завершена'}</h2>
      ${ready ? '<img src="art/station.webp" alt="Утренняя остановка у вокзала">' : ''}
      <p>Рейсы ${ready}/${level.buses.length} · потрачено ${formatCost(forecast.cost)}
      ${forecast.cost > level.budget ? ` · сверх бюджета ${formatCost(forecast.cost - level.budget)}` : ''}</p>
      ${forecast.departures.filter(item => item.deficit).map(({ bus, deficit }) =>
        `<p class="meta">Рейс ${bus.number} остался у ворот · не хватило ${deficit} кВт·ч.</p>`).join('')}
      <p class="meta">Лучший результат · ${record.ready}/${level.buses.length} за ${formatCost(record.cost)}</p>
      <div class="actions">${index + 1 < levels.length ? '<button type="button" class="primary" data-action="next">Следующая задача</button>' : ''}
      <button type="button" class="secondary" data-action="repeat">Повторить смену</button></div>`;
  }

  function bookBus(id, post, slot) {
    if (slot < 0 || state.phase !== 'plan') return false;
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
      const power = origin >= 0 ? plan[origin][slot].power : level.id === 'intro' ? bus.need : 0;
      if (origin >= 0) plan[origin][slot] = null;
      plan[post][slot] = { id, power };
      state.vertex = null;
    }
    state.slot = slot;
    state.post = post;
    state.bus = null;
    state.feedback = '';
    state.panel = level.id === 'anneal' ? 'post' : null;
    if (state.panel) state.panelTrigger = `post-${post}`;
    if (lesson === 0) lesson = 1;
    return true;
  }

  function runShift() {
    const forecast = evaluate(state.level, state.plan);
    const issue = forecast.issues[0];
    if (issue) {
      state.post = issue.posts[0];
      state.slot = issue.slot;
      state.panel = 'post';
      state.panelTrigger = `post-${state.post}`;
      render(`hour-${state.slot}`);
      return;
    }
    state.phase = 'running';
    state.panel = null;
    state.bus = null;
    render();
    tick = setInterval(() => {
      state.time += 1;
      if (state.time === state.level.tariffs.length) {
        clearInterval(tick);
        state.phase = 'done';
        const ready = readyCount(forecast);
        const cost = forecast.cost;
        if (!state.record || ready > state.record.ready || (ready === state.record.ready && cost < state.record.cost)) {
          state.record = { ready, cost };
          try { localStorage.setItem(recordKey(state.level), JSON.stringify(state.record)); } catch {}
        }
      }
      render();
      if (state.phase === 'done') byId('result-title').focus({ preventScroll: true });
    }, 850);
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
    if (scene.dataset.view !== 'yard') return;
    const post = Number(button.dataset.post);
    const slot = Number(button.dataset.slot);
    const keyboard = event.detail === 0;
    if (state.phase === 'running') return;
    state.feedback = '';
    const trigger = focus || button.id;
    switch (action) {
      case 'mission':
      case 'station':
        state.bus = null;
        openPanel(action, trigger, keyboard);
        break;
      case 'gate': {
        const forecast = evaluate(state.level, state.plan);
        if (state.phase === 'done') closePanel();
        else if (lesson === null && readyCount(forecast) === state.level.buses.length && forecast.cost <= state.level.budget && !forecast.issues.length) runShift();
        else {
          state.bus = null;
          openPanel('gate', trigger, keyboard);
        }
        break;
      }
      case 'bus': {
        if (state.phase !== 'plan') return;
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
        state.panel = 'post';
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
        render(`hour-${state.slot}`);
        break;
      case 'close': closePanel(); break;
      case 'run': runShift(); break;
      case 'repeat': start(state.index, true); break;
      case 'level': start(Number(button.dataset.level), true); break;
      case 'next': start(state.index + 1, true); break;
    }
  });

  inspector.addEventListener('input', event => {
    if (event.target.id !== 'power' || state.phase !== 'plan') return;
    const booking = state.plan[state.post][state.slot];
    const bus = state.level.buses.find(item => item.id === booking.id);
    const linked = linkedReservation(state.post, state.slot, bus);
    booking.power = event.target.valueAsNumber;
    if (linked) linked.later.power = bus.need - booking.power;
    state.vertex = null;
    byId('power-readout').textContent = `${booking.power} кВт`;
    const changed = linked ? [state.slot, linked.paidSlot] : [state.slot];
    for (const at of changed) {
      const cell = inspector.querySelector(`[data-slot="${at}"]`);
      const power = state.plan[state.post][at].power;
      cell.querySelector('strong').innerHTML = icon(bus) + ' ' + power + ' кВт';
      cell.style.setProperty('--power-level', (100 * power / bus.maxPower) + '%');
    }
    render(undefined, { keepInspector: true });
  });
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
    if (!button || state.phase !== 'plan' || !event.isPrimary || event.button !== 0) return;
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
