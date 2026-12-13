"""Двухфазный табличный симплекс для min c·x, A·x ≤ b, x ≥ 0."""

from dataclasses import dataclass

import numpy as np


EPS = 1e-9
MAX_PIVOTS = 100_000


@dataclass(frozen=True)
class Solution:
    values: np.ndarray
    objective: float
    pivots: int


def minimize(cost, coefficients, bounds):
    """Вернуть решение или None при несовместности. Неограниченность — ошибка."""
    cost = np.asarray(cost, dtype=float)
    bounds = np.asarray(bounds, dtype=float)
    n, m = len(cost), len(bounds)
    negative_rows = np.flatnonzero(bounds < 0)
    artificial = n + m
    tableau = np.zeros((m + 1, artificial + len(negative_rows) + 1))
    tableau[:m, :n] = np.asarray(coefficients).reshape(m, n)
    tableau[:m, n:artificial] = np.eye(m)
    tableau[:m, -1] = bounds
    basis = list(range(n, artificial))

    # При отрицательной правой части умножаем строку на -1.
    # Единичный столбец для стартового базиса даёт искусственная переменная.
    for index, row in enumerate(negative_rows):
        tableau[row] *= -1
        column = artificial + index
        tableau[row, column] = 1
        basis[row] = column

    pivots = 0

    def pivot(row, column):
        nonlocal pivots
        if pivots >= MAX_PIVOTS:
            raise RuntimeError("Симплекс превысил лимит поворотов")
        tableau[row] /= tableau[row, column]
        factors = tableau[:, column].copy()
        factors[row] = 0
        tableau[:] -= factors[:, None] * tableau[row]
        tableau[:, column] = 0
        tableau[row, column] = 1
        basis[row] = column
        pivots += 1

    def set_objective(weights):
        tableau[-1] = 0
        tableau[-1, :-1] = weights
        if basis:
            tableau[-1] -= weights[basis] @ tableau[:-1]

    def optimize(column_count):
        while True:
            # Правило Бланда исключает зацикливание на вырожденных вершинах.
            entering = np.flatnonzero(tableau[-1, :column_count] < -EPS)
            if not len(entering):
                return
            column = int(entering[0])
            rows = np.flatnonzero(tableau[:-1, column] > EPS)
            if not len(rows):
                raise RuntimeError("Целевая функция линейной задачи не ограничена")
            ratios = np.maximum(0, tableau[rows, -1]) / tableau[rows, column]
            tied = rows[ratios <= ratios.min() + EPS]
            row = min(tied, key=basis.__getitem__)
            pivot(row, column)

    if len(negative_rows):
        phase_one = np.zeros(tableau.shape[1] - 1)
        phase_one[artificial:] = 1
        set_objective(phase_one)
        optimize(len(phase_one))
        if -tableau[-1, -1] > EPS:
            return None

        redundant = []
        for row, variable in enumerate(basis):
            if variable < artificial:
                continue
            candidates = np.flatnonzero(np.abs(tableau[row, :artificial]) > EPS)
            if len(candidates):
                tableau[row, -1] = 0  # Искусственная переменная уже равна нулю.
                pivot(row, int(candidates[0]))
            else:
                redundant.append(row)
        if redundant:
            tableau = np.delete(tableau, redundant, axis=0)
            for row in reversed(redundant):
                del basis[row]

    phase_two = np.zeros(tableau.shape[1] - 1)
    phase_two[:n] = cost
    set_objective(phase_two)
    optimize(artificial)
    values = np.zeros(n)
    for row, variable in enumerate(basis):
        if variable < n:
            values[variable] = max(0, tableau[row, -1])
    return Solution(values, float(cost @ values), pivots)
