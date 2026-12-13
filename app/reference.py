"""Независимая сверка малых задач по исходному JSON через scipy.optimize.milp."""

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp


def reference_cost(data, criterion):
    buses = data["buses"]
    scenarios = data["scenarios"]
    hours = data["slot_hours"]
    rates = [s.get("tariffs", data["tariffs"]) for s in scenarios]
    count, slots = len(buses), len(data["tariffs"])

    # Сначала бинарные брони, затем отдельные мощности каждого сценария и потолок z.
    bookings = np.arange(count * slots).reshape(count, slots)
    powers = np.arange(len(scenarios) * bookings.size).reshape(len(scenarios), count, slots)
    powers += bookings.size
    size = bookings.size + powers.size + 1
    upper = np.full(size, np.inf)
    upper[bookings] = 1
    integer = np.zeros(size)
    integer[bookings] = 1
    objective = np.zeros(size)
    constraints = []

    for t in range(slots):
        row = np.zeros(size)
        row[bookings[:, t]] = 1
        constraints.append(LinearConstraint(row, 0, data["posts"]))

    for s, scenario in enumerate(scenarios):
        cost = np.zeros(size)
        cost[powers[s]] = hours * np.array(rates[s])
        if criterion == "worst":
            cost[-1] = -1
            constraints.append(LinearConstraint(cost, -np.inf, 0))
            objective[-1] = 1
        else:
            objective += scenario["probability"] * cost

        for i, bus in enumerate(buses):
            arrival = scenario["arrivals"][bus["id"]]
            for t in range(slots):
                if t + 1 >= bus["departure"]:
                    upper[bookings[i, t]] = 0
                if t + 1 < arrival:
                    upper[powers[s, i, t]] = 0
                row = np.zeros(size)
                row[powers[s, i, t]] = 1
                row[bookings[i, t]] = -bus["max_power"]
                constraints.append(LinearConstraint(row, -np.inf, 0))

            energy = np.zeros(size)
            energy[powers[s, i]] = hours * bus["efficiency"]
            initial = bus["initial_energy"]
            constraints.append(LinearConstraint(
                energy, bus["target_energy"] - initial, bus["capacity"] - initial
            ))

        for t, limit in enumerate(data["station_limits"]):
            row = np.zeros(size)
            row[powers[s, :, t]] = 1
            constraints.append(LinearConstraint(row, 0, limit))
            # Явные равенства вместо общей переменной рабочего решателя.
            for other in range(s):
                if rates[s][:t + 1] != rates[other][:t + 1]:
                    continue
                previous = scenarios[other]["arrivals"]
                if any(min(time, t + 2) != min(previous[name], t + 2)
                       for name, time in scenario["arrivals"].items()):
                    continue
                for i in range(count):
                    row = np.zeros(size)
                    row[powers[s, i, t]] = 1
                    row[powers[other, i, t]] = -1
                    constraints.append(LinearConstraint(row, 0, 0))

    result = milp(objective, integrality=integer, bounds=Bounds(0, upper),
                  constraints=constraints, options={"mip_rel_gap": 0})
    if result.status == 2:
        return None
    if not result.success:
        raise RuntimeError(result.message)
    return result.fun
