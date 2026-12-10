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
  let state;
  let snapshot;

  function begin(shift = 1, cash = 8, posts = 1, staff = 'regular', core = 0, mode = null, seed = shift === 1 ? 252 : 42) {
    snapshot = { shift, cash, posts, staff, core, mode, seed };
    state = {
      ...snapshot, urgent: false, hot: false, completed: [], spent: 0, disruption: null,
      run: null, approved: null, result: null, view: 'routes', inspect: null, notice: '',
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
    const copy = state.mode === 'tariff' ? 'Проверь, окупится ли найм при тарифах 5, 1 и 7 кр./кВт·ч. Прогнозы есть на вкладке «Команда».'
      : state.shift === 1
      ? 'Проведи четыре обязательных выезда за две смены и сохрани в кассе не меньше 12 кредитов.'
      : state.shift === 2 ? 'Возьми срочный рейс или сохрани запас. Второй пост открывает городской контракт.'
        : 'Два автобуса выезжают в 02:00. Во втором часу им нужна общая мощность подстанции.';
    byId('scene-copy').innerHTML = '<p class="kicker">' + (state.shift <= 2 ? 'Смена ' + state.shift + ' из 2' : 'Дополнительная смена')
      + ' · Директор депо</p><h1 id="shift-title">' + titles[state.shift] + '</h1><p class="scene-copy">' + copy + '</p>';
    byId('fleet').innerHTML = outcome.outcomes.map(bus => {
      const departed = bus.departure <= p.start;
      const charge = departed ? bus.total : p.charge[bus.id];
      const ready = state.run && bus.ready;
      return '<div class="bus-card"><img alt="" src="../prototype/art/bus-' + sprites[bus.id] + '.webp"><strong>Рейс ' + bus.id
        + ' · ' + clock(bus.departure) + '</strong><progress value="' + charge + '" max="' + bus.need
        + '" aria-label="Фактический заряд рейса ' + bus.id + '"></progress><small>' + number(charge) + ' / ' + bus.need
        + ' кВт·ч</small><small class="' + (ready ? 'good' : state.run ? 'warn' : '') + '">'
        + (departed ? (bus.ready ? 'Выехал' : 'Рейс сорван') : state.run ? (ready ? 'Успеет по плану' : 'Риск срыва') : 'В расписании')
        + '</small></div>';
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
      + '<div class="actions">' + btn('city-accept', 'Принять контракт', { kind: 'primary', disabled: state.posts < 2 })
      + (state.posts > 1 ? btn('grid', 'Прогноз сети · 3 и 4 кВт') : '')
      + btn('city-decline', 'Завершить игру') + '</div>';
    else if (!state.run) body = '<p class="dim">Диспетчерская найдёт брони и рассчитает мощность в каждом часу.</p>'
      + planGrid(p, empty) + '<div class="actions">' + btn('plan', 'Посмотреть план', { kind: 'primary' }) + '</div>';
    else {
      const partial = outcome.outcomes.filter(bus => !bus.ready);
      const next = nextEvent();
      body = '<p class="' + (partial.length ? 'warn' : 'good') + '">'
        + (partial.length ? 'Частичный план · под угрозой ' + partial.map(bus => bus.id).join(', ')
          : 'Все принятые рейсы успевают по плану') + '</p>'
        + planGrid(p, currentPlan(), { completed: state.completed })
        + '<p class="dim">Энергия ' + money(outcome.energy) + ' · Прогноз кассы ' + money(outcome.closing) + '</p>'
        + '<div class="actions">' + (state.approved
          ? btn('advance', 'До события · ' + clock(next.time), { kind: 'primary' })
          : btn('approve', partial.length ? 'Утвердить частичный план' : 'Утвердить план', { kind: 'primary' }))
        + (state.approved && !p.start ? btn('revise', 'Изменить решение') : '')
        + (!state.approved && !state.hot ? btn('hot', 'Наорать · 1 кр.', { kind: 'danger' }) : '')
        + btn('why', 'Почему такой план?', { pressed: state.inspect === 'why' })
        + (p.start ? btn('trace', 'Шаг расчёта', { pressed: state.inspect === 'trace' }) : '') + '</div>';
    }
    byId('schedule').innerHTML = '<div class="section-head"><h2 id="plan-title">'
      + (state.result || state.finished ? 'Итог смены' : state.cityOffer ? 'Предложение города' : 'План зарядки')
      + '</h2><small>' + clock(p.start) + ' · ' + (state.result || state.finished ? 'Расчёт закрыт' : state.approved ? 'План утверждён' : 'Время на паузе')
      + '</small></div>' + body + (state.notice ? '<p class="notice">' + state.notice + '</p>' : '');
  }

  function resultView() {
    const { result } = state;
    const coreGoal = state.core === 4 && state.cash >= 12;
    const header = state.cash < 0 ? 'Депо обанкротилось'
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
      + '<div class="actions">' + (state.cash >= 0 && !state.finished && state.shift < 3 && state.mode !== 'tariff'
        ? btn('next', state.shift === 1 ? 'Ко второй смене' : 'Посмотреть городской контракт', { kind: 'primary' }) : '')
      + btn('replay', 'Переиграть смену') + btn('trace', 'Шаг расчёта', { pressed: state.inspect === 'trace' })
      + (state.shift === 1 && !state.mode ? btn('tariff-replay', 'Проверить найм на дорогом тарифе') : '')
      + (state.shift === 2 && state.posts === 2 && !state.mode ? btn('break-replay', 'Проверить смену с поломкой') : '')
      + (state.shift === 3 && !state.mode ? btn('delay-replay', 'Проверить смену с задержкой') : '')
      + (state.mode ? btn('regular-replay', 'Вернуться к обычной смене') : '') + '</div>';
  }

  function editable() {
    return !state.result && !state.cityOffer && !state.approved && !state.completed.length && !state.finished;
  }

  function routePanel(p, outcome) {
    const list = outcome.outcomes.map(bus => '<div class="box charge"><h3>Рейс ' + bus.id
      + ' · ' + money(bus.pay) + '</h3><small>Возврат ' + clock(bus.arrival) + ' · Выезд ' + clock(bus.departure)
      + '</small><p>Заряд к выезду ' + (state.run || state.result ? number(bus.total) + ' / ' : '') + bus.need + ' кВт·ч'
      + (state.run || state.result ? '<strong class="' + (bus.ready ? 'good' : 'warn') + '"> · '
        + (bus.departure <= p.start ? (bus.ready ? 'выехал' : 'сорван') : (bus.ready ? 'успеет' : 'не успеет')) + '</strong>' : '')
      + '</p></div>').join('');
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
    return '<p class="dim">Диспетчерская делает до 24 попыток за запуск. Найм действует и в следующих сменах.</p>'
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
      }).join('')
      + (state.hotComparison ? '<p class="notice">Обычный поиск ' + money(state.spent + state.hotComparison.before)
        + ' · После запуска ' + money(state.spent + state.hotComparison.after) + ' · Доплата 1 кр.</p>' : '');
  }

  function renderDesk(p, outcome) {
    const tabs = [['routes', 'Рейсы смены'], ['equipment', 'Техника'], ['staff', 'Команда']];
    byId('desk').innerHTML = '<h2 id="desk-title">Диспетчерская</h2><div class="desk-tabs">'
      + tabs.map(([id, label]) => btn('tab-' + id, label, { pressed: state.view === id })).join('') + '</div>'
      + '<div class="desk-body">' + (state.view === 'routes' ? routePanel(p, outcome)
        : state.view === 'equipment' ? equipmentPanel() : dispatchPanel()) + '</div>';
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

  function render() {
    const p = problem();
    const outcome = state.result ?? financial();
    if (state.run && !state.searchProblem) state.searchProblem = p;
    renderBoard(p, outcome);
    renderScene(p, outcome);
    renderSchedule(p, outcome);
    renderDesk(p, outcome);
    const inspection = byId('inspection');
    const functions = { compare, grid: gridComparison, why, trace };
    const headings = { compare: 'До и после покупки', grid: 'Лимит подстанции', why: 'Почему такой план?', trace: 'Журнал расчёта' };
    inspection.hidden = !state.inspect;
    inspection.innerHTML = state.inspect ? '<div class="section-head"><h2 id="inspection-title" tabindex="-1">'
      + headings[state.inspect] + '</h2>' + btn('close-inspect', 'Свернуть') + '</div>' + functions[state.inspect]() : '';
  }

  function advance() {
    const { time } = nextEvent();
    const previous = state.approved;
    while (state.completed.length < time) {
      const p = problem();
      const entries = executeHour(p, state.approved);
      state.spent += entries.reduce((sum, entry) => sum + entry.power * p.tariffs[entry.hour], 0);
      state.completed.push(entries);
      const remaining = state.approved.entries.filter(entry => entry.hour >= state.completed.length);
      state.approved = { ...state.approved, entries: remaining, cost: remaining.reduce((sum, entry) =>
        sum + entry.power * p.tariffs[entry.hour], 0) };
    }
    const p = problem();
    if (time === p.tariffs.length) {
      state.result = financial(empty, p);
      state.invested = snapshot.cash - state.cash;
      state.cash = state.result.closing;
      if (state.shift <= 2) state.core += state.result.outcomes.filter(bus => bus.id !== 'C' && bus.ready).length;
      state.notice = '';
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
    plan() { recalculate(); state.searchProblem = problem(); },
    approve() {
      const plan = state.run.best;
      const missing = forecast(problem(), plan).filter(bus => !bus.ready).map(bus => bus.id);
      if (missing.length && !window.confirm('План сорвёт рейсы ' + missing.join(', ') + '. Выполнить доступную зарядку?')) return;
      executeHour(problem(), plan);
      state.approved = plan;
      state.notice = '';
    },
    revise() { state.approved = null; },
    advance,
    urgent() { state.urgent = !state.urgent; recalculate(); state.searchProblem = problem(); },
    buy() { state.posts = 2; state.cash -= POST_PRICE; state.inspect = null; handlers.plan(); },
    hot: runHot,
    why() { toggle('why'); },
    trace() { toggle('trace'); },
    compare() { toggle('compare'); },
    grid() { toggle('grid'); },
    'close-inspect'() { state.inspect = null; },
    reset() { begin(); },
    replay() { replay(snapshot.mode); },
    'tariff-replay'() { replay('tariff', 4020695695); },
    'regular-replay'() { replay(null, state.shift === 1 ? 252 : 42); },
    'break-replay'() { replay('break'); },
    'delay-replay'() { replay('delay'); },
    next() { begin(state.shift + 1, state.cash, state.posts, state.staff, state.core); },
    'city-accept'() { state.cityOffer = false; handlers.plan(); },
    'city-decline'() { state.cityOffer = false; state.finished = true; }
  };

  function replay(mode, seedOverride) {
    const { shift, cash, posts, staff, core, seed } = snapshot;
    begin(shift, cash, posts, staff, core, mode, seedOverride ?? seed);
  }

  function toggle(view) {
    state.inspect = state.inspect === view ? null : view;
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (action.startsWith('tab-')) state.view = action.slice(4);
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
    if (['approve', 'advance', 'urgent', 'next', 'replay', 'reset', 'city-decline'].includes(action)) state.inspect = null;
    render();
    if (['why', 'trace', 'compare', 'grid'].includes(action) && state.inspect) {
      byId('inspection').style.scrollMarginTop = (document.querySelector('.masthead').offsetHeight + 16) + 'px';
      byId('inspection-title').focus({ preventScroll: true });
      byId('inspection').scrollIntoView({ block: 'start' });
    } else if (button === document.activeElement || button.isConnected) {
      return;
    } else {
      const desired = action === 'close-inspect' ? null : document.querySelector('button[data-action="' + action + '"]:enabled');
      const target = desired ?? document.querySelector('#schedule button.primary:enabled, #schedule button:enabled');
      target?.focus({ preventScroll: true });
      if (action.endsWith('-replay') || ['next', 'replay', 'buy'].includes(action)) window.scrollTo(0, 0);
    }
  });

  begin();
  render();
})();
