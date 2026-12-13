'use strict';

const Company = (() => {
  const D = typeof module === 'undefined' ? Depot : require('./model.js');
  const CATALOG = {
    post: { title: 'Второй пост', price: 5, upkeep: 1 },
    grid: { title: 'Сеть 4 кВт', price: 6, upkeep: 1 },
    busC: { title: 'Электробус C', price: 6, upkeep: 1 },
    routeC: { title: 'Рейс C · Вокзал', price: 1, requires: 'busC' },
    busD: { title: 'Электробус D', price: 7, upkeep: 1 },
    routeD: { title: 'Рейс D · Набережная', price: 1, requires: 'busD' },
    audit: { title: 'Расчётное бюро', price: 2 },
    explorer: { title: D.STAFF.explorer.name, price: 2 },
    steady: { title: D.STAFF.steady.name, price: 2 }
  };
  const nights = [
    { tariffs: [3, 1, 5], seed: 252 },
    { tariffs: [6, 1, 7], seed: 4055616904 },
    { tariffs: [2, 5, 1], seed: 42, delayedB: true },
    { tariffs: [4, 1, 6], seed: 57 },
    { tariffs: [3, 2, 5], seed: 91 }
  ];
  const missions = [
    { id: 'C', title: 'Вокзал', arrival: 1, departure: 2, need: 2, capacity: 3, pay: 9, fine: 5 },
    { id: 'D', title: 'Набережная', arrival: 1, departure: 2, need: 2, capacity: 3, pay: 11, fine: 5 }
  ];
  const HOT_PRICE = 2;
  const HOT_RECOVERY = 2;
  const RESERVE = 6;
  function contractInfo(company) {
    if (company.night === 4) return { tariffs: [3, 1, 3], seed: 57, heavyRoutes: true };
    return nights[company.night <= 2 ? company.night - 1 : 2 + (company.night - 3) % 3];
  }

  function create() {
    return { night: 1, cash: 8, assets: [], fatigue: 0, staff: 'regular', reached: false };
  }

  function owns(company, asset) {
    return company.assets.includes(asset);
  }

  function gate(company, asset) {
    const item = CATALOG[asset];
    if (!item || owns(company, asset)) return 'Уже в депо';
    if (company.night < 2) return 'Откроется после первого выпуска';
    if (item.requires && !owns(company, item.requires)) return 'Сначала купи автобус ' + asset.slice(-1);
    if (['explorer', 'steady'].includes(asset) && company.staff !== 'regular') return 'Слот диспетчера занят';
    if (company.cash < item.price) return 'Не хватает ' + (item.price - company.cash) + ' кр.';
    return '';
  }

  function buy(company, asset) {
    if (gate(company, asset)) return null;
    const staff = ['explorer', 'steady'].includes(asset) ? asset : company.staff;
    return { ...company, cash: company.cash - CATALOG[asset].price, assets: [...company.assets, asset], staff };
  }

  function heat(company) {
    return company.cash < HOT_PRICE || company.fatigue > 0 ? null
      : { ...company, cash: company.cash - HOT_PRICE, fatigue: HOT_RECOVERY + 1 };
  }

  function makeProblem(company, completed = [], pin = null, inactiveRoutes = [], disruption = null) {
    const { tariffs, delayedB, heavyRoutes } = contractInfo(company);
    const posts = owns(company, 'post') ? 2 : 1;
    const buses = D.routes(company.night < 3 ? 1 : 2, false)
      .map(bus => ({ ...bus, title: bus.id === 'A' ? 'Центр' : 'Парк', pay: company.night === 1 ? 5 : 6, fine: 2 }));
    if (company.night === 2) buses[0].pay = 7;
    if (heavyRoutes) {
      Object.assign(buses[0], { departure: 3, need: 3, pay: 10 });
      Object.assign(buses[1], { arrival: 1, need: 2 });
    }
    if (delayedB) buses.find(bus => bus.id === 'B').arrival = 2;
    if (company.night === 7) {
      // На объезде автобус тратит ещё 1 кВт·ч до возвращения.
      const delayed = disruption === 'delay';
      Object.assign(buses.find(bus => bus.id === 'B'), { arrival: delayed ? 2 : 1, need: delayed ? 2 : 1 });
    }
    for (const route of missions) {
      if (owns(company, 'route' + route.id) && !inactiveRoutes.includes(route.id)) buses.push({ ...route });
    }
    const p = {
      ...D.makeProblem(1, posts, false, completed),
      buses, tariffs, limit: owns(company, 'grid') ? 4 : 3,
      charge: Object.fromEntries(buses.map(bus => [bus.id,
        completed.flat().filter(entry => entry.bus === bus.id).reduce((total, entry) => total + entry.power, 0)
      ]))
    };
    return { ...p, pin: pin && D.validBookings(p, [pin]) ? pin : null };
  }

  function upkeep(company) {
    return company.assets.reduce((total, asset) => total + (CATALOG[asset].upkeep || 0), 2);
  }

  function settlement(company, p, plan, spent = 0) {
    const outcomes = D.forecast(p, plan);
    const revenue = outcomes.reduce((total, bus) => total + (bus.ready ? bus.pay : 0), 0);
    const penalty = outcomes.reduce((total, bus) => total + (bus.ready ? 0 : bus.fine), 0);
    const energy = spent + plan.cost;
    const fixed = upkeep(company);
    const salary = D.STAFF[company.staff].salary;
    const recovery = Number(company.fatigue > 0 && company.fatigue <= HOT_RECOVERY);
    const expenses = fixed + salary + recovery;
    return { outcomes, revenue, penalty, energy, fixed, salary, recovery, expenses,
      closing: company.cash + revenue - penalty - energy - expenses };
  }

  function finish(company, result) {
    const reached = company.reached || (
      company.night >= 7 && result.closing >= RESERVE && result.outcomes.length === 4 && result.outcomes.every(bus => bus.ready)
    );
    return { ...company, cash: result.closing, fatigue: Math.max(0, company.fatigue - 1), reached };
  }

  function windowGap(p) {
    let worst = null;
    for (let from = p.start; from < p.tariffs.length; from++) {
      for (let to = from + 1; to <= p.tariffs.length; to++) {
        const critical = p.buses.map(bus => {
          const start = Math.max(bus.arrival, p.start);
          const overlap = Math.max(0, Math.min(to, bus.departure) - Math.max(start, from));
          const outside = Math.max(0, bus.departure - start - overlap);
          const demand = Math.max(0, bus.need - p.charge[bus.id] - 2 * outside);
          return { id: bus.id, demand };
        }).filter(bus => bus.demand > D.EPS);
        const demand = critical.reduce((total, bus) => total + bus.demand, 0);
        const capacity = p.availability.slice(from, to).reduce((total, posts) => total + Math.min(p.limit, posts * 2), 0);
        if (demand - capacity > Math.max(0, worst?.gap ?? 0) + D.EPS) worst = { from, to, demand, capacity, gap: demand - capacity, critical };
      }
    }
    return worst;
  }

  function pinOptions(p) {
    return p.buses.flatMap(bus => p.tariffs.flatMap((_, hour) => {
      const pin = { bus: bus.id, hour, post: 0 };
      return D.validBookings(p, [pin]) && bus.need - p.charge[bus.id] > D.EPS ? [pin] : [];
    }));
  }

  function fleetSize(company) {
    return 2 + ['busC', 'busD'].filter(asset => owns(company, asset)).length;
  }

  return { CATALOG, HOT_PRICE, HOT_RECOVERY, RESERVE, contractInfo, create, owns, gate, buy, heat,
    makeProblem, upkeep, settlement, finish, windowGap, pinOptions, fleetSize };
})();

if (typeof module !== 'undefined') module.exports = Company;
