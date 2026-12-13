'use strict';

const Depot = (() => {
  const lp = typeof module === 'undefined' ? minimize : require('./simplex.js');
  const EPS = 1e-7;
  const ATTEMPTS = 24;
  const POST_PRICE = 5;
  const STAFF = {
    regular: { name: 'Штатный', temperature: .5, cooling: .8, hire: 0, salary: 0 },
    explorer: { name: 'Экспериментатор', temperature: 3, cooling: .8, hire: 2, salary: 1 },
    steady: { name: 'Методичный', temperature: .5, cooling: .95, hire: 2, salary: 1 }
  };

  function routes(shift, urgent) {
    if (shift === 3) return [
      { id: 'A', arrival: 0, departure: 2, need: 3, capacity: 4, pay: 7 },
      { id: 'B', arrival: 1, departure: 2, need: 2, capacity: 3, pay: 7 }
    ];
    const buses = [
      { id: 'A', arrival: 0, departure: shift === 1 ? 3 : 2, need: 2, capacity: 3, pay: 5 },
      { id: 'B', arrival: 0, departure: 3, need: 1, capacity: 3, pay: 5 }
    ];
    if (shift === 2 && urgent) buses.push({ id: 'C', arrival: 1, departure: 2, need: 2, capacity: 3, pay: 9 });
    return buses;
  }

  function makeProblem(shift, posts, urgent, completed = [], disruption = null) {
    const buses = routes(shift, urgent);
    const tariffs = shift === 3 ? [3, 1] : [3, 1, 5];
    if (disruption === 'delay') buses.find(bus => bus.id === 'B').arrival = 2;
    return {
      shift, buses, tariffs, limit: 3, posts, start: completed.length,
      availability: tariffs.map((_, hour) => disruption === 'break' && hour >= 1 ? posts - 1 : posts),
      charge: Object.fromEntries(buses.map(bus => [
        bus.id, completed.flat().filter(entry => entry.bus === bus.id).reduce((sum, entry) => sum + entry.power, 0)
      ]))
    };
  }

  function eligible(problem, bus, hour, post) {
    return bus && Number.isInteger(hour) && Number.isInteger(post)
      && hour >= problem.start && hour >= bus.arrival && hour < bus.departure
      && post >= 0 && post < problem.availability[hour];
  }

  function validBookings(problem, bookings) {
    const occupied = new Set();
    const assigned = new Set();
    for (const { bus, hour, post } of bookings) {
      const slot = hour + '/' + post;
      const visit = bus + '/' + hour;
      if (!eligible(problem, problem.buses.find(route => route.id === bus), hour, post)
        || occupied.has(slot) || assigned.has(visit)) return false;
      occupied.add(slot);
      assigned.add(visit);
    }
    return true;
  }

  function evaluate(problem, bookings) {
    if (!validBookings(problem, bookings)) throw new Error('Недопустимая бронь');
    const { buses, tariffs, limit, charge } = problem;
    const energies = bookings.map(entry => tariffs[entry.hour]);
    const labels = bookings.map(entry => entry.bus + ' · час ' + (entry.hour + 1) + ' · кВт');
    const constraints = [];
    function add(name, bound, coefficient) {
      constraints.push({ name, bound, coefficients: bookings.map(coefficient) });
    }
    bookings.forEach((entry, i) => add('пост ' + (entry.post + 1) + ' · час ' + (entry.hour + 1), 2, (_, j) => Number(i === j)));
    for (let hour = problem.start; hour < tariffs.length; hour++) {
      add('сеть · час ' + (hour + 1), limit, entry => Number(entry.hour === hour));
    }
    for (const bus of buses) {
      add('ёмкость ' + bus.id, bus.capacity - charge[bus.id], entry => Number(entry.bus === bus.id));
    }
    const requirements = buses.map(bus => ({
      name: 'цель ' + bus.id,
      bound: -Math.max(0, bus.need - charge[bus.id]),
      coefficients: bookings.map(entry => entry.bus === bus.id ? -1 : 0)
    }));
    let result = lp(energies, [...constraints, ...requirements], labels);
    let deficit = 0;
    let trace = result.pivots.map(pivot => ({ ...pivot, goal: 'Полный план' }));
    if (!result.values) {
      const zeros = buses.map(() => 0);
      const relaxed = [...constraints, ...requirements].map((c, i) => ({
        ...c, coefficients: [...c.coefficients, ...zeros.map((_, j) => i === constraints.length + j ? -1 : 0)]
      }));
      const extendedLabels = [...labels, ...buses.map(bus => 'Дефицит ' + bus.id)];
      const minimizeDeficit = lp([...energies.map(() => 0), ...buses.map(() => 1)], relaxed, extendedLabels);
      deficit = minimizeDeficit.cost;
      result = lp([...energies, ...zeros], [...relaxed, {
        name: 'суммарный дефицит', bound: deficit,
        coefficients: [...energies.map(() => 0), ...buses.map(() => 1)]
      }], extendedLabels);
      trace = [
        ...trace,
        ...minimizeDeficit.pivots.map(pivot => ({ ...pivot, goal: 'Минимум дефицита' })),
        ...result.pivots.map(pivot => ({ ...pivot, goal: 'Цена при минимальном дефиците' }))
      ];
    }
    const entries = bookings.map((entry, index) => ({ ...entry, power: result.values[index] }));
    const upperCost = tariffs.reduce((sum, value) => sum + value * limit, 0);
    const score = deficit > EPS ? upperCost + 1 + deficit * 10 : result.cost;
    return { entries, cost: result.cost, score, deficit, trace };
  }

  function startingBookings(problem) {
    const bookings = problem.pin ? [{ ...problem.pin }] : [];
    const buses = [...problem.buses].sort((a, b) => (a.departure - a.arrival) - (b.departure - b.arrival));
    for (const bus of buses) {
      let remaining = bus.need - problem.charge[bus.id] - (problem.pin?.bus === bus.id ? 2 : 0);
      const hours = problem.tariffs.map((_, i) => i).sort((a, b) =>
        bookings.filter(entry => entry.hour === a).length - bookings.filter(entry => entry.hour === b).length
          || (problem.shift === 2 ? problem.tariffs[a] - problem.tariffs[b] : a - b)
      );
      for (const hour of hours) {
        if (remaining <= EPS) break;
        for (let post = 0; post < problem.availability[hour]; post++) {
          const candidate = [...bookings, { bus: bus.id, hour, post }];
          if (!validBookings(problem, candidate)) continue;
          bookings.push(candidate.at(-1));
          remaining -= 2;
          break;
        }
      }
    }
    return bookings;
  }

  function neighbors(problem, entries) {
    const moves = [];
    for (const bus of problem.buses) {
      if (bus.need - problem.charge[bus.id] <= EPS) continue;
      const origins = [null, ...entries.filter(entry => entry.bus === bus.id && !sameBooking(entry, problem.pin))];
      const targets = [null];
      for (let hour = problem.start; hour < problem.tariffs.length; hour++) {
        for (let post = 0; post < problem.availability[hour]; post++) {
          if (eligible(problem, bus, hour, post)) targets.push({ bus: bus.id, hour, post });
        }
      }
      for (const from of origins) {
        for (const to of targets) {
          if (!from && !to || (from && to && from.hour === to.hour && from.post === to.post)) continue;
          const bookings = entries.filter(entry => entry !== from);
          if (to) bookings.push(to);
          if (validBookings(problem, bookings)) moves.push({ from, to, bookings });
        }
      }
    }
    return moves;
  }

  function sameBooking(a, b) {
    return Boolean(a && b && a.bus === b.bus && a.hour === b.hour && a.post === b.post);
  }

  function randomFrom(seed) {
    let value = seed >>> 0;
    return () => {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 4294967296;
    };
  }

  function acceptance(delta, temperature, random) {
    const probability = delta <= EPS ? 1 : Math.exp(-delta / temperature);
    return { probability, accepted: random < probability };
  }

  function search(problem, seed, staff = STAFF.regular, hot = false, initial = startingBookings(problem)) {
    const rng = randomFrom(seed);
    let temperature = hot ? 8 : staff.temperature;
    let current = evaluate(problem, initial);
    let best = current;
    const history = [];
    for (let i = 0; i < (staff.attempts ?? ATTEMPTS); i++) {
      const moves = neighbors(problem, current.entries);
      if (!moves.length) break;
      const move = moves[Math.floor(rng() * moves.length)];
      const candidate = evaluate(problem, move.bookings);
      const before = current;
      const delta = candidate.score - before.score;
      const random = rng();
      const decision = acceptance(delta, temperature, random);
      if (decision.accepted) current = candidate;
      if (current.score < best.score - EPS || (Math.abs(current.score - best.score) <= EPS && current.entries.length < best.entries.length)) best = current;
      history.push({ move, before, candidate, delta, temperature, random, ...decision, best, current });
      temperature *= staff.cooling;
    }
    return { best, history, initial, seed, staff, hot };
  }

  function forecast(problem, plan) {
    return problem.buses.map(bus => {
      const total = problem.charge[bus.id] + plan.entries.filter(entry => entry.bus === bus.id)
        .reduce((sum, entry) => sum + entry.power, 0);
      return { ...bus, total, ready: total >= bus.need - EPS };
    });
  }

  function settle(problem, plan, cash, spent, staff, hot) {
    const outcomes = forecast(problem, plan);
    const revenue = outcomes.reduce((sum, bus) => sum + (bus.ready ? bus.pay : 0), 0);
    const penalty = outcomes.filter(bus => !bus.ready).length * 2;
    const energy = spent + plan.cost;
    const expenses = 2 + staff.salary + Number(hot);
    return { outcomes, revenue, penalty, energy, expenses, closing: cash + revenue - penalty - energy - expenses };
  }

  function executeHour(problem, plan) {
    if (!validBookings(problem, plan.entries)) throw new Error('Брони нарушают ограничения депо');
    if (plan.entries.some(entry => !Number.isFinite(entry.power) || entry.power < -EPS || entry.power > 2 + EPS)) {
      throw new Error('Превышен предел мощности поста');
    }
    if (forecast(problem, plan).some(bus => bus.total > bus.capacity + EPS)) {
      throw new Error('Превышена ёмкость батареи');
    }
    for (let hour = problem.start; hour < problem.tariffs.length; hour++) {
      const draw = plan.entries.filter(entry => entry.hour === hour).reduce((sum, entry) => sum + entry.power, 0);
      if (draw > problem.limit + EPS) throw new Error('Превышен лимит подстанции');
    }
    return plan.entries.filter(entry => entry.hour === problem.start).map(entry => ({ ...entry }));
  }

  return { EPS, ATTEMPTS, STAFF, POST_PRICE, routes, makeProblem, startingBookings, validBookings,
    evaluate, search, acceptance, forecast, settle, executeHour };
})();

if (typeof module !== 'undefined') module.exports = Depot;
