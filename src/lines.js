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

/**
 * Редактор текущей линии. Правила GDD §4.2:
 * - одна непрерывная линия одним отрезком, может изгибаться;
 * - длина не больше maxLength; нельзя делить длину на несколько отрезков;
 * - линия не может пересекаться сама с собой (без петель и «звёзд»);
 * - движение по своим вершинам линию не обрывает и не стирает; шаг назад —
 *   касание вершины перед текущим концом (отменяет последнее ребро);
 *   сброс целиком — кнопка «Очистить»;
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
    closedEdge: null, // ключ ребра, которым замкнута петля (забор), или null
  };
}

/**
 * Попробовать добавить ребро в линию.
 * Возвращает: 'extend' | 'retract' | 'same' | 'repeat' | 'disjoint' | 'cross'
 * | 'limit'
 */
export function editorTryExtend(ed, edge) {
  const n = ed.edges.length;

  // Отмена: ребро равно предпоследнему — откатываем шаг назад
  if (n >= 2 && edgeKey(ed.edges[n - 2]) === edgeKey(edge)) {
    const removed = ed.edges.pop();
    if (removed && edgeKey(removed) === ed.closedEdge) ed.closedEdge = null;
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
  // проложенной части. Исключение — забор (allowLoop): его хвост может
  // коснуться любой уже пройденной вершины — петля замыкается в любом месте,
  // не только конец с началом (остальное остаётся «хвостом» — это допустимо)
  let closing = false;
  if (usedVertices(ed).has(vk(tail))) {
    closing = ed.allowLoop && n >= 3;
    if (!closing) return 'cross';
  }

  // Лимит длины
  if (n >= ed.maxLength) return 'limit';

  ed.edges.push(edge);
  if (closing) ed.closedEdge = edgeKey(edge);
  return 'extend';
}

export function editorClear(ed) {
  ed.edges = [];
  ed.firstVertex = null;
  ed.startPending = null;
  ed.closedEdge = null;
  ed.cleared = true;
}

/**
 * Начало нового жеста рисования: снимает ожидание старта вершины.
 * Разъединение замкнутой петли работает и в том же жесте.
 */
export function editorBeginGesture(ed) {
  ed.startPending = null;
}

/**
 * Замкнут ли забор в петлю: есть замыкающее ребро, и оно ещё в линии.
 * Петля могла замкнуться в любом месте (не только конец с началом): остальная
 * часть линии остаётся «хвостом» — это допустимо.
 */
export function fenceLoopClosed(ed) {
  if (!ed.closedEdge) return false;
  return ed.edges.some((e) => edgeKey(e) === ed.closedEdge);
}

/** Концы линии для отрисовки указателей: [начало, текущий конец] или null. */
export function lineEndpoints(ed) {
  const p = pathVertices(ed);
  if (p.length === 0) return null;
  return [p[0], p[p.length - 1]];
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
 * сетки, поэтому вести её удобно и отмена плавная.
 *
 * - пустая линия: первое касание фиксирует стартовую вершину ('start'),
 *   смежное касание проводит первое ребро ('extend');
 * - вершина не на линии и смежна текущему концу — продолжение ('extend');
 * - вершина — текущий конец — ничего (готовы продолжать);
 * - вершина прямо перед текущим концом — шаг назад ('retract'): отменяет
 *   последнее ребро, линию можно вести обратно;
 * - любая другая вершина линии — забор замыкает петлю ('closed'), если она
 *   смежна текущему концу: замыкать можно не только конец с началом, хвост
 *   от начала до этой вершины остаётся отдельным куском — это допустимо;
 *   остальные касания своих вершин игнорируются: при протяжке к самой себе
 *   линия не обрывается и не стирается (сброс целиком — кнопка «Очистить»).
 *
 * Замкнутая петля: касание концов замыкающего ребра (последней точки петли)
 * разъединяет петлю с конца ('retract') — в том же жесте, без отпускания
 * кнопки; остальные вершины игнорируются. Изменить её можно также кнопкой
 * «Очистить».
 *
 * canExtend(edge) — внешний запрет (например, ребро занято другой линией);
 * при отказе возвращает 'blocked', сообщение ставит сам canExtend.
 */
export function editorPointerStep(ed, vertex, canExtend = () => true) {
  const [vx, vy] = vertex;
  const n = ed.edges.length;

  const tryExtend = (edge) => {
    if (!canExtend(edge)) return 'blocked';
    return editorTryExtend(ed, edge);
  };

  // Линия ещё не начата: первое касание — стартовая вершина
  if (n === 0) {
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

  // Замкнутая петля: касание концов замыкающего ребра (последней точки
  // петли) разъединяет петлю с конца — в том же жесте, без отпускания
  // кнопки; остальные вершины игнорируются
  if (fenceLoopClosed(ed)) {
    const p = pathVertices(ed);
    const i = p.findIndex((q) => q[0] === vx && q[1] === vy);
    if (i === p.length - 1 || i === p.length - 2) {
      const removed = ed.edges.pop();
      if (removed && edgeKey(removed) === ed.closedEdge) ed.closedEdge = null;
      ed.retracted = true;
      return 'retract';
    }
    return null;
  }

  const path = pathVertices(ed);
  const head = path[n];
  const idx = path.findIndex((p) => p[0] === vx && p[1] === vy);

  // Не на линии: продолжаем от текущего конца, если вершина смежна
  if (idx === -1) {
    if (!verticesAdjacent(head, [vx, vy])) return null;
    return tryExtend(edgeBetween(head, [vx, vy]));
  }

  // Вершина прямо перед текущим концом — шаг назад: отменяем последнее
  // ребро, линию можно вести обратно
  if (idx === n - 1) {
    const removed = ed.edges.pop();
    if (removed && edgeKey(removed) === ed.closedEdge) ed.closedEdge = null;
    ed.retracted = true;
    return 'retract';
  }

  // Любая вершина линии: забор замыкает петлю, если вершина смежна текущему
  // концу — замыкать можно не только конец с началом (партия от 26.12.2026);
  // хвост от начала до этой вершины остаётся отдельным куском — это допустимо.
  // Остальные касания своих вершин игнорируются — линия не обрывается
  if (ed.allowLoop && n >= 3 && verticesAdjacent(head, path[idx])) {
    const res = tryExtend(edgeBetween(head, path[idx]));
    if (res === 'extend') return 'closed';
  }
  return null;
}
