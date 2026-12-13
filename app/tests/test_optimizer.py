import json
from pathlib import Path
import unittest

import numpy as np

from app.src.annealing import Settings, all_schedules, anneal
from app.src.dispatch import evaluate
from app.src.model import individual_shortfalls, load_depot, plan_errors
from app.src.simplex import minimize


DATA = Path(__file__).resolve().parents[1] / "data"


def fixture(name="manual"):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


class OptimizationTests(unittest.TestCase):
    def test_manual_example(self):
        depot = load_depot(fixture())
        reservation = (frozenset({0}),) * 2
        for criterion in ("worst", "expected"):
            evaluation = evaluate(depot, reservation, criterion)
            self.assertAlmostEqual(evaluation.plan.objective(criterion), 60)
            np.testing.assert_allclose(evaluation.plan.powers, [[[20], [5]]])
            self.assertEqual(plan_errors(depot, reservation, evaluation.plan.powers), [])

    def test_infeasible_schedule_and_late_bus(self):
        data = fixture()
        depot = load_depot(data)
        evaluation = evaluate(depot, (frozenset(), frozenset({0})), "worst")
        self.assertIsNone(evaluation.plan)
        self.assertAlmostEqual(evaluation.shortfall, 5)
        data["scenarios"][0]["arrivals"]["A"] = 2
        self.assertTrue(individual_shortfalls(load_depot(data)))

    def test_nonanticipation_and_limits(self):
        depot = load_depot(fixture("delays"))
        result = anneal(depot, "expected", Settings(iterations=350))
        self.assertIsNotNone(result.evaluation.plan)
        powers = result.evaluation.plan.powers
        self.assertEqual(plan_errors(depot, result.schedule, powers), [])
        self.assertEqual(depot.history(depot.scenarios[0], 0), depot.history(depot.scenarios[1], 0))
        changed = [[list(row) for row in scenario] for scenario in powers]
        changed[1][0][0] += 1
        errors = plan_errors(depot, result.schedule, changed)
        self.assertTrue(any("одинаковой истории" in error for error in errors))
        self.assertTrue(any("не хватает постов" in error for error in plan_errors(
            depot, (frozenset({0, 1}),) + result.schedule[1:], powers
        )))

        # При раннем B выгодно зарядить A заранее, при позднем B — подождать.
        # Диспетчер в первом интервале ещё не знает, какой случай реализуется.
        data = {
            "slot_hours": 1, "posts": 2, "tariffs": [3, 1, 6], "station_limits": [10, 10, 10],
            "buses": [
                {"id": bus, "departure": departure, "max_power": 10, "initial_energy": 0,
                 "target_energy": 10, "capacity": 10, "efficiency": 1}
                for bus, departure in (("A", 3), ("B", 4))
            ],
            "scenarios": [
                {"id": "early", "probability": 0.5, "arrivals": {"A": 1, "B": 2}},
                {"id": "late", "probability": 0.5, "arrivals": {"A": 1, "B": 3}},
            ],
        }
        reservation = (frozenset({0}), frozenset({0, 1}), frozenset({1}))
        plan = evaluate(load_depot(data), reservation, "expected").plan
        self.assertAlmostEqual(plan.expected, 65)
        self.assertEqual(plan.powers[0][0], plan.powers[1][0])

    def test_annealing_reproducibility_and_exact_comparison(self):
        depot = load_depot(fixture("delays"))
        settings = Settings(iterations=350)
        for criterion in ("worst", "expected"):
            first = anneal(depot, criterion, settings)
            self.assertEqual(first, anneal(depot, criterion, settings))
            plans = (evaluate(depot, schedule, criterion).plan for schedule in all_schedules(depot))
            optimum = min(plan.objective(criterion) for plan in plans if plan is not None)
            self.assertAlmostEqual(first.evaluation.plan.objective(criterion), optimum)

    def test_tariff_information(self):
        data = fixture("tariff_risk")
        schedule = (frozenset({0}), frozenset({0}))
        depot = load_depot(data)
        for criterion, first, objective in (("worst", 20, 100), ("expected", 5, 63)):
            plan = evaluate(depot, schedule, criterion).plan
            self.assertAlmostEqual(plan.objective(criterion), objective)
            for powers in plan.powers:
                self.assertAlmostEqual(powers[0][0], first)

        # Разные объявленные цены позволяют отличить сценарии уже в начале смены.
        data["scenarios"][1]["tariffs"][0] = 4
        plan = evaluate(load_depot(data), schedule, "expected").plan
        self.assertAlmostEqual(plan.powers[0][0][0], 5)
        self.assertAlmostEqual(plan.powers[1][0][0], 20)
        data["scenarios"][1]["tariffs"] = [4]
        with self.assertRaises(ValueError):
            load_depot(data)

    def test_simplex_phase_one_and_zero_variables(self):
        self.assertIsNone(minimize([1], [[1], [-1]], [1, -2]))
        np.testing.assert_allclose(minimize([2], [[-1], [-1]], [-2, -2]).values, [2])
        self.assertEqual(minimize([], [[]], [0]).objective, 0)
        self.assertIsNone(minimize([], [[]], [-1]))
        with self.assertRaisesRegex(RuntimeError, "не ограничена"):
            minimize([-1], [[0]], [0])
        data = fixture()
        data["scenarios"][0]["probability"] = 0.9
        with self.assertRaisesRegex(ValueError, "Сумма вероятностей"):
            load_depot(data)


if __name__ == "__main__":
    unittest.main()
