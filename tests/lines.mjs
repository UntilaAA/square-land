// Тесты геометрии и правил линий (Этап 2). Запуск: node tests/lines.mjs

import assert from 'node:assert/strict';

const {
  edgeKey,
  edgesAdjacent,
  cellEdges,
  createLineEditor,
  editorTryExtend,
  editorPointerStep,
  editorClear,
  isLoopClosed,
  nearestVertex,
} = await import('../src/lines.js');

// 1. Смежность рёбер
{
  // h(0,0) и v(1,0) делят вершину (1,0)
  assert.equal(edgesAdjacent({ o: 'h', x: 0, y: 0 }, { o: 'v', x: 1, y: 0 }), true);
  // h(0,0) и v(0,0) делят вершину (0,0)
  assert.equal(edgesAdjacent({ o: 'h', x: 0, y: 0 }, { o: 'v', x: 0, y: 0 }), true);
  // Два горизонтальных ребра подряд делят вершину
  assert.equal(edgesAdjacent({ o: 'h', x: 0, y: 0 }, { o: 'h', x: 1, y: 0 }), true);
  // Параллельные рёбра без общих вершин не смежны
  assert.equal(edgesAdjacent({ o: 'h', x: 0, y: 0 }, { o: 'h', x: 2, y: 0 }), false);
  assert.equal(edgesAdjacent({ o: 'h', x: 0, y: 0 }, { o: 'v', x: 5, y: 5 }), false);
}

// 2. Рёбра клетки
{
  const edges = cellEdges(3, 4).map(edgeKey).sort();
  assert.deepEqual(edges, ['h3,4', 'h3,5', 'v3,4', 'v4,4']);
}

// 3. Продление, отмена, повтор, лимит, очистка
{
  const ed = createLineEditor(5);
  assert.equal(editorTryExtend(ed, { o: 'h', x: 0, y: 0 }), 'extend');
  assert.equal(editorTryExtend(ed, { o: 'h', x: 1, y: 0 }), 'extend');
  // То же ребро — игнор
  assert.equal(editorTryExtend(ed, { o: 'h', x: 1, y: 0 }), 'same');
  // Отмена движением обратно: ребро, равное предпоследнему
  assert.equal(editorTryExtend(ed, { o: 'h', x: 0, y: 0 }), 'retract');
  assert.equal(ed.edges.length, 1);
  assert.equal(ed.retracted, true);
  // Разрыв непрерывности
  assert.equal(editorTryExtend(ed, { o: 'v', x: 5, y: 5 }), 'disjoint');
  assert.equal(ed.edges.length, 1);
  // Достижение лимита
  const ed2 = createLineEditor(2);
  editorTryExtend(ed2, { o: 'h', x: 0, y: 0 });
  editorTryExtend(ed2, { o: 'h', x: 1, y: 0 });
  assert.equal(editorTryExtend(ed2, { o: 'h', x: 2, y: 0 }), 'limit');
  assert.equal(ed2.edges.length, 2);
  // Очистка
  editorClear(ed);
  assert.equal(ed.edges.length, 0);
  assert.equal(ed.cleared, true);
}

// 4. Замкнутая петля (забор, allowLoop): квадрат 1×1 из 4 рёбер
{
  const ed = createLineEditor(8, { allowLoop: true });
  const loop = [
    { o: 'h', x: 0, y: 0 },
    { o: 'v', x: 1, y: 0 },
    { o: 'h', x: 0, y: 1 },
    { o: 'v', x: 0, y: 0 },
  ];
  for (const e of loop) assert.equal(editorTryExtend(ed, e), 'extend');
  assert.equal(isLoopClosed(ed), true);
  // Незамкнутая линия
  const ed2 = createLineEditor(8, { allowLoop: true });
  for (const e of loop.slice(0, 3)) editorTryExtend(ed2, e);
  assert.equal(isLoopClosed(ed2), false);
}

// 6. Запрет самопересечений: дорога/река не замыкают петлю и не ветвятся
{
  const ed = createLineEditor(10); // allowLoop выключен (дорога/река)
  // П-образная траектория: вправо, вниз, влево
  assert.equal(editorTryExtend(ed, { o: 'h', x: 0, y: 0 }), 'extend');
  assert.equal(editorTryExtend(ed, { o: 'v', x: 1, y: 0 }), 'extend');
  assert.equal(editorTryExtend(ed, { o: 'h', x: 0, y: 1 }), 'extend');
  // Попытка замкнуть петлю: ребро уходит в уже занятую вершину (0,0)
  assert.equal(editorTryExtend(ed, { o: 'v', x: 0, y: 0 }), 'cross');
  assert.equal(ed.edges.length, 3);
  // Ветвление от пройденной, но не текущей вершины (1,1) — разрыв.
  // h(1,1) смежно с последним h(0,1) (общая вершина (1,1)), но текущий
  // конец линии — (0,1), поэтому продолжением оно не является
  assert.equal(editorTryExtend(ed, { o: 'h', x: 1, y: 1 }), 'disjoint');
  assert.equal(ed.edges.length, 3);
  // Отмена по-прежнему работает и после отказов
  assert.equal(editorTryExtend(ed, { o: 'v', x: 1, y: 0 }), 'retract');
  assert.equal(ed.edges.length, 2);
}

// 6b. Забор (allowLoop) замыкает ту же П-образную петлю
{
  const ed = createLineEditor(8, { allowLoop: true });
  assert.equal(editorTryExtend(ed, { o: 'h', x: 0, y: 0 }), 'extend');
  assert.equal(editorTryExtend(ed, { o: 'v', x: 1, y: 0 }), 'extend');
  assert.equal(editorTryExtend(ed, { o: 'h', x: 0, y: 1 }), 'extend');
  assert.equal(editorTryExtend(ed, { o: 'v', x: 0, y: 0 }), 'extend'); // замыкание
  assert.equal(isLoopClosed(ed), true);
}

// 5. nearestVertex: ближайшая вершина сетки к точке указателя
{
  const board = { x: 40, y: 190, w: 480, h: 480 };
  const cell = 96;
  // Точка рядом с вершиной (2,2)
  assert.deepEqual(nearestVertex(40 + 2 * 96 + 10, 190 + 2 * 96 - 5, board, cell), [2, 2]);
  // Середина клетки — далеко от любой вершины
  assert.equal(nearestVertex(40 + 48, 190 + 48, board, cell), null);
  // Далеко от поля — null
  assert.equal(nearestVertex(5, 5, board, cell), null);
}

// 7. Вершинный рисунок: линия следует за курсором, обрезка и стирание
{
  const ed = createLineEditor(10, { width: 5, height: 5 });
  // Первое касание фиксирует стартовую вершину
  assert.equal(editorPointerStep(ed, [1, 1]), 'start');
  // Та же вершина — ничего; несмежная — ничего
  assert.equal(editorPointerStep(ed, [1, 1]), null);
  assert.equal(editorPointerStep(ed, [3, 1]), null);
  assert.equal(ed.edges.length, 0);
  // Смежная вершина — первое ребро
  assert.equal(editorPointerStep(ed, [2, 1]), 'extend');
  assert.deepEqual(ed.edges[0], { o: 'h', x: 1, y: 1 });
  assert.equal(editorPointerStep(ed, [2, 2]), 'extend');
  assert.equal(editorPointerStep(ed, [1, 2]), 'extend');
  assert.equal(ed.edges.length, 3);
  // Касание промежуточной вершины — обрезка линии до неё
  assert.equal(editorPointerStep(ed, [2, 1]), 'cut');
  assert.equal(ed.edges.length, 1);
  // Касание начальной вершины — стирание линии
  assert.equal(editorPointerStep(ed, [1, 1]), 'clear');
  assert.equal(ed.edges.length, 0);
}

// 7b. Границы поля: рёбра на внешней границе запрещены
{
  const ed = createLineEditor(10, { width: 5, height: 5 });
  assert.equal(editorPointerStep(ed, [1, 0]), 'start');
  // h(1,0) — ребро верхней границы поля: отказ
  assert.equal(editorPointerStep(ed, [2, 0]), 'boundary');
  assert.equal(ed.edges.length, 0);
  // Внутреннее ребро, касающееся пограничной вершины, разрешено
  assert.equal(editorPointerStep(ed, [1, 1]), 'extend');
  assert.deepEqual(ed.edges[0], { o: 'v', x: 1, y: 0 });
}

// 7c. Забор замыкает петлю касанием начальной вершины
{
  const ed = createLineEditor(8, { width: 5, height: 5, allowLoop: true });
  assert.equal(editorPointerStep(ed, [1, 1]), 'start');
  assert.equal(editorPointerStep(ed, [2, 1]), 'extend');
  assert.equal(editorPointerStep(ed, [2, 2]), 'extend');
  assert.equal(editorPointerStep(ed, [1, 2]), 'extend');
  assert.equal(editorPointerStep(ed, [1, 1]), 'closed');
  assert.equal(ed.edges.length, 4);
  assert.equal(isLoopClosed(ed), true);
}

// 7d. Дорога (без allowLoop): касание начала стирает линию, а не замыкает петлю
{
  const ed = createLineEditor(10, { width: 5, height: 5 });
  editorPointerStep(ed, [1, 1]);
  editorPointerStep(ed, [2, 1]);
  editorPointerStep(ed, [2, 2]);
  editorPointerStep(ed, [1, 2]);
  assert.equal(editorPointerStep(ed, [1, 1]), 'clear');
  assert.equal(ed.edges.length, 0);
}

// 7e. Внешний запрет (ребро занято другой линией) — 'blocked'
{
  const ed = createLineEditor(10, { width: 5, height: 5 });
  editorPointerStep(ed, [1, 1]);
  assert.equal(editorPointerStep(ed, [2, 1], () => false), 'blocked');
  assert.equal(ed.edges.length, 0);
}

// 7f. Замкнутая петля игнорирует вершины: повторное касание (drag ещё не
// отпущен) не стирает и не обрезает готовую петлю
{
  const ed = createLineEditor(8, { width: 5, height: 5, allowLoop: true });
  editorPointerStep(ed, [1, 1]);
  editorPointerStep(ed, [2, 1]);
  editorPointerStep(ed, [2, 2]);
  editorPointerStep(ed, [1, 2]);
  assert.equal(editorPointerStep(ed, [1, 1]), 'closed');
  assert.equal(editorPointerStep(ed, [1, 1]), null); // та же вершина — ничего
  assert.equal(editorPointerStep(ed, [2, 2]), null); // середина петли — ничего
  assert.equal(editorPointerStep(ed, [3, 1]), null); // внешняя вершина — ничего
  assert.equal(ed.edges.length, 4);
  assert.equal(isLoopClosed(ed), true);
}

// 7g. После стирания линия не начинается заново в том же жесте
// (защита от «хвостика» при перетягивании указателя за начало линии)
{
  const ed = createLineEditor(8, { width: 5, height: 5 });
  editorPointerStep(ed, [1, 1]);
  editorPointerStep(ed, [2, 1]);
  assert.equal(editorPointerStep(ed, [1, 1]), 'clear');
  assert.equal(ed.edges.length, 0);
  assert.equal(editorPointerStep(ed, [2, 1]), null); // в том же жесте — нельзя
  assert.equal(editorPointerStep(ed, [1, 2]), null);
  ed.noRestart = false; // следующий жест (beginLineGesture сбрасывает флаг)
  assert.equal(editorPointerStep(ed, [1, 2]), 'start');
  assert.equal(editorPointerStep(ed, [1, 1]), 'extend');
}

console.log('Тесты линий: все проверки пройдены ✔');
