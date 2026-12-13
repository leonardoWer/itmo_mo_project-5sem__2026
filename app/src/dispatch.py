"""Сборка линейной задачи и расчёт мощности при фиксированном расписании."""

from dataclasses import dataclass
from math import fsum

import numpy as np

from .model import plan_errors, schedule_errors
from .simplex import minimize


CRITERIA = ("worst", "expected")


@dataclass(frozen=True)
class Plan:
    powers: tuple
    costs: tuple[float, ...]
    expected: float
    worst: float

    def objective(self, criterion):
        return self.worst if criterion == "worst" else self.expected


@dataclass(frozen=True)
class Evaluation:
    plan: Plan | None
    shortfall: float = 0


def linear_problem(depot, schedule, criterion, relaxed=False):
    """Вернуть c, A, b и индексы мощностей по сценариям и интервалам."""
    if criterion not in CRITERIA:
        raise ValueError(f"Неизвестный критерий: {criterion}")
    if errors := schedule_errors(depot, schedule):
        raise ValueError("; ".join(errors))

    groups = {}
    indices = []
    objective = []
    constraints = []

    for scenario in depot.scenarios:
        scenario_indices = []
        for slot, reservation in enumerate(schedule):
            history = (slot, depot.history(scenario, slot))
            if history not in groups:
                group = {}
                for bus in sorted(reservation):
                    if scenario.arrivals[bus] <= slot and depot.buses[bus].max_power > 0 and depot.limits[slot] > 0:
                        column = len(objective)
                        objective.append(0)
                        group[bus] = column
                        constraints.append(({column: 1}, depot.buses[bus].max_power))
                if group:
                    constraints.append((dict.fromkeys(group.values(), 1), depot.limits[slot]))
                groups[history] = group
            scenario_indices.append(groups[history])
        indices.append(scenario_indices)

    ceiling = None
    if criterion == "worst" and not relaxed:
        ceiling = len(objective)
        objective.append(1)

    for scenario, scenario_indices in zip(depot.scenarios, indices, strict=True):
        energy = [{} for _ in depot.buses]
        cost = {}
        for slot, group in enumerate(scenario_indices):
            for bus, column in group.items():
                energy[bus][column] = depot.hours * depot.buses[bus].efficiency
                cost[column] = depot.hours * scenario.tariffs[slot]
        for bus, terms in zip(depot.buses, energy, strict=True):
            # Заряд растёт монотонно, а после выезда мощность равна нулю.
            # Поэтому верхнюю границу достаточно проверить на выезде.
            if terms:
                constraints.append((terms, bus.capacity - bus.initial))
            need = bus.target - bus.initial
            if need > 0:
                minimum = {column: -value for column, value in terms.items()}
                if relaxed:
                    minimum[len(objective)] = -1
                    objective.append(1)
                constraints.append((minimum, -need))

        if ceiling is not None:
            cost[ceiling] = -1
            constraints.append((cost, 0))
        elif not relaxed:
            for column, value in cost.items():
                objective[column] += scenario.probability * value

    coefficients = np.zeros((len(constraints), len(objective)))
    for row, (terms, _) in enumerate(constraints):
        for column, value in terms.items():
            coefficients[row, column] = value
    return np.array(objective), coefficients, np.array([b for _, b in constraints]), indices


def evaluate(depot, schedule, criterion):
    cost, coefficients, bounds, indices = linear_problem(depot, schedule, criterion)
    solution = minimize(cost, coefficients, bounds)
    if solution is None:
        cost, coefficients, bounds, _ = linear_problem(depot, schedule, criterion, relaxed=True)
        relaxed = minimize(cost, coefficients, bounds)
        if relaxed is None or relaxed.objective <= 0:
            raise RuntimeError("Противоречивый результат проверки допустимости")
        return Evaluation(None, relaxed.objective)

    powers = tuple(
        tuple(tuple(float(solution.values[row[i]]) if i in row else 0.0
                    for i in range(len(depot.buses))) for row in scenario)
        for scenario in indices
    )
    if errors := plan_errors(depot, schedule, powers):
        raise RuntimeError("Симплекс вернул недопустимый план: " + "; ".join(errors))
    costs = tuple(
        fsum(depot.hours * tariff * fsum(row) for tariff, row in zip(scenario.tariffs, rows))
        for scenario, rows in zip(depot.scenarios, powers, strict=True)
    )
    expected = fsum(s.probability * cost for s, cost in zip(depot.scenarios, costs, strict=True))
    return Evaluation(Plan(powers, costs, expected, max(costs)))
