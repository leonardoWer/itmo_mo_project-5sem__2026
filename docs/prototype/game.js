(() => {
  const { levels, hour, initialPlan, evaluate, moveBooking, annealingChance } = Depot;
  const byId = id => document.getElementById(id);
  const scene = byId('scene');
  let state;
  let tick;
  const costText = cost => `${cost} кр.`;
  const routeIcon = bus => `<span aria-hidden="true" class="route-icon ${bus.color}">${bus.icon}</span>`;
  const budgetText = level => `Бюджет ${costText(level.budget)}`;
  const bestKey = level => `depot-best-${level.id}-v1`;

  function loadRecord(level) {
    try { return JSON.parse(localStorage.getItem(bestKey(level))); }
    catch { return null; }
  }

  function start(index = 0, focus = '') {
    clearInterval(tick);
    const level = levels[index];
    const plan = initialPlan(level);
    const cost = evaluate(level, plan).cost;
    state = {
      index, level, plan, slot: level.id === 'grid' ? 1 : 0,
      post: level.id === 'anneal' ? 0 : null, bus: null, station: false, phase: 'plan', time: 0,
      note: '', bestPlan: cost, history: [cost],
      delta: null, record: loadRecord(level),
    };
    byId('level').value = index;
    render(focus);
  }

  function render(focus = document.activeElement?.dataset.focus) {
    const { level, slot, time, phase } = state;
    const forecast = evaluate(level, state.plan);
    const running = phase === 'running';
    const planning = phase === 'plan';
    const loadSlot = running ? Math.min(time, level.tariffs.length - 1) : slot;
    const displayedCost = planning ? forecast.cost : forecast.costs[time];
    scene.classList.toggle('dawn', time >= level.tariffs.length - 1);
    byId('shift-title').textContent = level.title;
    byId('objective').textContent = level.prompt;
    byId('clock').textContent = hour(time);
    byId('cost-label').textContent = planning ? 'Прогноз' : 'Потрачено';
    byId('cost').textContent = `${costText(displayedCost)} / ${level.budget}`;
    byId('cost').classList.toggle('cost-over', displayedCost > level.budget);
    byId('station-load').textContent = `${hour(loadSlot)} · ${forecast.loads[loadSlot]}/${level.limits[loadSlot]} кВт`;
    byId('station').setAttribute('aria-expanded', state.station);
    byId('station-detail').hidden = !state.station;
    if (state.station) renderStation(forecast, loadSlot);
    renderFleet(forecast);
    renderPosts(forecast);
    renderGate(forecast);
    const message = byId('message');
    const issue = forecast.issues.find(item => item.slot === slot) || forecast.issues[0];
    const late = forecast.departures.find(item => item.deficit);
    message.classList.toggle('bad', Boolean(planning && issue));
    message.classList.toggle('good', phase === 'done' && !late && displayedCost <= level.budget);
    const note = phase === 'done' ? 'Смена завершена. Итог и повтор доступны ниже.'
      : running ? (state.note || `Идёт зарядка · ${hour(time)}`)
      : issue ? `${hour(issue.slot)} · ${issue.message} Исправь отмеченную бронь.`
      : state.note || (late ? `Рейс ${late.bus.number} · к выезду не хватает ${late.deficit} кВт·ч.` : `Все рейсы успевают по плану. ${budgetText(level)}`);
    if (message.textContent !== note) message.textContent = note;
    renderResult(forecast);
    if (focus) {
      [...document.querySelectorAll('[data-focus]')].find(element => element.dataset.focus === focus && !element.disabled)
        ?.focus({ preventScroll: true });
    }
  }

  function renderFleet(forecast) {
    const { level, phase, time, bus: selected, plan, slot } = state;
    byId('fleet').innerHTML = forecast.departures.map(({ bus, charge, deficit }) => {
      const current = forecast.energy[bus.id][time];
      const connected = plan.findIndex(row => row[Math.min(time, level.tariffs.length - 1)]?.id === bus.id
        && row[Math.min(time, level.tariffs.length - 1)].power > 0);
      const booked = plan.findIndex(row => row[slot]?.id === bus.id);
      const atGate = phase !== 'plan' && time >= bus.departure;
      const status = atGate ? (deficit ? 'Остался в депо' : 'На линии')
        : phase === 'running' && connected >= 0 ? `Заряжается · пост ${connected + 1}`
        : phase === 'plan' && booked >= 0 ? `Бронь · пост ${booked + 1}` : 'На стоянке';
      const total = bus.initial + bus.need;
      const art = `<span class="bus-art ${bus.color}" aria-hidden="true"></span>`;
      return `<button type="button" class="bus" data-action="bus" data-id="${bus.id}" data-focus="bus-${bus.id}"
        aria-pressed="${selected === bus.id}" draggable="${phase === 'plan' && level.id !== 'anneal'}"
        ${phase === 'plan' && level.id !== 'anneal' ? '' : 'disabled'}>
        ${art}<span><strong>${routeIcon(bus)} ${bus.number} · ${bus.destination}</strong>
        <small>${current}/${total} кВт·ч · ${status}</small>
        <small>Выезд ${hour(bus.departure)} · прогноз ${charge} кВт·ч</small>
        <span class="battery" aria-hidden="true"><i style="width:${Math.min(100, 100 * current / total)}%"></i></span></span></button>`;
    }).join('');
  }

  function renderPosts(forecast) {
    const { level, plan, post, slot, phase, time } = state;
    byId('posts').innerHTML = plan.map((row, index) => {
      const expanded = post === index && phase === 'plan';
      const current = row[phase === 'plan' ? slot : time];
      const busOnPost = level.buses.find(item => item.id === current?.id);
      const slots = row.map((booking, at) => {
        const bad = forecast.issues.some(issue => issue.slot === at && issue.posts.includes(index));
        const classes = ['slot'];
        if (level.tariffs[at] === Math.min(...level.tariffs)) classes.push('cheap');
        if (bad) classes.push('is-error');
        if (phase !== 'plan' && at < time) classes.push('past');
        if (phase === 'running' && at === time) classes.push('now');
        const bus = level.buses.find(item => item.id === booking?.id);
        const label = bus ? `${bus.number} · ${booking.power} кВт` : 'Свободно';
        return `<button class="${classes.join(' ')}" type="button" data-action="slot" data-post="${index}" data-slot="${at}"
          aria-pressed="${expanded && slot === at}" data-focus="slot-${index}-${at}"
          aria-label="Пост ${index + 1}, ${hour(at)}, ${label}, тариф ${level.tariffs[at]}${bad ? ', нарушение' : ''}"
          ${phase === 'plan' ? '' : 'disabled'}><span>${hour(at)} · ${level.tariffs[at]} кр.</span>
          <strong>${bus ? routeIcon(bus) + ' ' + bus.number : 'Свободно'}</strong>
          <small>${bad ? '⚠ ' : ''}${booking ? booking.power + ' кВт' : '—'}</small></button>`;
      }).join('');
      return `<div class="post" data-drop-post="${index}">
        <button type="button" class="post-head" data-action="post" data-post="${index}" data-focus="post-${index}"
        aria-expanded="${expanded}" aria-controls="editor-${index}" ${phase === 'plan' ? '' : 'disabled'}>
        <span aria-hidden="true">ϟ</span> Пост ${String(index + 1).padStart(2, '0')}${expanded ? ' · ' + hour(slot) : ''}
        ${busOnPost ? `<span class="bus-art post-bus ${busOnPost.color}${phase === 'running' && current.power > 0 ? ' charging' : ''}" aria-hidden="true"></span>` : ''}</button>
        <div class="slots" style="--slots:${row.length}">${slots}</div>
        <div id="editor-${index}" ${expanded ? '' : 'hidden'}>${expanded ? editor(forecast, index, slot) : ''}</div>
      </div>`;
    }).join('');
  }

  function editor(forecast, post, slot) {
    const { level, plan, delta, history, bestPlan } = state;
    const booking = plan[post][slot];
    if (level.id === 'anneal') {
      const empty = plan[0].findIndex(item => !item);
      const explanation = delta > 0
        ? `Ход дороже на ${costText(delta)}. Шанс принять его в отжиге: ${Math.round(100 * annealingChance(delta, 4))}% при T = 4 и ${Math.round(100 * annealingChance(delta, .5))}% при T = 0,5.`
        : 'При высокой температуре отжиг чаще принимает дорогие ходы и может выйти из тупика.';
      return `<div class="inset">
        <p>Планы: ${history.slice(-6).join(' → ')} кр. · лучший ${costText(bestPlan)}</p>
        <p>${explanation}</p>
        ${booking && empty !== -1 ? `<div class="controls"><button type="button" data-action="move" data-slot="${empty}" data-focus="move">Перенести бронь в ${hour(empty)}</button></div>`
          : '<p>Выбери занятую ячейку, чтобы перенести её бронь сюда.</p>'}
      </div>`;
    }
    const tariff = `<p>${hour(slot)} · ${costText(level.tariffs[slot])}/кВт·ч · подстанция ${forecast.loads[slot]}/${level.limits[slot]} кВт</p>`;
    if (!booking) {
      return `<div class="inset">${tariff}<div class="controls">${level.buses.map(bus =>
        `<button type="button" data-action="assign" data-id="${bus.id}" data-focus="assign-${bus.id}">Поставить рейс ${bus.number}</button>`
      ).join('')}</div></div>`;
    }
    const bus = level.buses.find(item => item.id === booking.id);
    return `<div class="inset">${tariff}
      <form class="controls" id="power-form">
        <label for="power">Рейс ${bus.number} · кВт</label>
        <button type="button" data-action="power" data-delta="-1" data-focus="power-down" aria-label="Уменьшить мощность на 1 кВт">−</button>
        <input id="power" type="number" step="1" min="0" max="${bus.maxPower}" value="${booking.power}" data-focus="power-value">
        <button type="button" data-action="power" data-delta="1" data-focus="power-up" aria-label="Увеличить мощность на 1 кВт">+</button>
        <button type="submit" data-focus="apply-power">Задать</button>
        <button type="button" data-action="remove" data-focus="remove">Снять бронь</button>
      </form></div>`;
  }

  function renderStation(forecast, slot) {
    const { level, phase, vertex } = state;
    const detail = byId('station-detail');
    const base = `<p><strong>${hour(slot)} · Подстанция</strong><br>${forecast.loads[slot]} из ${level.limits[slot]} кВт · тариф ${costText(level.tariffs[slot])}/кВт·ч</p>`;
    const steps = [
      ['(0, 0)', 'Оба автобуса заряжаются в более дорогих окнах.'],
      ['(8, 0)', 'Рейс 24 получил все нужные 8 кВт·ч в дешёвый час. Это ограничение стало активным.'],
      ['(8, 12)', 'Весь дешёвый час занят: 8 + 12 = 20 кВт. Дальше мешает лимит подстанции.'],
    ];
    const active = vertex ?? 0;
    const chart = `<div class="simplex-plot" role="img" aria-label="Допустимая область: x от 0 до 8, y от 0 до 18, x + y не больше 20."
      data-step="${active}"><span class="area"></span><span class="path-x"></span><span class="path-y"></span>
      <i class="point first"></i><i class="point second"></i><i class="point third"></i><span class="axis-x">x</span><span class="axis-y">y</span></div>`;
    detail.innerHTML = base + (level.id === 'grid' && phase === 'plan' ? `
      <p><strong>Симплекс · переходы между вершинами</strong></p>
      <p>x и y — кВт для рейсов 24 и 61 в 01:00. За перенесённый кВт·ч рейс 24 экономит 2 кр., рейс 61 — 1 кр.</p>
      ${chart}
      <div class="vertex-bar">${steps.map(([label], index) =>
        `<button type="button" data-action="vertex" data-step="${index}" data-focus="vertex-${index}" aria-pressed="${active === index}">${label}</button>`
      ).join('')}</div><p>${steps[active][1]} Кнопки меняют мощности на постах.</p>` : '');
  }

  function renderGate(forecast) {
    const { level, phase, time } = state;
    byId('departures').innerHTML = forecast.departures.map(({ bus, charge, deficit }) => {
      const left = phase !== 'plan' && time >= bus.departure;
      const status = left ? (deficit ? `Рейс задержан · −${deficit} кВт·ч` : 'Рейс на линии')
        : deficit ? `Не хватает ${deficit} кВт·ч` : `Готов по плану · ${charge} кВт·ч`;
      return `<div class="departure ${left ? (deficit ? 'missed' : 'sent') : ''}">
        <strong>${routeIcon(bus)} ${bus.number} · ${bus.destination}</strong><time>${hour(bus.departure)}</time><small>${status}</small></div>`;
    }).join('');
    const stationRoute = forecast.departures.find(item => item.bus.id === 'A');
    const destination = byId('destination');
    const arrived = phase !== 'plan' && time >= stationRoute.bus.departure;
    destination.hidden = !arrived;
    if (arrived && !destination.hasChildNodes()) {
      destination.innerHTML = `<span class="bus-art mint ${stationRoute.deficit ? 'waiting' : 'leaving'}" aria-hidden="true"></span>
        <span>${stationRoute.deficit ? 'Вокзал · пассажиры ждут' : 'Вокзал · рейс вышел'}</span>`;
    }
    if (!arrived) destination.replaceChildren();
    const run = byId('run');
    run.hidden = phase === 'done';
    run.disabled = phase === 'running';
    run.textContent = phase === 'running' ? 'Смена идёт…' : 'Запустить смену';
    if (phase === 'plan' && forecast.issues.length) run.setAttribute('aria-describedby', 'message');
    else run.removeAttribute('aria-describedby');
  }

  function renderResult(forecast) {
    const result = byId('result');
    result.hidden = state.phase !== 'done';
    if (result.hidden) return;
    const ready = forecast.departures.filter(item => !item.deficit).length;
    const success = ready === state.level.buses.length && forecast.cost <= state.level.budget;
    const more = state.index < levels.length - 1;
    const budget = forecast.cost > state.level.budget
      ? `Бюджет превышен на ${costText(forecast.cost - state.level.budget)}`
      : 'Бюджет соблюдён';
    const record = state.record;
    result.innerHTML = `<h3 tabindex="-1" id="result-title">${success ? 'Смена по плану' : 'Смена завершена с отклонениями'}</h3>
      <p>Рейсы ${ready}/${state.level.buses.length} · потрачено ${costText(forecast.cost)} · ${budget}</p>
      ${record ? `<p>Лучший результат · ${record.ready}/${state.level.buses.length} рейса за ${costText(record.cost)}</p>` : ''}
      <button type="button" class="secondary" data-action="repeat">Повторить смену</button>
      ${more ? '<button type="button" class="secondary" data-action="next">Следующая задача</button>' : ''}`;
  }

  function noteChange(before, text) {
    const forecast = evaluate(state.level, state.plan);
    const shift = forecast.cost - before.cost;
    const change = shift ? `Стоимость ${shift > 0 ? '+' : '−'}${costText(Math.abs(shift))}` : 'Стоимость прежняя';
    const charges = forecast.departures.flatMap((item, index) => {
      const previous = before.departures[index].charge;
      return item.charge === previous ? [] : [`рейс ${item.bus.number} к выезду ${previous} → ${item.charge} кВт·ч`];
    });
    state.note = [text, change, ...charges].join(' · ');
  }

  function getAvailableSlot(post, id) {
    const bus = state.level.buses.find(item => item.id === id);
    const row = state.plan[post];
    if (!row[state.slot] && state.slot >= bus.arrival && state.slot < bus.departure) return state.slot;
    return row.findIndex((booking, at) => !booking && at >= bus.arrival && at < bus.departure);
  }

  function assign(id, post, slot) {
    state.post = post;
    if (slot < 0 || state.plan[post][slot]) {
      state.note = 'На этом посту нет свободного окна или выбранное окно занято. Выбери свободный час.';
      return;
    }
    const before = evaluate(state.level, state.plan);
    const bus = state.level.buses.find(item => item.id === id);
    state.slot = slot;
    const power = state.level.id === 'intro' ? bus.need : 0;
    state.plan[post][slot] = { id, power };
    state.bus = null;
    state.vertex = undefined;
    noteChange(before, `Рейс ${bus.number} на посту ${post + 1} в ${hour(slot)}`);
  }

  function setPower(power, focus) {
    const booking = state.plan[state.post][state.slot];
    const bus = state.level.buses.find(item => item.id === booking.id);
    const before = evaluate(state.level, state.plan);
    booking.power = Math.max(0, Math.min(bus.maxPower, power));
    state.vertex = undefined;
    noteChange(before, `Рейс ${bus.number} · ${booking.power} кВт`);
    render(focus);
  }

  function runShift() {
    if (state.phase !== 'plan') return;
    const forecast = evaluate(state.level, state.plan);
    if (forecast.issues.length) {
      const first = forecast.issues[0];
      state.post = first.posts[0];
      state.slot = first.slot;
      render(`slot-${state.post}-${state.slot}`);
      return;
    }
    state.phase = 'running';
    state.note = '';
    state.station = false;
    state.bus = null;
    render();
    tick = setInterval(() => {
      state.time += 1;
      const departures = forecast.departures.filter(item => item.bus.departure === state.time);
      state.note = departures.map(({ bus, deficit }) => deficit
        ? `Рейс ${bus.number} остался у ворот · не хватает ${deficit} кВт·ч`
        : `Рейс ${bus.number} вышел на линию · ${bus.destination}`).join(' / ');
      const done = state.time === state.level.tariffs.length;
      if (done) {
        clearInterval(tick);
        state.phase = 'done';
        const ready = forecast.departures.filter(item => !item.deficit).length;
        if (!state.record || ready > state.record.ready || (ready === state.record.ready && forecast.cost < state.record.cost)) {
          state.record = { ready, cost: forecast.cost };
          try { localStorage.setItem(bestKey(state.level), JSON.stringify(state.record)); } catch {}
        }
      }
      render();
      if (done) byId('result-title').focus();
    }, 850);
  }

  scene.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id, focus } = button.dataset;
    const post = Number(button.dataset.post);
    const slot = Number(button.dataset.slot);
    if (action === 'repeat' || action === 'next') {
      start(state.index + Number(action === 'next'));
      byId('level').focus();
      return;
    }
    if (state.phase !== 'plan') return;
    const before = evaluate(state.level, state.plan);
    switch (action) {
      case 'bus': {
        state.bus = state.bus === id ? null : id;
        const bus = state.level.buses.find(item => item.id === id);
        state.note = state.bus ? `Рейс ${bus.number} выбран. Нажми на зарядный пост или свободный час.` : '';
        break;
      }
      case 'post':
        if (state.bus) assign(state.bus, post, getAvailableSlot(post, state.bus));
        else state.post = state.post === post ? null : post;
        break;
      case 'slot':
        state.post = post;
        state.slot = slot;
        if (state.bus) assign(state.bus, post, slot);
        else state.note = '';
        break;
      case 'assign':
        assign(id, state.post, state.slot);
        render(`slot-${state.post}-${state.slot}`);
        return;
      case 'remove':
        state.plan[state.post][state.slot] = null;
        state.vertex = undefined;
        noteChange(before, 'Бронь снята');
        render(`slot-${state.post}-${state.slot}`);
        return;
      case 'power':
        setPower(state.plan[state.post][state.slot].power + Number(button.dataset.delta), focus);
        return;
      case 'vertex': {
        const step = Number(button.dataset.step);
        const [x, y] = [[0, 0], [8, 0], [8, 12]][step];
        state.plan = initialPlan(state.level);
        state.plan[0][1].power = x;
        state.plan[0][2].power = 8 - x;
        state.plan[1][1].power = y;
        state.plan[1][3].power = 18 - y;
        state.post = 0;
        state.slot = 1;
        state.vertex = step;
        noteChange(before, `Дешёвый час · рейс 24: ${x} кВт, рейс 61: ${y} кВт`);
        break;
      }
      case 'move':
        if (moveBooking(state.plan, state.slot, slot)) {
          const cost = evaluate(state.level, state.plan).cost;
          state.slot = slot;
          state.bestPlan = Math.min(state.bestPlan, cost);
          state.history.push(cost);
          state.delta = cost - before.cost;
          noteChange(before, `Бронь перенесена в ${hour(slot)}`);
        }
        break;
      default:
        return;
    }
    render(focus);
  });

  scene.addEventListener('submit', event => {
    if (event.target.id !== 'power-form') return;
    event.preventDefault();
    const input = byId('power');
    if (input.value !== '') setPower(input.valueAsNumber, 'power-value');
  });

  scene.addEventListener('dragstart', event => {
    const bus = event.target.closest('.bus[draggable="true"]');
    if (!bus) return;
    event.dataTransfer.setData('text/plain', bus.dataset.id);
    event.dataTransfer.effectAllowed = 'move';
  });
  scene.addEventListener('dragover', event => {
    const post = event.target.closest('[data-drop-post]');
    if (post && event.dataTransfer.types.includes('text/plain') && state.phase === 'plan' && state.level.id !== 'anneal') {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      scene.querySelector('.is-target')?.classList.remove('is-target');
      post.classList.add('is-target');
    }
  });
  function clearDrop() { scene.querySelector('.is-target')?.classList.remove('is-target'); }
  scene.addEventListener('dragend', clearDrop);
  scene.addEventListener('dragleave', event => {
    if (!event.relatedTarget || !scene.contains(event.relatedTarget)) clearDrop();
  });
  scene.addEventListener('drop', event => {
    const postElement = event.target.closest('[data-drop-post]');
    const id = event.dataTransfer.getData('text/plain');
    clearDrop();
    if (!postElement || state.phase !== 'plan' || state.level.id === 'anneal' || !state.level.buses.some(bus => bus.id === id)) return;
    event.preventDefault();
    const post = Number(postElement.dataset.dropPost);
    const cell = event.target.closest('[data-slot]');
    assign(id, post, cell ? Number(cell.dataset.slot) : getAvailableSlot(post, id));
    render();
  });

  byId('station').addEventListener('click', () => {
    state.station = !state.station;
    render();
  });
  byId('run').addEventListener('click', runShift);
  byId('restart').addEventListener('click', () => start(state.index));
  byId('level').addEventListener('change', event => start(Number(event.target.value)));
  start();
})();
