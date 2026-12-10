'use strict';

(() => {
  const { STAFF, POST_PRICE, EPS, makeProblem, search, evaluate, forecast, settle, executeHour } = Depot;
  const byId = id => document.getElementById(id);
  const number = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Math.abs(value) < EPS ? 0 : value);
  const money = value => number(value) + ' кр.';
  const signed = value => (value > EPS ? '+' : '') + money(value);
  const clock = hour => String(hour).padStart(2, '0') + ':00';
  const empty = { entries: [], cost: 0 };
  const sprites = { A: 'mint', B: 'amber', C: 'lavender' };
  const titles = ['', 'Первый выпуск', 'Срочный рейс', 'Городской контракт'];
  const art = '../prototype/art/';
  const panels = { plan: 'schedule', routes: 'desk', equipment: 'desk', staff: 'desk' };
  let state;
  let snapshot;
  let playing = false;
  let learning = false;

  function begin(shift = 1, cash = 8, posts = 1, staff = 'regular', core = 0, mode = null, seed = shift === 1 ? 252 : 42) {
    snapshot = { shift, cash, posts, staff, core, mode, seed };
    state = {
      ...snapshot, urgent: false, hot: false, completed: [], spent: 0, disruption: null,
      run: null, approved: null, result: null, panel: null, inspect: null, notice: '',
      tutorialDone: false, executing: false,
      cityOffer: shift === 3, finished: false, hotComparison: null
    };
  }

  function problem(posts = state.posts, urgent = state.urgent) {
    const p = makeProblem(state.shift, posts, urgent, state.completed, state.disruption);
    if (state.mode === 'tariff') p.tariffs = [5, 1, 7];
    return p;
  }

  function calculate(options = {}) {
    const { posts = state.posts, urgent = state.urgent, staff = state.staff, hot = state.hot, initial } = options;
    return search(problem(posts, urgent), state.seed, STAFF[staff], hot, initial);
  }

  function recalculate() {
    state.run = calculate();
    state.hotComparison = null;
  }

  function currentPlan() {
    return state.approved ?? state.run?.best ?? empty;
  }

  function financial(plan = currentPlan(), p = problem(), cash = state.cash, staff = state.staff) {
    return settle(p, plan, cash, state.spent, STAFF[staff], state.hot);
  }

  function nextEvent() {
    const p = problem();
    const hour = p.start;
    const boundaries = [p.tariffs.length, ...p.buses.flatMap(bus => [bus.arrival, bus.departure])];
    if (disruptionPending()) boundaries.push(1);
    const time = Math.min(...boundaries.filter(value => value > hour));
    const label = disruptionPending() && time === 1 ? 'Связь с депо' :
      p.buses.filter(bus => bus.departure === time || bus.arrival === time)
        .map(bus => bus.id + (bus.departure === time ? ' выезжает' : ' в депо')).join(' · ') || 'Закрытие смены';
    return { time, label };
  }

  function disruptionPending() {
    return ['break', 'delay'].includes(state.mode) && !state.disruption;
  }

  function announce(message) {
    byId('announcement').textContent = message;
  }

  function btn(action, label, options = {}) {
    const { kind = '', disabled = false, pressed } = options;
    return '<button type="button" class="' + kind + '" data-action="' + action + '"'
      + (disabled ? ' disabled' : '') + (pressed === undefined ? '' : ' aria-pressed="' + pressed + '"') + '>' + label + '</button>';
  }

  function metric(label, value, css = '') {
    return '<div class="' + css + '"><small>' + label + '</small><strong>' + value + '</strong></div>';
  }

  function renderBoard(p, outcome) {
    const next = state.finished ? 'Кампания завершена'
      : state.result ? 'Смена закрыта' : state.cityOffer ? 'Ответ городу' : clock(nextEvent().time) + ' · ' + nextEvent().label;
    const readiness = outcome.outcomes.map(bus => bus.id + ' ' + clock(bus.departure) + (bus.departure <= p.start
      ? (bus.ready ? ' ✓' : ' ×') : state.run ? (bus.ready ? ' ✓' : ' !') : '')).join(' · ');
    byId('board').innerHTML = metric('Касса', money(state.cash), 'cash')
      + metric('Подстанция', ['0 постов', '1 пост', '2 поста'][p.availability[Math.min(p.start, p.tariffs.length - 1)]] + ' · ' + p.limit + ' кВт')
      + metric('Энергия · факт / план', money(state.spent) + ' / ' + (state.run || state.result ? money(outcome.energy) : '—'))
      + metric('Табло выезда', readiness)
      + metric('Следующее событие', next);
  }

  function renderScene(p, outcome) {
    const yard = byId('yard');
    yard.dataset.shift = state.shift;
    yard.dataset.sky = state.result || state.finished ? 'dawn' : p.start > 0 ? 'late' : 'night';
    const copy = learning ? 'Подготовь два автобуса и выпусти их по плану диспетчерской.'
      : state.mode === 'tariff' ? 'Окупится ли найм на дорогом тарифе? Сравни прогноз у Катушки.'
      : state.shift === 1 ? 'Четыре обязательных выезда за две смены. Цель по кассе — 12 кр.'
        : state.shift === 2 ? 'У ворот ждёт предложение срочного рейса.'
          : 'Город ждёт два одновременных выезда в 02:00.';
    byId('scene-copy').innerHTML = '<p class="kicker">' + (learning ? 'Пробная смена'
      : state.shift <= 2 ? 'Смена ' + state.shift + ' из 2' : 'Дополнительная смена')
      + '</p><h1 id="shift-title">' + titles[state.shift] + '</h1><p class="scene-copy">' + copy + '</p>';
    const target = learning && !state.tutorialDone && !state.result
      ? (!state.run ? 'plan' : !state.hot && !state.approved ? 'staff' : null) : null;
    function landmark(panel, name, status, image, highlight = false) {
      const selected = state.panel === panel;
      return '<button type="button" class="landmark' + (target === panel ? ' tutorial-target' : '') + '" data-action="open-' + panel
        + '" aria-controls="' + panels[panel] + '" aria-expanded="' + selected + '">'
        + (image ? '<img alt="" src="' + art + image + '.webp">' : '<span class="plan-illustration" aria-hidden="true"><i></i><i></i><i></i></span>')
        + '<span class="signal' + (highlight ? ' alert' : '') + '" aria-hidden="true"></span><span>' + name
        + '<small>' + status + '</small></span></button>';
    }

    const assignments = currentPlan().entries.filter(entry => entry.hour === p.start && entry.power > EPS);
    const failure = state.disruption === 'break';
    const available = p.availability[Math.min(p.start, p.tariffs.length - 1)];
    const posts = Array.from({ length: state.posts }, (_, index) => {
      const active = assignments.find(entry => entry.post === index);
      const offline = index >= available;
      return '<div class="yard-post" style="--x:' + (index ? 69 : 51) + '%;--mobile-x:' + (index ? 66 : 34)
        + '%" data-working="' + !offline + '" data-load="' + Boolean(active && state.approved) + '">'
        + '<img alt="" src="' + art + 'charger.webp"><small>Пост ' + (index + 1)
        + (offline ? ' · отключён' : active ? ' · ' + number(active.power) + ' кВт' : '') + '</small></div>';
    }).join('');
    byId('yard-objects').innerHTML =
      landmark('equipment', 'Подстанция', failure ? 'Авария' : available + ' ' + (available === 1 ? 'пост' : 'поста') + ' · ' + p.limit + ' кВт', 'substation', failure)
      + landmark('staff', 'Катушка', state.hot ? 'Поиск на высокой T' : STAFF[state.staff].name, 'foreman')
      + landmark('plan', 'Пульт смены', state.result ? 'Итоги' : state.run ? 'Брони и мощность' : 'Построить план')
      + landmark('routes', 'Ворота', state.shift === 2 && !state.urgent && editable() ? 'Предложение C' : 'Рейсы и договоры', 'gate')
      + posts;

    byId('fleet').innerHTML = outcome.outcomes.map((bus, index) => {
      const departed = bus.departure <= p.start;
      const assignment = assignments.find(entry => entry.bus === bus.id);
      const away = !departed && bus.arrival > p.start;
      const charging = assignment && state.approved;
      const position = departed && bus.ready ? [88 - index * 10, 64 - index * 7]
        : away ? [87, 67 + index * 2]
          : assignment && state.approved ? [assignment.post ? 70 : 51, 70] : [21 + index * 29, 68];
      const status = departed ? (bus.ready ? 'В городе' : 'Срыв рейса')
        : away ? (state.disruption === 'delay' ? 'Задержка · ' : 'Вернётся · ') + clock(bus.arrival)
          : charging ? 'На посту ' + (assignment.post + 1) + ' · ' + number(assignment.power) + ' кВт'
            : number(p.charge[bus.id]) + ' / ' + bus.need + ' кВт·ч';
      const css = departed ? (bus.ready ? 'is-departed' : 'is-missed') : away ? 'is-late' : charging ? 'is-charging' : '';
      return '<button type="button" class="bus ' + css + '" data-action="open-routes" data-route="' + bus.id
        + '" aria-controls="desk" aria-expanded="' + (state.panel === 'routes') + '" style="--x:' + position[0]
        + '%;--y:' + position[1] + '%;--mobile-x:' + (17 + index * 33) + '%;--mobile-y:' + (departed && bus.ready ? 54 : 62)
        + '%"><img alt="" src="' + art + 'bus-' + sprites[bus.id] + '.webp"><span class="bus-name">Рейс '
        + bus.id + ' · ' + clock(bus.departure) + '</span><progress value="' + p.charge[bus.id] + '" max="' + bus.need
        + '" aria-label="Фактический заряд рейса ' + bus.id + '"></progress><span class="bus-status">' + status + '</span></button>';
    }).join('');
  }

  function planGrid(p, plan, options = {}) {
    const { completed = [], changes = [], compact = false } = options;
    return '<div class="plan">' + p.tariffs.map((tariff, hour) => {
      const done = hour < completed.length;
      const entries = done ? completed[hour] : plan.entries.filter(entry => entry.hour === hour);
      const load = entries.reduce((sum, entry) => sum + entry.power, 0);
      return '<div class="hour ' + (done ? 'done' : (!compact && hour === p.start ? 'focus-hour' : '')) + '">'
        + '<div class="hour-head"><strong>' + clock(hour) + '–' + clock(hour + 1) + '</strong><small>' + tariff
        + ' кр./кВт·ч' + (done ? ' · факт' : '') + '</small></div>'
        + Array.from({ length: p.posts }, (_, post) => {
          const entry = entries.find(item => item.post === post);
          const changed = !done && changes.some(item => item.hour === hour && item.post === post);
          const offline = post >= p.availability[hour];
          return '<div class="post ' + (offline ? 'off' : changed ? 'changed' : '') + '"><small>Пост ' + (post + 1)
            + '</small><strong>' + (offline ? 'Отключён' : entry ? entry.bus + ' · ' + number(entry.power) + ' кВт' : 'Свободен')
            + '</strong></div>';
        }).join('')
        + '<small class="load">Сеть ' + number(load) + ' / ' + p.limit + ' кВт</small><meter min="0" max="' + p.limit
        + '" optimum="0" low="' + (p.limit - .01) + '" high="' + p.limit + '" value="' + load
        + '" aria-label="Нагрузка подстанции"></meter></div>';
    }).join('') + '</div>';
  }

  function renderSchedule(p, outcome) {
    let body;
    if (state.finished) body = '<h3>Кампания завершена</h3><p>Обязательные выезды ' + state.core + '/4 · Итоговая касса ' + money(state.cash) + '.</p>';
    else if (state.result) body = resultView();
    else if (state.cityOffer) body = '<p>Город платит ' + money(14) + ' за два выезда. A нужно 3 кВт·ч, B вернётся ко второму часу и требует 2 кВт·ч.</p>'
      + (state.posts < 2 ? '<p class="notice">Контракт закрыт. В первом часу A получит максимум 2 кВт·ч. Во втором A и B одновременно нужен пост.</p>' : '')
      + '<div class="actions">' + (state.posts > 1 ? btn('grid', 'Прогноз сети · 3 и 4 кВт') : '')
      + (state.posts > 1 ? btn('city-decline', 'Завершить игру') : '') + '</div>';
    else if (!state.run) body = '<p class="dim">Диспетчерская готовит план.</p>';
    else {
      const partial = outcome.outcomes.filter(bus => !bus.ready);
      body = '<p class="' + (partial.length ? 'warn' : 'good') + '">'
        + (partial.length ? 'Частичный план · под угрозой ' + partial.map(bus => bus.id).join(', ')
          : 'Все принятые рейсы успевают по плану') + '</p>'
        + planGrid(p, currentPlan(), { completed: state.completed })
        + '<p class="dim">Энергия ' + money(outcome.energy) + ' · Прогноз кассы ' + money(outcome.closing) + '</p>'
        + '<div class="actions">' + (state.approved && !p.start ? btn('revise', 'Изменить решение') : '')
        + btn('why', 'Почему такой план?', { pressed: state.inspect === 'why' })
        + (p.start ? btn('trace', 'Шаг расчёта', { pressed: state.inspect === 'trace' }) : '') + '</div>';
    }
    byId('schedule').innerHTML = '<div class="section-head"><div><h2 id="plan-title" tabindex="-1">'
      + (state.result || state.finished ? 'Итог смены' : state.cityOffer ? 'Предложение города' : 'План зарядки')
      + '</h2><small>' + clock(p.start) + ' · ' + (state.result || state.finished ? 'Расчёт закрыт' : state.approved ? 'План утверждён' : 'Время на паузе')
      + '</small></div>' + btn('close-panel', 'Закрыть', { kind: 'quiet' }) + '</div>' + body;
  }

  function resultView() {
    const { result } = state;
    const coreGoal = state.core === 4 && state.cash >= 12;
    const header = learning ? 'Пробный выезд завершён' : state.cash < 0 ? 'Депо обанкротилось'
      : state.mode === 'tariff' ? 'Проверка найма завершена'
      : state.shift === 2 ? (coreGoal ? 'Цель выполнена' : 'Цель двух смен пока не выполнена')
      : state.shift === 3 ? (result.outcomes.every(bus => bus.ready) ? 'Городской контракт выполнен' : 'Городской контракт закрыт со срывом')
      : 'Первый выпуск завершён';
    const rows = [
      ['Касса на старте', money(snapshot.cash)], ['Пост и найм', '−' + money(state.invested)],
      ['Оплата рейсов', '+' + money(result.revenue)], ['Электричество', '−' + money(result.energy)],
      ['Расходы депо', '−2 кр.'], ['Оклад диспетчера', '−' + money(STAFF[state.staff].salary)],
      ['Внеплановая работа', '−' + money(Number(state.hot))], ['Штрафы', '−' + money(result.penalty)],
      ['Остаток', '<strong>' + money(state.cash) + '</strong>']
    ];
    return '<h3 class="' + (state.cash < 0 ? 'bad' : 'good') + '">' + header + '</h3>'
      + (state.shift === 2 ? '<p>Обязательные выезды ' + state.core + '/4 · Касса ' + money(state.cash) + ' из 12 кр.</p>' : '')
      + '<dl class="numbers">' + rows.map(([label, amount]) => '<dt>' + label + '</dt><dd>' + amount + '</dd>').join('') + '</dl>'
      + '<div class="actions">' + (learning
        ? (state.tutorialDone ? btn('start', 'Начать основную игру', { kind: 'primary' }) : '') + btn('trace', 'Шаг расчёта')
        : (state.cash >= 0 && !state.finished && state.shift < 3 && state.mode !== 'tariff'
        ? btn('next', state.shift === 1 ? 'Ко второй смене' : 'Посмотреть городской контракт', { kind: 'primary' }) : '')
      + btn('replay', 'Переиграть смену') + btn('trace', 'Шаг расчёта', { pressed: state.inspect === 'trace' })
      + (state.shift === 1 && !state.mode ? btn('tariff-replay', 'Проверить найм на дорогом тарифе') : '')
      + (state.shift === 2 && state.posts === 2 && !state.mode ? btn('break-replay', 'Проверить смену с поломкой') : '')
      + (state.shift === 3 && !state.mode ? btn('delay-replay', 'Проверить смену с задержкой') : '')
      + (state.mode ? btn('regular-replay', 'Вернуться к обычной смене') : '')) + '</div>';
  }

  function editable() {
    return !state.result && !state.cityOffer && !state.approved && !state.completed.length && !state.finished;
  }

  function routePanel(p, outcome) {
    const list = outcome.outcomes.map(bus => '<div class="box charge"><img alt="" src="' + art + 'bus-' + sprites[bus.id]
      + '.webp"><div><h3>Рейс ' + bus.id
      + ' · ' + money(bus.pay) + '</h3><small>Возврат ' + clock(bus.arrival) + ' · Выезд ' + clock(bus.departure)
      + '</small><p>Заряд к выезду ' + (state.run || state.result ? number(bus.total) + ' / ' : '') + bus.need + ' кВт·ч'
      + (state.run || state.result ? '<strong class="' + (bus.ready ? 'good' : 'warn') + '"> · '
        + (bus.departure <= p.start ? (bus.ready ? 'выехал' : 'сорван') : (bus.ready ? 'успеет' : 'не успеет')) + '</strong>' : '')
      + '</p></div></div>').join('');
    const urgent = state.shift === 2 && editable()
      ? '<div class="box"><h3>Срочный рейс C</h3><p>Оплата 9 кр. · Штраф 2 кр.</p><small>02:00 выезд · 2 кВт·ч за второй час. Отказ освобождает час в графике для B.</small>'
        + '<div class="actions">' + btn('urgent', state.urgent ? 'Отказаться от C' : 'Взять рейс C', { pressed: state.urgent }) + '</div>'
        + '<p><small>Прогноз кассы: без C ' + money(financial(calculate({ urgent: false }).best, problem(state.posts, false)).closing)
        + ' · с C ' + money(financial(calculate({ urgent: true }).best, problem(state.posts, true)).closing) + '</small></p></div>' : '';
    return '<p class="dim">Штраф за срыв принятого рейса · 2 кр.</p>' + list + urgent;
  }

  function equipmentPanel() {
    return '<div class="box"><h3>Зарядные посты · ' + state.posts + '</h3><p>До 2 кВт на пост · 3 кВт на всё депо.</p>'
      + (state.posts === 1 ? '<small>Второй пост стоит 5 кр. и нужен для городского контракта.</small>' : '<small>Второй пост остаётся у депо в следующих сменах.</small>')
      + '<div class="actions">' + (state.shift === 2 && editable() && state.posts === 1
        ? btn('compare', 'Сравнить покупку', { pressed: state.inspect === 'compare' }) : '')
      + (state.shift === 3 && state.posts === 2 && (state.cityOffer || !state.disruption)
        ? btn('grid', 'Сравнить 3 и 4 кВт', { pressed: state.inspect === 'grid' }) : '') + '</div></div>'
      + '<div class="box"><h3>Городской контракт</h3><p>Два выезда · Оплата до 14 кр.</p><small>'
      + (state.posts < 2 ? 'Закрыт. Во втором часу A и B одновременно нужен пост.' : 'Есть два поста. Контракт доступен после второй смены.')
      + '</small></div>';
  }

  function dispatchPanel() {
    if (!editable() && !(state.run && !state.approved && !state.result && !state.finished)) {
      return '<div class="box"><h3>' + STAFF[state.staff].name + ' · в штате</h3><p>Оклад ' + money(STAFF[state.staff].salary) + ' за смену.</p></div>';
    }
    const hotControl = !state.approved && !state.hot && state.run && !state.result && !state.cityOffer
      ? '<div class="box"><h3>Внеплановый поиск</h3><small>За 1 кр. стартовая температура вырастет до 8. Неудачный поиск тоже войдёт в расходы.</small><div class="actions">'
        + btn('hot', 'Наорать · 1 кр.', { kind: 'danger' }) + '</div></div>' : '';
    return hotControl + (learning ? '' : '<p class="dim">Диспетчерская делает до 24 попыток за запуск. Найм действует и в следующих сменах.</p>'
      + Object.entries(STAFF).filter(([id]) => state.staff === 'regular' || id === state.staff).map(([id, person]) => {
        const candidate = calculate({ staff: id }).best;
        const cost = id !== state.staff ? person.hire : 0;
        const forecastCash = financial(candidate, problem(), state.cash - cost, id).closing;
        return '<div class="box"><h3>' + person.name + (id === state.staff ? ' · в штате' : '') + '</h3><small>T = '
          + number(person.temperature) + ' · охлаждение ×' + number(person.cooling) + ' · найм ' + money(person.hire)
          + ' · оклад ' + money(person.salary) + '</small><p>Счёт ' + money(state.spent + candidate.cost)
          + ' · Касса после смены ' + money(forecastCash) + '</p>'
          + (id !== 'regular' && state.staff === 'regular' && editable() ? '<div class="actions">'
            + btn('hire-' + id, 'Нанять за ' + money(cost), { disabled: state.cash < cost }) + '</div>' : '') + '</div>';
      }).join(''))
      + (state.hotComparison ? '<p class="notice">Обычный поиск ' + money(state.spent + state.hotComparison.before)
        + ' · После запуска ' + money(state.spent + state.hotComparison.after) + ' · Доплата 1 кр.</p>' : '');
  }

  function renderDesk(p, outcome) {
    const titles = { routes: 'Ворота · рейсы', equipment: 'Подстанция', staff: 'Катушка · диспетчерская' };
    byId('desk').innerHTML = '<div class="section-head"><h2 id="desk-title" tabindex="-1">' + titles[state.panel]
      + '</h2>' + btn('close-panel', 'Закрыть', { kind: 'quiet' }) + '</div><div class="desk-body">'
      + (state.panel === 'routes' ? routePanel(p, outcome)
        : state.panel === 'equipment' ? equipmentPanel() : dispatchPanel()) + '</div>';
  }

  function changedCells(a, b) {
    const key = item => item.hour + '/' + item.post + '/' + item.bus;
    return [...a.filter(item => !b.some(other => key(item) === key(other))),
      ...b.filter(item => !a.some(other => key(item) === key(other)))];
  }

  function comparisonCard(title, p, plan, fee = 0, changes = [], fullShift = false) {
    const total = fullShift ? settle(p, plan, snapshot.cash, 0, STAFF[state.staff], state.hot)
      : financial(plan, p, state.cash - fee);
    return '<div class="box"><h3>' + title + '</h3>' + planGrid(p, plan, { compact: true, changes })
      + '<p>Счёт ' + money(total.energy) + ' · Итог кассы ' + money(total.closing) + '</p>'
      + '<p>' + total.outcomes.map(bus => bus.id + (bus.ready ? ' успеет' : ' сорвётся')).join(' · ') + '</p>'
      + (fee ? '<small>Покупка ' + money(fee) + ' уже учтена в прогнозе.</small>' : '') + '</div>';
  }

  function compare() {
    const before = calculate({ posts: 1 }).best;
    const after = calculate({ posts: 2 }).best;
    const changes = changedCells(before.entries, after.entries);
    return '<p class="compare-note">Те же рейсы · До ' + Depot.ATTEMPTS + ' попыток · Один seed ' + state.seed + '</p>'
      + '<div class="details-grid">' + comparisonCard('Сейчас', problem(1), before, 0, changes)
      + comparisonCard('Со вторым постом', problem(2), after, POST_PRICE, changes) + '</div>'
      + '<p>С двумя постами откроется городской контракт. Для A и B нужен общий второй час.</p>'
      + '<div class="actions">' + btn('buy', 'Купить второй пост · 5 кр.', { kind: 'primary', disabled: state.cash < POST_PRICE }) + '</div>'
      + (state.cash < POST_PRICE ? '<small>В кассе пока не хватает денег.</small>' : '');
  }

  function gridComparison() {
    const p = makeProblem(3, 2, false);
    const base = state.run?.best ?? search(p, state.seed, STAFF[state.staff]).best;
    const upgraded = { ...p, limit: 4 };
    const plan = evaluate(upgraded, base.entries);
    return '<p class="compare-note">Брони одинаковые. Сравни, сколько энергии симплекс перенёс для рейса A в дешёвый час.</p>'
      + '<div class="details-grid">' + comparisonCard('Подстанция сейчас · 3 кВт', p, base, 0, [], true)
      + comparisonCard('Если усилить сеть до 4 кВт', upgraded, plan, 0, [], true) + '</div>'
      + '<small>Это прогноз для будущего вложения. Касса и мощность депо не меняются.</small>';
  }

  function place(entry) {
    return entry ? entry.bus + ' · пост ' + (entry.post + 1) + ' · ' + clock(entry.hour) : '∅';
  }

  function why() {
    const { run, searchProblem } = state;
    const base = evaluate(searchProblem, run.initial);
    const best = run.best;
    const changes = changedCells(base.entries, best.entries);
    const saturated = searchProblem.tariffs.map((_, hour) => hour).filter(hour =>
      best.entries.filter(entry => entry.hour === hour).reduce((sum, entry) => sum + entry.power, 0) >= searchProblem.limit - EPS);
    const before = changes.filter(entry => base.entries.some(previous => place(entry) === place(previous)));
    const after = changes.filter(entry => best.entries.some(current => place(entry) === place(current)));
    return '<p>Подсвеченные ячейки показывают, какие брони изменил отжиг.</p>'
      + planGrid(searchProblem, best, { completed: state.completed.slice(0, searchProblem.start), changes })
      + '<p>Изменения броней: ' + (changes.length ? (before.map(place).join(', ') || '∅') + ' → ' + (after.map(place).join(', ') || '∅')
        : 'диспетчерская сохранила исходные брони') + '.</p>'
      + '<p>Симплекс рассчитал кВт для каждой брони. Счёт за оставшийся заряд ' + money(base.cost) + ' → ' + money(best.cost)
      + (base.deficit > EPS || best.deficit > EPS ? ' · Дефицит ' + number(base.deficit) + ' → ' + number(best.deficit) + ' кВт·ч' : '')
      + (saturated.length ? ' · Сеть заполнена в ' + saturated.map(clock).join(', ') : '') + '.</p>'
      + (state.hotComparison?.first ? '<p>При одинаковом первом предложении ' + state.hotComparison.first + '</p>' : '')
      + (state.shift === 3 && state.posts === 2 && !state.disruption
        ? '<div class="actions">' + btn('grid', 'Посмотреть, что даст сеть на 4 кВт') + '</div>' : '');
  }

  function trace() {
    const run = state.run;
    const relevant = run.history.find(step => step.accepted && step.delta > EPS) ?? run.history.find(step => step.delta > EPS) ?? run.history[0];
    const stepNumber = relevant ? run.history.indexOf(relevant) : 0;
    const trace = run.best.trace;
    const pivot = trace.find(item => item.phase === 2 && Math.abs(item.after - item.before) > EPS)
      ?? trace.find(item => Math.abs(item.after - item.before) > EPS) ?? trace[0];
    const pct = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 5, style: 'percent' }).format(value);
    function row(step, i) {
      return '<div class="box"><strong>Попытка ' + (i + 1) + ' · ' + place(step.move.from) + ' → ' + place(step.move.to)
        + '</strong><p>T ' + number(step.temperature) + ' · Δ ' + number(step.delta) + ' · P ' + pct(step.probability)
        + ' · r ' + step.random.toFixed(5).replace('.', ',') + ' · ' + (step.accepted ? 'Принята' : 'Отклонена')
        + '</p><small>Оценка кандидата ' + number(step.candidate.score) + ' · Текущая ' + number(step.current.score)
        + ' · Лучшая ' + number(step.best.score) + ' · Счёт кандидата ' + money(step.candidate.cost)
        + ' · Дефицит ' + number(step.candidate.deficit) + ' кВт·ч</small></div>';
    }

    return '<div class="details-grid"><div class="box"><h3>Отжиг · изменение брони</h3><p>Seed ' + run.seed + ' · '
      + run.history.length + ' попыток · T₀ ' + number(run.hot ? 8 : run.staff.temperature) + '</p>'
      + '<p>При ухудшении принимаем ход, если r &lt; exp(−Δ / T). После каждой попытки T × '
      + number(run.staff.cooling) + '. План с дефицитом получает оценку выше любого полного.</p>'
      + (relevant ? row(relevant, stepNumber) : '<p>Свободных соседних изменений нет.</p>') + '</div>'
      + '<div class="box"><h3>Симплекс · поворот таблицы</h3>'
      + (pivot ? '<p>' + pivot.goal + ' · Фаза ' + pivot.phase + '</p><p>Входит в базис: ' + pivot.entering
        + '<br>Выходит: ' + pivot.leaving + '</p><p>Цель ' + number(pivot.before) + ' → ' + number(pivot.after)
        + ' · Опорный элемент ' + number(pivot.element) + '</p><small>Переменная рейса соответствует мощности в указанном часу. Запас относится к ограничению. Фаза 1 убирает искусственные переменные, фаза 2 улучшает цель.</small>'
        : '<p>Начальный базис уже оптимален, поворотов не было.</p>') + '</div></div>'
      + '<details><summary>Все попытки отжига</summary><div class="trace">' + run.history.map(row).join('') + '</div></details>';
  }

  function renderOperation(p, outcome) {
    let action;
    let label;
    let caption;
    if (state.finished) {
      action = 'menu'; label = 'В главное меню'; caption = 'Кампания завершена · ' + money(state.cash) + ' в кассе';
    } else if (state.result) {
      action = learning && state.tutorialDone ? 'start' : 'open-plan';
      label = learning && state.tutorialDone ? 'К основной игре' : 'Итоги смены';
      caption = (learning ? 'Пробный выезд завершён' : 'Смена закрыта') + ' · Остаток ' + money(state.cash);
    } else if (state.cityOffer) {
      action = state.posts >= 2 ? 'city-accept' : 'city-decline';
      label = state.posts >= 2 ? 'Принять контракт' : 'Завершить игру';
      caption = state.posts >= 2 ? 'Город предлагает 14 кр. за два выезда' : 'Для городского контракта нужны два поста';
    } else if (!state.run) {
      action = 'open-plan'; label = 'Построить план'; caption = 'На пульте диспетчерской появятся брони и мощность.';
    } else if (state.approved) {
      action = 'advance'; label = 'До события · ' + clock(nextEvent().time); caption = 'Депо исполняет утверждённый план.';
    } else {
      const missed = outcome.outcomes.some(bus => !bus.ready);
      action = 'approve'; label = missed ? 'Утвердить частичный план' : 'Утвердить план';
      caption = 'Электричество ' + money(outcome.energy) + ' · Прогноз кассы ' + money(outcome.closing);
    }
    byId('operation').innerHTML = '<div class="op-clock">' + clock(p.start) + '<small>Время в депо</small></div><p>'
      + (state.executing ? 'Посты исполняют план текущего часа.' : caption) + '</p>'
      + btn(action, state.executing ? 'Смена идёт…' : label, { kind: 'primary', disabled: state.executing });
    const note = byId('event-note');
    note.hidden = learning || !state.notice;
    note.textContent = state.notice;
    renderCoach();
  }

  function renderCoach() {
    const coach = byId('coach');
    coach.hidden = !learning;
    if (!learning) return;
    let message;
    if (state.tutorialDone) message = 'Обучение пройдено. В основной игре появятся контракты, покупка второго поста и перепланирование.';
    else if (state.result) message = 'Открой «Шаг расчёта» в итогах. Сравни решение отжига и реальный поворот симплекса.';
    else if (state.approved) message = 'Автобус встал на пост. Нажми «До события» и посмотри, кто готов к выезду.';
    else if (state.hot) message = 'Счёт снизился с 7 до 5 кр. Отжиг попробовал другую бронь, а симплекс подобрал мощности. Утверди план.';
    else if (state.run) message = 'План стоит 7 кр. Открой Катушку и нажми «Наорать», чтобы поиск попробовал пройти через более дорогой вариант.';
    else message = 'Открой «Пульт смены». Диспетчер сам предложит, кто и когда займёт пост.';
    const step = state.tutorialDone ? 6 : state.result ? 5 : state.approved ? 4 : state.hot ? 3 : state.run ? 2 : 1;
    coach.innerHTML = '<img alt="" src="' + art + 'foreman.webp"><div><strong>Семён «Катушка» · ' + (step < 6 ? 'шаг ' + step + ' из 5' : 'обучение завершено')
      + '</strong><p>' + message + '</p></div>';
  }

  function render() {
    byId('menu').hidden = playing;
    byId('game').hidden = !playing;
    document.documentElement.dataset.view = playing ? (learning ? 'training' : 'game') : 'menu';
    if (!playing) return;
    const p = problem();
    const outcome = state.result ?? financial();
    if (state.run && !state.searchProblem) state.searchProblem = p;
    renderBoard(p, outcome);
    renderScene(p, outcome);
    renderOperation(p, outcome);
    const schedule = byId('schedule');
    const desk = byId('desk');
    schedule.hidden = state.panel !== 'plan' || Boolean(state.inspect);
    schedule.classList.toggle('results', Boolean(state.result));
    desk.hidden = !state.panel || state.panel === 'plan' || Boolean(state.inspect);
    if (!schedule.hidden) renderSchedule(p, outcome);
    if (!desk.hidden) renderDesk(p, outcome);
    const inspection = byId('inspection');
    const functions = { compare, grid: gridComparison, why, trace };
    const headings = { compare: 'До и после покупки', grid: 'Лимит подстанции', why: 'Почему такой план?', trace: 'Журнал расчёта' };
    inspection.hidden = !state.inspect;
    inspection.innerHTML = state.inspect ? '<div class="section-head"><h2 id="inspection-title" tabindex="-1">'
      + headings[state.inspect] + '</h2>' + btn('close-inspect', 'Назад', { kind: 'quiet' }) + '</div>' + functions[state.inspect]() : '';
    measureHud();
  }

  async function advance() {
    const { time } = nextEvent();
    const previous = state.approved;
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    state.executing = true;
    state.panel = null;
    state.inspect = null;
    render();
    let positions;
    while (state.completed.length < time) {
      if (animate) await new Promise(resolve => setTimeout(resolve, 320));
      positions = rememberBuses();
      const p = problem();
      const entries = executeHour(p, state.approved);
      state.spent += entries.reduce((sum, entry) => sum + entry.power * p.tariffs[entry.hour], 0);
      state.completed.push(entries);
      const remaining = state.approved.entries.filter(entry => entry.hour >= state.completed.length);
      state.approved = { ...state.approved, entries: remaining, cost: remaining.reduce((sum, entry) =>
        sum + entry.power * p.tariffs[entry.hour], 0) };
      if (state.completed.length < time && animate) {
        render();
        moveBuses(positions, 305);
      }
    }
    const p = problem();
    if (time === p.tariffs.length) {
      state.result = financial(empty, p);
      state.invested = snapshot.cash - state.cash;
      state.cash = state.result.closing;
      if (state.shift <= 2) state.core += state.result.outcomes.filter(bus => bus.id !== 'C' && bus.ready).length;
      state.notice = '';
      state.panel = 'plan';
    } else if (time === 1 && disruptionPending()) {
      state.disruption = state.mode;
      const revised = problem();
      const stillValid = state.approved.entries.filter(entry => Depot.validBookings(revised, [entry]));
      const initial = evaluate(revised, stillValid).score < evaluate(revised, Depot.startingBookings(revised)).score
        ? stillValid : Depot.startingBookings(revised);
      state.run = calculate({ initial, hot: false });
      state.searchProblem = revised;
      state.notice = (state.disruption === 'break' ? 'Пост ' + state.posts + ' отключился до конца смены.' : 'Рейс B задержался и вернётся в 02:00.')
        + ' Уже потрачено ' + money(state.spent) + '. Было за будущие часы ' + money(previous.cost - state.spent)
        + ', новый прогноз ' + money(state.run.best.cost) + '. Утверди обновлённый план.';
      state.approved = null;
      state.hotComparison = null;
    } else {
      const departed = financial().outcomes.filter(bus => bus.departure === time);
      const arrivals = p.buses.filter(bus => bus.arrival === time);
      state.notice = [...departed.map(bus => 'Рейс ' + bus.id + (bus.ready ? ' выехал.' : ' сорван.')),
        ...arrivals.map(bus => 'Рейс ' + bus.id + ' прибыл.')].join(' ');
    }
    announce(state.notice || 'Смена завершена');
    return positions;
  }

  function runHot() {
    const before = state.run.best;
    const ordinary = state.run.history[0];
    state.hot = true;
    const hot = calculate({ initial: state.run.initial });
    hot.best = hot.best.score <= before.score + EPS ? hot.best : before;
    state.run = hot;
    state.searchProblem = problem();
    const firstHot = hot.history[0];
    const first = ordinary && firstHot && place(ordinary.move.from) === place(firstHot.move.from)
      && place(ordinary.move.to) === place(firstHot.move.to)
      ? 'шанс изменился с ' + (ordinary.probability * 100).toFixed(3) + '% до ' + (firstHot.probability * 100).toFixed(3)
        + '%. Ход ' + (firstHot.accepted ? 'принят.' : 'отклонён.') : '';
    state.hotComparison = { before: before.cost, after: hot.best.cost, first };
    state.notice = 'Диспетчер поднял температуру до 8. '
      + (hot.best.score < before.score - EPS ? 'Найден лучший план.' : 'Сохранён лучший из двух запусков.')
      + ' В итог смены войдёт 1 кр. за внеплановую работу.';
  }

  const handlers = {
    start() { start(false); },
    tutorial() { start(true); },
    menu() { playing = false; },
    plan() { recalculate(); state.searchProblem = problem(); },
    approve() {
      const plan = state.run.best;
      const missing = forecast(problem(), plan).filter(bus => !bus.ready).map(bus => bus.id);
      if (missing.length && !window.confirm('План сорвёт рейсы ' + missing.join(', ') + '. Выполнить доступную зарядку?')) return;
      executeHour(problem(), plan);
      state.approved = plan;
      state.notice = '';
      state.panel = null;
    },
    revise() { state.approved = null; },
    urgent() { state.urgent = !state.urgent; recalculate(); state.searchProblem = problem(); },
    buy() { state.posts = 2; state.cash -= POST_PRICE; state.inspect = null; state.panel = null; handlers.plan(); },
    hot() { runHot(); state.panel = null; },
    why() { toggle('why'); },
    trace() { toggle('trace'); if (learning && state.result) state.tutorialDone = true; },
    compare() { toggle('compare'); },
    grid() { toggle('grid'); },
    'close-inspect'() { state.inspect = null; },
    'close-panel'() { state.panel = null; },
    reset() { begin(); },
    replay() { replay(snapshot.mode); },
    'tariff-replay'() { replay('tariff', 4020695695); },
    'regular-replay'() { replay(null, state.shift === 1 ? 252 : 42); },
    'break-replay'() { replay('break'); },
    'delay-replay'() { replay('delay'); },
    next() { begin(state.shift + 1, state.cash, state.posts, state.staff, state.core); },
    'city-accept'() { state.cityOffer = false; handlers.plan(); state.panel = 'plan'; },
    'city-decline'() { state.cityOffer = false; state.finished = true; state.panel = 'plan'; }
  };

  function start(tutorial) {
    learning = tutorial;
    playing = true;
    begin();
  }

  function openPanel(panel) {
    state.inspect = null;
    state.panel = state.panel === panel ? null : panel;
    if (state.panel === 'plan' && !state.run && !state.cityOffer && !state.finished) handlers.plan();
  }

  function replay(mode, seedOverride) {
    const { shift, cash, posts, staff, core, seed } = snapshot;
    begin(shift, cash, posts, staff, core, mode, seedOverride ?? seed);
  }

  function toggle(view) {
    state.inspect = state.inspect === view ? null : view;
  }

  function rememberBuses() {
    return new Map([...document.querySelectorAll('.bus')].map(bus => [bus.dataset.route, bus.getBoundingClientRect()]));
  }

  function moveBuses(previous, duration = 650) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const bus of document.querySelectorAll('.bus')) {
      const before = previous.get(bus.dataset.route);
      if (!before) continue;
      const after = bus.getBoundingClientRect();
      const x = before.x - after.x;
      const y = before.y - after.y;
      if (Math.abs(x) + Math.abs(y) < 3) continue;
      bus.animate([
        { transform: 'translate(-50%, -50%) translate(' + x + 'px, ' + y + 'px)' },
        { transform: 'translate(-50%, -50%)' }
      ], { duration, easing: 'cubic-bezier(.16,.68,.26,.99)' });
    }
  }

  function restoreFocus(panel) {
    document.querySelector('.landmark[data-action="open-' + panel + '"]')?.focus({ preventScroll: true });
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled || state.executing) return;
    const action = button.dataset.action;
    if (action === 'advance') {
      advance().then(positions => {
        state.executing = false;
        render();
        if (positions) moveBuses(positions);
        (state.result ? byId('plan-title') : document.querySelector('#operation .primary'))?.focus({ preventScroll: true });
      }).catch(error => {
        state.executing = false;
        state.notice = 'План остановлен. ' + error.message;
        state.approved = null;
        render();
      });
      return;
    }
    if (learning && action === 'approve' && !state.hot) {
      openPanel('staff');
      render();
      byId('desk-title')?.focus();
      announce('Перед утверждением плана попробуй внеплановый поиск у Катушки.');
      return;
    }
    const previousPanel = state.panel;
    const motion = action === 'approve' ? rememberBuses() : null;
    if (action.startsWith('open-')) openPanel(action.slice(5));
    else if (action.startsWith('hire-')) {
      state.staff = action.slice(5);
      state.cash -= STAFF[state.staff].hire;
      handlers.plan();
    } else if (!handlers[action]) return;
    else {
      try {
        handlers[action]();
      } catch (error) {
        state.notice = 'План остановлен. ' + error.message;
        state.approved = null;
      }
    }
    if (['approve', 'urgent', 'next', 'replay', 'reset', 'city-decline'].includes(action)) state.inspect = null;
    render();
    if (motion) moveBuses(motion);
    if (!playing) {
      window.scrollTo(0, 0);
      document.querySelector('.opening [data-action="start"]').focus({ preventScroll: true });
      return;
    }
    if (action.endsWith('-replay') || ['start', 'tutorial', 'next', 'replay', 'reset'].includes(action)) window.scrollTo(0, 0);
    if (state.inspect && ['why', 'trace', 'compare', 'grid'].includes(action)) {
      byId('inspection-title')?.focus({ preventScroll: true });
    } else if (state.panel && (action.startsWith('open-') || ['close-inspect', 'city-accept', 'city-decline'].includes(action))) {
      byId(state.panel === 'plan' ? 'plan-title' : 'desk-title')?.focus({ preventScroll: true });
    } else if (previousPanel && (action === 'close-panel' || action.startsWith('open-'))) {
      restoreFocus(previousPanel);
    } else if (!button.isConnected || ['start', 'tutorial', 'reset'].includes(action)) {
      const visible = [...document.querySelectorAll('button[data-action="' + action + '"]:enabled')].find(item => !item.closest('[hidden]'));
      (visible ?? document.querySelector('#operation .primary'))?.focus({ preventScroll: true });
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !playing || state.executing || event.defaultPrevented) return;
    if (state.inspect) {
      state.inspect = null;
      render();
      byId(state.panel === 'plan' ? 'plan-title' : 'desk-title')?.focus({ preventScroll: true });
    } else if (state.panel) {
      const panel = state.panel;
      state.panel = null;
      render();
      restoreFocus(panel);
    }
  });

  function measureHud() {
    if (!playing) return;
    const height = document.querySelector('.masthead').offsetHeight;
    document.documentElement.style.setProperty('--hud-height', height + 'px');
    document.documentElement.style.setProperty('--hud-bottom', (height + 10) + 'px');
  }

  new ResizeObserver(measureHud).observe(document.querySelector('.masthead'));

  begin();
  render();
})();
