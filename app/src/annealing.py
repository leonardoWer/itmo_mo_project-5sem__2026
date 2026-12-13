"""Имитация отжига для резервирования одинаковых зарядных постов."""

from dataclasses import dataclass
from itertools import combinations, product
from math import exp, isfinite
from random import Random

from .dispatch import CRITERIA, Evaluation, evaluate
from .model import Schedule, TOLERANCE


@dataclass(frozen=True)
class Settings:
    seed: int = 42
    iterations: int = 1200
    temperature: float | None = None
    cooling: float = 0.995
    minimum_temperature: float = 0.01

    def __post_init__(self):
        if self.iterations < 1:
            raise ValueError("Число итераций должно быть положительным")
        if not isfinite(self.minimum_temperature) or self.minimum_temperature <= 0:
            raise ValueError("Минимальная температура должна быть положительной")
        if self.temperature is not None and (
            not isfinite(self.temperature) or self.temperature <= self.minimum_temperature
        ):
            raise ValueError("Начальная температура должна быть выше минимальной")
        if not 0 < self.cooling < 1:
            raise ValueError("Коэффициент охлаждения должен быть между 0 и 1")


@dataclass(frozen=True)
class SearchResult:
    schedule: Schedule
    evaluation: Evaluation
    iterations: int
    evaluated: int
    accepted: int
    initial_temperature: float
    final_temperature: float


def eligible_reservations(depot):
    return tuple(
        tuple(index for index in range(len(depot.buses)) if depot.eligible(index, slot))
        for slot in range(depot.slots)
    )


def initial_schedule(depot, eligible):
    """Сначала резервируем время для зарядки при самом позднем возвращении."""
    remaining = [max(0, bus.target - bus.initial) for bus in depot.buses]
    arrivals = [max(s.arrivals[i] for s in depot.scenarios) for i in range(len(depot.buses))]
    schedule = []
    for slot, candidates in enumerate(eligible):
        candidates = sorted(
            (i for i in candidates if arrivals[i] <= slot and remaining[i] > TOLERANCE),
            key=lambda i: (depot.buses[i].departure, -remaining[i], i),
        )
        free_power = depot.limits[slot]
        reservation = set()
        for i in candidates[:depot.posts]:
            bus = depot.buses[i]
            energy_per_kw = bus.efficiency * depot.hours
            power = min(bus.max_power, remaining[i] / energy_per_kw, free_power)
            if power > 0:
                reservation.add(i)
                remaining[i] -= power * energy_per_kw
                free_power -= power
        schedule.append(frozenset(reservation))
    return tuple(schedule)


def neighbor(schedule, eligible, posts, random):
    slot = random.randrange(len(schedule))
    if not eligible[slot]:
        return schedule

    bus = random.choice(eligible[slot])
    here = schedule[slot]
    candidate = list(schedule)
    if bus not in here:
        if len(here) == posts:
            here = here - {random.choice(sorted(here))}
        candidate[slot] = here | {bus}
    else:
        candidate[slot] = here - {bus}
        if random.getrandbits(1):
            destination = random.randrange(len(schedule))
            there = schedule[destination]
            if destination == slot or bus not in eligible[destination] or bus in there or len(there) == posts:
                return schedule
            candidate[destination] = there | {bus}
    return tuple(candidate)


def anneal(depot, criterion, settings=Settings()):
    if criterion not in CRITERIA:
        raise ValueError(f"Неизвестный критерий: {criterion}")
    random = Random(settings.seed)
    eligible = eligible_reservations(depot)
    schedule = initial_schedule(depot, eligible)
    initial_temperature = settings.temperature
    if initial_temperature is None:
        initial_temperature = max(depot.cost_bound * 0.25, 1, 2 * settings.minimum_temperature)
    temperature = initial_temperature
    cache = {}

    def assessed(reservation):
        if reservation not in cache:
            cache[reservation] = evaluate(depot, reservation, criterion)
        return cache[reservation]

    penalty = max(1, max(max(s.tariffs) for s in depot.scenarios))
    bound = depot.cost_bound

    def score(evaluation):
        if evaluation.plan is not None:
            return evaluation.plan.objective(criterion)
        return bound + penalty * (1 + evaluation.shortfall)

    current = best = assessed(schedule)
    best_schedule = schedule
    accepted = steps = 0
    while steps < settings.iterations and temperature > settings.minimum_temperature:
        steps += 1
        candidate = neighbor(schedule, eligible, depot.posts, random)
        if candidate != schedule:
            evaluation = assessed(candidate)
            difference = score(evaluation) - score(current)
            if difference <= 0 or random.random() < exp(-difference / temperature):
                schedule, current = candidate, evaluation
                accepted += 1
            if score(evaluation) < score(best):
                best_schedule, best = candidate, evaluation
        temperature *= settings.cooling

    return SearchResult(best_schedule, best, steps, len(cache), accepted, initial_temperature, temperature)


def all_schedules(depot):
    """Полный перебор только для проверки на малых данных."""
    choices = [
        [frozenset(group) for size in range(min(depot.posts, len(buses)) + 1)
         for group in combinations(buses, size)]
        for buses in eligible_reservations(depot)
    ]
    yield from product(*choices)
