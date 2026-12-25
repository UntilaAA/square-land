// Движок начисления очков (Этап 3 «Очки», GDD §5).
//
// Правило подсчёта (решение разработчика): у каждого блока РОВНО ОДИН
// источник очков — механика и значение (2–7) зафиксированы в каталоге
// data/blocks.json (поле scoreSource) и проверяются при загрузке (data.js).
// За размещение начисляются очки только по этому источнику.
//
// Механики: соседство (8 напр.), соприкосновение (4 напр.), interaction с
// линиями (дорога/река/забор), группа одинаковых блоков (4-связная),
// ряд/столбец.
//
// Очки начисляются за РАЗМЕЩЁННЫЙ блок по итоговому состоянию поля
// (GDD §3.3, шаг 7): значение источника = прирост за ход.

import { cellEdges, edgeKey } from './lines.js';

const N8 = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];
const N4 = [
  [0, -1], [0, 1], [-1, 0], [1, 0],
];

/** Все возможные источники очков (GDD §5). */
export const SCORE_MECHANICS = [
  'neighbor8',
  'neighbor4',
  'line_road',
  'line_river',
  'line_fence',
  'groupBonus',
  'rowColumn',
];

export const SCORE_VALUE_MIN = 2;
export const SCORE_VALUE_MAX = 7;

const MECHANIC_HINTS = {
  neighbor8: 'за каждого из 8 соседних блоков',
  neighbor4: 'за каждый блок рядом по вертикали или горизонтали',
  line_road: 'за соприкосновение с дорогой',
  line_river: 'за соприкосновение с рекой',
  line_fence: 'за соприкосновение с забором',
  groupBonus: 'за группу из двух и более одинаковых блоков',
  rowColumn: 'за каждый блок в том же ряду или столбце',
};

/**
 * Части описания источника очков: значение («+5») и текст механики.
 * Нужно, чтобы зелёным красилось только значение, а остальной текст
 * оставался обычного цвета.
 */
export function scoreSourceParts(block) {
  const src = block?.scoreSource;
  if (!src) return null;
  return { value: `+${src.value}`, rest: MECHANIC_HINTS[src.mechanic] ?? src.mechanic };
}

/** Человекочитаемое описание источника блока: «+5 за группу из двух и более одинаковых блоков». */
export function describeScoreSource(block) {
  const p = scoreSourceParts(block);
  return p ? `${p.value} ${p.rest}` : '';
}

function hasBlock(cells, x, y) {
  return y >= 0 && y < cells.length && x >= 0 && x < cells[0].length && cells[y][x] !== null;
}

// §5.1 Соседство по всем 8 направлениям
export function countNeighbors8(cells, x, y) {
  let n = 0;
  for (const [dx, dy] of N8) if (hasBlock(cells, x + dx, y + dy)) n++;
  return n;
}

// §5.2 Соприкосновение по 4 направлениям
export function countNeighbors4(cells, x, y) {
  let n = 0;
  for (const [dx, dy] of N4) if (hasBlock(cells, x + dx, y + dy)) n++;
  return n;
}

// §5.4 Размер 4-связной группы ЛЮБЫХ блоков, содержащей клетку (x, y);
// диагонали не объединяют
export function groupSize(cells, x, y) {
  const h = cells.length;
  const w = cells[0].length;
  const seen = new Set([`${x},${y}`]);
  const stack = [[x, y]];
  let size = 0;
  while (stack.length) {
    const [cx, cy] = stack.pop();
    size++;
    for (const [dx, dy] of N4) {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (seen.has(k) || cells[ny][nx] === null) continue;
      seen.add(k);
      stack.push([nx, ny]);
    }
  }
  return size;
}

// Размер 4-связной группы из ОДИНАКОВЫХ блоков (blockId), содержащей (x, y).
// 0, если клетка (x, y) занята не этим блоком.
export function groupSizeSame(cells, x, y, blockId) {
  const h = cells.length;
  const w = cells[0]?.length ?? 0;
  if (!blockId || x < 0 || y < 0 || x >= w || y >= h || cells[y][x] !== blockId) return 0;
  const seen = new Set([`${x},${y}`]);
  const stack = [[x, y]];
  let size = 0;
  while (stack.length) {
    const [cx, cy] = stack.pop();
    size++;
    for (const [dx, dy] of N4) {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (seen.has(k) || cells[ny][nx] !== blockId) continue;
      seen.add(k);
      stack.push([nx, ny]);
    }
  }
  return size;
}

// §5.5 Сколько ДРУГИХ блоков в том же ряду и столбце (расстояние не важно,
// посторонние объекты подсчёт не прерывают)
export function rowCountColCount(cells, x, y) {
  const w = cells[0].length;
  const h = cells.length;
  let n = 0;
  for (let i = 0; i < w; i++) if (i !== x && cells[y][i] !== null) n++;
  for (let j = 0; j < h; j++) if (j !== y && cells[j][x] !== null) n++;
  return n;
}

// Индексы рёбер линий по типам для быстрых проверок соприкосновения
export function buildLineSets(state) {
  const sets = { road: new Set(), river: new Set(), fence: new Set() };
  const add = (type, edges) => {
    if (!edges) return;
    for (const e of edges) sets[type].add(edgeKey(e));
  };
  add('road', state.lines?.road);
  add('river', state.lines?.river);
  for (const f of state.fences ?? []) add('fence', f);
  return sets;
}

// §5.3 Касается ли клетка (x, y) линии данного типа (хотя бы одно из 4 рёбер)
export function touchesLine(lineSets, type, x, y) {
  const set = lineSets[type];
  if (!set || set.size === 0) return false;
  return cellEdges(x, y).some((e) => set.has(edgeKey(e)));
}

/**
 * Подсчёт очков за только что размещённый блок в клетку (x, y).
 * Начисляется только по единственному источнику блока (block.scoreSource).
 * @param cells поле (cells[y][x] = blockId | null)
 * @param blockDef блок из data/blocks.json с полем scoreSource
 * @param lineSets индексы линий из buildLineSets
 * @returns {{ total: number, breakdown: Object, group: number }}
 */
export function placementScore(cells, x, y, blockDef, lineSets) {
  const breakdown = {};
  let total = 0;
  const src = blockDef?.scoreSource;
  if (src) {
    const v = src.value ?? 0;
    switch (src.mechanic) {
      case 'neighbor8':
        total = v * countNeighbors8(cells, x, y);
        break;
      case 'neighbor4':
        total = v * countNeighbors4(cells, x, y);
        break;
      case 'line_road':
        total = touchesLine(lineSets, 'road', x, y) ? v : 0;
        break;
      case 'line_river':
        total = touchesLine(lineSets, 'river', x, y) ? v : 0;
        break;
      case 'line_fence':
        total = touchesLine(lineSets, 'fence', x, y) ? v : 0;
        break;
      case 'groupBonus':
        total = groupSizeSame(cells, x, y, blockDef.id) >= 2 ? v : 0;
        break;
      case 'rowColumn':
        total = v * rowCountColCount(cells, x, y);
        break;
      default:
        total = 0;
    }
    breakdown[src.mechanic] = total;
  }
  const group = groupSize(cells, x, y);
  return { total, breakdown, group };
}
