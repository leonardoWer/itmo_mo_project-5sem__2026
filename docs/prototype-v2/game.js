'use strict';

(() => {
  const { STAFF, EPS, makeProblem, search, evaluate, forecast, settle, executeHour } = Depot;
  const byId = id => document.getElementById(id);
  const number = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Math.abs(value) < EPS ? 0 : value);
  const money = value => number(value) + ' кр.';
  const signed = value => (value > EPS ? '+' : '') + money(value);
  const clock = hour => String(hour).padStart(2, '0') + ':00';
  const empty = { entries: [], cost: 0 };
  const sprites = { A: 'mint', B: 'amber', C: 'lavender', D: 'amber' };
  const art = '../prototype/art/';
  const panels = { plan: 'schedule', routes: 'desk', equipment: 'desk', staff: 'desk', shop: 'desk' };
  let state;
  let snapshot;
  let playing = false;
  let learning = false;
  const saveKey = 'night-shift-v2-company';
  let saved = readSave();
  let parked = null;

  function readSave() {
    try {
      const value = JSON.parse(localStorage.getItem(saveKey));
      if (value && Number.isInteger(value.night) && value.night > 0 && Number.isFinite(value.cash) &&
          Number.isInteger(value.fatigue) && value.fatigue >= 0 && value.fatigue <= Company.HOT_RECOVERY &&
          Array.isArray(value.assets) && value.assets.every(id => Object.hasOwn(Company.CATALOG, id)) &&
          new Set(value.assets).size === value.assets.length && Object.hasOwn(STAFF, value.staff)) return value;
    } catch { /* Хранилище зависит от настроек браузера. */ }
    return null;
  }

  function checkpoint(company) {
    saved = company;
    try { localStorage.setItem(saveKey, JSON.stringify(company)); } catch {}
  }

  function beginCompany(company) {
    begin(company.cash, company.staff, Company.contractInfo(company).seed);
    state.company = company;
    state.openingCompany = company;
    state.shop = 'equipment';
    state.pin = null;
    state.inactiveRoutes = [];
  }

  function begin(cash = 8, staff = 'regular', seed = 252) {
    snapshot = { cash };
    state = {
      cash, staff, seed, hot: false, completed: [], spent: 0, disruption: null,
      run: null, approved: null, result: null, panel: null, inspect: null, notice: '',
      tutorialDone: false, executing: false, hotComparison: null
    };
  }

  function problem(company = state.company) {
    if (state.control) return makeProblem(3, 2, false, state.completed);
    if (!company) return makeProblem(1, 1, false, state.completed);
    const p = Company.makeProblem(company, state.completed, state.pin, state.inactiveRoutes, state.disruption);
    if (state.disruption === 'break') p.availability = p.availability.map((posts, hour) => hour >= 1 ? posts - 1 : posts);
    return p;
  }

  function calculate(options = {}) {
    const { hot = !state.company && state.hot, initial } = options;
    return search(problem(), state.seed, STAFF[state.staff], hot, initial);
  }

  function recalculate() {
    const previous = state.company && state.hot ? state.run?.best : null;
    state.draft = state.hint = state.feedback = null;
    state.run = calculate();
    state.run.best = keepBetterPlan(problem(), state.run.best, previous);
    state.hotComparison = null;
    state.hotPlans = null;
    state.searchReview = null;
    state.partialApproved = false;
  }

  function keepBetterPlan(p, best, previous) {
    if (!previous || !Depot.validBookings(p, previous.entries)
      || (p.pin && !previous.entries.some(entry => place(entry) === place(p.pin)))) return best;
    const retained = evaluate(p, previous.entries);
    return retained.score < best.score - EPS ? retained : best;
  }

  function currentPlan() {
    return state.approved ?? state.run?.best ?? empty;
  }

  function financial(plan = currentPlan(), p = problem()) {
    if (state.company) {
      const result = Company.settlement(state.company, p, plan, state.spent);
      const bonus = state.certified && state.certified === state.run?.best && (plan === state.certified || state.approved) && !state.mistake &&
        result.outcomes.every(bus => bus.ready) ? 3 : 0;
      return { ...result, bonus, closing: result.closing + bonus };
    }
    return settle(p, plan, state.cash, state.spent, STAFF[state.staff], state.hot);
  }

  function nextEvent() {
    const p = problem();
    const hour = p.start;
    const boundaries = [p.tariffs.length, ...p.buses.flatMap(bus => [bus.arrival, bus.departure])];
    if (disruptionPending()) boundaries.push(1);
    const time = Math.min(...boundaries.filter(value => value > hour));
    const label = disruptionPending() && time === 1 ? (state.company.night === 7 ? 'Сообщение диспетчера' : 'Проверка второго поста') :
      p.buses.filter(bus => bus.departure === time || bus.arrival === time)
        .map(bus => bus.id + (bus.departure === time ? ' выезжает' : ' в депо')).join(' · ') || 'Закрытие смены';
    return { time, label };
  }

  function disruptionPending() {
    const company = state.company;
    return company && !state.disruption && (company.night === 7 || (company.night >= 8 && (company.night - 8) % 6 === 0 && Company.owns(company, 'post')));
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
    const next = state.result ? 'Ночь закрыта' : clock(nextEvent().time) + ' · ' + nextEvent().label;
    const readiness = outcome.outcomes.map(bus => '<span class="' + (state.selected === bus.id ? 'route-selected' : '') + '">' + bus.id + ' ' + clock(bus.departure) + (bus.departure <= p.start
      ? (bus.ready ? ' ✓' : ' ×') : state.run ? (bus.ready ? ' ✓' : ' !') : '') + '</span>').join(' · ');
    byId('board').innerHTML = metric('Касса', money(state.cash), 'cash')
      + metric('Подстанция', ['0 постов', '1 пост', '2 поста'][p.availability[Math.min(p.start, p.tariffs.length - 1)]] + ' · ' + p.limit + ' кВт')
      + metric('Энергия · факт / план', money(state.spent) + ' / ' + (state.run || state.result ? money(outcome.energy) : '—'))
      + metric('Табло выезда', readiness)
      + metric('Следующее событие', next);
  }

  function renderScene(p, outcome) {
    const company = state.company;
    const yard = byId('yard');
    yard.dataset.sky = state.result ? 'dawn' : p.start > 0 ? 'late' : 'night';
    const copy = state.control ? 'Проверь, как на тех же бронях меняется счёт при лимите 3 и 4 кВт.' : company?.reached ? 'Городской парк открыт. Поддерживай выезды и резерв кассы.'
      : company ? ([
        '', 'Поставь A в выгодный час. Сбережения пойдут на новый маршрут.',
        'Настрой отжиг и реши, стоит ли платить за поиск.',
        'B задержится. В 01:00 можно взять рейс на Вокзал или Набережную.',
        'A нужно 3 кВт·ч. Раздели заряд между часами и проверь предел сети.',
        'Подготовь два поста и сеть 4 кВт для одновременных рейсов.',
        'Собери четыре маршрута. Оставь запас на случай срыва.',
        'Городской контракт · переживи задержку, выпусти 4 рейса и сохрани 6 кр.'
      ][company.night] || 'Выпусти четыре рейса и сохрани 6 кр. в кассе.')
      : 'Подготовь два автобуса и выпусти их по плану диспетчерской.';
    byId('scene-copy').innerHTML = '<p class="kicker">' + (company
      ? 'Автопарк ' + Company.fleetSize(company) + '/4 · Прогноз выездов ' + (state.run ? outcome.outcomes.filter(bus => bus.ready).length : '—') + '/4' : 'Пробная смена')
      + '</p><h1 id="shift-title">' + (state.control ? 'Контрольный контракт' : company ? (company.reached ? 'Городской парк' : company.night < 7 ? 'До контракта · ' + (7-company.night) : 'Городской контракт') : 'Первый выпуск') + '</h1><p class="scene-copy">' + copy + '</p>';
    const target = !state.run ? 'plan' : learning && !state.hot && !state.approved ? 'staff' : null;
    function landmark(panel, name, status, image, highlight = false, interactive = true) {
      const selected = state.panel === panel;
      const css = 'landmark landmark-' + panel + (target === panel ? ' tutorial-target' : '');
      const opening = interactive ? '<button type="button" class="' + css + '" data-action="open-' + panel
        + '" aria-controls="' + panels[panel] + '" aria-expanded="' + selected + '">' : '<div class="' + css + ' scenery">';
      return opening
        + (image ? '<img alt="" src="' + art + image + '.webp">' : '<span class="plan-illustration" aria-hidden="true"><i></i><i></i><i></i></span>')
        + (interactive ? '<span class="signal' + (highlight ? ' alert' : '') + '" aria-hidden="true"></span>' : '') + '<span>' + name
        + '<small>' + status + '</small></span>' + (interactive ? '</button>' : '</div>');
    }

    const assignments = currentPlan().entries.filter(entry => entry.hour === p.start && entry.power > EPS);
    const failure = state.disruption === 'break';
    const available = p.availability[Math.min(p.start, p.tariffs.length - 1)];
    const posts = Array.from({ length: p.posts }, (_, index) => {
      const active = assignments.find(entry => entry.post === index);
      const offline = index >= available;
      return '<div class="yard-post" style="--x:' + (index ? 69 : 51) + '%;--mobile-x:' + (index ? 66 : 34)
        + '%" data-working="' + !offline + '" data-load="' + Boolean(active && state.approved) + '">'
        + '<img alt="" src="' + art + 'charger.webp"><small>Пост ' + (index + 1)
        + (offline ? ' · отключён' : active ? ' · ' + number(active.power) + ' кВт' : '') + '</small></div>';
    }).join('');
    byId('yard-objects').innerHTML =
      (company
        ? landmark('shop', company.night > 1 ? 'Управление депо' : 'Подстанция',
          failure ? 'Второй пост отключён' : company.night > 1 ? 'Техника · рейсы · команда' : '1 пост · 3 кВт',
          'substation', failure, company.night > 1)
        : landmark('staff', 'Катушка', state.hot ? 'Поиск на высокой T' : STAFF[state.staff].name, 'foreman'))
      + landmark('plan', 'Пульт смены', state.result ? 'Касса и выезды' : state.run ? 'Брони и мощность' : 'Начни здесь')
      + landmark('routes', 'Ворота', 'Выезд на линию', 'gate', false, false)
      + posts;

    const roster = ['A', 'B', ...['C', 'D'].filter(id => company && Company.owns(company, 'bus' + id))];
    const fleet = byId('fleet');
    fleet.dataset.size = roster.length;
    const mobileX = index => (roster.length === 4 ? 13 : 17) + index * (roster.length === 4 ? 24 : 32);
    fleet.innerHTML = roster.map((id, index) => {
      const bus = outcome.outcomes.find(item => item.id === id);
      if (!bus) {
        return '<div class="bus is-parked' + (id === 'D' ? ' bus-d' : '') + '" data-route="' + id
          + '" style="--x:' + (15 + index * (roster.length === 4 ? 21 : 29)) + '%;--y:68%;--mobile-x:' + mobileX(index)
          + '%;--mobile-y:62%"><img alt="" src="' + art + 'bus-' + sprites[id] + '.webp"><span class="bus-name">Автобус '
          + id + '</span><span class="bus-status">' + (Company.owns(company, 'route' + id) ? 'На стоянке' : 'Ждёт лицензию') + '</span></div>';
      }
      const departed = bus.departure <= p.start;
      const assignment = assignments.find(entry => entry.bus === bus.id);
      const away = !departed && bus.arrival > p.start;
      const charging = assignment && state.approved;
      const position = departed && bus.ready ? [90 - index * 12, 64 - index * 5]
        : away ? [20 + index * (roster.length === 4 ? 23 : 30), 66]
          : assignment && state.approved ? [assignment.post ? 70 : 51, 70] : [15 + index * (roster.length === 4 ? 21 : 29), 68];
      const status = departed ? (bus.ready ? 'В городе' : 'Срыв рейса')
        : away ? (state.disruption === 'delay' ? 'Задержка · ' : 'Вернётся · ') + clock(bus.arrival)
          : charging ? 'На посту ' + (assignment.post + 1) + ' · ' + number(assignment.power) + ' кВт'
            : number(p.charge[bus.id]) + ' / ' + bus.need + ' кВт·ч';
      const css = departed ? (bus.ready ? 'is-departed' : 'is-missed') : away ? 'is-late' : charging ? 'is-charging' : '';
      return '<button type="button" data-action="select-' + bus.id + '" aria-pressed="' + (state.selected === bus.id) + '" class="bus ' + css + (bus.id === 'D' ? ' bus-d' : '') + '" data-route="' + bus.id
        + '" style="--x:' + position[0]
        + '%;--y:' + position[1] + '%;--mobile-x:' + mobileX(index)
        + '%;--mobile-y:' + (departed && bus.ready ? 54 : 62)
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
          const pinned = !done && p.pin?.hour === hour && p.pin?.post === post;
          const changed = pinned || (!done && changes.some(item => item.hour === hour && item.post === post));
          const offline = post >= p.availability[hour];
          const tag = entry ? 'button' : 'div';
          return '<' + tag + (entry ? ' type="button" data-action="select-' + entry.bus + '" aria-pressed="' + (state.selected === entry.bus) + '"' : '') + ' class="post ' + (offline ? 'off' : changed ? 'changed' : '') + '"><small>' + (pinned ? 'Приоритет · ' : '') + 'Пост ' + (post + 1)
            + '</small><strong>' + (offline ? 'Отключён' : entry ? 'Бронь ' + entry.bus + ' · ' + number(entry.power) + ' кВт' : 'Свободен')
            + '</strong></' + tag + '>';
        }).join('')
        + '<small class="load">Сеть ' + number(load) + ' / ' + p.limit + ' кВт</small><meter min="0" max="' + p.limit
        + '" optimum="0" low="' + (p.limit - .01) + '" high="' + p.limit + '" value="' + load
        + '" aria-label="Нагрузка подстанции"></meter></div>';
    }).join('') + '</div>';
  }

  function renderSchedule(p, outcome) {
    let body;
    if (state.result) body = resultView();
    else if (!state.run) body = '<p class="dim">Диспетчерская готовит план.</p>';
    else {
      const partial = outcome.outcomes.filter(bus => !bus.ready);
      body = '<p class="' + (partial.length ? 'warn' : 'good') + '">'
        + (partial.length ? 'Частичный план · под угрозой ' + partial.map(bus => bus.id).join(', ')
          : 'Все принятые рейсы успевают по плану') + '</p>'
        + (state.company?.night === 1 && editable() ? openingBookings(p) : '')
        + (!state.approved && state.certified && state.certified === state.run.best ? '<p class="good">План проверен · премия ' + money(outcome.bonus) + '</p>' + pivotDetails(currentPlan()) : '')
        + selectedRoute(outcome)
        + planGrid(p, currentPlan(), { completed: state.completed, changes: state.replan
          ? changedCells(state.replan.before.entries, currentPlan().entries, true) : [] })
        + (state.company ? campaignPlan(p, outcome) : '<p class="dim">Энергия ' + money(outcome.energy) + ' · Прогноз кассы ' + money(outcome.closing) + '</p>')
        + '<div class="actions">' + (state.approved && !p.start ? btn('revise', 'Изменить решение') : '')
        + btn('why', 'Почему такой план?', { pressed: state.inspect === 'why' })
        + (!state.company && p.start ? btn('trace', 'Шаг расчёта', { pressed: state.inspect === 'trace' }) : '') + '</div>';
    }
    byId('schedule').innerHTML = '<div class="section-head"><div><h2 id="plan-title" tabindex="-1">'
      + (state.result ? 'Итог смены' : 'План зарядки')
      + '</h2><small>' + clock(p.start) + ' · ' + (state.result ? 'Расчёт закрыт' : state.approved ? 'План утверждён' : 'Время на паузе')
      + '</small></div>' + btn('close-panel', 'Закрыть', { kind: 'quiet' }) + '</div>' + (state.company ? progress() : '') + body;
  }

  function resultView() {
    const { result } = state;
    if (state.company) {
      const won = state.company.reached && result.outcomes.length === 4 && result.outcomes.every(bus => bus.ready)
        && result.closing >= Company.RESERVE;
      const bankrupt = state.cash < 0;
      const exits = result.outcomes.filter(bus => bus.ready).length;
      return '<h3 class="' + (bankrupt ? 'bad' : 'good') + '">' + (bankrupt ? 'Депо обанкротилось'
        : won ? 'Цель достигнута' : 'Выезды ' + exits + ' из ' + result.outcomes.length) + '</h3>'
        + (won && !bankrupt ? '<p>Депо смогло выпустить четыре рейса за ночь и сохранить резерв. Можно продолжить работу.</p>' : '')
        + (result.bonus ? '<p class="good">Точный план с первой проверки · +3 кр.</p>' : '')
        + '<p>Изменение кассы за ночь ' + signed(state.cash - snapshot.cash) + '</p>'
        + (state.openingComparison ? '<p>Утренний прогноз ' + money(state.openingComparison.closing) + ' · факт ' + money(state.cash)
          + ' ' + (state.openingComparison.saved
            ? 'Перенос A в дешёвый час оставил ' + money(state.openingComparison.savings) + ' на развитие. Второй пост стоит ' + money(Company.CATALOG.post.price) + '.'
            : 'Если переиграть ночь и поставить A в 01:00, в кассе останется на ' + money(state.openingComparison.savings) + ' больше.')
          + '</p>' : '')
        + campaignRoster(result, problem()) + campaignLedger(result)
        + '<p>' + growthBarrier() + '</p>'
        + '<div class="actions">' + (!bankrupt ? btn('growth', 'К следующему вложению') : '') + btn('replay', 'Переиграть ночь') + (!bankrupt ? btn('next', 'Открыть следующую ночь', { kind: 'primary' }) : btn('menu', 'В главное меню')) + '</div>';
    }
    const header = 'Пробный выезд завершён';
    const rows = [
      ['Касса на старте', money(snapshot.cash)], ['Пост и найм', '−' + money(state.invested)],
      ['Оплата рейсов', '+' + money(result.revenue)], ['Электричество', '−' + money(result.energy)],
      ['Расходы депо', '−2 кр.'], ['Оклад диспетчера', '−' + money(STAFF[state.staff].salary)],
      ['Внеплановая работа', '−' + money(Number(state.hot))], ['Штрафы', '−' + money(result.penalty)],
      ['Остаток', '<strong>' + money(state.cash) + '</strong>']
    ];
    return '<h3 class="' + (state.cash < 0 ? 'bad' : 'good') + '">' + header + '</h3>'
      + '<dl class="numbers">' + rows.map(([label, amount]) => '<dt>' + label + '</dt><dd>' + amount + '</dd>').join('') + '</dl>'
      + '<div class="actions">' + (state.tutorialDone ? btn('start', 'Начать основную игру', { kind: 'primary' }) : '')
      + btn('trace', 'Шаг расчёта') + '</div>';
  }

  function growthBarrier() {
    const company = state.company;
    if (company.reached) return 'Городской парк открыт. Следи за резервом.';
    if (!Company.owns(company, 'busC') && !Company.owns(company, 'busD')) return 'Открой Вокзал за 7 или Набережную за 8 кр. В цену входит автобус. В третью ночь B вернётся поздно и освободит пост.';
    if (!Company.owns(company, 'post')) return 'Второй пост за 5 кр. позволит заряжать два автобуса одновременно.';
    if (company.night < 7 && Company.owns(company,'routeC') && Company.owns(company,'routeD') && Company.owns(company,'grid')) return 'Парк собран. В седьмую ночь город проверит, как ты справишься с задержкой.';
    if (!Company.owns(company,'busC') || !Company.owns(company,'busD')) return 'Для двух новых рейсов в один час нужны сеть 4 кВт и оба автобуса.';
    if (!Company.owns(company, 'routeC') || !Company.owns(company, 'routeD')) return 'Следующий шаг · оформи лицензию для автобуса.';
    if (!Company.owns(company, 'grid')) return 'В 01:00–02:00 нужно 4 кВт·ч. Сеть 3 кВт даёт на 1 кВт·ч меньше.';
    return 'Проверь, активны ли оба рейса и останется ли резерв 6 кр.';
  }

  function editable() {
    return !state.result && !state.approved && !state.completed.length && !state.executing;
  }

  function summary(result) {
    return result.outcomes.filter(bus => bus.ready).length + '/' + result.outcomes.length + ' выезда · энергия '
      + money(result.energy) + ' · касса ' + money(result.closing);
  }

  function openingChoices(p) {
    return [0, 1].map(hour => {
      const problem = { ...p, pin: { bus: 'A', hour, post: 0 } };
      const run = search(problem, state.seed, STAFF[state.staff]);
      return { hour, plan: run.best, outcome: financial(run.best, problem) };
    });
  }

  function openingBookings(p) {
    const choices = openingChoices(p);
    return '<section class="choice-box" aria-label="Выбор брони"><h3>Какой час отдать рейсу A?</h3>'
      + '<p>В 01:00 энергия дешевле. A нужно 2 кВт·ч, B нужна 1 кВт·ч, а пост один.</p><div class="booking-choices">'
      + choices.map(({ hour, plan, outcome }) => {
        const allocation = [...plan.entries].sort((a, b) => a.hour - b.hour).filter(entry => entry.power > EPS)
          .map(entry => clock(entry.hour) + ' · ' + entry.bus + ' ' + number(entry.power) + ' кВт').join(' → ');
        return '<div>' + btn('opening-' + hour, 'Бронь A на ' + clock(hour), {
          kind: 'booking-choice', pressed: state.pin?.hour === hour
        }) + '<small>' + allocation + '</small><p>' + summary(outcome) + ' к утру</p></div>';
      }).join('') + '</div></section>';
  }

  function selectedRoute(outcome) {
    const bus = outcome.outcomes.find(item => item.id === state.selected);
    if (!bus) return '';
    return '<p class="notice">Рейс ' + bus.id + ' · ' + (bus.ready ? 'готов по плану' : 'не хватает ' + number(bus.need - bus.total) + ' кВт·ч')
      + ' · ' + number(bus.total) + '/' + bus.need + ' кВт·ч к ' + clock(bus.departure) + '</p>';
  }

  function campaignRoster(outcome, p) {
    return '<div class="roster">' + outcome.outcomes.map(bus => {
      const status = bus.ready ? (bus.departure <= p.start ? 'Выехал' : 'Успеет')
        : (bus.departure <= p.start ? 'Сорван' : 'Не успевает');
      return '<button type="button" data-action="select-' + bus.id + '" aria-pressed="' + (state.selected === bus.id) + '" class="roster-row"><span><strong>' + bus.id + ' · ' + bus.title + '</strong><small>' + clock(bus.arrival)
        + '–' + clock(bus.departure) + ' · нужно ' + bus.need + ' кВт·ч</small></span><span><strong class="' + (bus.ready ? 'good' : 'warn')
        + '">' + status + '</strong><small>' + number(bus.total) + '/' + bus.need + ' кВт·ч · '
        + (bus.ready ? '+' + money(bus.pay) : '−' + money(bus.fine)) + '</small></span></button>';
    }).join('') + '</div>';
  }

  function campaignLedger(result) {
    const spent = state.result ? state.invested : snapshot.cash - state.cash;
    const rows = [
      ['Касса к началу', money(snapshot.cash)], ['Покупки и поиск', '−' + money(spent)],
      ...(result.bonus ? [['Точный план', '+' + money(result.bonus)]] : []),
      ['Оплата выездов', '+' + money(result.revenue)], ['Штрафы', '−' + money(result.penalty)],
      ['Электричество', '−' + money(result.energy)], ['Содержание депо', '−' + money(result.fixed)],
      ...(result.salary ? [['Оклад', '−' + money(result.salary)]] : []),
      ...(result.recovery ? [['Восстановление команды', '−' + money(result.recovery)]] : []),
      ['Касса к утру', '<strong>' + money(result.closing) + '</strong>']
    ];
    return '<dl class="numbers">' + rows.map(([label, amount]) => '<dt>' + label + '</dt><dd>' + amount + '</dd>').join('') + '</dl>';
  }

  function campaignPlan(p, outcome) {
    const company = state.company;
    const canEdit = editable();
    const pin = p.pin ? p.pin.bus + '-' + p.pin.hour : '';
    const input = canEdit && company.night !== 1 ? '<details class="pin-tools"><summary>Задать приоритет брони</summary>'
      + '<p>Закрепи один рейс за постом №1. Отжиг ищет остальные брони, симплекс решает, сколько кВт дать. Закреплённое место занято даже при 0 кВт.</p>'
      + '<label for="priority">Рейс и начало часа</label><select id="priority"><option value="">Без приоритета</option>'
      + Company.pinOptions(p).map(choice => {
        const key = choice.bus + '-' + choice.hour;
        return '<option value="' + key + '"' + (key === pin ? ' selected' : '') + '>' + choice.bus + ' · ' + clock(choice.hour)
          + ' · ' + p.tariffs[choice.hour] + ' кр./кВт·ч</option>';
      }).join('') + '</select></details>' : '';
    return (state.replan ? '<p class="notice">До сбоя · ' + summary(state.replan.outcome)
      + '<br>После сбоя · ' + summary(outcome) + '</p>' : '')
      + (state.previousResult ? '<p class="notice">Прошлая попытка · ' + summary(state.previousResult) + '<br>Прогноз · ' + summary(outcome) + '</p>' : '') + campaignRoster(outcome, p) + '<details><summary>Как сложится касса · ' + money(outcome.closing) + '</summary>'
      + campaignLedger(outcome) + '</details>' + input + (Company.owns(company, 'audit') ? diagnostic(p, outcome)
        : canEdit && company.night > 1 ? '<div class="box purchase"><h3>Расчётное бюро</h3><p>Покажет дефицит мощности и цену горячего поиска до оплаты.</p>'
          + '<div class="actions">' + btn('asset-audit', 'Открыть за 2 кр.', { disabled: Boolean(Company.gate(company, 'audit')) })
          + '</div></div>' : '');
  }

  function diagnostic(p, outcome) {
    const gap = Company.windowGap(p);
    return '<div class="box purchase"><h3>Расчётное бюро</h3>'
      + (gap ? '<p class="warn">' + clock(gap.from) + '–' + clock(gap.to) + ' · Рейсам ' + gap.critical.map(bus => bus.id).join(', ')
        + ' нужно ' + number(gap.demand) + ' кВт·ч. Посты и сеть пропустят максимум ' + number(gap.capacity)
        + ' кВт·ч. Дефицит минимум ' + number(gap.gap) + ' кВт·ч сохраняется при любом отжиге.</p>'
        : '<p>По окнам зарядки явного дефицита мощности нет. Если план срывает рейс, проверь закреплённую бронь или сравни ход поиска.</p>')
      + '<div class="actions">' + btn('trace', 'Журнал отжига и симплекса') + '</div></div>';
  }

  function hotRun() {
    const hot = state.tuned
      ? search(problem(),state.seed,{ ...STAFF[state.staff], temperature:state.temp, cooling:state.cooling },false,state.run.initial)
      : calculate({ hot: true, initial: state.run.initial });
    if (hot.best.score > state.run.best.score + EPS) hot.best = state.run.best;
    return hot;
  }

  function searchPreview() {
    if (state.searchReview) return state.searchReview;
    const p = problem();
    const cold = state.run;
    const hot = hotRun();
    const base = financial(cold.best, p);
    const heated = financial(hot.best, p);
    const price = Company.HOT_PRICE + Company.HOT_RECOVERY;
    const alternative = Company.pinOptions(p).map(pin => {
      const pinned = { ...p, pin };
      return { pin, outcome: financial(search(pinned, state.seed, STAFF[state.staff]).best, pinned) };
    }).sort((a, b) => b.outcome.closing - a.outcome.closing)[0];
    return { p, cold, hot, base, heated, price, alternative, gain: heated.closing - base.closing - price };
  }

  function searchComparison() {
    const { p, cold, hot, base, heated, price, alternative, gain } = searchPreview();
    const first = cold.history[0];
    const warmer = hot.history[0];
    const percent = value => new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 3 }).format(value);
    const gap = Company.windowGap(p);
    const decision = step => 'T = ' + number(step.temperature) + ' · шанс ' + percent(step.probability)
      + ' · ' + (step.accepted ? 'принял ход' : 'отклонил ход');
    return '<p>Диспетчер пробует новые брони. При высокой температуре поиск чаще соглашается на дорогой промежуточный план.</p>'
      + (first && warmer ? '<p><strong>Один пробный ход.</strong> ' + place(first.move.from) + ' → ' + place(first.move.to)
        + ' · Δ оценки ' + number(first.delta) + ' · случайное число ' + percent(first.random)
        + '. Одни стартовые брони, seed ' + cold.seed + ', до ' + Depot.ATTEMPTS + ' попыток.</p>'
        + '<p>Обычный поиск · ' + decision(first) + '<br>Горячий поиск · ' + decision(warmer) + '</p>' : '')
      + '<div class="details-grid"><div class="box"><h3>Оставить обычный план</h3><p>' + summary(base) + ' к утру</p></div>'
      + '<div class="box"><h3>' + (state.searchReview ? 'Выполненный горячий поиск' : 'Поднять температуру') + '</h3><p>'
      + summary({ ...heated, closing: heated.closing - Company.HOT_PRICE }) + ' к утру</p><p>Цена ' + money(price)
      + ' · ' + money(Company.HOT_PRICE) + ' сразу, затем по 1 кр. две ночи. Эффект на кассу за все три ночи ' + signed(gain) + '</p></div></div>'
      + '<p class="' + (gain > EPS ? 'good' : 'warn') + '">'
      + (gap ? 'В окне ' + clock(gap.from) + '–' + clock(gap.to) + ' не хватает ' + number(gap.gap)
        + ' кВт·ч. Температура не добавляет мощности. Проверь посты, сеть и принятые рейсы.'
        : gain > EPS ? 'Горячий поиск окупается относительно текущего плана.'
          : 'Горячий поиск не даст дополнительной прибыли после оплаты.') + '</p>'
      + (alternative ? '<p>Бесплатная альтернатива · закрепить ' + place(alternative.pin)
        + '. ' + summary(alternative.outcome) + ' к утру.</p>' : '')
      + (state.searchReview ? planGrid(p, hot.best) : (state.company.fatigue
        ? '<p class="warn">Команда восстанавливается. До следующего запуска осталось ночей · ' + state.company.fatigue + '.</p>'
        : state.cash < Company.HOT_PRICE ? '<p class="warn">В кассе не хватает денег на запуск.</p>' : '') + '<div class="actions">'
        + (alternative ? btn('apply-search-pin', 'Выбрать бесплатную бронь') : '')
        + btn('hot', 'Наорать · ' + money(Company.HOT_PRICE) + ' сразу', {
          kind: 'danger', disabled: !Company.heat(state.company)
        }) + '</div>');
  }

  function renderDesk() {
    if (state.company) {
      renderCompanyDesk();
      return;
    }
    byId('desk').innerHTML = '<div class="section-head"><h2 id="desk-title" tabindex="-1">Семён «Катушка»</h2>'
      + btn('close-panel', 'Закрыть', { kind: 'quiet' }) + '</div>' + (learning && state.run && !state.hot ? hotLesson() : '') + '<div class="box"><p>Высокая температура даёт поиску шанс пройти через дорогой вариант.</p>'
      + '<div class="actions">' + btn('hot', 'Наорать · 1 кр.', { kind: 'danger', disabled: state.hot || !state.run || !editable() || !state.guess })
      + '</div></div>';
  }

  function companyItem(id, description) {
    const company = state.company;
    const asset = Company.CATALOG[id];
    const reason = Company.gate(company, id);
    return '<div class="box purchase"><h3>' + asset.title + '</h3><p>' + description + '</p><small>'
      + money(asset.price) + (asset.upkeep ? ' при покупке · +' + money(asset.upkeep) + ' за ночь' : '') + '</small>'
      + (Company.owns(company, id) ? '<p class="good">Уже в депо</p>'
        : '<div class="actions">' + btn('compare-' + id, 'Сравнить', { disabled: !editable() || Boolean(reason) })
          + '</div>' + (reason ? '<small>' + reason + '</small>' : '')) + '</div>';
  }

  function bundle(company, id) {
    const next = Company.buy(company, id);
    return next && /^bus[CD]$/.test(id) ? Company.buy(next, 'route' + id.slice(-1)) : next;
  }

  function previewPurchase() {
    const id = state.purchase;
    const before = problem();
    const upgraded = bundle(state.company, id);
    if (!upgraded) return (id === 'grid' ? fixedBookingComparison(before, currentPlan()) : '')
      + '<p>Для этого вложения пока не хватает денег или оборудования.</p>';
    const after = problem(upgraded);
    const seed = state.seed;
    const original = currentPlan();
    const searched = search(after, seed, STAFF[upgraded.staff]).best;
    const planned = keepBetterPlan(after, searched, state.hot ? original : null);
    const changes = changedCells(original.entries, planned.entries, true);
    const shifts = planned.entries.filter(entry => entry.power > EPS).flatMap(entry => {
      const earlier = original.entries.find(old => old.bus === entry.bus && old.power > EPS && before.tariffs[old.hour] > after.tariffs[entry.hour]);
      return earlier ? [entry.bus + ' получает заряд в более дешёвый час ' + clock(entry.hour)] : [];
    });
    const card = (title, p, plan, company, delta) => {
      const outcome = Company.settlement(company, p, plan, state.spent);
      return '<div class="box"><h3>' + title + '</h3><p>' + summary(outcome)
        + '</p><p>Разово ' + money(delta) + ' · Расходы за ночь ' + money(outcome.expenses) + '</p>'
        + planGrid(p, plan, { changes }) + campaignRoster(outcome, p) + '</div>';
    };
    return (id === 'grid' ? fixedBookingComparison(before, original) : '')
      + '<p>Прогноз после покупки учитывает новый поиск броней. Одинаковые тарифы и seed ' + seed + ' · До 24 попыток на запуск.</p>'
      + (/^bus[CD]$/.test(id) ? '<p>Добавляется рейс ' + id.slice(-1) + '. Покупаются автобус и лицензия.</p>' : '')
      + (shifts.length ? '<p>' + [...new Set(shifts)].join(' · ') + '.</p>' : '')
      + (changes.length ? '<p>Изменения броней и мощности · ' + changes.map(place).filter((x,i,a) => a.indexOf(x) === i).join(' · ') + '</p>' : '')
      + '<div class="details-grid">' + card('Текущий план', before, original, state.company, 0)
      + card('После изменения', after, planned, upgraded, state.company.cash - upgraded.cash) + '</div>'
      + '<div class="actions">' + btn('close-inspect', 'Отмена') + btn('confirm-investment', 'Применить покупку · ' + money(state.company.cash - upgraded.cash), { kind: 'primary' }) + '</div>';
  }

  function powerChanges(entries, before, after) {
    return entries.flatMap((entry, i) => Math.abs(after[i] - before[i]) > EPS
      ? [clock(entry.hour) + ' · ' + entry.bus + ' · ' + number(before[i]) + ' → ' + number(after[i]) + ' кВт'] : []);
  }

  function pivotDetails(plan) {
    const pivot = plan.trace.find(item => item.phase === 2 && item.goal !== 'Минимум дефицита'
      && item.before - item.after > EPS);
    if (!pivot) return '';
    const changes = powerChanges(plan.entries, pivot.beforeValues, pivot.afterValues);
    return '<details><summary>Посмотреть шаг симплекс-метода</summary><p>Фаза 1 ищет допустимое распределение. '
      + 'В фазе 2 симплекс улучшает стоимость. На этом повороте счёт ' + money(pivot.before)
      + ' → ' + money(pivot.after) + '.</p><p>' + changes.join('<br>')
      + '</p><p>Входит в базис · ' + pivot.entering + '<br>Выходит · ' + pivot.leaving + '</p></details>';
  }

  function fixedBookingComparison(p, original) {
    const next = { ...p, limit: 4 };
    const bookings = [...original.entries].sort((a, b) => a.hour - b.hour || a.bus.localeCompare(b.bus));
    const improved = evaluate(next, bookings);
    const changes = powerChanges(bookings, bookings.map(entry => entry.power), improved.entries.map(entry => entry.power));
    const missed = forecast(next, improved).filter(bus => !bus.ready);
    return '<section class="choice-box" aria-label="Распределение мощности"><h3>Те же брони при 3 и 4 кВт</h3>'
      + '<p>Автобусы остаются на тех же постах и часах. Симплекс меняет, сколько мощности получит каждый.</p>'
      + '<p><strong>Счёт ' + money(original.cost) + ' → ' + money(improved.cost) + '</strong> · '
      + (missed.length ? 'Не готовы ' + missed.map(bus => bus.id).join(', ') : 'Все рейсы успевают при 4 кВт') + '</p>'
      + (changes.length ? '<p>' + changes.join('<br>') + '</p>'
        : '<p>' + (p.posts < 2 ? 'Один пост даёт до 2 кВт. Сначала сравни покупку второго поста.'
          : 'При этих бронях дополнительный киловатт не меняет подачу.') + '</p>')
      + pivotDetails(improved) + '</section>';
  }

  function renderCompanyDesk() {
    const company = state.company;
    const tabs = [['equipment', 'Техника'], ['routes', 'Рейсы'], ['staff', 'Команда']];
    const content = {
      equipment: () => companyItem('post', 'Даёт ещё одно место зарядки. Оба поста делят общий лимит сети.')
        + companyItem('grid', 'Увеличивает общий лимит с 3 до 4 кВт. Для одновременных 2 + 2 кВт нужны также два поста.'),
      routes: () => companyItem('busC', 'Автобус для вокзального маршрута. Содержание начисляется и в простое.')
        + routeContract('C', '01:00–02:00 · 2 кВт·ч · выручка 9 кр. · штраф 5 кр.')
        + companyItem('busD', 'Автобус для маршрута на набережную. Для открытия рейса нужна лицензия.')
        + routeContract('D', '01:00–02:00 · 2 кВт·ч · выручка 11 кр. · штраф 5 кр.'),
      staff: () => '<div class="box"><h3>Диспетчер · ' + STAFF[company.staff].name + '</h3><p>Стартовая T '
        + number(STAFF[company.staff].temperature) + ' · охлаждение ×' + number(STAFF[company.staff].cooling) + '</p></div>'
        + '<div class="box purchase"><h3>Внеплановый поиск</h3><p>Поднять T до ' + number(state.tuned ? state.temp : 8) + '. Сразу −2 кр. Затем две ночи по −1 кр. за восстановление.'
        + ' Повторный запуск в этот срок закрыт.</p>'
        + (Company.windowGap(problem()) ? '<p class="warn">Не хватает мощности в окне. Отжиг не добавит посты или кВт.</p>'
          : '<p>Пробуй, если смена брони может окупить доплату. Улучшение не гарантировано.</p>')
        + (company.fatigue > 0 ? '<p class="warn">' + (state.hot ? 'Поиск проведён. ' : '')
          + 'Восстановление · ' + Math.min(company.fatigue, Company.HOT_RECOVERY) + ' ноч.</p>' : '')
        + '<div class="actions">' + btn('compare-search', 'Сравнить обычный и горячий поиск', {
          disabled: !editable() || (state.hot && !state.searchReview) }) + '</div></div>'
        + companyItem('explorer', 'T = 3 · охлаждение ×0,8 · оклад 1 кр. за ночь.')
        + companyItem('steady', 'T = 0,5 · охлаждение ×0,95 · оклад 1 кр. за ночь.')
    };
    byId('desk').innerHTML = '<div class="section-head"><div><h2 id="desk-title" tabindex="-1">Управление депо</h2>'
      + '<small>Содержание ' + money(Company.upkeep(company)) + ' за ночь. Лицензия включает ежедневный рейс.</small></div>'
      + btn('close-panel', 'Закрыть', { kind: 'quiet' }) + '</div><div class="shop-tabs" aria-label="Разделы управления">'
      + tabs.map(([id, title]) => btn('shop-' + id, title, { pressed: state.shop === id })).join('') + '</div>' + content[state.shop]();
  }

  function routeContract(id, copy) {
    const asset = 'route' + id;
    if (!Company.owns(state.company, asset)) return companyItem(asset, copy);
    const inactive = state.inactiveRoutes.includes(id);
    const alternate = editable() ? Company.makeProblem(state.company, [], state.pin, inactive
      ? state.inactiveRoutes.filter(route => route !== id) : [...state.inactiveRoutes, id]) : null;
    const baseline = state.run?.best ?? (alternate ? calculate().best : null);
    const delta = alternate ? Company.settlement(state.company, alternate, search(alternate, state.seed, STAFF[state.staff]).best).closing
      - Company.settlement(state.company, problem(), baseline).closing : null;
    return '<div class="box purchase"><h3>' + Company.CATALOG[asset].title + '</h3><p>' + copy + '</p>'
      + '<p class="' + (inactive ? 'warn' : 'good') + '">' + (inactive ? 'На эту ночь снят с расписания' : 'Запланирован на эту ночь')
      + '</p>' + (delta === null ? '' : '<p>Касса при изменении ' + signed(delta) + '.</p>') + '<small>За отказ до утверждения плана нет штрафа. Содержание автобуса остаётся.</small><div class="actions">'
      + btn('route-' + id, inactive ? 'Вернуть в расписание' : 'Снять на эту ночь', { disabled: !editable() }) + '</div></div>';
  }

  function changedCells(a, b, includePower = false) {
    const key = item => item.hour + '/' + item.post + '/' + item.bus;
    const matches = (item, other) => key(item) === key(other)
      && (!includePower || Math.abs(item.power - other.power) <= EPS);
    return [...a.filter(item => !b.some(other => matches(item, other))),
      ...b.filter(item => !a.some(other => matches(item, other)))];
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
    const heat = state.hotPlans;
    const comparison = heat ? '<p>Внеплановый поиск · Лучший до ' + money(heat.before.cost) + ' · Лучший после '
      + money(heat.after.cost) + ' · С доплатой ' + money(heat.after.cost + 2) + '</p>'
      + '<div class="details-grid">' + planGrid(searchProblem, heat.before) + planGrid(searchProblem, heat.after) + '</div>' : '';
    const step = run.history.find(item => item.accepted && item.delta < -EPS) ?? run.history.find(item => item.delta > EPS) ?? run.history[0];
    const hour = step?.move.to?.hour ?? step?.move.from?.hour ?? best.entries[0]?.hour ?? 0;
    const powers = (step?.candidate ?? best).entries.filter(item => item.hour === hour)
      .map(item => item.bus + ' ' + number(item.power) + ' кВт');
    return (step ? '<p><strong>Отжиг.</strong> ' + place(step.move.from) + ' → ' + place(step.move.to)
      + ' · Оценка ' + number(step.candidate.score) + (step.accepted ? ' · принято' : ' · отклонено') + '.</p>' : '')
      + '<p><strong>Симплекс для этой попытки.</strong> ' + clock(hour) + ' · ' + (powers.join(', ') || 'Нет подачи') + ' · Лимит '
      + searchProblem.limit + ' кВт · Тариф ' + searchProblem.tariffs[hour] + ' кр./кВт·ч.</p>'
      + (state.control ? '<p>Те же брони при 4 кВт · ' + money(evaluate({ ...searchProblem, limit: 4 }, best.entries).cost) + '.</p>' : '')
      + '<div class="actions">' + btn('trace', 'Шаг расчёта') + '</div>' + comparison
      + '<h3>План к исполнению</h3>'
      + planGrid(searchProblem, best, { completed: state.completed.slice(0, searchProblem.start), changes })
      + '<p>Изменения броней: ' + (changes.length ? (before.map(place).join(', ') || '∅') + ' → ' + (after.map(place).join(', ') || '∅')
        : 'диспетчерская сохранила исходные брони') + '.</p>'
      + '<p>Симплекс рассчитал кВт для каждой брони. Счёт за оставшийся заряд ' + money(base.cost) + ' → ' + money(best.cost)
      + (base.deficit > EPS || best.deficit > EPS ? ' · Дефицит ' + number(base.deficit) + ' → ' + number(best.deficit) + ' кВт·ч' : '')
      + (saturated.length ? ' · Сеть заполнена в ' + saturated.map(clock).join(', ') : '') + '.</p>'
      + (state.hotComparison?.first ? '<p>При одинаковом первом предложении ' + state.hotComparison.first + '</p>' : '');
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
        + '<br>Выходит: ' + pivot.leaving + '</p><p>' + (pivot.phase === 1 ? 'Сумма искусственных переменных '
          : pivot.goal === 'Минимум дефицита' ? 'Дефицит, кВт·ч ' : 'Стоимость, кр. ') + number(pivot.before) + ' → ' + number(pivot.after)
        + ' · Опорный элемент ' + number(pivot.element) + '</p><small>Переменная рейса соответствует мощности в указанном часу. Запас относится к ограничению. Фаза 1 убирает искусственные переменные, фаза 2 улучшает цель.</small>'
        : '<p>Начальный базис уже оптимален, поворотов не было.</p>') + '</div></div>'
      + '<details><summary>Все попытки отжига</summary><div class="trace">' + run.history.map(row).join('') + '</div></details>';
  }

  function mission() {
    if (!state.company || state.result || state.approved || !state.run || state.company.reached) return '';
    const n = state.company.night;
    if (n === 2 && !state.tuned) return 'heat';
    if (state.certified === state.run.best) return '';
    if (n === 3 || n === 4 || state.disruption || (n > 7 && problem().buses.length === 4 && !disruptionPending())) return 'grid';
    return '';
  }

  function progress() {
    const c = state.company;
    const steps = [['post','II пост'],['grid','4 кВт'],['routeC','Вокзал'],['routeD','Набережная']];
    return '<div class="milestones">' + steps.map(([id,name]) =>
      '<span class="' + (Company.owns(c,id) ? 'done' : '') + '">' + (Company.owns(c,id) ? '✓ ' : '') + name + '</span>').join('')
      + '<span class="' + (c.reached ? 'done' : '') + '">Финал · с 7-й ночи · 4 рейса · 6 кр.</span></div>';
  }

  function tuning() {
    const p = Company.makeProblem({ ...Company.create(), night: 2 });
    const temp = state.temp ?? 2;
    const cooling = state.cooling ?? .7;
    const { run, passed } = Dispatch.tune(p, state.seed, temp, cooling);
    const select = (key, values, current) => '<select id="' + key + '">' + values.map(v =>
      '<option value="' + v + '"' + (current === v ? ' selected' : '') + '>' + number(v) + '</option>').join('') + '</select>';
    const steps = run.history.slice(0,6);
    return '<p>Испытай отжиг на стартовых бронях A и B до покупок. Снизь счёт с 13 до 8 кр. за 24 попытки. Испытание бесплатно. В депо запуск оплачивается отдельно.</p>'
      + '<p>Чтобы освободить дешёвый час для A, поиск должен пережить временный рост цены. Подними T и сохрани тепло до пятого хода. Каждый ход умножает T на коэффициент охлаждения.</p>'
      + '<div class="tune"><label>Стартовая T ' + select('temp',[.5,1,2,3,4,5,6,7,8],temp) + '</label><label>Коэффициент ' + select('cooling',[.5,.6,.7,.8,.9,.95],cooling) + '</label></div>'
      + '<p class="notice">Лучший счёт · ' + money(run.best.cost) + ' / цель 8 кр.</p>'
      + '<small>Ход проходит, если шанс exp(−Δ/T) выше броска. Улучшение принимается всегда. Зелёный ход принят, красный отклонён.</small>'
      + '<div class="thermal"><b>Ход</b><b>Δ</b><b>T</b><b>Шанс</b><b>Бросок</b><b>Счёт</b>'
      + steps.map((s,i) => '<span>' + (i+1) + (s.accepted ? ' ✓' : ' ×') + '</span><span class="' + (s.accepted ? 'good' : 'bad') + '">' + (s.delta>0?'+':'') + number(s.delta)
        + '</span><span>' + number(s.temperature) + '</span><span>' + number(100*s.probability) + '%</span><span>' + number(100*s.random) + '%</span><span>' + number(s.current.cost) + '</span>').join('')
      + '</div><p>' + (passed ? 'На пятом ходу поиск рискнул, на шестом снизил счёт. Лучший план сохранён отдельно. Теперь сравни платный разогрев и бесплатную бронь.'
        : 'Δ учитывает штраф за недозаряд. Если шанс на пятом ходу мал, попробуй охлаждать медленнее.') + '</p>';
  }

  function dispatchBoard() {
    const p = problem();
    const best = state.run.best;
    const draft = state.draft ??= {};
    const cells = p.tariffs.map((rate,hour) => {
      if (hour < p.start) return '';
      const load = Object.values(draft).filter(e=>e.hour===hour).reduce((a,e)=>a+e.power,0);
      let html = '<div class="slot"><strong>' + clock(hour) + ' · ' + rate + ' кр./кВт·ч</strong><small class="' + (load>p.limit?'bad':'good') + '">Сеть ' + load + '/' + p.limit + ' кВт</small>';
      for (let post=0; post<p.availability[hour]; post++) {
        const key = hour + '-' + post;
        const pin = p.pin?.hour===hour && p.pin.post===post ? p.pin.bus : null;
        const choices = p.buses.filter(b=>hour>=b.arrival && hour<b.departure && (!pin || b.id===pin));
        html += '<label>Пост ' + (post+1) + (pin?' 🔒':'') + '<select id="slot-' + key + '"><option value="">Свободен</option>'
          + choices.flatMap(b=>[0,1,2].map(power=>'<option value="' + b.id + power + '"' + (draft[key]?.bus===b.id && draft[key].power===power?' selected':'') + '>' + b.id + ' · ' + power + ' кВт</option>')).join('') + '</select></label>';
      }
      return html + (p.availability[hour]?'':'Пост отключён') + '</div>';
    }).join('');
    const entries = Object.values(draft);
    const cost = entries.reduce((a,e)=>a+p.tariffs[e.hour]*e.power,0);
    return '<p>' + (state.disruption === 'delay' ? 'Объезд · B вернётся в 02:00. Теперь ему нужно 2 кВт·ч вместо 1. ' : state.disruption === 'break' ? 'Второй пост отключён. ' : '') + 'Выбери рейс и кВт на каждый час. Уложись в счёт отжига. Симплекс проверит цену на твоих бронях.</p>'
      + '<div class="targets">' + forecast(p,{entries}).map(b=>'<span class="' + (b.total===b.need?'good':'') + '">' + b.id + ' · ' + b.total + '/' + b.need + ' кВт·ч до ' + clock(b.departure) + '</span>').join('') + '</div>'
      + (state.company.night === 4 ? '<details><summary>Шаг симплекса · как сэкономить 2 кр.?</summary><p>A нужно 3 кВт·ч. Начни с 2 кВт в 00:00 и 1 в 01:00. Перенос 1 кВт во второй час экономит 2 кр. Проверь, есть ли запас у сети и поста. Первое исчерпанное ограничение остановит перенос.</p></details>' : '')
      + '<div class="slots">' + cells + '</div><p class="notice">Счёт ' + money(cost) + ' · ориентир ' + money(best.cost) + ' · допустимый недозаряд ' + number(best.deficit) + ' кВт·ч</p>'
      + '<small>1 кВт за час даёт 1 кВт·ч. Займи дешёвый час до предела поста (2 кВт), сети или потребности рейса. 0 кВт оставляет бронь занятой.</small>'

      + '<div class="actions">' + btn('hint-grid','Показать брони · без премии') + '</div>'
      + (state.hint ? '<p>' + state.hint + '</p>' : '');
  }

  function submitGrid() {
    const entries = Object.values(state.draft);
    const result = Dispatch.check(problem(),entries,state.run.best);
    state.feedback = result.message;
    if (!result.plan) { state.mistake = true; return; }
    state.certified = state.run.best = result.plan;
    state.inspect = null;
    state.panel = 'plan';
    state.partialApproved = false;
    state.notice = result.message + ' Проверь выезды и утверди план.';
  }

  function renderOperation(p, outcome) {
    let action;
    let label;
    let caption;
    if (state.result && state.control) {
      action = 'menu'; label = 'В главное меню'; caption = 'Контрольный расчёт завершён.';
    } else if (state.result && state.company) {
      action = state.cash < 0 ? 'menu' : 'next';
      label = state.cash < 0 ? 'В главное меню' : 'Следующая ночь';
      caption = 'Ночь закрыта · ' + money(state.cash) + ' в кассе';
    } else if (state.result) {
      action = learning && state.tutorialDone ? 'start' : 'open-plan';
      label = learning && state.tutorialDone ? 'К основной игре' : 'Итоги смены';
      caption = (learning ? 'Пробный выезд завершён' : 'Смена закрыта') + ' · Остаток ' + money(state.cash);
    } else if (!state.run && state.company?.night !== 1) {
      action = 'open-plan'; label = 'Посмотреть план';
      caption = state.company ? 'Посмотри, кто успеет на маршрут и сколько останется к утру.' : 'На пульте появятся брони и мощность.';
    } else if (state.company?.night === 1 && !state.pin && !p.start) {
      action = 'choose-opening'; label = 'Выбрать бронь рейса A';
      caption = 'Сравни два плана по выездам и кассе.';
    } else if (state.approved) {
      action = 'advance'; label = clock(nextEvent().time) + ' · ' + nextEvent().label; caption = 'Депо исполняет утверждённый план.';
    } else {
      const missed = outcome.outcomes.some(bus => !bus.ready);
      action = state.partialApproved ? 'confirm-partial' : 'approve';
      label = state.partialApproved ? 'Принять срыв и штраф' : missed ? 'Утвердить с риском срыва' : 'Утвердить план';
      caption = (missed && state.company ? 'Штраф ' + money(outcome.penalty) : 'Электричество ' + money(outcome.energy))
        + ' · Касса к утру ' + money(outcome.closing);
    }
    const task = mission();
    if (task) {
      action = 'dispatch';
      label = task === 'heat' ? 'Настроить отжиг' : 'Распределить кВт';
      caption = task === 'heat' ? 'Выведи поиск из тупика на старте второй ночи.' :
        state.mistake ? 'Исправь план и проверь выезды.' : 'Все выезды с первой проверки без подсказки · +3 кр.';
    }
    if (task && state.inspect === task) {
      action = task === 'grid' ? 'submit-grid' : 'tuned';
      label = task === 'grid' ? 'Проверить и применить' : 'Сравнить с планом депо';
      if (state.feedback && task === 'grid') caption = state.feedback;
    }
    const showOptions = state.company?.night > 1 && editable() && state.run && !state.inspect;
    const showSearch = showOptions && (!state.hot || state.searchReview);
    const showGrid = showOptions && p.posts > 1 && p.limit === 3;
    byId('operation').innerHTML = '<div class="op-clock">' + clock(p.start) + '<small>Время в депо</small></div><div class="op-options"><p>'
      + (state.executing ? 'Посты исполняют план текущего часа.' : caption) + '</p>'
      + (showSearch ? btn('compare-search', 'Обычный или горячий поиск?') : '')
      + (showGrid ? btn('compare-grid', 'Что дадут 4 кВт?') : '') + '</div>'
      + btn(action, state.executing ? 'Смена идёт…' : label, { kind: state.partialApproved ? 'primary risk' : 'primary', disabled: state.executing ||
        (action === 'tuned' && !Dispatch.tune(Company.makeProblem({...Company.create(),night:2}),state.seed,state.temp ?? 2,state.cooling ?? .7).passed) });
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
    if (state.tutorialDone) message = 'Обучение пройдено. В кампании сравнивай экономию с ценой поиска и содержанием депо. Нажми «К основной игре».';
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
    if (!playing) {
      byId('continue-game').hidden = !parked && (!saved || saved.cash < 0);
      byId('continue-label').textContent = parked ? 'Вернуться в своё депо' : saved ? 'Ночь ' + saved.night + ' · ' + money(saved.cash) : '';
      return;
    }
    byId('night-label').textContent = state.company ? 'Ночь ' + state.company.night : 'Обучение';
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
    if (!desk.hidden) renderDesk();
    const inspection = byId('inspection');
    const functions = { heat: tuning, grid: dispatchBoard, why, trace, purchase: previewPurchase, search: searchComparison };
    const headings = { heat: 'Отжиг · испытание диспетчера', grid: 'План вручную · посты и мощность', purchase: 'Сравнение вложения', why: 'Почему такой план?', trace: 'Журнал расчёта',
      search: 'Обычный и горячий поиск' };
    inspection.hidden = !state.inspect;
    inspection.innerHTML = state.inspect ? '<div class="section-head"><h2 id="inspection-title" tabindex="-1">'
      + headings[state.inspect] + '</h2>' + btn('close-inspect', 'Назад', { kind: 'quiet' }) + '</div>' + functions[state.inspect]() : '';
    measureHud();
  }

  async function advance() {
    const { time } = nextEvent();
    const previous = state.approved;
    const beforeEvent = disruptionPending() && time === 1 ? financial(previous, problem()) : null;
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
      if (state.company) {
        state.company = Company.finish(state.company, state.result);
      }
      state.notice = '';
      state.panel = 'plan';
    } else if (time === 1 && disruptionPending()) {
      state.disruption = state.company.night === 7 ? 'delay' : 'break';
      const revised = problem();
      const stillValid = state.approved.entries.filter(entry => Depot.validBookings(revised, [entry]));
      const initial = evaluate(revised, stillValid).score < evaluate(revised, Depot.startingBookings(revised)).score
        ? stillValid : Depot.startingBookings(revised);
      state.draft = state.hint = state.feedback = null;
      state.run = calculate({ initial, hot: false });
      state.searchProblem = revised;
      state.replan = { before: previous, outcome: beforeEvent };
      state.notice = (state.disruption === 'delay' ? 'B на объезде. Вернётся в 02:00, нужно 2 кВт·ч вместо 1.' : 'Пост ' + p.posts + ' отключился до конца ночи.')
        + ' Уже потрачено ' + money(state.spent) + '. Было за будущие часы ' + money(previous.cost - state.spent)
        + ', новый прогноз ' + money(state.run.best.cost) + '. Заряд · ' + revised.buses.map(bus => bus.id + ' ' + number(revised.charge[bus.id]) + ' кВт·ч').join(', ') + '. Утверди обновлённый план.';
      state.approved = null;
      state.hotComparison = null;
      state.hotPlans = null;
      state.searchReview = null;
      state.panel = 'plan';
      byId('schedule').scrollTop = 0;
    } else {
      const departed = financial().outcomes.filter(bus => bus.departure === time);
      const arrivals = p.buses.filter(bus => bus.arrival === time);
      state.notice = [...departed.map(bus => 'Рейс ' + bus.id + (bus.ready ? ' выехал · +' + money(bus.pay) + '.' : ' сорван · штраф ' + money(bus.fine ?? 2) + '.')),
        ...arrivals.map(bus => 'Рейс ' + bus.id + ' прибыл.')].join(' ');
    }
    announce(state.notice || 'Смена завершена');
    return positions;
  }

  function hotLesson() {
    const initial = state.run.history[0];
    const warm = calculate({ hot: true, initial: state.run.initial }).history[0];
    return '<div class="box purchase"><h3>Один ход при двух температурах</h3><p>'
      + place(initial.move.from) + ' → ' + place(initial.move.to) + ' · Δ = ' + number(initial.delta)
      + '. Что выберешь при T = 0,5 и T = 8?</p>'
      + '<div class="actions">' + btn('guess-cold', 'Принять в холодном поиске') + btn('guess-warm', 'Принять в горячем поиске')
      + btn('guess-both', 'Принять в обоих') + btn('guess-neither', 'Отклонить оба') + '</div>'
      + (state.guess ? '<p>Общий r = ' + initial.random.toFixed(5) + '. Холодный P = ' + (initial.probability * 100).toFixed(4)
        + '%, горячий P = ' + (warm.probability * 100).toFixed(4) + '%. ' + (state.guess === 'warm' ? 'Верно. ' : '')
        + 'В этом прогоне холодный поиск отклоняет ход, горячий принимает.</p>' : '') + '</div>';
  }

  function runHot() {
    if (!editable() || state.hot || (learning && !state.guess)) return;
    if (!state.run) handlers.plan();
    const review = state.company ? searchPreview() : null;
    if (state.company?.night === 2 && !state.tuned) return handlers.dispatch();
    if (state.company) {
      const heated = Company.heat(state.company);
      if (!heated) return;
      state.company = heated;
      state.cash = heated.cash;
    }
    const before = state.run.best;
    const ordinary = state.run.history[0];
    state.hot = true;
    const hot = review?.hot ?? hotRun();
    state.run = hot;
    state.searchProblem = problem();
    const firstHot = hot.history[0];
    const first = ordinary && firstHot && place(ordinary.move.from) === place(firstHot.move.from)
      && place(ordinary.move.to) === place(firstHot.move.to)
      ? 'шанс изменился с ' + (ordinary.probability * 100).toFixed(3) + '% до ' + (firstHot.probability * 100).toFixed(3)
        + '%. Ход ' + (firstHot.accepted ? 'принят.' : 'отклонён.') : '';
    state.hotComparison = { before: before.cost, after: hot.best.cost, first };
    if (state.company) {
      state.searchReview = review;
      state.hotPlans = { before, after: hot.best };
      state.notice = 'Электричество ' + money(before.cost) + ' → ' + money(hot.best.cost) + ' · С доплатой ' + money(hot.best.cost + 2)
        + (hot.best.score >= before.score - EPS ? ' · улучшения нет' : '') + '. −2 кр. сразу, ещё по −1 кр. в следующие две ночи. Повтор закрыт.';
      return;
    }
    state.notice = 'Диспетчер поднял температуру до 8. '
      + (hot.best.score < before.score - EPS ? 'Найден лучший план.' : 'Сохранён лучший из двух запусков.')
      + ' В итог смены войдёт 1 кр. за внеплановую работу.';
  }

  const handlers = {
    start() { start(false); },
    tutorial() { start(true); },
    control() {
      begin();
      playing = true;
      learning = false;
      state.control = true;
      state.seed = 42;
      openPanel('plan');
    },
    growth() {
      const company = state.company;
      handlers.next();
      state.shop = ['busC','busD','routeC','routeD'].some(id => !Company.owns(company, id)) ? 'routes' : 'equipment';
      state.panel = 'shop';
    },
    menu() {
      if (state.company && !state.result) parked = { state, snapshot };
      playing = false;
    },
    continue() {
      if (parked) {
        ({ state, snapshot } = parked);
        parked = null;
      } else if (saved && saved.cash >= 0) beginCompany(saved);
      else return;
      playing = true;
      learning = false;
    },
    plan() { recalculate(); state.searchProblem = problem(); },
    'choose-opening'() { if (!state.run) handlers.plan(); state.panel = 'plan'; },
    'opening-0'() { choosePin({ bus: 'A', hour: 0, post: 0 }); },
    'opening-1'() { choosePin({ bus: 'A', hour: 1, post: 0 }); },
    'compare-search'() {
      if (!state.run) handlers.plan();
      state.inspect = 'search';
    },
    'apply-search-pin'() {
      if (!editable() || state.hot) return;
      const { alternative } = searchPreview();
      if (alternative) choosePin(alternative.pin);
      state.inspect = null;
      state.panel = 'plan';
    },
    dispatch() {
      state.inspect = mission();
      state.panel = 'plan';
      byId('inspection').scrollTop = 0;
    },
    tuned() {
      const base = Company.makeProblem({ ...Company.create(), night: 2 });
      if (mission() !== 'heat' || !Dispatch.tune(base,state.seed,state.temp ?? 2,state.cooling ?? .7).passed) return;
      state.tuned = true;
      state.temp ??= 2;
      state.cooling ??= .7;
      state.inspect = 'search';
      byId('inspection').scrollTop = 0;
    },
    'submit-grid'() { if (mission() === 'grid') submitGrid(); },
    'hint-grid'() {
      state.mistake = true;
      state.hint = 'Брони отжига · ' + state.run.best.entries.map(place).join(' / ') +
        '. Мощность подбери сам. Премия снова доступна при повторе ночи.';
    },
    approve() {
      if (mission()) return handlers.dispatch();
      if (state.company?.night === 1 && !state.pin) {
        state.panel = 'plan';
        return;
      }
      const plan = state.run.best;
      const missing = forecast(problem(), plan).filter(bus => !bus.ready).map(bus => bus.id);
      if (missing.length && !state.partialApproved) {
        state.partialApproved = true;
        state.panel = 'plan';
        state.notice = 'Рейсы ' + missing.join(', ') + ' сорвутся. Исправь план или подтверди потерю выручки и штраф.';
        return;
      }
      executeHour(problem(), plan);
      if (state.company?.night === 1) {
        const [early, late] = openingChoices(problem());
        const outcome = financial(plan);
        state.openingComparison = { closing: outcome.closing, saved: state.pin.hour === 1,
          savings: early.outcome.energy - late.outcome.energy };
      }
      state.approved = plan;
      state.partialApproved = false;
      state.notice = '';
      state.panel = null;
    },
    'confirm-partial'() { handlers.approve(); },
    revise() { state.approved = null; },
    hot() { runHot(); if (!state.company) state.panel = null; },
    why() { toggle('why'); },
    trace() { toggle('trace'); if (learning && state.result) state.tutorialDone = true; },
    'close-inspect'() { state.inspect = null; },
    'close-panel'() { state.panel = null; state.partialApproved = false; },
    replay() {
      const previous = state.result;
      beginCompany(state.openingCompany);
      state.previousResult = previous;
      openPanel('plan');
    },
    next() {
      if (state.company && state.result && state.cash >= 0) {
        const next = { ...state.company, night: state.company.night + 1 };
        checkpoint(next);
        beginCompany(next);
      }
    }
  };

  function choosePin(pin) {
    state.pin = pin;
    handlers.plan();
    state.notice = 'Брони пересчитаны. Проверь заряд, выезды и кассу.';
  }

  function start(tutorial) {
    if (!tutorial && saved?.night > 1 && saved.cash >= 0 &&
      !window.confirm('Начать новое депо и заменить сохранение кампании?')) return;
    learning = tutorial;
    playing = true;
    if (tutorial) begin();
    else {
      const company = Company.create();
      parked = null;
      beginCompany(company);
      checkpoint(company);
    }
  }

  function openPanel(panel) {
    state.inspect = null;
    state.partialApproved = false;
    state.panel = state.panel === panel ? null : panel;
    if (state.panel === 'plan' && !state.run) handlers.plan();
  }

  function acquire(id, combined = false) {
    if (!state.company || !editable()) return;
    const company = combined ? bundle(state.company, id) : Company.buy(state.company, id);
    if (!company) return;
    const previous = state.run?.best.cost;
    const payment = state.cash - company.cash;
    state.company = company;
    state.cash = company.cash;
    state.staff = company.staff;
    if (state.run) handlers.plan();
    state.notice = Company.CATALOG[id].title + ' · −' + money(payment)
      + (previous !== undefined ? '. Счёт по плану ' + money(previous) + ' → ' + money(state.run.best.cost) + '.' : '. Проверь выезды на пульте.');
    announce(state.notice);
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
    const motion = ['approve', 'confirm-partial'].includes(action) ? rememberBuses() : null;
    if (action.startsWith('select-')) {
      state.selected = action.slice(7);
      state.inspect = null;
      state.panel = 'plan';
      if (!state.run) handlers.plan();
    } else if (action.startsWith('open-')) openPanel(action.slice(5));
    else if (action.startsWith('guess-') && learning) state.guess = action.slice(6);
    else if (action.startsWith('shop-')) state.shop = action.slice(5);
    else if (action.startsWith('compare-') && action !== 'compare-search' && editable()) {
      if (!state.run) handlers.plan();
      state.purchase = action.slice(8);
      state.inspect = 'purchase';
    }
    else if (action === 'confirm-investment' && state.inspect === 'purchase') {
      acquire(state.purchase, true);
      state.inspect = null;
    }
    else if (action.startsWith('asset-')) acquire(action.slice(6));
    else if (action.startsWith('route-') && state.company && editable()) {
      const id = action.slice(6);
      if (!Company.owns(state.company, 'route' + id)) return;
      state.inactiveRoutes = state.inactiveRoutes.includes(id) ? state.inactiveRoutes.filter(route => route !== id) : [...state.inactiveRoutes, id];
      if (state.inactiveRoutes.includes(state.pin?.bus)) state.pin = null;
      handlers.plan();
      state.notice = 'Расписание изменилось. Проверь новый прогноз.';
    }
    else if (!handlers[action]) return;
    else {
      try {
        handlers[action]();
      } catch (error) {
        state.notice = 'План остановлен. ' + error.message;
        state.approved = null;
      }
    }
    if (['approve', 'next'].includes(action)) state.inspect = null;
    render();
    if (motion) moveBuses(motion);
    if (!playing) {
      window.scrollTo(0, 0);
      document.querySelector('.opening [data-action="start"]').focus({ preventScroll: true });
      return;
    }
    if (['start', 'continue', 'tutorial', 'next'].includes(action)) window.scrollTo(0, 0);
    if (['dispatch','tuned','submit-grid'].includes(action)) {
      if (!state.inspect) byId('schedule').scrollTop = 0;
      byId(state.inspect ? 'inspection-title' : 'plan-title')?.focus({preventScroll:true});
    } else if (state.inspect && (action.startsWith('compare-') || ['why', 'trace'].includes(action))) {
      byId('inspection-title')?.focus({ preventScroll: true });
    } else if (state.panel && (action.startsWith('open-') || action.startsWith('select-')
      || ['choose-opening', 'apply-search-pin', 'close-inspect'].includes(action))) {
      byId(state.panel === 'plan' ? 'plan-title' : 'desk-title')?.focus({ preventScroll: true });
    } else if (previousPanel && (action === 'close-panel' || action.startsWith('open-'))) {
      restoreFocus(previousPanel);
    } else if (!button.isConnected || ['start', 'tutorial', 'next'].includes(action)) {
      const visible = [...document.querySelectorAll('button[data-action="' + action + '"]:enabled')].find(item => !item.closest('[hidden]'));
      (visible ?? document.querySelector('#operation .primary'))?.focus({ preventScroll: true });
    }
  });

  document.addEventListener('change', event => {
    const key = event.target.id;
    if (state.inspect === 'heat' && ['temp','cooling'].includes(key)) {
      state[key] = Number(event.target.value);
    } else if (state.inspect === 'grid' && key.startsWith('slot-')) {
      const id = key.slice(5);
      const [hour,post] = id.split('-').map(Number);
      const [bus,power] = event.target.value;
      if (bus) state.draft[id] = {bus,hour,post,power:Number(power)};
      else delete state.draft[id];
      state.feedback = '';
    } else return;
    render();
    byId(key)?.focus({ preventScroll:true });
  });

  document.addEventListener('change', event => {
    if (event.target.id !== 'priority' || !editable()) return;
    const [bus, hour] = event.target.value.split('-');
    choosePin(bus ? { bus, hour: Number(hour), post: 0 } : null);
    render();
    const control = byId('priority');
    control.closest('details').open = true;
    control.focus({ preventScroll: true });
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
      state.partialApproved = false;
      render();
      const bus = document.querySelector('#fleet button[data-route="' + state.selected + '"]');
      if (bus && panel === 'plan') bus.focus({ preventScroll: true });
      else restoreFocus(panel);
    }
  });

  function measureHud() {
    if (!playing) return;
    const height = document.querySelector('.masthead').offsetHeight;
    document.documentElement.style.setProperty('--hud-height', height + 'px');
    document.documentElement.style.setProperty('--hud-bottom', (height + 10) + 'px');
    document.documentElement.style.setProperty('--operation-height', byId('operation').offsetHeight + 'px');
  }

  const layoutObserver = new ResizeObserver(measureHud);
  layoutObserver.observe(document.querySelector('.masthead'));
  layoutObserver.observe(byId('operation'));

  begin();
  render();
})();
