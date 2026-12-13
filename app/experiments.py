"""Сверка на малых данных: полный перебор, HiGHS, seed и чувствительность."""

from copy import deepcopy
import json
from math import isclose
from pathlib import Path

import numpy as np
from scipy.optimize import linprog

from .reference import reference_cost
from .src.annealing import Settings, all_schedules, anneal
from .src.dispatch import CRITERIA, evaluate, linear_problem
from .src.model import load_depot


DATA = Path(__file__).parent / "data"
SEEDS = (7, 42, 91)


def verify_with_highs(depot, schedule, criterion, evaluation):
    relaxed = evaluation.plan is None
    cost, coefficients, bounds, _ = linear_problem(depot, schedule, criterion)
    # HiGHS требует хотя бы одну переменную даже при однозначном нулевом плане.
    if not len(cost):
        cost = np.zeros(1)
        coefficients = np.zeros((len(bounds), 1))
    independent = linprog(cost, A_ub=coefficients, b_ub=bounds, method="highs")
    if relaxed:
        if independent.status != 2:
            raise RuntimeError(f"HiGHS не подтвердил несовместность: {independent.message}")
        cost, coefficients, bounds, _ = linear_problem(depot, schedule, criterion, relaxed=True)
        independent = linprog(cost, A_ub=coefficients, b_ub=bounds, method="highs")
        reference = evaluation.shortfall
    else:
        reference = evaluation.plan.objective(criterion)
    if not independent.success or not isclose(reference, independent.fun, abs_tol=1e-7):
        raise RuntimeError(f"Решатели разошлись: симплекс {reference}, HiGHS {independent.message}")


def run_case(name, data):
    depot = load_depot(data)
    for criterion in CRITERIA:
        exact = None
        total = feasible = 0
        for schedule in all_schedules(depot):
            total += 1
            evaluation = evaluate(depot, schedule, criterion)
            verify_with_highs(depot, schedule, criterion, evaluation)
            if evaluation.plan is None:
                continue
            feasible += 1
            value = evaluation.plan.objective(criterion)
            exact = value if exact is None else min(exact, value)
        reference = reference_cost(data, criterion)
        if reference is None or exact is None or not isclose(reference, exact, abs_tol=1e-7):
            raise RuntimeError(f"{name}/{criterion}: MILP {reference}, перебор {exact}")
        print(f"{name} {criterion}: расписаний {total}, допустимых {feasible}, точный результат {exact}")
        for seed in SEEDS:
            result = anneal(depot, criterion, Settings(seed=seed))
            plan = result.evaluation.plan
            if plan is None:
                raise RuntimeError(f"{name}/{criterion}, seed={seed}: допустимый план не найден")

            reservations = [",".join(depot.buses[i].name for i in sorted(row)) or "-" for row in result.schedule]
            gap = plan.objective(criterion) - exact
            if abs(gap) > 1e-7:
                raise RuntimeError(f"{name}/{criterion}, seed={seed}: отклонение от эталона {gap}")
            print(f"  seed={seed}: среднее {plan.expected:.2f}, максимум {plan.worst:.2f}, "
                  f"разрыв {gap:.2f}, сценарии {plan.costs}, резерв {'/'.join(reservations)}")


def main():
    manual = json.loads((DATA / "manual.json").read_text(encoding="utf-8"))
    baseline = json.loads((DATA / "delays.json").read_text(encoding="utf-8"))
    reduced_limit = deepcopy(baseline)
    reduced_limit["station_limits"][2] = 14
    longer_delay = deepcopy(baseline)
    longer_delay["scenarios"][2]["arrivals"]["B"] = 4
    for district in ("liteyny", "port", "tariff_risk"):
        run_case(district, json.loads((DATA / f"{district}.json").read_text(encoding="utf-8")))
    for name, data in (
        ("manual", manual), ("baseline", baseline), ("reduced_limit", reduced_limit), ("longer_delay", longer_delay)
    ):
        run_case(name, data)


if __name__ == "__main__":
    main()
