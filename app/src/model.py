"""Формат входных данных и независимая проверка полученного плана."""

from dataclasses import dataclass
from math import fsum, isclose, isfinite


TOLERANCE = 1e-7


@dataclass(frozen=True)
class Bus:
    name: str
    departure: int
    max_power: float
    initial: float
    target: float
    capacity: float
    efficiency: float


@dataclass(frozen=True)
class Scenario:
    name: str
    probability: float
    arrivals: tuple[int, ...]
    tariffs: tuple[float, ...]


@dataclass(frozen=True)
class Depot:
    hours: float
    posts: int
    tariffs: tuple[float, ...]
    limits: tuple[float, ...]
    buses: tuple[Bus, ...]
    scenarios: tuple[Scenario, ...]

    @property
    def slots(self):
        return len(self.tariffs)

    @property
    def cost_bound(self):
        return max(
            fsum(c * limit * self.hours for c, limit in zip(s.tariffs, self.limits))
            for s in self.scenarios
        )

    def history(self, scenario, slot):
        # Для не вернувшихся автобусов известно лишь их отсутствие.
        observed = tuple(arrival if arrival <= slot else None for arrival in scenario.arrivals)
        return observed, scenario.tariffs[:slot + 1]

    def eligible(self, bus_index, slot):
        bus = self.buses[bus_index]
        return (
            bus.initial < bus.target and bus.max_power > 0 and self.limits[slot] > 0
            and slot < bus.departure
            and any(s.arrivals[bus_index] <= slot for s in self.scenarios)
        )


# Расписание — по одному множеству индексов автобусов на интервал.
Schedule = tuple[frozenset[int], ...]


def load_depot(data):
    def number(value, field, minimum=0):
        if type(value) not in (int, float) or not isfinite(value) or value < minimum:
            raise ValueError(f"{field}: ожидается конечное число ≥ {minimum}")
        return float(value)

    def integer(value, field, minimum, maximum=None):
        if type(value) is not int or value < minimum or (maximum is not None and value > maximum):
            upper = "" if maximum is None else f" и ≤ {maximum}"
            raise ValueError(f"{field}: ожидается целое число ≥ {minimum}{upper}")
        return value

    def array(value, field, length=None):
        if not isinstance(value, list) or not value or (length is not None and len(value) != length):
            raise ValueError(f"{field}: ожидается непустой массив нужной длины")
        return value

    def named_rows(value, field):
        seen = set()
        for row in array(value, field):
            if not isinstance(row, dict):
                raise ValueError(f"{field}: ожидается массив объектов")
            name = row["id"]
            if not isinstance(name, str) or not name.strip() or name in seen:
                raise ValueError(f"{field}: идентификаторы должны быть непустыми и уникальными")
            seen.add(name)
            yield name, row

    tariffs = tuple(number(v, "tariffs") for v in array(data["tariffs"], "tariffs"))
    slots = len(tariffs)
    limits = tuple(number(v, "station_limits") for v in array(data["station_limits"], "station_limits", slots))
    hours = number(data["slot_hours"], "slot_hours")
    if hours <= 0 or not isfinite(sum(c * limit * hours for c, limit in zip(tariffs, limits))):
        raise ValueError("slot_hours и тарифы с лимитами должны задавать конечную стоимость")
    posts = integer(data["posts"], "posts", 1)

    buses = []
    for name, row in named_rows(data["buses"], "buses"):
        initial = number(row["initial_energy"], f"{name}.initial_energy")
        target = number(row["target_energy"], f"{name}.target_energy")
        capacity = number(row["capacity"], f"{name}.capacity")
        efficiency = number(row["efficiency"], f"{name}.efficiency")
        if not 0 < efficiency <= 1 or capacity <= 0 or max(initial, target) > capacity:
            raise ValueError(f"{name}: проверьте КПД, ёмкость, начальный и целевой заряд")
        buses.append(Bus(
            name, integer(row["departure"], f"{name}.departure", 1, slots + 1) - 1,
            number(row["max_power"], f"{name}.max_power"), initial, target, capacity, efficiency,
        ))

    scenarios = []
    for name, row in named_rows(data["scenarios"], "scenarios"):
        arrivals = row["arrivals"]
        if not isinstance(arrivals, dict) or set(arrivals) != {bus.name for bus in buses}:
            raise ValueError(f"{name}.arrivals: нужно время возвращения каждого автобуса")
        probability = number(row["probability"], f"{name}.probability")
        if not 0 < probability <= 1:
            raise ValueError(f"{name}.probability: вероятность должна быть в (0, 1]")
        rates = tariffs
        if "tariffs" in row:
            rates = tuple(number(v, f"{name}.tariffs") for v in array(row["tariffs"], f"{name}.tariffs", slots))
            if not isfinite(fsum(c * limit * hours for c, limit in zip(rates, limits))):
                raise ValueError(f"{name}: стоимость должна быть конечной")
        scenarios.append(Scenario(name, probability, tuple(
            integer(arrivals[bus.name], f"{name}.{bus.name}.arrival", 1, slots + 1) - 1
            for bus in buses
        ), rates))
    if not isclose(fsum(s.probability for s in scenarios), 1, rel_tol=0, abs_tol=1e-9):
        raise ValueError("Сумма вероятностей сценариев должна быть равна 1")
    return Depot(hours, posts, tariffs, limits, tuple(buses), tuple(scenarios))


def individual_shortfalls(depot):
    """Проверка с ослаблением: каждый автобус один пользуется постом и подстанцией."""
    failures = []
    for scenario in depot.scenarios:
        for index, bus in enumerate(depot.buses):
            possible = bus.initial + bus.efficiency * depot.hours * fsum(
                min(bus.max_power, depot.limits[t])
                for t in range(scenario.arrivals[index], bus.departure)
            )
            if possible < bus.target - TOLERANCE:
                failures.append(f"{scenario.name}/{bus.name}: не хватает {bus.target - possible:.6g} кВт·ч")
    return failures


def schedule_errors(depot, schedule):
    if len(schedule) != depot.slots:
        return ["В расписании неверное число интервалов"]
    errors = []
    for slot, reservation in enumerate(schedule):
        if len(reservation) > depot.posts:
            errors.append(f"Интервал {slot + 1}: не хватает постов")
        for index in reservation:
            if type(index) is not int or not 0 <= index < len(depot.buses):
                errors.append(f"Интервал {slot + 1}: неизвестный автобус")
            elif slot >= depot.buses[index].departure:
                errors.append(f"Интервал {slot + 1}: резерв после выезда {depot.buses[index].name}")
    return errors


def plan_errors(depot, schedule, powers):
    """Проверить O1–O7 непосредственно по расписанию и мощностям."""
    errors = schedule_errors(depot, schedule)
    if errors:
        return errors
    if len(powers) != len(depot.scenarios) or any(
        len(rows) != depot.slots or any(len(row) != len(depot.buses) for row in rows)
        for rows in powers
    ):
        return ["У матрицы мощностей неверная размерность"]
    histories = {}
    for scenario, rows in zip(depot.scenarios, powers, strict=True):
        energy = [bus.initial for bus in depot.buses]
        for slot, row in enumerate(rows):
            history = (slot, depot.history(scenario, slot))
            earlier = histories.setdefault(history, row)
            if any(abs(a - b) > TOLERANCE for a, b in zip(row, earlier, strict=True)):
                errors.append(f"{scenario.name}, {slot + 1}: разные решения при одинаковой истории")
            if sum(row) > depot.limits[slot] + TOLERANCE:
                errors.append(f"{scenario.name}, {slot + 1}: превышен лимит подстанции")
            for index, (bus, power) in enumerate(zip(depot.buses, row, strict=True)):
                if slot == bus.departure and energy[index] < bus.target - TOLERANCE:
                    errors.append(f"{scenario.name}/{bus.name}: заряд к выезду ниже цели")
                available = index in schedule[slot] and scenario.arrivals[index] <= slot < bus.departure
                limit = bus.max_power if available else 0
                if not isfinite(power) or power < -TOLERANCE or power > limit + TOLERANCE:
                    errors.append(f"{scenario.name}/{bus.name}, {slot + 1}: недопустимая мощность")
                energy[index] += power * bus.efficiency * depot.hours
                if energy[index] > bus.capacity + TOLERANCE:
                    errors.append(f"{scenario.name}/{bus.name}, {slot + 1}: превышена ёмкость")
        for bus, charge in zip(depot.buses, energy, strict=True):
            if bus.departure == depot.slots and charge < bus.target - TOLERANCE:
                errors.append(f"{scenario.name}/{bus.name}: заряд к выезду ниже цели")
    return errors
