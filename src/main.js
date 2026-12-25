// Точка входа: связывает экраны (DOM), игровой экран (canvas) и
// сохранение прогресса (GDD §6).
//
// Экраны: menu → levels → game.

import { loadData } from './data.js';
import {
  LEVEL_IDS,
  loadLevel,
  loadProgress,
  recordResult,
  isUnlocked,
  nextLevelId,
} from './levels.js';
import { createGameState, beginLineDrawing, confirmLine, cancelLineDrawing, clearCurrentLine, inspectCell, linePointerStep, beginLineGesture, toggleSlot, placeBlock } from './game.js';
import { VIEW, render, hitTest, boardRect } from './render.js';
import { nearestVertex } from './lines.js';
import { attachInput } from './input.js';
import { showScreen, renderLevelList, showEndOverlay, hideEndOverlay } from './screens.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

/* ---- Кнопки-иконки в углах поля ---- */

// Иконки — DOM-элементы фиксированного размера, а содержимое canvas
// масштабируется: размер кнопок подстраивается под масштаб поля, чтобы
// они занимали один и тот же угол и не накрывали текст верхней панели
const iconButtons = [
  document.getElementById('btn-game-menu'),
  document.getElementById('btn-game-restart'),
];

function fitIconButtons() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const scale = rect.width / VIEW.w;
  const size = Math.max(28, Math.round(40 * scale));
  const offset = Math.round(10 * scale);
  const iconPx = Math.round((size / 40) * 20);
  for (const b of iconButtons) {
    b.style.width = `${size}px`;
    b.style.height = `${size}px`;
    b.style.top = `${offset}px`;
    const svg = b.querySelector('svg');
    if (svg) {
      svg.style.width = `${iconPx}px`;
      svg.style.height = `${iconPx}px`;
    }
  }
  iconButtons[0].style.left = `${offset}px`;
  iconButtons[1].style.right = `${offset}px`;
}

window.addEventListener('resize', fitIconButtons);

let blocksById = null;
let levels = null;
let progress = loadProgress();
let game = null; // { level, state }

/* ---- Роутинг экранов ---- */

function goMenu() {
  game = null;
  hideEndOverlay();
  showScreen('menu');
}

function goLevels() {
  game = null;
  hideEndOverlay();
  renderLevelList(
    levels.map((level, i) => {
      // Канонический id уровня — имя файла (data/<id>.json); поле id внутри
      // JSON может отличаться («level_1») и используется только как название.
      const id = LEVEL_IDS[i];
      return {
        level,
        levelId: id,
        unlocked: isUnlocked(id, progress),
        completed: Boolean(progress[id]?.completed),
        best: progress[id]?.best ?? 0,
      };
    }),
    (levelId) => startLevel(levelId),
  );
  showScreen('levels');
}

async function startLevel(levelId) {
  hideEndOverlay();
  const level = await loadLevel(levelId, blocksById);
  game = { level, levelId, state: createGameState(level, blocksById) };
  showScreen('game');
  update();
}

/* ---- Игровой цикл ---- */

function activeState() {
  return game?.state ?? null;
}

function update() {
  const s = activeState();
  if (!s) return;
  fitIconButtons();
  render(ctx, s, blocksById);
  if (s.status === 'finished') onFinished(s);
}

function onFinished(s) {
  const won = s.score >= s.target;
  recordResult(progress, game.levelId, s.score, won);
  const nextId = nextLevelId(game.levelId);
  showEndOverlay({
    won,
    score: s.score,
    target: s.target,
    hasNext: Boolean(nextId),
    onRestart: () => startLevel(game.levelId),
    onNext: () => nextId && startLevel(nextId),
  });
}

/* ---- Ввод ---- */

// Последняя точка рисования: между двумя событиями указателя интерполируем
// путь, чтобы быстрый drag не «проскакивал» вершины сетки
let lastDrawPt = null;

const input = attachInput(canvas, {
  gestureStart: () => {
    lastDrawPt = null;
    const s = activeState();
    if (s) beginLineGesture(s);
  },
  isDrawing: (x, y) => {
    const s = activeState();
    if (!s || s.status !== 'playing') return false;
    // Рисование линии начинается только нажатием на поле: тапы по карточке
    // линии (выбор/снятие выбора) не должны превращаться в жест рисования
    const b = boardRect(s);
    const onBoard = x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
    if (!onBoard) return false;
    // Линия выбрана (кнопка «Проложить/Провести/Поставить» или карточка момента)
    return Boolean(s.activeLine) && Boolean(s.editors[s.activeLine]);
  },
  drawAt: (x, y) => {
    const s = activeState();
    const board = boardRect(s);
    const cell = board.w / s.width;
    const from = lastDrawPt ?? { x, y };
    // Линия ведётся «вершина за вершиной»: каждое событие указателя
    // разбивается на шаги меньше четверти клетки, и каждая ближайшая
    // вершина обрабатывается (продление, обрезка, замыкание петли).
    const dist = Math.hypot(x - from.x, y - from.y);
    const steps = Math.min(96, Math.max(1, Math.ceil(dist / (cell * 0.25))));
    for (let i = 1; i <= steps; i++) {
      const sx = from.x + ((x - from.x) * i) / steps;
      const sy = from.y + ((y - from.y) * i) / steps;
      const v = nearestVertex(sx, sy, board, cell);
      if (v) linePointerStep(s, v);
    }
    lastDrawPt = { x, y };
    update();
  },
  tap: (x, y) => {
    const s = activeState();
    if (!s || s.status !== 'playing') return;
    const hit = hitTest(x, y, s);
    if (hit.type === 'slot') {
      // Повторное нажатие на выбранный слот снимает выбор
      toggleSlot(s, hit.index);
    } else if (hit.type === 'lineCard') {
      // Момент линии: карточка нажимается как блок — выбор и повторное
      // нажатие снимают выбор; выбранную линию проводят на поле
      if (s.activeLine === s.pendingLine) cancelLineDrawing(s);
      else beginLineDrawing(s, s.pendingLine);
    } else if (hit.type === 'lineConfirm') {
      // Canvas-кнопка справа от карточки: подтвердить проведённую линию
      if (confirmLine(s)) input.resetDrawing();
    } else if (hit.type === 'lineClear') {
      // Canvas-кнопка справа от карточки: очистить проводимую линию
      clearCurrentLine(s);
    } else if (hit.type === 'cell') {
      // Пустая клетка с выбранным блоком — размещение; занятая — нажатие
      // на блок показывает его информацию в нижней панели
      if (!placeBlock(s, hit.x, hit.y, blocksById)) inspectCell(s, hit.x, hit.y);
    }
    update();
  },
});

/* ---- Кнопки экранов ---- */

document.getElementById('btn-play').addEventListener('click', goLevels);
document.getElementById('btn-levels-back').addEventListener('click', goMenu);
document.getElementById('btn-game-menu').addEventListener('click', goMenu);
document.getElementById('btn-game-restart').addEventListener('click', () => startLevel(game.levelId));

/* ---- Старт ---- */

const blocksCache = await loadData();
blocksById = blocksCache.blocksById;
levels = await Promise.all(LEVEL_IDS.map((id) => loadLevel(id, blocksById)));
goMenu();

// Canvas сам шрифты не загружает: они подгружаются при первом использовании
document.fonts.ready.then(() => update()).catch(() => {});

// Отладочный хук для автотестов в браузере (Playwright)
window.__squareLand = { getState: activeState };
