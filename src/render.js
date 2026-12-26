// Отрисовка игры на canvas.
// Константы раскладки общие для render() и hitTest(), чтобы клик и картинка
// не разъезжались. Палитра спокойная, без резких цветов (GDD §2.1).
// Положительные очки — зелёным, отрицательные — красным (GDD §2.3).
// Раскладка: сверху — счётчики и превью следующей пары; бар прогресса ходов
// с засечками линий — сразу над полем; снизу — информационная панель о блоке
// и пара выбора.

import { scoreSourceParts } from './scoring.js';
import { fenceLoopClosed, lineEndpoints } from './lines.js';

export const VIEW = { w: 560, h: 910 };

const CELL_MAX = 96; // максимальный размер клетки при масштабировании
const BOARD = { x: 20, y: 214, w: 520, h: 520 }; // зона поля; клетка масштабируется под размер поля
const SLOT = { w: 160, h: 72, gap: 20, y: 830 };
const SLOT_X0 = (VIEW.w - (SLOT.w * 2 + SLOT.gap)) / 2; // два слота по центру
const INFO = { y: 748, h: 70 }; // панель информации: ширина = ширине поля
// Бар прогресса ходов: между карточкой «Далее» и полем; ширина — ровно как
// у игрового поля (x и w берутся из boardRect при отрисовке). Низкий бар,
// над засечками — крупные иконки линий.
const BAR = { y: 184, h: 16 };
// Верхний ряд над полем: блок «Ход» (40% ширины ряда) и карточка
// «Далее» (60%); ряд тянется на ширину игрового поля.
const TOP_ROW = { y: 84, h: 70, gap: 14, moveFrac: 0.4 };

export const COLORS = {
  bg: '#f6f1e7',
  grass: '#a9c98a', // поле — единый зелёный цвет, без шахматной раскладки
  boardEdge: '#8bab67',
  text: '#4f4a3c',
  textDim: '#8a8577',
  panel: '#fffdf7',
  panelEdge: '#ddd5c2',
  accent: '#4a90d9',
  accentBg: '#eaf3fb',
  danger: '#b0564e',
  good: '#4e8f52',
  line: { road: '#c19a6b', river: '#6fa8dc', fence: '#8a6d3b' },
};

// Canvas сам шрифты не загружает: они подгружаются при первом использовании;
// после готовности document.fonts перерисовываем активный экран
const FONT = "'PT Sans', system-ui, 'Segoe UI', Arial, sans-serif";
const LINE_WIDTH = 5; // линия не толще, чем граница между блоками (GDD §4.2)

// Короткие имена линий: карточка момента открытия и засечки на баре
export const LINE_SHORT = { road: 'Дорога', river: 'Река', fence: 'Забор' };
// Глифы линий для засечек на баре ходов и карточки линии
const LINE_GLYPHS = { road: '🛣️', river: '🌊', fence: '🚧' };

// Размер клетки: вписывается в зону поля (поля бывают разных размеров, GDD §7.1)
function cellSize(state) {
  return Math.min(CELL_MAX, Math.floor(Math.min(BOARD.w / state.width, BOARD.h / state.height)));
}

export function boardRect(state) {
  const cell = cellSize(state);
  const w = state.width * cell;
  const h = state.height * cell;
  // Поле центрируется в зоне, чтобы малые поля не прижимались к углу
  return { x: BOARD.x + (BOARD.w - w) / 2, y: BOARD.y + (BOARD.h - h) / 2, w, h, cell };
}

// Прямой прямоугольник: скругления убраны у всех элементов (партия 26.12.2026)
function rect(ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
}

function slotRect(i) {
  return { x: SLOT_X0 + i * (SLOT.w + SLOT.gap), y: SLOT.y, w: SLOT.w, h: SLOT.h };
}

function inRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/** Прямоугольник карточки линии в момент её открытия (центр нижнего пространства). */
export function lineCardRect() {
  return { x: VIEW.w / 2 - SLOT.w / 2, y: SLOT.y, w: SLOT.w, h: SLOT.h };
}

/**
 * Canvas-кнопки проведения линии: «Очистить» — слева от карточки линии,
 * «Подтвердить» — справа (нижней DOM-полосы кнопок больше нет).
 */
export function lineActionRects() {
  const r = lineCardRect();
  const bw = 88;
  return {
    clear: { x: r.x - 10 - bw, y: r.y + 10, w: bw, h: 52 },
    confirm: { x: r.x + r.w + 10, y: r.y + 10, w: bw, h: 52 },
  };
}

/** Определение области клика: lineCard | slot | cell | none */
export function hitTest(px, py, state) {
  const b = boardRect(state);
  if (px >= b.x && px < b.x + b.w && py >= b.y && py < b.y + b.h) {
    return { type: 'cell', x: Math.floor((px - b.x) / b.cell), y: Math.floor((py - b.y) / b.cell) };
  }
  // Проведение линии: «Очистить» слева от карточки, «Подтвердить» — справа
  if (state.status === 'playing' && state.activeLine) {
    const a = lineActionRects();
    if (inRect(px, py, a.confirm)) return { type: 'lineConfirm' };
    if (inRect(px, py, a.clear)) return { type: 'lineClear' };
  }
  // Момент открытия линии: карточка информационная — линия в фокусе с
  // момента открытия, выбирать её не нужно
  if (state.pendingLine && inRect(px, py, lineCardRect())) {
    return { type: 'lineCard' };
  }
  if (state.status === 'playing' && !state.activeLine && !state.pendingLine) {
    for (let i = 0; i < 2; i++) {
      if (inRect(px, py, slotRect(i))) return { type: 'slot', index: i };
    }
  }
  return { type: 'none' };
}

/** Отрисовка кадра. Информация о блоке показывается только по нажатию
 *  (state.inspect), наведение курсора на панель не влияет. */
export function render(ctx, state, blocksById) {
  ctx.clearRect(0, 0, VIEW.w, VIEW.h);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);

  drawTopBar(ctx, state, blocksById);
  drawMoveBar(ctx, state);
  drawBoard(ctx, state);
  drawLines(ctx, state);
  drawBlocks(ctx, state, blocksById);
  drawGain(ctx, state);
  drawTray(ctx, state, blocksById);
}

/** Прямоугольники верхнего ряда: блок «Ход» (40% ширины) и карточка
 *  «Далее» (60%); ряд занимает ширину игрового поля. */
function topRowRects(state) {
  const board = boardRect(state);
  const inner = board.w - TOP_ROW.gap;
  const moveW = Math.round(inner * TOP_ROW.moveFrac);
  return {
    move: { x: board.x, y: TOP_ROW.y, w: moveW, h: TOP_ROW.h },
    next: { x: board.x + moveW + TOP_ROW.gap, y: TOP_ROW.y, w: inner - moveW, h: TOP_ROW.h },
  };
}

function drawTopBar(ctx, state, blocksById) {
  // Очки
  ctx.font = `19px ${FONT}`;
  ctx.fillStyle = COLORS.text;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';
  ctx.fillText(`Очки: ${state.score} / ${state.target}`, VIEW.w - 30, 70);

  const row = topRowRects(state);
  drawMoveCard(ctx, state, row.move);
  drawPreviewCard(ctx, state, blocksById, row.next);
}

/**
 * Блок «Ход»: сверху фраза «Ход:», под ней X/N — какой по счёту это ход (X)
 * из общего числа ходов уровня (N). Текущий ход — тот, что играется сейчас:
 * уже сделано ходов (movesTotal - movesLeft), значит сейчас X = сделано + 1.
 * Когда ходы закончились, показываем последний ход, а не лишний.
 */
function drawMoveCard(ctx, state, r) {
  ctx.fillStyle = COLORS.panel;
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  rect(ctx, r.x, r.y, r.w, r.h);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1;

  const done = state.movesTotal - state.movesLeft;
  const current = Math.min(done + 1, state.movesTotal);

  ctx.fillStyle = COLORS.textDim;
  ctx.font = `13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('Ход:', r.x + r.w / 2, r.y + 20);

  ctx.fillStyle = COLORS.text;
  ctx.font = `24px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(`${current}/${state.movesTotal}`, r.x + r.w / 2, r.y + 46);
  ctx.textBaseline = 'alphabetic';
}

/**
 * Бар прогресса ходов с засечками линий: каждая засечка — линия из конфига
 * уровня; позиция — порог открытия (afterPlacements) среди всех ходов.
 * Границы бара и засечки — одной толщины и одного цвета; засечки не выходят
 * за границу бара. Состояние линии показывает иконка над засечкой: серый —
 * ещё закрыта, синяя — доступна, зелёная — размещена.
 * Ширина бара — ровно как у игрового поля; иконка линии — выше бара,
 * по центру своей засечки.
 */
function drawMoveBar(ctx, state) {
  const board = boardRect(state);
  ctx.fillStyle = COLORS.panel;
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  rect(ctx, board.x, BAR.y, board.w, BAR.h);
  ctx.fill();
  ctx.stroke();

  const used = state.movesTotal - state.movesLeft;
  const frac = state.movesTotal > 0 ? Math.min(1, used / state.movesTotal) : 0;
  if (frac > 0) {
    ctx.fillStyle = COLORS.accent;
    rect(ctx, board.x, BAR.y, Math.max(BAR.h, board.w * frac), BAR.h);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const p of state.linePlan) {
    if (!state.movesTotal) continue;
    const x = board.x + (Math.min(p.after, state.movesTotal) / state.movesTotal) * board.w;
    // Засечка: та же толщина и цвет, что и граница бара; не выходит за его
    // границу (внутренний отступ на половину обводки)
    ctx.strokeStyle = COLORS.panelEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, BAR.y + 1);
    ctx.lineTo(x, BAR.y + BAR.h - 1);
    ctx.stroke();
    // Иконка линии: крупная, выше бара, по центру своей засечки; цвет —
    // состояние линии (серый/синий/зелёный)
    ctx.fillStyle = p.done ? COLORS.good : p.unlocked ? COLORS.accent : COLORS.textDim;
    ctx.font = `18px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(LINE_GLYPHS[p.type] ?? '', x, BAR.y - 11);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.lineWidth = 1;
}

/**
 * Превью следующей пары (GDD §3.3): карточка «Далее» — 60% верхнего ряда;
 * надпись по центру, под ней два блока с подписями под иконками.
 */
function drawPreviewCard(ctx, state, blocksById, r) {
  const a = blocksById[state.nextPair[0]];
  const b = blocksById[state.nextPair[1]];
  if (!a || !b) return;
  const cardX = r.x;
  const cardW = r.w;
  const cardH = r.h;
  const cardY = r.y;
  ctx.fillStyle = COLORS.panel;
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  rect(ctx, cardX, cardY, cardW, cardH);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1;

  // Надпись по центру карточки
  ctx.fillStyle = COLORS.textDim;
  ctx.font = `13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('Далее:', cardX + cardW / 2, cardY + 20);

  // Два блока: иконка и подпись под ней
  const cols = [cardX + cardW * 0.3, cardX + cardW * 0.7];
  const blocks = [a, b];
  for (let i = 0; i < 2; i++) {
    const block = blocks[i];
    const cx = cols[i];
    ctx.fillStyle = COLORS.text;
    ctx.font = `24px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(block.glyph, cx, cardY + 42);
    ctx.font = `12px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(block.name, cx, cardY + 64);
  }
}

function drawBoard(ctx, state) {
  const b = boardRect(state);
  // Рамка поля
  ctx.fillStyle = COLORS.boardEdge;
  rect(ctx, b.x - 6, b.y - 6, b.w + 12, b.h + 12);
  ctx.fill();

  // Клетки: всё поле залито одним зелёным цветом
  ctx.fillStyle = COLORS.grass;
  ctx.fillRect(b.x, b.y, b.w, b.h);

  // Область размещения текущего хода: слегка синие плитки внутри клеток
  // (без сообщений). Плитка почти на всю клетку, но не доходит до границ —
  // цвета не пересекаются: между соседними клетками остаётся просвет травы.
  // Пока открыт момент линии или линия conductingется, блоки не размещаются
  // — синяя область не подсвечивается, чтобы не вводить в заблуждение
  const area =
    state.activeLine || state.pendingLine ? null : state.activeArea?.mask;
  if (area) {
    // Плитка закрывает 90% стороны клетки: отступ 5% с каждой стороны,
    // между соседними клетками остаётся просвет травы (10% клетки)
    const pad = Math.max(1, Math.round(b.cell * 0.05));
    const size = b.cell - pad * 2;
    ctx.fillStyle = 'rgba(74, 144, 217, 0.22)';
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        if (area[y][x]) {
          ctx.fillRect(b.x + x * b.cell + pad, b.y + y * b.cell + pad, size, size);
        }
      }
    }
  }

  // Тонкая сетка клеток
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < state.width; i++) {
    const x = b.x + i * b.cell;
    ctx.moveTo(x, b.y);
    ctx.lineTo(x, b.y + b.h);
  }
  for (let i = 1; i < state.height; i++) {
    const y = b.y + i * b.cell;
    ctx.moveTo(b.x, y);
    ctx.lineTo(b.x + b.w, y);
  }
  ctx.stroke();
}

// Линии рисуются по рёбрам клеток тонким штрихом (GDD §4.2)
function drawLines(ctx, state) {
  const b = boardRect(state);
  const cell = b.cell;
  const toXY = (e) =>
    e.o === 'h'
      ? [
          [b.x + e.x * cell, b.y + e.y * cell],
          [b.x + (e.x + 1) * cell, b.y + e.y * cell],
        ]
      : [
          [b.x + e.x * cell, b.y + e.y * cell],
          [b.x + e.x * cell, b.y + (e.y + 1) * cell],
        ];

  const stroke = (edges, color, alpha = 1) => {
    if (!edges || edges.length === 0) return;
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = Math.max(3, Math.round((LINE_WIDTH * cell) / 48));
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const e of edges) {
      const [p, q] = toXY(e);
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  stroke(state.lines.road, COLORS.line.road);
  stroke(state.lines.river, COLORS.line.river);
  for (const f of state.fences) stroke(f, COLORS.line.fence);

  // Текущая проводимая линия (полупрозрачно)
  const ed = state.activeLine ? state.editors[state.activeLine] : null;
  if (ed) {
    stroke(ed.edges, COLORS.line[state.activeLine], 0.75);
    // Указатели концов: начало — белая точка с цветным кольцом, конец —
    // цветная точка с белой обводкой; видно, где линия началась и куда
    // продолжится, если вести дальше
    const ends = lineEndpoints(ed);
    if (ends) {
      const color = COLORS.line[state.activeLine];
      const r = Math.max(3.5, Math.round(cell * 0.11));
      const dot = (v, fill, ring, ringWidth) => {
        ctx.beginPath();
        ctx.arc(b.x + v[0] * cell, b.y + v[1] * cell, r, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        if (ring) {
          ctx.strokeStyle = ring;
          ctx.lineWidth = ringWidth;
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      };
      dot(ends[0], '#ffffff', color, 2.5); // начало
      dot(ends[1], color, '#ffffff', 2); // текущий конец
    }
  }
}

function drawBlocks(ctx, state, blocksById) {
  const b = boardRect(state);
  const cell = b.cell;
  const pad = Math.round(cell * 0.1);
  const glyphPx = Math.round(cell * 0.54);
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      const blockId = state.cells[y][x];
      if (!blockId) continue;
      const block = blocksById[blockId];
      const px = b.x + x * cell;
      const py = b.y + y * cell;
      // Блок: цветная подложка цвета блока + глиф (2D-представление до 3D-фичи)
      ctx.fillStyle = block.color;
      rect(ctx, px + pad, py + pad, cell - pad * 2, cell - pad * 2);
      ctx.fill();
      ctx.font = `${glyphPx}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(block.glyph, px + cell / 2, py + cell / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      // Очки, данные блоком за размещение: в правом нижнем углу блока
      const gain = state.cellGains?.[y]?.[x];
      if (gain !== null && gain !== undefined) {
        const label = gain > 0 ? `+${gain}` : '0';
        ctx.font = `bold ${Math.max(11, Math.round(cell * 0.2))}px ${FONT}`;
        ctx.textAlign = 'right';
        // Белая обводка: метка читается на любой подложке блока
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.strokeText(label, px + cell - pad - 3, py + cell - pad - 4);
        ctx.fillStyle = gain > 0 ? COLORS.good : COLORS.textDim;
        ctx.fillText(label, px + cell - pad - 3, py + cell - pad - 4);
        ctx.lineWidth = 1;
      }
      // Черновик, ждущий подтверждения: пунктирная рамка клетки и значок
      // с галочкой над блоком — без сообщений и анимаций
      if (state.pending && state.pending.x === x && state.pending.y === y) {
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
        const s = Math.max(14, Math.round(cell * 0.36));
        const bx = px + cell / 2 - s / 2;
        const by = py - Math.round(s / 2); // значок наполовину над верхней гранью блока
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(bx, by, s, s);
        // Галочка штрихами: не зависит от доступности глифов в шрифте
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2, Math.round(s * 0.16));
        ctx.beginPath();
        ctx.moveTo(bx + s * 0.26, by + s * 0.52);
        ctx.lineTo(bx + s * 0.44, by + s * 0.7);
        ctx.lineTo(bx + s * 0.76, by + s * 0.32);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
  }
}

// Прирост очков за последний ход: зелёный +N / красный -N (GDD §2.3)
function drawGain(ctx, state) {
  if (!state.lastGain || state.lastGain.total === 0) return;
  const b = boardRect(state);
  const px = b.x + state.lastGain.x * b.cell + b.cell / 2;
  const v = state.lastGain.total;
  const fontPx = Math.round(b.cell * 0.375);
  let py = b.y + state.lastGain.y * b.cell - Math.round(b.cell * 0.125);
  // Верхний ряд: +N не заходит под блок «Ход»/карточку «Далее» — рисуем внутри клетки
  if (py - fontPx < TOP_ROW.y + TOP_ROW.h + 2) {
    py = b.y + (state.lastGain.y + 1) * b.cell - Math.round(b.cell * 0.12);
  }
  const label = `${v > 0 ? '+' : ''}${v}`;
  ctx.font = `bold ${fontPx}px ${FONT}`;
  ctx.textAlign = 'center';
  // Белая обводка: +N читается и на фоне поля, и на цветной подложке блока
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.strokeText(label, px, py);
  ctx.fillStyle = v > 0 ? COLORS.good : COLORS.danger;
  ctx.fillText(label, px, py);
  ctx.lineWidth = 1;
}

/**
 * Нижнее пространство: панель информации (о нажатом блоке или состоянии
 * линии) + пара элементов выбора.
 */
function drawTray(ctx, state, blocksById) {
  drawInfoPanel(ctx, state, blocksById);

  // Проведение линии: выбранная карточка + кнопки «Подтвердить»/«Очистить»
  // справа от неё; повторное нажатие на карточку снимает выбор
  if (state.activeLine) {
    drawLineCard(ctx, state.activeLine, true);
    drawLineActionButtons(ctx, state);
    return;
  }

  // Момент открытия линии: линия показывается как единственный элемент —
  // одна карточка по центру вместо пары выбора; нажатие выбирает её
  if (state.pendingLine) {
    drawLineCard(ctx, state.pendingLine, false);
    return;
  }

  const active = state.status === 'playing' && !state.activeLine;
  for (let i = 0; i < 2; i++) {
    const r = slotRect(i);
    const selected = active && state.selectedIndex === i;
    ctx.globalAlpha = active ? 1 : 0.35;
    ctx.fillStyle = selected ? COLORS.accentBg : COLORS.panel;
    ctx.strokeStyle = selected ? COLORS.accent : COLORS.panelEdge;
    ctx.lineWidth = selected ? 3 : 1.5;
    rect(ctx, r.x, r.y, r.w, r.h);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1;

    const block = blocksById[state.pair[i]];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `28px ${FONT}`;
    ctx.fillText(block.glyph, r.x + r.w / 2, r.y + 27);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = COLORS.text;
    ctx.font = `15px ${FONT}`;
    ctx.fillText(block.name, r.x + r.w / 2, r.y + 58);
    ctx.globalAlpha = 1;
  }
}

/**
 * Карточка линии в момент её открытия: единственный элемент нижнего
 * пространства. Нажатие выбирает её так же, как блок в слоте: повторное
 * нажатие снимает выбор, выбранный карточкой линии проводят на поле.
 */
function drawLineCard(ctx, type, selected) {
  const r = lineCardRect();
  ctx.fillStyle = selected ? COLORS.accentBg : COLORS.panel;
  ctx.strokeStyle = selected ? COLORS.accent : COLORS.panelEdge;
  ctx.lineWidth = selected ? 3 : 1.5;
  rect(ctx, r.x, r.y, r.w, r.h);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `28px ${FONT}`;
  ctx.fillText(LINE_GLYPHS[type] ?? '➖', r.x + r.w / 2, r.y + 27);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = selected ? COLORS.accent : COLORS.text;
  ctx.font = `15px ${FONT}`;
  ctx.fillText(LINE_SHORT[type] ?? '', r.x + r.w / 2, r.y + 58);
}

/**
 * Кнопки проведения линии на canvas: «Очистить» слева от карточки линии и
 * «Подтвердить» справа. «Подтвердить» подсвечена акцентом только когда
 * подтверждение возможно — линия нарисована как минимум из двух рёбер (одно
 * ребро — слишком рано) и забор замкнут в петлю; иначе кнопка рисуется
 * нейтральным неактивным видом. Кнопка «Пропустить» убрана: линия проведения
 * обязательна, пока не подтверждена (партия от 20.12.2026).
 */
function drawLineActionButtons(ctx, state) {
  const a = lineActionRects();
  const ed = state.activeLine ? state.editors[state.activeLine] : null;
  const canConfirm = Boolean(
    ed &&
      ed.edges.length >= 2 &&
      (state.activeLine !== 'fence' || fenceLoopClosed(ed)),
  );
  const defs = [
    { r: a.confirm, label: 'Подтвердить', accent: canConfirm, dim: !canConfirm },
    { r: a.clear, label: 'Очистить', accent: false, dim: false },
  ];
  for (const d of defs) {
    ctx.fillStyle = d.accent ? COLORS.accentBg : COLORS.panel;
    ctx.strokeStyle = d.accent ? COLORS.accent : COLORS.panelEdge;
    ctx.lineWidth = 1.5;
    rect(ctx, d.r.x, d.r.y, d.r.w, d.r.h);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = d.accent ? COLORS.accent : d.dim ? COLORS.textDim : COLORS.text;
    ctx.fillText(d.label, d.r.x + d.r.w / 2, d.r.y + d.r.h / 2);
    ctx.textBaseline = 'alphabetic';
  }
}

/**
 * Панель информации: иконка слева, название по центру справа, под названием
 * — описание очков. Рисуется только когда есть что показать: проводимая
 * линия или нажатый блок. Нет блока — нет границ и панели.
 */
function drawInfoPanel(ctx, state, blocksById) {
  let icon = null;
  let name = '';
  let desc = '';
  if (state.activeLine) {
    const ed = state.editors[state.activeLine];
    icon = LINE_GLYPHS[state.activeLine];
    name = LINE_SHORT[state.activeLine];
    desc = `длина ${ed.edges.length}/${ed.maxLength}`;
  } else if (state.inspect) {
    const block = blocksById[state.inspect];
    if (block) {
      const parts = scoreSourceParts(block);
      icon = block.glyph;
      name = block.name;
      desc = parts ? `${parts.value} ${parts.rest}` : '';
    }
  }
  if (!icon && !name) return; // блока нет — панель не рисуем

  // Панель по ширине как поле, по высоте как карточки выбора
  const b = boardRect(state);
  const r = { x: b.x, y: INFO.y, w: b.w, h: INFO.h };
  ctx.fillStyle = COLORS.panel;
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1.5;
  rect(ctx, r.x, r.y, r.w, r.h);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1;

  // Иконка слева
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `30px ${FONT}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(icon, r.x + 34, r.y + r.h / 2);

  // Название по центру правой части, под названием — описание очков
  const cx = r.x + 68 + (r.w - 68) / 2;
  ctx.font = `16px ${FONT}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(name, cx, r.y + 28);
  if (desc) {
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = COLORS.textDim;
    const maxW = r.w - 80;
    if (ctx.measureText(desc).width > maxW) {
      let d = desc;
      while (d.length > 10 && ctx.measureText(`${d}…`).width > maxW) d = d.slice(0, -1);
      desc = `${d}…`;
    }
    ctx.fillText(desc, cx, r.y + 51);
  }
  ctx.textBaseline = 'alphabetic';
}
