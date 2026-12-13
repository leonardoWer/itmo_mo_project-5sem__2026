'use strict';

const Dispatch = (() => {
  const D = typeof module === 'undefined' ? Depot : require('./model.js');

  function tune(p, seed, temperature, cooling) {
    const run = D.search(p, seed, { ...D.STAFF.regular, temperature, cooling });
    return { run, passed: run.best.deficit < D.EPS && run.best.cost <= 8 };
  }

  // Ручное решение сравниваем с поиском и с симплексом на бронях игрока.
  function check(p, entries, benchmark) {
    const fail = message => ({ message });
    if (!D.validBookings(p, entries)) return fail('Один автобус нельзя подключить дважды в один час.');
    if (p.pin && !entries.some(e => e.bus === p.pin.bus && e.hour === p.pin.hour && e.post === p.pin.post))
      return fail('Сохрани приоритетную бронь или сними её в плане.');
    try { D.executeHour(p, { entries }); } catch (error) { return fail(error.message); }
    const buses = D.forecast(p, { entries });
    const extra = buses.find(bus => bus.total > bus.need + D.EPS);
    if (extra) return fail(extra.id + ' уже набрал нужный заряд. Освободи лишние кВт.');
    const deficit = buses.reduce((sum,b) => sum + Math.max(0,b.need - b.total), 0);
    if (deficit > benchmark.deficit + D.EPS) return fail('Не хватает ' + deficit + ' кВт·ч. Проверь сроки и свободные посты.');
    const plan = D.evaluate(p, entries);
    const cost = entries.reduce((sum,e) => sum + e.power * p.tariffs[e.hour], 0);
    if (deficit > plan.deficit + D.EPS || cost > plan.cost + D.EPS)
      return fail('На этих же бронях симплекс даёт дефицит ' + plan.deficit + ' и счёт ' + plan.cost + ' кр. Перенеси мощность в дешёвый час до ближайшего ограничения.');
    if (plan.deficit >= benchmark.deficit - D.EPS && cost > benchmark.cost + D.EPS)
      return fail('Мощности подобраны. Теперь измени сами брони, чтобы уложиться в бюджет.');
    // При равной цене возможны разные оптимальные распределения.
    return { plan: { ...plan, entries, cost }, message: 'Симплекс подтвердил минимум на твоих бронях.' };
  }
  return { tune, check };
})();
if (typeof module !== 'undefined') module.exports = Dispatch;
