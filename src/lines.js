// Геометрия и правила размещения линий (Этап 2 «Линии», GDD §4.2).
// Линии лежат на границах клеток (рёбрах), а не на клетках, и не должны быть
// толще границы между блоками — это отвечает отрисовка (тонкий штрих по ребру).
//
// Ребро: { o: 'h' | 'v', x, y }
//   'h' — верхняя граница клетки (x, y): между клетками (x, y-1) и (x, y);
//   'v' — левая граница клетки (x, y): между клетками (x-1, y) и (x, y).

export function edgeKey(e) {
  return `${e.o}${e.x},${e.y}`;
}

// Вершины ребра в узлах сетки
export function edgeVertices(e) {
  return e.o === 'h'
    ? [[e.x, e.y], [e.x + 1, e.y]]
    : [[e.x, e.y], [e.x, e.y + 1]];
}

// Два ребра смежны, если имеют ровно одну общую вершину (линия непрерывна)
export function edgesAdjacent(a, b) {
  const va = edgeVertices(a);
  const vb = edgeVertices(b);
  let shared = 0;
  for (const p of va) {
    for (const q of vb) {
      if (p[0] === q[0] && p[1] === q[1]) shared++;
    }
  }
  return shared === 1;
}

// Четыре ребра, окружающие клетку (x, y): верх, низ, лево, право
export function cellEdges(x, y) {
  return [
    { o: 'h', x, y },
    { o: 'h', x, y: y + 1 },
    { o: 'v', x, y },
    { o: 'v', x: x + 1, y },
  ];
}

const vk = (p) => `${p[0]},${p[1]}`;

/**
 * Лежит ли ребро на внешней границе поля. Такие рёбра запрещены: линии
 * проводятся только по внутренним границам клеток (дорога/река/забор).
 * Если размер поля редактору не задан, проверка отключена.
 */
export function isBoundaryEdge(edge, ed) {
  if (!ed.width || !ed.height) return false;
  return edge.o === 'h' ? edge.y === 0 || edge.y === ed.height : edge.x === 0 || edge.x === ed.width;
}

// Ребро между двумя вершинами сетки (вершины должны быть смежны)
function edgeBetween(a, b) {
  if (a[1] === b[1]) return { o: 'h', x: Math.min(a[0], b[0]), y: a[1] };
  return { o: 'v', x: a[0], y: Math.min(a[1], b[1]) };
}

// Смежны ли две вершины (расстояние по Манхэттену = 1)
function verticesAdjacent(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
}

// Вершины линии в порядке обхода: [начало, …, текущий конец]
function pathVertices(ed) {
  const n = ed.edges.length;
  if (n === 0) return [];
  if (n === 1) {
    const [a, b] = edgeVertices(ed.edges[0]);
    // Направление обхода первого ребра задаётся точкой старта жеста
    if (ed.firstVertex && vk(ed.firstVertex) === vk(b)) return [b, a];
    return [a, b];
  }
  const e0 = edgeVertices(ed.edges[0]);
  const e1Keys = new Set(edgeVertices(ed.edges[1]).map(vk));
  const path = [e0.find((p) => !e1Keys.has(vk(p))) ?? e0[0]];
  for (let i = 0; i < n; i++) {
    const prev = path[i];
    const vs = edgeVertices(ed.edges[i]);
    path.push(vs.find((p) => vk(p) !== vk(prev)) ?? vs[0]);
  }
  return path;
}

// Все вершины, которых касается линия (концы всех её рёбер)
function usedVertices(ed) {
  const used = new Set();
  for (const e of ed.edges) for (const p of edgeVertices(e)) used.add(vk(p));
  return used;
}

// «Текущий конец» линии — вершины, от которых продолжается проведение.
// n=0 → пусто; n=1 → обе вершины первого ребра (направление ещё не определено);
// n>=2 → вершина последнего ребра, не общая с предпоследним.
function headVertices(ed) {
  const n = ed.edges.length;
  if (n === 0) return [];
  if (n === 1) return edgeVertices(ed.edges[0]);
  const last = ed.edges[n - 1];
  const prevKeys = new Set(edgeVertices(ed.edges[n - 2]).map(vk));
  return edgeVertices(last).filter((p) => !prevKeys.has(vk(p)));
}

// «Начальный конец» линии — вершина первого ребра, дальше которой линия ещё
// не проходила (нужна для замыкания петли забором)
function startVertex(ed) {
  if (ed.edges.length < 2) return null;
  const secondKeys = new Set(edgeVertices(ed.edges[1]).map(vk));
  return edgeVertices(ed.edges[0]).find((p) => !secondKeys.has(vk(p))) ?? null;
}

/**
 * Редактор текущей линии. Правила GDD §4.2:
 * - одна непрерывная линия одним отрезком, может изгибаться;
 * - длина не больше maxLength; нельзя делить длину на несколько отрезков;
 * - линия не может пересекаться сама с собой (без петель и «звёзд»);
 * - линия не проводится по внешней границе поля (width/height в opts);
 * - отмена — движением к любой уже пройденной вершине (линия обрезается
 *   до неё) либо кнопкой «Очистить» (флаги retracted/cleared).
 *
 * allowLoop: линия разрешает замкнуть петлю (только забор — его длина выдаётся
 * под замыкание за один раз; дорога и река петли не замыкают).
 */
export function createLineEditor(maxLength, opts = {}) {
  return {
    maxLength,
    edges: [],
    retracted: false,
    cleared: false,
    allowLoop: Boolean(opts.allowLoop),
    width: opts.width ?? null,
    height: opts.height ?? null,
    firstVertex: null, // вершина старта первого ребра (для обхода пути)
    startPending: null, // вершина, начатая в текущем жесте (линия пуста)
    noRestart: false, // линия стерта в текущем жесте: заново — только со нового нажатия
  };
}

/**
 * Попробовать добавить ребро в линию.
 * Возвращает: 'extend' | 'retract' | 'same' | 'repeat' | 'disjoint' | 'cross'
 * | 'boundary' | 'limit'
 */
export function editorTryExtend(ed, edge) {
  const n = ed.edges.length;

  // Рёбра на внешней границе поля запрещены
  if (isBoundaryEdge(edge, ed)) return 'boundary';

  // Отмена: ребро равно предпоследнему — откатываем шаг назад
  if (n >= 2 && edgeKey(ed.edges[n - 2]) === edgeKey(edge)) {
    ed.edges.pop();
    ed.retracted = true;
    return 'retract';
  }

  if (n === 0) {
    ed.edges.push(edge);
    return 'extend';
  }

  const last = ed.edges[n - 1];
  if (edgeKey(last) === edgeKey(edge)) return 'same';
  // Повтор уже проложенного ребра запрещён (линия conductится один раз)
  if (ed.edges.some((e) => edgeKey(e) === edgeKey(edge))) return 'repeat';
  // Непрерывность: новое ребро обязано смежность с последним
  if (!edgesAdjacent(last, edge)) return 'disjoint';

  // Направление: ребро обязано продолжать линию от её ТЕКУЩЕГО конца, а не
  // ветвиться от любой уже пройденной вершины — иначе получаются «змейки»,
  // звёзды и самопересечения
  const heads = headVertices(ed);
  const verts = edgeVertices(edge);
  const shared = verts.find((p) => heads.some((q) => q[0] === p[0] && q[1] === p[1]));
  if (!shared) return 'disjoint';
  const tail = verts.find((p) => !(p[0] === shared[0] && p[1] === shared[1]));

  // Запрет самопересечений: «хвост» нового ребра не должен касаться уже
  // проложенной части. Исключение — забор (allowLoop) замыкает петлю: его
  // хвост совпадает с начальным концом линии.
  if (usedVertices(ed).has(vk(tail))) {
    const start = startVertex(ed);
    const closing = ed.allowLoop && n >= 3 && start && vk(start) === vk(tail);
    if (!closing) return 'cross';
  }

  // Лимит длины
  if (n >= ed.maxLength) return 'limit';

  ed.edges.push(edge);
  return 'extend';
}

export function editorClear(ed) {
  ed.edges = [];
  ed.firstVertex = null;
  ed.startPending = null;
  ed.noRestart = false;
  ed.cleared = true;
}

// Замкнута ли линия в петлю (минимальная петля — 4 ребра, одна клетка).
// Нужно для забора: выдаваемая длина обязана позволять замкнуть его за один раз.
export function isLoopClosed(ed) {
  const n = ed.edges.length;
  if (n < 4) return false;
  return edgesAdjacent(ed.edges[n - 1], ed.edges[0]);
}

/**
 * Вершина сетки, ближайшая к точке указателя, либо null.
 * px, py — координаты canvas; board = { x, y, w, h } в px; cell — размер клетки.
 * Небольшой допуск за пределами поля: координаты при масштабировании canvas
 * могут чуть «не добегать» до края.
 */
export function nearestVertex(px, py, board, cell, radiusCells = 0.45) {
  const cols = board.w / cell;
  const rows = board.h / cell;
  const fx = (px - board.x) / cell;
  const fy = (py - board.y) / cell;
  const TOL = 0.6; // доля клетки за пределами поля
  if (fx < -TOL || fy < -TOL || fx > cols + TOL || fy > rows + TOL) return null;
  const vx = Math.min(Math.max(Math.round(fx), 0), cols);
  const vy = Math.min(Math.max(Math.round(fy), 0), rows);
  return Math.hypot(fx - vx, fy - vy) <= radiusCells ? [vx, vy] : null;
}

/**
 * Вершинный шаг рисования: действие редактора для вершины сетки под курсором.
 *
 * Модель «ведём вершина за вершиной»: линия следует за указателем по узлам
 * сетки, поэтому вести её удобно и отмена становится плавной — достаточно
 * коснуться любой уже пройденной вершины, и линия обрежется до неё.
 *
 * - пустая линия: первое касание фиксирует стартовую вершину ('start'),
 *   смежное касание проводит первое ребро ('extend');
 * - вершина не на линии и смежна текущему концу — продолжение ('extend');
 * - вершина — текущий конец — ничего (готовы продолжать);
 * - вершина — середина линии — обрезка до неё ('cut');
 * - вершина — начало линии: забор замыкает петлю ('closed'), остальные
 *   линии стираются полностью ('clear');
 * - ребро на границе поля — 'boundary' (сообщение ставит вызывающий слой).
 *
 * Завершённая петля игнорирует вершины (линия готова; изменить её можно
 * кнопками «Очистить»/«Отменить»). После стирания линия не начинается
 * заново в том же жесте (флаг noRestart снимает начало следующего жеста).
 *
 * canExtend(edge) — внешний запрет (например, ребро занято другой линией);
 * при отказе возвращает 'blocked', сообщение ставит сам canExtend.
 */
export function editorPointerStep(ed, vertex, canExtend = () => true) {
  const [vx, vy] = vertex;
  const n = ed.edges.length;

  const tryExtend = (edge) => {
    if (isBoundaryEdge(edge, ed)) return 'boundary';
    if (!canExtend(edge)) return 'blocked';
    return editorTryExtend(ed, edge);
  };

  // Линия ещё не начата: первое касание — стартовая вершина
  if (n === 0) {
    // Стерта в текущем жесте: новое начало — только со следующего нажатия
    if (ed.noRestart) return null;
    if (!ed.startPending) {
      ed.startPending = [vx, vy];
      return 'start';
    }
    const [sx, sy] = ed.startPending;
    if (sx === vx && sy === vy) return null;
    if (!verticesAdjacent([sx, sy], [vx, vy])) return null;
    const res = tryExtend(edgeBetween([sx, sy], [vx, vy]));
    if (res === 'extend') {
      ed.firstVertex = [sx, sy];
      ed.startPending = null;
    }
    return res;
  }

  // Завершённая петля: линия готова, вершины игнорируются — иначе повторное
  // касание той же вершины (drag ещё не отпущен) стёрло бы только что
  // замкнутую петлю
  if (isLoopClosed(ed)) return null;

  const path = pathVertices(ed);
  const head = path[n];
  const idx = path.findIndex((p) => p[0] === vx && p[1] === vy);

  // Не на линии: продолжаем от текущего конца, если вершина смежна
  if (idx === -1) {
    if (!verticesAdjacent(head, [vx, vy])) return null;
    return tryExtend(edgeBetween(head, [vx, vy]));
  }

  // Текущий конец — продолжать некуда, ждём следующего касания
  if (idx === n) return null;

  // Начало линии: забор замыкает петлю, остальные линии стираются
  if (idx === 0) {
    if (ed.allowLoop && n >= 3 && verticesAdjacent(head, path[0])) {
      const res = tryExtend(edgeBetween(head, path[0]));
      if (res === 'extend') return 'closed';
    }
    ed.edges = [];
    ed.firstVertex = null;
    ed.startPending = null;
    ed.noRestart = true;
    ed.retracted = true;
    return 'clear';
  }

  // Середина линии: плавная отмена — обрезаем до коснувшейся вершины
  ed.edges.length = idx;
  ed.retracted = true;
  return 'cut';
}
