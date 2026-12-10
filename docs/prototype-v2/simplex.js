'use strict';

// Табличная схема и правило Бланда из app/src/simplex.py.
function minimize(cost, constraints, labels) {
  const EPS = 1e-9;
  const n = cost.length;
  const m = constraints.length;
  const artificialStart = n + m;
  const names = [...labels, ...constraints.map(c => 'Запас: ' + c.name)];
  const basis = constraints.map((c, i) => {
    if (c.bound >= 0) return n + i;
    names.push('Искусственная: ' + c.name);
    return names.length - 1;
  });
  const rhs = names.length;
  const rows = constraints.map(({ coefficients, bound }, i) => {
    const sign = bound < 0 ? -1 : 1;
    const row = Array(rhs + 1).fill(0);
    coefficients.forEach((value, j) => { row[j] = sign * value; });
    row[n + i] = sign;
    row[basis[i]] = 1;
    row[rhs] = Math.abs(bound);
    return row;
  });
  const pivots = [];
  let objective;

  function setObjective(weights) {
    objective = [...weights, 0];
    rows.forEach((row, i) => {
      const weight = weights[basis[i]];
      row.forEach((value, j) => { objective[j] -= weight * value; });
    });
  }

  function allocation() {
    const values = Array(n).fill(0);
    basis.forEach((variable, i) => {
      if (variable < n) values[variable] = Math.max(0, rows[i][rhs]);
    });
    return values;
  }

  function pivot(index, column, phase) {
    if (pivots.length >= 10000) throw new Error('Превышен лимит поворотов симплекса');
    const before = -objective[rhs];
    const beforeValues = phase === 2 ? allocation() : null;
    const leaving = names[basis[index]];
    const element = rows[index][column];
    const pivotRow = rows[index].map(value => value / element);
    rows[index] = pivotRow;
    for (const row of [...rows, objective]) {
      if (row === pivotRow) continue;
      const factor = row[column];
      pivotRow.forEach((value, j) => { row[j] -= factor * value; });
      row[column] = 0;
    }
    basis[index] = column;
    pivots.push({ phase, entering: names[column], leaving, before, after: -objective[rhs], element,
      beforeValues, afterValues: phase === 2 ? allocation() : null });
  }

  function optimize(columns, phase) {
    for (;;) {
      const column = objective.findIndex((value, j) => j < columns && value < -EPS);
      if (column < 0) return;
      let index = -1;
      let bestRatio = Infinity;
      rows.forEach((row, i) => {
        if (row[column] <= EPS) return;
        const ratio = Math.max(0, row[rhs]) / row[column];
        if (ratio < bestRatio - EPS || (Math.abs(ratio - bestRatio) <= EPS && basis[i] < basis[index])) {
          index = i;
          bestRatio = ratio;
        }
      });
      if (index < 0) throw new Error('Целевая функция не ограничена');
      pivot(index, column, phase);
    }
  }

  if (rhs > artificialStart) {
    setObjective(names.map((_, j) => Number(j >= artificialStart)));
    optimize(rhs, 1);
    if (-objective[rhs] > EPS) return { values: null, pivots };
    for (let i = rows.length - 1; i >= 0; i--) {
      if (basis[i] < artificialStart) continue;
      const column = rows[i].findIndex((value, j) => j < artificialStart && Math.abs(value) > EPS);
      if (column >= 0) {
        rows[i][rhs] = 0;
        pivot(i, column, 1);
      } else {
        rows.splice(i, 1);
        basis.splice(i, 1);
      }
    }
  }

  setObjective(names.map((_, j) => cost[j] ?? 0));
  optimize(artificialStart, 2);
  const values = allocation();
  return { values, cost: values.reduce((total, x, i) => total + x * cost[i], 0), pivots };
}

if (typeof module !== 'undefined') module.exports = minimize;
