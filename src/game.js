// Состояние и правила игры. Чистая логика без DOM.
// Основной процесс: размещение блоков парами по 2 (выбор — низ экрана,
// превью следующей пары — сверху); ход тратится только после успешного
// размещения (GDD §3.3).
// Линии (дорога, река, забор) появляются В ПРОЦЕССЕ игры и ходы не тратят:
// в конфиге уровня (data/level*.json) для каждой линии задан порог
// открытия — число размещённых блоков (afterPlacements). Когда порог
// пройден, линия становится доступна (засечка на баре ходов + кнопка).
// Линии и очки подключаются из src/lines.js и src/scoring.js.
// Область размещения (партия 26.12.2026): каждый ход область, куда можно
// ставить блоки, ограничена. Случайно выбираются ДВА расположения: столбец,
// строка или зона 3×3 — выбираются независимо, повторы возможны (например,
// два столбца, две строки), но полное совпадение запрещено: второе
// расположение перебрасывается, если не добавляет ни одной клетки к первому.
// Зона 3×3 не пересекается с другим раскладом: ни со столбцом, ни со
// строкой, ни со второй зоной. Блоки ставятся только в объединение этих
// двух расположений. Область показывается на поле слегка синим оттенком;
// никаких информативных сообщений нигде не выводится.
// Размещение с подтверждением (партия 26.12.2026): первое нажатие ставит блок
// на поле черновиком — ход не тратится, очки не начисляются; повторное
// нажатие на черновик подтверждает размещение: ход тратится, очки
// начисляются, пара смещается и начинается следующий ход. Черновик помечен
// на поле индикатором подтверждения. Отмена установки — нажатием внизу
// экрана на слот черновика (выбор снимается) или на другой слот (выбор
// переключается на новый блок); никаких сообщений не выводится.

import { createLineEditor, editorTryExtend, editorPointerStep, editorClear, editorBeginGesture, edgeKey, edgeVertices, fenceLoopClosed } from './lines.js';
import { placementScore, buildLineSets } from './scoring.js';

export const LINE_TYPES = ['road', 'river', 'fence'];

// Размер пары элементов, выбираемых игроком
export const PAIR_SIZE = 2;

export function createGameState(level, blocksById, rng = Math.random) {
  const width = level.grid.width;
  const height = level.grid.height;

  const state = {
    width,
    height,
    cells: Array.from({ length: height }, () => Array(width).fill(null)),
    // Очки, данные каждым размещённым блоком (показываются прямо на блоке)
    cellGains: Array.from({ length: height }, () => Array(width).fill(null)),
    movesTotal: level.moves,
    movesLeft: level.moves,
    target: level.targetScore ?? 0,
    score: 0,
    pool: [...level.blockPool],
    pair: [], // текущая пара: два элемента на выбор (нижний лоток)
    nextPair: [], // превью: пара, которая заменяет текущую после размещения
    selectedIndex: null,
    status: 'playing', // 'playing' | 'finished'
    finishReason: null,
    message: null,
    rng,
    placements: 0, // сколько блоков размещено (пороги линий, статистика)
    activeArea: null, // область размещения текущего хода: { parts, mask[y][x] }
    pending: null, // черновик размещения, ждущий подтверждения: { x, y, slot, blockId }

    // Линии: план из конфига уровня (порог открытия — в размещениях)
    linePlan: [], // [{ type, after, maxLength, unlocked, done }], отсортирован по порогу
    activeLine: null, // тип проводимой сейчас линии: 'road' | 'river' | 'fence' | null
    pendingLine: null, // момент открытия линии: её надо провести или пропустить
    linePromptQueue: [], // очередь только что открывшихся линий
    inspect: null, // блок, информацию о котором показывает нижняя панель (по нажатию)
    editors: {}, // { road: editor, river: editor, fence: editor }
    lines: { road: null, river: null }, // подтверждённые дороги/реки (массивы рёбер)
    fences: [], // подтверждённые заборы

    lastGain: null, // { total, x, y } — прирост очков за последний ход (для UI)
  };

  // Начальные блоки из конфигурации уровня
  for (const b of level.initialBlocks ?? []) {
    if (blocksById[b.blockId] && inBounds(state, b.x, b.y) && !state.cells[b.y][b.x]) {
      state.cells[b.y][b.x] = b.blockId;
    }
  }

  // План линий: все доступные типы из конфига, отсортированные по порогу.
  // Редакторы создаются сразу (забор — единственная линия, замыкающая петлю).
  const plan = [];
  for (const type of LINE_TYPES) {
    const cfg = level.lines?.[type];
    if (!cfg?.available) continue;
    plan.push({ type, after: cfg.afterPlacements, maxLength: cfg.maxLength, unlocked: false, done: false });
    state.editors[type] = createLineEditor(cfg.maxLength, {
      allowLoop: type === 'fence',
      width,
      height,
    });
  }
  plan.sort((a, b) => a.after - b.after);
  state.linePlan = plan;

  // Старт: текущая пара и пред-показанная следующая
  state.pair = drawPair(rng, state.pool);
  state.nextPair = drawPair(rng, state.pool);

  // Область размещения первого хода
  ensureActiveArea(state);

  return state;
}

function inBounds(state, x, y) {
  return x >= 0 && y >= 0 && x < state.width && y < state.height;
}

// Пара случайных РАЗНЫХ блоков из пула: два одинаковых блока в паре
// на выбор не встречаются (дегенеративный пул из < PAIR_SIZE видов
// обработан отдельно — там повторы неизбежны)
function drawPair(rng, pool) {
  const unique = [...new Set(pool)];
  if (unique.length < PAIR_SIZE) {
    const p = [];
    for (let i = 0; i < PAIR_SIZE; i++) p.push(pool[Math.floor(rng() * pool.length)]);
    return p;
  }
  // Частичная перестановка Фишера–Йетса видов: первые PAIR_SIZE идут в пару
  const ids = [...unique];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, PAIR_SIZE);
}

/* ---- Область размещения блоков (случайная каждый ход) ---- */

const AREA_ZONE = 3; // размер зоны 3×3
const AREA_PARTS = 2; // сколько расположений выбирается на ход

function emptyAreaMask(state) {
  return Array.from({ length: state.height }, () => Array(state.width).fill(false));
}

function randInt(rng, n) {
  return Math.floor(rng() * n);
}

/**
 * Одно расположение: столбец, строка или зона 3×3. Зона доступна только
 * на поле, где обе стороны не меньше AREA_ZONE; на меньшем поле — лишь
 * столбцы и строки.
 */
function rollPlacement(state) {
  const { width, height, rng } = state;
  const kinds = ['col', 'row'];
  if (width >= AREA_ZONE && height >= AREA_ZONE) kinds.push('zone');
  const kind = kinds[randInt(rng, kinds.length)];
  if (kind === 'col') return { kind: 'col', v: randInt(rng, width) };
  if (kind === 'row') return { kind: 'row', v: randInt(rng, height) };
  return {
    kind: 'zone',
    x: randInt(rng, width - AREA_ZONE + 1),
    y: randInt(rng, height - AREA_ZONE + 1),
  };
}

function fillPart(state, mask, p) {
  if (p.kind === 'col') {
    for (let y = 0; y < state.height; y++) mask[y][p.v] = true;
  } else if (p.kind === 'row') {
    for (let x = 0; x < state.width; x++) mask[p.v][x] = true;
  } else {
    for (let y = p.y; y < p.y + AREA_ZONE; y++) {
      for (let x = p.x; x < p.x + AREA_ZONE; x++) mask[y][x] = true;
    }
  }
}

/** Добавляет ли расположение хотя бы одну клетку, которой ещё нет в маске? */
function addsNewCells(state, mask, p) {
  if (p.kind === 'col') {
    for (let y = 0; y < state.height; y++) if (!mask[y][p.v]) return true;
    return false;
  }
  if (p.kind === 'row') {
    for (let x = 0; x < state.width; x++) if (!mask[p.v][x]) return true;
    return false;
  }
  for (let y = p.y; y < p.y + AREA_ZONE; y++) {
    for (let x = p.x; x < p.x + AREA_ZONE; x++) if (!mask[y][x]) return true;
  }
  return false;
}

/** Пересекаются ли две зоны 3×3? */
function zonesOverlap(a, b) {
  return (
    a.x + AREA_ZONE > b.x &&
    b.x + AREA_ZONE > a.x &&
    a.y + AREA_ZONE > b.y &&
    b.y + AREA_ZONE > a.y
  );
}

/** Пересекается ли расположение p с зоной z? Столбец/строка — по индексу,
 *  вторая зона — по наложению прямоугольников. */
function intersectsZone(p, z) {
  if (p.kind === 'zone') return zonesOverlap(p, z);
  if (p.kind === 'col') return p.v >= z.x && p.v < z.x + AREA_ZONE;
  return p.v >= z.y && p.v < z.y + AREA_ZONE;
}

/** Пересекаются ли два расположения? Ограничение действует только для зон:
 *  столбец со столбцом, строка со строкой и столбец со строкой могут
 *  пересекаться произвольно. */
function partsIntersect(p, q) {
  if (p.kind === 'zone' && q.kind === 'zone') return zonesOverlap(p, q);
  const z = p.kind === 'zone' ? p : q.kind === 'zone' ? q : null;
  if (!z) return false;
  return intersectsZone(z === p ? q : p, z);
}

/**
 * Случайная область размещения текущего хода: AREA_PARTS расположений,
 * выбранных независимо — повторы возможны (например, два столбца или две
 * строки), но полное совпадение запрещено: если расположение не добавляет
 * ни одной клетки к уже отмеченным, оно перебрасывается (до 64 раз).
 * Зона 3×3 не пересекается с другим расположением — ни со столбцом, ни со
 * строкой, ни со второй зоной: расположение перебрасывается, если
 * пересекается с уже выбранным, когда хотя бы одно из них — зона.
 * Блоки ставятся только в объединение расположений.
 * parts — описание каждого расположения (для валидации):
 * { kind: 'col'|'row', v } — столбец/строка; { kind: 'zone', x, y } —
 * зона 3×3 (левый верхний угол).
 */
export function rollActiveArea(state) {
  const mask = emptyAreaMask(state);
  const parts = [];
  for (let i = 0; i < AREA_PARTS; i++) {
    let p = rollPlacement(state);
    for (let j = 0; j < 64; j++) {
      const ok = addsNewCells(state, mask, p) && parts.every((q) => !partsIntersect(p, q));
      if (ok) break;
      p = rollPlacement(state);
    }
    parts.push(p);
    fillPart(state, mask, p);
  }
  state.activeArea = { parts, mask };
}

function hasEmptyInArea(state) {
  const mask = state.activeArea?.mask;
  if (!mask) return true;
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      if (mask[y][x] && !state.cells[y][x]) return true;
    }
  }
  return false;
}

/** Новая область для нового хода: Area без свободных клеток перекраивается. */
function ensureActiveArea(state) {
  for (let i = 0; i < 64; i++) {
    rollActiveArea(state);
    if (hasEmptyInArea(state)) return;
  }
}

/** Можно ли ставить блок в клетку (область размещения текущего хода). */
export function areaAllows(state, x, y) {
  return state.activeArea?.mask?.[y]?.[x] === true;
}

/** Запись плана линий для отрисовки: доступные и уже размещённые. */
export function planEntry(state, type) {
  return state.linePlan.find((p) => p.type === type) ?? null;
}

/** Выбор элемента из пары. Сам выбор ход не тратит (GDD §3.3). */
export function selectSlot(state, index) {
  if (state.status !== 'playing' || state.activeLine) return false;
  if (state.pendingLine) {
    state.message = 'Линия открыта: проведите её или пропустите';
    return false;
  }
  // Пока черновик ждёт подтверждения, выбор слотов закрыт: отмена — своим слотом
  if (state.pending) return false;
  if (!Number.isInteger(index) || index < 0 || index >= PAIR_SIZE) return false;
  state.selectedIndex = index;
  state.inspect = state.pair[index]; // информация о нажатом блоке — внизу
  state.message = null;
  return true;
}

/**
 * Нажатие на слот: выбрать блок, а повторное нажатие на уже выбранный
 * слот — снять выбор (блок уходит из фокуса, панель информации пустеет).
 */
export function toggleSlot(state, index) {
  if (state.status !== 'playing' || state.activeLine) return false;
  if (state.pendingLine) {
    state.message = 'Линия открыта: проведите её или пропустите';
    return false;
  }
  if (!Number.isInteger(index) || index < 0 || index >= PAIR_SIZE) return false;
  // Черновик ждёт подтверждения: нажатие внизу экрана отменяет установку —
  // на слоте черновика (выбор снимается) или на другом слоте (выбор
  // переключается на новый блок)
  if (state.pending) {
    const same = index === state.pending.slot;
    cancelPending(state);
    return same ? true : selectSlot(state, index);
  }
  if (state.selectedIndex === index) {
    state.selectedIndex = null;
    state.inspect = null;
    state.message = null;
    return true;
  }
  return selectSlot(state, index);
}

/**
 * Размещение выбранного блока на свободную клетку с подтверждением:
 * первое нажатие ставит черновик (ход и очки не тратятся), повторное
 * нажатие на черновик подтверждает размещение (GDD §3.3, §3.4): очки
 * начисляются движком из src/scoring.js, текущая пара заменяется
 * пред-показанной следующей, а превью — новой парой; проверяются пороги
 * открытия линий.
 */
export function placeBlock(state, x, y, blocksById) {
  if (state.status !== 'playing') return false;
  if (state.activeLine) {
    state.message = 'Сейчас проводится линия: подтвердите её или отмените';
    return false;
  }
  if (state.pendingLine) {
    state.message = 'Линия открыта: проведите её или пропустите';
    return false;
  }
  if (!inBounds(state, x, y)) return false;
  // Черновик ждёт подтверждения: нажатие на него подтверждает размещение
  // и начинает следующий ход; нажатие в другое место молча игнорируется
  if (state.pending) {
    if (state.pending.x === x && state.pending.y === y) return confirmPending(state, blocksById);
    return false;
  }
  if (state.selectedIndex === null) {
    state.message = 'Сначала выберите один из двух элементов';
    return false;
  }
  if (state.cells[y][x]) {
    state.message = 'Клетка занята — выберите другую';
    return false;
  }
  // Вне области размещения текущего хода — отказ молча (без сообщений)
  if (!areaAllows(state, x, y)) return false;

  // Черновик: блок встаёт на поле, но ход и очки — только после подтверждения
  const blockId = state.pair[state.selectedIndex];
  state.cells[y][x] = blockId;
  state.pending = { x, y, slot: state.selectedIndex, blockId };
  state.message = null;
  return true;
}

/** Отмена черновика: блок уходит обратно в лоток (без сообщений). */
function cancelPending(state) {
  const p = state.pending;
  if (!p) return false;
  state.cells[p.y][p.x] = null;
  state.pending = null;
  state.selectedIndex = null;
  state.inspect = null;
  state.message = null;
  return true;
}

/** Подтверждение черновика: очки, расход хода, сдвиг пары и пороги линий. */
function confirmPending(state, blocksById) {
  const { x, y, blockId } = state.pending;
  state.pending = null;
  state.movesLeft -= 1;
  state.placements += 1;
  state.selectedIndex = null;
  state.inspect = null; // панель информации очищается после размещения
  state.message = null;

  // Очки за размещение по всем пяти механикам (GDD §5)
  const sets = buildLineSets(state);
  const res = placementScore(state.cells, x, y, blocksById[blockId], sets);
  state.score += res.total;
  state.lastGain = { total: res.total, x, y, breakdown: res.breakdown };
  state.cellGains[y][x] = res.total; // очки остаются на блоке (отрисовка)

  // Пара смещается: текущей становится пред-показанная, превью — новая
  state.pair = state.nextPair;
  state.nextPair = drawPair(state.rng, state.pool);

  // Пороги линий: достигли — линия становится доступной; момент открытия
  // встаёт в очередь: блоки будут недоступны, пока линия не проведена/пропущена
  for (const p of state.linePlan) {
    if (!p.done && !p.unlocked && state.placements >= p.after) {
      p.unlocked = true;
      state.linePromptQueue.push(p.type);
    }
  }
  updatePrompt(state);

  if (state.movesLeft <= 0) {
    finish(state, 'Ходы закончились');
  } else if (!hasEmptyCell(state)) {
    // GDD §3.4: поведение при отсутствии свободных клеток уточняется отдельно;
    // принято решение: уровень завершается, как при исчерпании ходов.
    finish(state, 'Свободных клеток не осталось');
  } else {
    // Новый ход — новая область размещения блоков
    ensureActiveArea(state);
  }
  return true;
}

function hasEmptyCell(state) {
  return state.cells.some((row) => row.some((c) => c === null));
}

function finish(state, reason) {
  state.status = 'finished';
  state.finishReason = reason;
}

/** Редактор, с которым сейчас работает игрок (проводимая линия). */
export function currentEditor(state) {
  return state.activeLine ? state.editors[state.activeLine] ?? null : null;
}

/**
 * Момент открытия линии: пока линия не проведена и не пропущена, блоки
 * недоступны для выбора и размещения (требование партии от 20.12.2026).
 */
function updatePrompt(state) {
  if (state.status !== 'playing' || state.pendingLine || state.activeLine) return;
  while (state.linePromptQueue.length) {
    const type = state.linePromptQueue.shift();
    const p = planEntry(state, type);
    if (!p || p.done || !p.unlocked) continue;
    state.pendingLine = type;
    // Линия сразу в фокусе: рисовать можно с момента открытия, не нажимая
    // на карточку выбора
    state.activeLine = type;
    return;
  }
}

/**
 * Пропустить момент открытия линии: блоки снова доступны, а линия
 * остаётся разблокированной. В UI кнопки нет (партия от 20.12.2026):
 * линии проводят с карточки и подтверждают кнопкой справа от неё;
 * функция оставлена в игровом API.
 */
export function skipLinePrompt(state) {
  if (!state.pendingLine) return false;
  state.pendingLine = null;
  state.activeLine = null; // пропуск момента снимает и фокус линии
  state.message = null;
  updatePrompt(state);
  return true;
}

/**
 * Нажатие на занятую клетку: показать информацию о блоке в нижней панели.
 * Повторное нажатие на тот же блок снимает выбор (панель пустеет).
 */
export function inspectCell(state, x, y) {
  if (state.status !== 'playing') return false;
  if (!inBounds(state, x, y)) return false;
  const blockId = state.cells[y][x];
  if (!blockId) return false;
  state.inspect = state.inspect === blockId ? null : blockId;
  state.message = null;
  return true;
}

/**
 * Начать проведение линии: только если она разблокирована порогом
 * и ещё не размещена. Проведение линии ход не тратит.
 */
export function beginLineDrawing(state, type) {
  if (state.status !== 'playing') return false;
  const p = planEntry(state, type);
  if (!p || !p.unlocked || p.done) return false;
  state.activeLine = type;
  state.selectedIndex = null;
  state.message = null;
  return true;
}

/** Отменить проведение линии (линия остаётся доступной позже). */
export function cancelLineDrawing(state) {
  if (!state.activeLine) return false;
  state.activeLine = null;
  state.message = null;
  return true;
}

/** Подтвердить проводимую линию. Ходы не тратятся (в отличие от блоков). */
export function confirmLine(state) {
  const type = state.activeLine;
  if (!type || state.status !== 'playing') return false;
  const ed = state.editors[type];
  if (!ed || ed.edges.length === 0) {
    state.message = 'Сначала проведите линию на поле';
    return false;
  }
  // Одно ребро — слишком рано: линия ещё не готова (кнопка «Подтвердить»
  // в этот момент не подсвечена); отказ молчаливый
  if (ed.edges.length < 2) return false;
  // Забор обязательно замкнут в петлю: открытый забор подтверждается молча —
  // без сообщений и уведомлений (партия от 26.12.2026)
  if (type === 'fence' && !fenceLoopClosed(ed)) return false;
  const edges = ed.edges.map((e) => ({ ...e }));
  if (type === 'fence') state.fences.push(edges);
  else state.lines[type] = edges;
  const p = planEntry(state, type);
  if (p) p.done = true;
  editorClear(ed);
  state.activeLine = null;
  state.pendingLine = null; // момент открытия линии закрыт проведением
  state.message = null;
  updatePrompt(state);
  return true;
}

/** Очистить проводимую линию (кнопка «Очистить», GDD §4.2). */
export function clearCurrentLine(state) {
  const ed = currentEditor(state);
  if (!ed) return false;
  editorClear(ed);
  return true;
}

/** Начало жеста рисования: отложенная вершина и запрет перезапуска сбрасываются. */
export function beginLineGesture(state) {
  const ed = currentEditor(state);
  if (ed) editorBeginGesture(ed);
  return true;
}

/** Сообщения об отказах редактора линий (общие для edge- и vertex-ввода). */
function applyLineResult(state, res) {
  if (res === 'limit') state.message = 'Длина линии исчерпана';
  else if (res === 'cross') state.message = 'Линия не может пересекаться сама с собой';
  else if (
    res === 'extend' ||
    res === 'retract' ||
    res === 'closed' ||
    res === 'start'
  ) {
    state.message = null;
  }
  return res;
}

/**
 * Подтверждённые линии, отличные от type: их рёбра и вершины «поворотов».
 * Правила (GDD §4.2): разные линии могут пересекать друг друга, однако
 * - одно ребро принадлежит только одной линии (наложение запрещено);
 * - линии не могут поворачивать в одной точке: линия «поворачивает»
 *   в вершине, если в ней сходятся её рёбра обеих ориентаций (и
 *   горизонталь, и вертикаль).
 */
function foreignLineInfo(state, type) {
  const edgeKeys = new Set();
  const turns = new Set();
  const analyze = (edges) => {
    const orientations = new Map(); // вершина -> ориентации рёбер этой линии
    for (const e of edges ?? []) {
      edgeKeys.add(edgeKey(e));
      for (const p of edgeVertices(e)) {
        const k = `${p[0]},${p[1]}`;
        if (!orientations.has(k)) orientations.set(k, new Set());
        orientations.get(k).add(e.o);
      }
    }
    for (const [k, os] of orientations) if (os.size > 1) turns.add(k);
  };
  if (type !== 'road') analyze(state.lines.road);
  if (type !== 'river') analyze(state.lines.river);
  for (const f of state.fences) analyze(f); // подтверждённые заборы (текущий — в редакторе)
  return { edgeKeys, turns };
}

/**
 * Причина отказа для нового ребра: 'overlap' | 'turn' | null.
 * 'turn' — текущая линия поворачивает в одной из вершин ребра, и там же
 * поворачивает другая подтверждённая линия.
 */
function lineConflict(state, type, ed, edge) {
  const { edgeKeys, turns } = foreignLineInfo(state, type);
  if (edgeKeys.has(edgeKey(edge))) return 'overlap';
  for (const p of edgeVertices(edge)) {
    const k = `${p[0]},${p[1]}`;
    if (!turns.has(k)) continue;
    // Поворачивает ли текущая линия в этой вершине после добавления ребра?
    const orientations = new Set([edge.o]);
    for (const e2 of ed.edges) {
      for (const q of edgeVertices(e2)) {
        if (q[0] === p[0] && q[1] === p[1]) orientations.add(e2.o);
      }
    }
    if (orientations.size > 1) return 'turn';
  }
  return null;
}

function applyConflictMessage(state, reason) {
  if (reason === 'overlap') state.message = 'Это ребро уже занимает другая линия';
  else if (reason === 'turn') state.message = 'Линии не могут поворачивать в одной точке';
}

/** Продлить/отменить линию конкретным ребром. Возвращает код результата. */
export function extendLine(state, edge) {
  const ed = currentEditor(state);
  if (!ed) return 'none';
  const type = state.activeLine;
  if (type) {
    const reason = lineConflict(state, type, ed, edge);
    if (reason) {
      applyConflictMessage(state, reason);
      return reason;
    }
  }
  return applyLineResult(state, editorTryExtend(ed, edge));
}

/**
 * Вершинный шаг рисования: вершина сетки [vx, vy] под курсором.
 * Линия следует за вершинами (см. editorPointerStep); внешние запреты
 * (наложение рёбер и поворот в одной точке с другой линией) проверяются здесь же.
 */
export function linePointerStep(state, vertex) {
  const ed = currentEditor(state);
  if (!ed) return null;
  const type = state.activeLine;
  if (!type) return null;
  const canExtend = (edge) => {
    const reason = lineConflict(state, type, ed, edge);
    if (reason) {
      applyConflictMessage(state, reason);
      return false;
    }
    return true;
  };
  const res = editorPointerStep(ed, vertex, canExtend);
  if (res === 'blocked') return res; // сообщение уже поставил canExtend
  return applyLineResult(state, res);
}
