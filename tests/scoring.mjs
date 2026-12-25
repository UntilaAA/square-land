// Тесты движка очков. Запуск: node tests/scoring.mjs
// Правило: у каждого блока ровно ОДИН источник очков (scoreSource),
// начисляются очки только по нему.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {
  countNeighbors8,
  countNeighbors4,
  groupSize,
  groupSizeSame,
  rowCountColCount,
  touchesLine,
  placementScore,
  buildLineSets,
  describeScoreSource,
  SCORE_MECHANICS,
  SCORE_VALUE_MIN,
  SCORE_VALUE_MAX,
} = await import('../src/scoring.js');

const blocks = JSON.parse(readFileSync(new URL('../data/blocks.json', import.meta.url), 'utf8'));
const byId = Object.fromEntries(blocks.blocks.map((b) => [b.id, b]));

// Детерминированные источники для тестов scoring (в каталоге они зафиксированы
// и проверяются в секции 9; здесь подменяются, чтобы геометрия очков была известна)
byId.house.scoreSource = { mechanic: 'neighbor8', value: 1 };
byId.tree.scoreSource = { mechanic: 'groupBonus', value: 5 };
byId.flower.scoreSource = { mechanic: 'rowColumn', value: 3 };
byId.sheep.scoreSource = { mechanic: 'line_fence', value: 4 };
byId.duck.scoreSource = { mechanic: 'line_river', value: 5 };

const emptySets = () => ({ road: new Set(), river: new Set(), fence: new Set() });

function makeGrid(w, h) {
  return Array.from({ length: h }, () => Array(w).fill(null));
}

// 1. Соседство 8 / соприкосновение 4
{
  const g = makeGrid(5, 5);
  g[1][1] = 'tree';
  g[1][2] = 'tree';
  g[2][3] = 'tree';
  assert.equal(countNeighbors8(g, 2, 2), 3); // (1,1),(1,2),(3,2)
  assert.equal(countNeighbors4(g, 2, 2), 2); // (1,2),(3,2)
  assert.equal(countNeighbors8(g, 4, 4), 0);
}

// 2. Группа любых блоков (4-связность): диагональ НЕ объединяет
{
  const g = makeGrid(5, 5);
  g[2][2] = 'house';
  g[1][1] = 'tree'; // диагональ к (2,2) — отдельная группа
  assert.equal(groupSize(g, 2, 2), 1);
  g[2][3] = 'tree'; // клетка (3,2): ортогональна (2,2) → группа 2
  assert.equal(groupSize(g, 2, 2), 2);
  g[3][3] = 'tree'; // клетка (3,3): ортогональна (3,2) → группа 3
  assert.equal(groupSize(g, 2, 2), 3);
}

// 2b. Группа ОДИНАКОВЫХ блоков: диагональ и чужой тип не считаются
{
  const g = makeGrid(5, 5);
  g[2][2] = 'tree';
  g[1][1] = 'tree'; // диагональ — не группа
  g[2][3] = 'tree'; // (3,2): группа из 2 деревьев
  g[3][3] = 'tree'; // (3,3): группа из 3 деревьев
  assert.equal(groupSizeSame(g, 2, 2, 'tree'), 3);
  g[3][2] = 'house'; // чужой тип в группе не участвует
  assert.equal(groupSizeSame(g, 2, 2, 'tree'), 3);
  assert.equal(groupSizeSame(g, 2, 2, 'house'), 0); // клетка занята деревом
  assert.equal(groupSizeSame(g, 0, 0, 'tree'), 0); // пустая клетка
}

// 3. Ряд/столбец: расстояние не важно, посторонние объекты не прерывают
{
  const g = makeGrid(6, 6);
  g[3][0] = 'tree';
  g[3][5] = 'tree';
  g[0][3] = 'flower';
  g[5][3] = 'tree';
  // Блок в (3,3): ряд y=3 → другие (0,3),(5,3) = 2; столбец x=3 → (3,0),(3,5) = 2
  assert.equal(rowCountColCount(g, 3, 3), 4);
}

// 4. Касание линий
{
  const state = {
    lines: { road: [{ o: 'h', x: 2, y: 2 }], river: null },
    fences: [[{ o: 'v', x: 3, y: 2 }]],
  };
  const sets = buildLineSets(state);
  assert.equal(touchesLine(sets, 'road', 2, 2), true); // верхнее ребро клетки (2,2)
  assert.equal(touchesLine(sets, 'road', 2, 3), false);
  assert.equal(touchesLine(sets, 'river', 2, 2), false);
  assert.equal(touchesLine(sets, 'fence', 2, 2), true); // правое ребро клетки (2,2) = v(3,2)
  assert.equal(touchesLine(sets, 'fence', 3, 2), true); // то же ребро = левое ребро клетки (3,2)
  assert.equal(touchesLine(sets, 'fence', 3, 3), false);
}

// 5. Единственный источник: домик (neighbor8 ×1) среди 3 соседей → +3, breakdown только по нему
{
  const g = makeGrid(5, 5);
  g[1][1] = 'tree';
  g[1][2] = 'tree';
  g[2][3] = 'tree';
  g[2][2] = 'house'; // подсчитываем домик
  const res = placementScore(g, 2, 2, byId.house, emptySets());
  assert.deepEqual(res.breakdown, { neighbor8: 3 });
  assert.equal(res.total, 3);
}

// 6. Группа деревьев: дерево в группе из 2+ таких же → +5; одиночное → 0
{
  const g = makeGrid(4, 4);
  g[1][1] = 'tree';
  g[1][2] = 'tree'; // клетка (x=2, y=1): группа из двух деревьев
  const res = placementScore(g, 2, 1, byId.tree, emptySets());
  assert.equal(res.total, 5);
  assert.deepEqual(res.breakdown, { groupBonus: 5 });

  const g2 = makeGrid(4, 4);
  g2[3][3] = 'tree'; // одиночное дерево
  assert.equal(placementScore(g2, 3, 3, byId.tree, emptySets()).total, 0);

  // Чужой тип рядом группу не образует
  const g3 = makeGrid(4, 4);
  g3[1][1] = 'tree';
  g3[1][2] = 'house';
  assert.equal(placementScore(g3, 1, 1, byId.tree, emptySets()).total, 0);
}

// 7. Линейный источник: утка (line_river ×5) на реке → +5, без реки → 0
{
  const g = makeGrid(4, 4);
  g[1][1] = 'duck';
  const onRiver = { road: new Set(), river: new Set(['h1,1']), fence: new Set() };
  assert.equal(placementScore(g, 1, 1, byId.duck, onRiver).total, 5);
  assert.equal(placementScore(g, 1, 1, byId.duck, emptySets()).total, 0);
}

// 7b. Ряд/столбец: цветок (rowColumn ×3) с 4 другими в ряду/столбце → +12
{
  const g = makeGrid(6, 6);
  g[3][0] = 'tree';
  g[3][5] = 'tree';
  g[0][3] = 'flower';
  g[5][3] = 'tree';
  const res = placementScore(g, 3, 3, byId.flower, emptySets());
  assert.equal(res.total, 12); // 4 × 3
  assert.deepEqual(res.breakdown, { rowColumn: 12 });
}

// 8. Блок без источника очков не приносит ничего
{
  const g = makeGrid(10, 10);
  g[5][5] = 'flower';
  const res = placementScore(g, 5, 5, { id: 'flower' }, emptySets());
  assert.equal(res.total, 0);
  assert.deepEqual(res.breakdown, {});
}

// 9. Каталог блоков: у каждого — ровно один валидный зафиксированный источник.
// Читаем JSON заново: объекты выше подменены детерминированными для тестов.
{
  const raw = JSON.parse(readFileSync(new URL('../data/blocks.json', import.meta.url), 'utf8'));
  assert.ok(raw.blocks.length > 0, 'каталог непустой');
  for (const b of raw.blocks) {
    assert.ok(b.scoreSource && typeof b.scoreSource === 'object', `блок "${b.id}" имеет scoreSource`);
    assert.ok(SCORE_MECHANICS.includes(b.scoreSource.mechanic), `механика блока "${b.id}" из списка`);
    assert.ok(
      Number.isInteger(b.scoreSource.value) &&
        b.scoreSource.value >= SCORE_VALUE_MIN &&
        b.scoreSource.value <= SCORE_VALUE_MAX,
      `значение блока "${b.id}" в диапазоне ${SCORE_VALUE_MIN}–${SCORE_VALUE_MAX}`,
    );
  }
  // Источник описывается человекочитаемо: «+5 за группу из двух и более одинаковых блоков»
  assert.match(describeScoreSource({ scoreSource: { mechanic: 'groupBonus', value: 5 } }), /^\+5 за группу/);
  assert.equal(describeScoreSource({}), '');
}

console.log('Тесты очков: все проверки пройдены ✔');
