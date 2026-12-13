"""Запуск оптимизатора из корня репозитория: python -m app.src ..."""

import argparse
from dataclasses import asdict
import json
import logging
from pathlib import Path
from time import perf_counter

from .annealing import Settings, anneal
from .dispatch import CRITERIA
from .model import individual_shortfalls, load_depot


def as_json(depot, criterion, result):
    plan = result.evaluation.plan
    output = {
        "criterion": criterion,
        "status": "feasible" if plan is not None else "not_found",
        "search": {
            "iterations": result.iterations,
            "unique_schedules": result.evaluated,
            "accepted": result.accepted,
            "initial_temperature": result.initial_temperature,
            "final_temperature": result.final_temperature,
        },
    }
    if plan is None:
        output["shortfall_kwh"] = result.evaluation.shortfall
        return output

    output.update({
        "objective_rub": plan.objective(criterion),
        "expected_rub": plan.expected,
        "worst_rub": plan.worst,
        "reservations": [
            [{"post": post, "bus": depot.buses[i].name} for post, i in enumerate(sorted(row), 1)]
            for row in result.schedule
        ],
    })
    scenarios = []
    for scenario, powers, cost in zip(depot.scenarios, plan.powers, plan.costs, strict=True):
        energy = [[bus.initial for bus in depot.buses]]
        for row in powers:
            energy.append([
                before + power * bus.efficiency * depot.hours
                for bus, before, power in zip(depot.buses, energy[-1], row, strict=True)
            ])
        scenarios.append({
            "scenario": scenario.name,
            "probability": scenario.probability,
            "tariffs": scenario.tariffs,
            "cost_rub": cost,
            "power_kw": powers,
            "energy_kwh": energy,
        })
    output["bus_order"] = [bus.name for bus in depot.buses]
    output["scenarios"] = scenarios
    return output


def main():
    parser = argparse.ArgumentParser(description="Составить расписание зарядки электробусов")
    parser.add_argument("input", type=Path, help="Сценарии депо в JSON")
    parser.add_argument("--criterion", choices=(*CRITERIA, "both"), default="both")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--iterations", type=int, default=1200)
    parser.add_argument("--temperature", type=float)
    parser.add_argument("--cooling", type=float, default=0.995)
    parser.add_argument("--minimum-temperature", type=float, default=0.01)
    parser.add_argument("--output", type=Path, help="Сохранить результат в новый JSON-файл")
    parser.add_argument("--log", type=Path, help="Дополнительный файл журнала")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    log = logging.getLogger("depot")
    try:
        if args.output and args.output.exists():
            raise ValueError("Файл результата уже существует, выберите новое имя")
        if args.log:
            if args.log.resolve() == args.input.resolve() or (
                args.output and args.log.resolve() == args.output.resolve()
            ):
                raise ValueError("Для журнала нужен отдельный файл")
            handler = logging.FileHandler(args.log, encoding="utf-8")
            handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
            log.addHandler(handler)
        settings = Settings(args.seed, args.iterations, args.temperature, args.cooling, args.minimum_temperature)
        log.info("Данные %s. Параметры %s", args.input, settings)
        depot = load_depot(json.loads(args.input.read_text(encoding="utf-8-sig")))
        if failures := individual_shortfalls(depot):
            log.error("Допустимого плана нет даже без конкуренции: %s", ", ".join(failures))
            return 2

        results = []
        criteria = CRITERIA if args.criterion == "both" else (args.criterion,)
        for criterion in criteria:
            started = perf_counter()
            result = as_json(depot, criterion, anneal(depot, criterion, settings))
            log.info("%s: время %.6f с", criterion, perf_counter() - started)
            if result["status"] == "feasible":
                log.info("O1-O7 выполнены. Брони %s, порядок автобусов %s",
                         result["reservations"], result["bus_order"])
                for scenario in result["scenarios"]:
                    log.info("%s: кВт %s, кВт·ч %s, стоимость %.6f руб.",
                             scenario["scenario"], scenario["power_kw"],
                             scenario["energy_kwh"], scenario["cost_rub"])
            else:
                log.info("План не найден, дефицит %.6f кВт·ч", result["shortfall_kwh"])
            results.append(result)
            log.info("%s: %s, стоимость %s, поиск %s", criterion, result["status"],
                     result.get("objective_rub"), result["search"])
        payload = json.dumps({"settings": asdict(settings), "results": results},
                             ensure_ascii=False, indent=2, allow_nan=False)
        if args.output:
            with args.output.open("x", encoding="utf-8") as output:
                output.write(payload + "\n")
        print(payload)
        return 3 if any(result["status"] == "not_found" for result in results) else 0
    except (OSError, KeyError, TypeError, ValueError, OverflowError) as error:
        log.error("Ошибка входных данных или файла: %s", error)
        return 2
    except RuntimeError as error:
        log.error("Ошибка расчёта: %s", error)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
