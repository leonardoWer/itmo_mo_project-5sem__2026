const BUS_DEFAULTS = {
  INITIAL_CHARGE: 12,
  CAPACITY: 42,
  EFFICIENCY: 1,
};


(() => {
  const routes = {
    A: { id: 'A', number: '24', destination: 'Вокзал', icon: '◆', color: 'mint' },
    B: { id: 'B', number: '61', destination: 'Рынок', icon: '●', color: 'amber' },
  };
  const makeBus = (id, need, departure, maxPower) => ({
    ...routes[id], 
    need, 
    departure, 
    maxPower, 
    arrival: 0, 
    initial: BUS_DEFAULTS.INITIAL_CHARGE,
    capacity: BUS_DEFAULTS.CAPACITY,
    efficiency: BUS_DEFAULTS.EFFICIENCY,
  });
  const levels = [
    {
      id: 'intro', title: 'Первый выезд', posts: 1, tariffs: [2, 4], limits: [12, 12], budget: 16,
      buses: [makeBus('A', 8, 2, 12)],
      setup: [],
    },
    {
      id: 'grid', title: 'Общая подстанция', posts: 2, tariffs: [5, 2, 4, 3], limits: [20, 20, 20, 20], budget: 66,
      buses: [makeBus('A', 8, 3, 10), makeBus('B', 18, 4, 18)],
      setup: [[0, 1, 'A', 0], [0, 2, 'A', 8], [1, 1, 'B', 0], [1, 3, 'B', 18]],
    },
    {
      id: 'anneal', title: 'Занятый пост', posts: 1, tariffs: [2, 1, 3], limits: [2, 2, 2], budget: 4,
      buses: [makeBus('A', 2, 3, 2), makeBus('B', 1, 3, 2)],
      setup: [[0, 0, 'A', 2], [0, 1, 'B', 1]],
    },
  ];
  const campaign = [
    { ...levels[0], objective: 'Выпусти рейс 24 к 02:00' },
    { ...levels[1], setup: [], objective: 'Выпусти оба рейса вовремя' },
    {
      id: 'late', title: 'Поздний автобус', objective: 'Подготовь оба рейса. Рейс 61 вернётся в 02:00',
      posts: 2, tariffs: [3, 1, 2, 4], limits: [12, 12, 12, 12], budget: 53,
      buses: [makeBus('A', 10, 3, 10), { ...makeBus('B', 15, 4, 12), arrival: 2 }],
      setup: [],
    },
  ];
  const hour = slot => String(slot).padStart(2, '0') + ':00';
  const emptyPlan = level => Array.from({ length: level.posts }, () => level.tariffs.map(() => null));
  function initialPlan(level) {
    const plan = emptyPlan(level);
    for (const [post, slot, id, power] of level.setup) plan[post][slot] = { id, power };
    return plan;
  }
  function evaluate(level, plan) {
    const length = level.tariffs.length;
    const issues = [];
    const loads = Array(length).fill(0);
    const energy = Object.fromEntries(level.buses.map(bus => [bus.id, [bus.initial]]));
    const costs = [0];
    const addIssue = (slot, posts, message) => issues.push({ slot, posts, message });
    for (let slot = 0; slot < length; slot += 1) {
      const connected = new Map();
      for (let post = 0; post < level.posts; post += 1) {
        const booking = plan[post][slot];
        if (!booking) continue;
        const bus = level.buses.find(item => item.id === booking.id);
        const { power } = booking;
        if (connected.has(bus.id)) {
          addIssue(slot, [connected.get(bus.id), post], `Рейс ${bus.number} забронирован на двух постах.`);
        }
        connected.set(bus.id, post);
        if (slot < bus.arrival) addIssue(slot, [post], `Рейс ${bus.number} ещё не вернулся.`);
        if (slot >= bus.departure) addIssue(slot, [post], `Рейс ${bus.number} уже должен быть на линии.`);
        if (!Number.isFinite(power) || power < 0 || power > bus.maxPower) {
          addIssue(slot, [post], `Рейсу ${bus.number} можно дать от 0 до ${bus.maxPower} кВт.`);
        }
        loads[slot] += power;
      }
      if (loads[slot] > level.limits[slot]) {
        const active = plan.flatMap((row, post) => row[slot]?.power > 0 ? [post] : []);
        addIssue(slot, active, `Подстанция перегружена на ${loads[slot] - level.limits[slot]} кВт.`);
      }
      for (const bus of level.buses) {
        // Интервал длится час. Из сети берём мощность в кВт, в батарее прибавляются кВт·ч с учётом КПД.
        const post = connected.get(bus.id);
        const power = slot >= bus.arrival && slot < bus.departure && post !== undefined ? plan[post][slot].power : 0;
        const next = energy[bus.id][slot] + power * bus.efficiency;
        if (next > bus.capacity) addIssue(slot, [post], `Батарея рейса ${bus.number} вмещает ${bus.capacity} кВт·ч.`);
        energy[bus.id].push(next);
      }
      costs.push(costs[slot] + loads[slot] * level.tariffs[slot]);
    }
    const departures = level.buses.map(bus => {
      const charge = energy[bus.id][bus.departure];
      return { bus, charge, deficit: Math.max(0, bus.initial + bus.need - charge) };
    });
    return { issues, loads, energy, costs, cost: costs[length], departures };
  }

  const annealingChance = (increase, temperature) => Math.exp(-Math.max(0, increase) / temperature);
  const moveBooking = (plan, from, to) => {
    const row = plan[0];
    if (!row[from] || row[to]) return false;
    row[to] = row[from];
    row[from] = null;
    return true;
  };

  function defaultPower(level, plan, post, slot, bus) {
    const forecast = evaluate(level, plan);
    const remaining = bus.initial + bus.need - forecast.energy[bus.id][slot];
    const room = level.limits[slot] - forecast.loads[slot] + (plan[post][slot]?.power ?? 0);
    return Math.max(0, Math.min(bus.maxPower, remaining, room));
  }

  function settleHour(level, plan, slot) {
    const preview = evaluate(level, plan);
    const issues = preview.issues.filter(item => item.slot === slot);
    // Если сеть не выдерживает настройку, защита отключает зарядку на этот час.
    if (issues.length) for (const row of plan) {
      if (row[slot]) row[slot].power = 0;
    }
    const completed = issues.length ? evaluate(level, plan) : preview;
    const next = slot + 1;
    for (const row of plan) {
      const current = row[slot];
      if (!current) continue;
      const bus = level.buses.find(item => item.id === current.id);
      if (next < bus.departure && completed.energy[bus.id][next] < bus.initial + bus.need) {
        row[next] = { id: current.id, power: 0 };
      }
    }
    return { issues, next, spent: completed.costs[next] };
  }

  globalThis.Depot = { levels, campaign, hour, initialPlan, evaluate, moveBooking, annealingChance, defaultPower, settleHour };
})();
