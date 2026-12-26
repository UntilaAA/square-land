// Смоук-тест логики игры (npm test через tests/run.mjs).
// Проверяет пары элементов и превью, размещение и ходы, план линий и
// открытие по порогам (afterPlacements), правила линий, заборы и начисление
// очков по GDD v2 §3–§5.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const game = await import('../src/game.js');
const { placementScore } = await import('../src/scoring.js');
const {
  createGameState,
  selectSlot,
  toggleSlot,
  placeBlock,
  beginLineDrawing,
  cancelLineDrawing,
  confirmLine,
  clearCurrentLine,
  skipLinePrompt,
  inspectCell,
  extendLine,
  linePointerStep,
} = game;

const level = JSON.parse(readFileSync(new URL('../data/level1.json', import.meta.url), 'utf8'));
const blocks = JSON.parse(readFileSync(new URL('../data/blocks.json', import.meta.url), 'utf8'));
const blocksById = Object.fromEntries(blocks.blocks.map((b) => [b.id, b]));

// В каталоге источники очков блоков зафиксированы (scoreSource в blocks.json);
// в тестах подменяем их известными детерминированными, чтобы проверки были
// воспроизводимыми
const TEST_SOURCES = {
  house: { mechanic: 'neighbor8', value: 1 },
  tree: { mechanic: 'groupBonus', value: 3 },
  flower: { mechanic: 'rowColumn', value: 3 },
  sheep: { mechanic: 'line_fence', value: 5 },
  duck: { mechanic: 'line_river', value: 5 },
};
for (const b of blocks.blocks) b.scoreSource = TEST_SOURCES[b.id];

// Детерминированный псевдослучайный генератор — воспроизводимость тестов
let seed = 42;
const rng = () => {
  seed = (seed * 1103515245 + 12345) % 2 ** 31;
  return seed / 2 ** 31;
};

const newGame = (lvl = level) => createGameState(lvl, blocksById, rng);

// Симуляция достижения порога: линия разблокирована (для тестов правил линий)
const unlock = (s, type) => {
  const p = s.linePlan.find((q) => q.type === type);
  assert.ok(p, `линия "${type}" есть в плане`);
  p.unlocked = true;
};

// Первая свободная клетка в текущей области размещения и размещение в неё (ход тратится)
const firstEmpty = (s) => {
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) if (!s.cells[y][x] && game.areaAllows(s, x, y)) return [x, y];
  }
  return null;
};
const placeNext = (s, [x, y]) => {
  assert.equal(selectSlot(s, 0), true);
  assert.equal(placeBlock(s, x, y, blocksById), true);
  assert.ok(s.pending, 'блок поставлен черновиком');
  assert.equal(placeBlock(s, x, y, blocksById), true); // подтверждение
  assert.equal(s.pending, null);
};

// Задать область размещения конкретными клетками (тесты с известной геометрией)
const setArea = (s, cells) => {
  s.activeArea.mask = s.activeArea.mask.map((row) => row.map(() => false));
  for (const [x, y] of cells) s.activeArea.mask[y][x] = true;
};

// 1. Начальное состояние: поле 9×9, пара + превью, план линий из конфига
{
  const s = newGame();
  assert.equal(s.width, 9);
  assert.equal(s.height, 9);
  assert.equal(s.status, 'playing');
  assert.equal(s.movesLeft, level.moves);
  assert.equal(s.score, 0);
  // Пара и превью: по 2 элемента из пула
  assert.equal(s.pair.length, 2);
  assert.equal(s.nextPair.length, 2);
  assert.ok([...s.pair, ...s.nextPair].every((id) => level.blockPool.includes(id)));
  // План линий: доступные типы из конфига, отсортированы по порогу
  assert.deepEqual(s.linePlan.map((p) => p.type), ['road', 'river', 'fence']);
  assert.deepEqual(s.linePlan.map((p) => p.after), [
    level.lines.road.afterPlacements,
    level.lines.river.afterPlacements,
    level.lines.fence.afterPlacements,
  ]);
  assert.ok(s.linePlan.every((p) => !p.unlocked && !p.done));
  // Начальные блоки из level1.json (cells[y][x])
  assert.equal(s.cells[4][4], 'tree');
  assert.equal(s.cells[4][5], 'tree');
  assert.equal(s.cells[5][4], 'flower');
}

// 1b. В паре на выбор и в превью никогда двух одинаковых блоков
{
  for (let i = 0; i < 50; i++) {
    const s = newGame();
    assert.notEqual(s.pair[0], s.pair[1], `пара без дубликатов (игра #${i})`);
    assert.notEqual(s.nextPair[0], s.nextPair[1], `превью без дубликатов (игра #${i})`);
  }
  // Дегенеративный пул (меньше видов, чем PAIR_SIZE): повторы неизбежны,
  // но пара всё равно валидна — из пула, длины PAIR_SIZE
  const tiny = createGameState({ ...level, blockPool: ['tree'] }, blocksById, rng);
  assert.equal(tiny.pair.length, game.PAIR_SIZE);
  assert.ok(tiny.pair.every((id) => id === 'tree'));
}

// 2. До порога линии не открываются; выбор элементов доступен сразу
{
  const s = newGame();
  assert.equal(beginLineDrawing(s, 'road'), false); // порог ещё не достигнут
  assert.equal(s.activeLine, null);
  assert.equal(selectSlot(s, 0), true);
  assert.equal(selectSlot(s, 1), true);
  assert.equal(selectSlot(s, 2), false); // слотов только два
  assert.equal(selectSlot(s, -1), false);
}

// 2b. Повторное нажатие на выбранный слот снимает выбор (блок уходит из фокуса)
{
  const s = newGame();
  assert.equal(toggleSlot(s, 0), true);
  assert.equal(s.selectedIndex, 0);
  assert.equal(s.inspect, s.pair[0]);
  // Повторное нажатие — снятие выбора
  assert.equal(toggleSlot(s, 0), true);
  assert.equal(s.selectedIndex, null);
  assert.equal(s.inspect, null);
  // Повторное нажатие снова выбирает
  assert.equal(toggleSlot(s, 0), true);
  assert.equal(s.selectedIndex, 0);
  // Нажатие на другой слот переключает выбор
  assert.equal(toggleSlot(s, 1), true);
  assert.equal(s.selectedIndex, 1);
  assert.equal(s.inspect, s.pair[1]);
  // Неверный индекс по-прежнему отклоняется
  assert.equal(toggleSlot(s, 5), false);
}

// 3. Размещение: ход тратится, пара заменяется пред-показаннойnextPair
{
  const s = newGame();
  const prevNext = [...s.nextPair];
  assert.equal(selectSlot(s, 1), true);
  const blockId = s.pair[1];
  const [px, py] = firstEmpty(s); // клетка в текущей области размещения
  assert.equal(placeBlock(s, px, py, blocksById), true);
  // До подтверждения ход не тратится и пара не смещается
  assert.ok(s.pending, 'блок в черновом состоянии');
  assert.equal(s.movesLeft, level.moves);
  assert.equal(s.placements, 0);
  assert.equal(placeBlock(s, px, py, blocksById), true); // подтверждение
  assert.equal(s.pending, null);
  assert.equal(s.cells[py][px], blockId);
  assert.equal(s.movesLeft, level.moves - 1);
  assert.equal(s.placements, 1);
  assert.equal(s.inspect, null); // после размещения панель информации очищается
  assert.deepEqual(s.pair, prevNext); // текущая пара = та, что была в превью
  assert.equal(s.selectedIndex, null);
  assert.ok(s.nextPair.every((id) => level.blockPool.includes(id)));
  assert.equal(s.nextPair.length, 2);
}

// 3b. Подтверждение размещения: черновик ждёт второго нажатия на себя;
//     отмена — нажатием внизу экрана на слот черновика или на другой слот;
//     всё без сообщений
{
  const s = newGame();
  const [x, y] = firstEmpty(s);
  assert.equal(selectSlot(s, 0), true);
  const movesBefore = s.movesLeft;
  const pairBefore = [...s.pair];
  assert.equal(placeBlock(s, x, y, blocksById), true);
  // Черновик на поле: ход не потрачен, очки не начислены, пара на месте
  assert.equal(s.cells[y][x], s.pair[0]);
  assert.ok(s.pending && s.pending.x === x && s.pending.y === y);
  assert.equal(s.movesLeft, movesBefore);
  assert.equal(s.score, 0);
  assert.deepEqual(s.pair, pairBefore);
  assert.equal(s.message, null);
  // Клик по другой клетке игнорируется молча, черновик не меняется
  const other = firstEmpty(s);
  assert.equal(placeBlock(s, other[0], other[1], blocksById), false);
  assert.equal(s.pending.x, x);
  // Нажатие на другой слот внизу отменяет установку и переключает выбор
  assert.equal(toggleSlot(s, 1), true);
  assert.equal(s.pending, null);
  assert.equal(s.cells[y][x], null);
  assert.equal(s.selectedIndex, 1);
  assert.equal(s.inspect, s.pair[1]);
  assert.equal(s.message, null);
  assert.equal(s.movesLeft, movesBefore);
  // Отмена своим слотом: черновик снимается вместе с выбором
  assert.equal(selectSlot(s, 0), true);
  assert.equal(placeBlock(s, x, y, blocksById), true);
  assert.equal(toggleSlot(s, 0), true);
  assert.equal(s.pending, null);
  assert.equal(s.cells[y][x], null);
  assert.equal(s.selectedIndex, null);
  // Снова выбор и установка с подтверждением — ход тратится
  assert.equal(selectSlot(s, 0), true);
  assert.equal(placeBlock(s, x, y, blocksById), true);
  assert.equal(placeBlock(s, x, y, blocksById), true);
  assert.equal(s.movesLeft, movesBefore - 1);
  assert.equal(s.placements, 1);
}

// 4. Размещение начисляет очки по источнику блока; очки остаются на блоке
{
  // Уровень с пулом из одних домиков: пара детерминирована
  const lvlH = { ...level, blockPool: ['house'] };
  const s = newGame(lvlH);
  // Область размещения — клетка (5,5): геометрия очков известна
  setArea(s, [[5, 5]]);
  assert.equal(selectSlot(s, 0), true);
  // Домик рядом с группой (4,4)-(5,4)-(4,5): клетка (5,5).
  // Источник домика в тестах: neighbor8 ×1. Соседей у (5,5) трое → +3
  assert.equal(placeBlock(s, 5, 5, blocksById), true);
  assert.equal(placeBlock(s, 5, 5, blocksById), true); // подтверждение
  assert.equal(s.cells[5][5], 'house');
  assert.equal(s.movesLeft, level.moves - 1);
  assert.equal(s.score, 3);
  assert.equal(s.lastGain.total, 3);
  assert.equal(s.cellGains[5][5], 3);
  assert.equal(s.cellGains[4][4], null); // у начальных блоков очков нет

  // Занятая клетка — ход не тратится
  selectSlot(s, 0);
  const movesBefore = s.movesLeft;
  assert.equal(placeBlock(s, 4, 4, blocksById), false); // там initial-блок tree
  assert.equal(s.movesLeft, movesBefore);
  assert.equal(s.cells[4][4], 'tree');

  // Клетка вне поля — ход не тратится
  selectSlot(s, 0);
  assert.equal(placeBlock(s, 10, 0, blocksById), false);
  assert.equal(s.movesLeft, movesBefore);

  // Нажатие на занятую клетку показывает информацию о блоке; на пустую — нет
  assert.equal(inspectCell(s, 4, 4), true);
  assert.equal(s.inspect, 'tree');
  assert.equal(inspectCell(s, 0, 8), false);
  // Повторное нажатие на тот же блок снимает выбор; следующее — возвращает
  assert.equal(inspectCell(s, 4, 4), true);
  assert.equal(s.inspect, null);
  assert.equal(inspectCell(s, 4, 4), true);
  assert.equal(s.inspect, 'tree');
}

// 4b. Очки на обычном уровне совпадают с результатом движка (проводка placeBlock → scoring)
{
  const s = newGame();
  setArea(s, [[5, 5]]);
  selectSlot(s, 0);
  placeBlock(s, 5, 5, blocksById);
  placeBlock(s, 5, 5, blocksById); // подтверждение
  const expected = placementScore(s.cells, 5, 5, blocksById[s.cells[5][5]], {
    road: new Set(),
    river: new Set(),
    fence: new Set(),
  });
  assert.equal(s.score, expected.total);
  assert.equal(s.lastGain.total, expected.total);
}

// 5. Порог линий: после N размещений линия открывается; проведение не тратит ходы
{
  const s = newGame();
  const roadAfter = level.lines.road.afterPlacements;
  // Размещаем блоки до порога дороги
  while (s.placements < roadAfter) placeNext(s, firstEmpty(s));
  assert.ok(s.linePlan.find((p) => p.type === 'road').unlocked, 'дорога открылась по порогу');
  assert.ok(!s.linePlan.find((p) => p.type === 'river').unlocked, 'река ещё закрыта');
  // Момент открытия линии: блоки недоступны, только провести или пропустить
  assert.equal(s.pendingLine, 'road');
  // Линия сразу в фокусе: рисовать можно без выбора карточки
  assert.equal(s.activeLine, 'road');
  assert.equal(selectSlot(s, 0), false);
  assert.equal(placeBlock(s, 0, 8, blocksById), false);

  assert.equal(beginLineDrawing(s, 'road'), true);
  assert.equal(s.activeLine, 'road');
  // Выбор карточки линии: момент остаётся открытым, пока линия не подтверждена
  assert.equal(s.pendingLine, 'road');
  // Повторное нажатие на карточку снимает выбор — момент всё ещё открыт
  assert.equal(cancelLineDrawing(s), true);
  assert.equal(s.activeLine, null);
  assert.equal(s.pendingLine, 'road');
  // Выбор возвращён: проводим линию
  assert.equal(beginLineDrawing(s, 'road'), true);
  assert.equal(s.activeLine, 'road');
  // Пока линия проводится, блоки не размещаются и слоты не выбираются
  assert.equal(placeBlock(s, 0, 8, blocksById), false);
  assert.equal(selectSlot(s, 0), false);
  // Рёбра на границе поля разрешены: дорога может идти по верхней границе
  assert.equal(extendLine(s, { o: 'h', x: 0, y: 0 }), 'extend');
  assert.equal(extendLine(s, { o: 'h', x: 1, y: 0 }), 'extend');
  // Проведение и подтверждение
  const movesBefore = s.movesLeft;
  assert.equal(confirmLine(s), true);
  assert.equal(s.lines.road.length, 2);
  assert.equal(s.movesLeft, movesBefore); // линия НЕ тратит ход
  assert.equal(s.activeLine, null);
  assert.equal(s.pendingLine, null); // момент линии закрыт проведением
  assert.ok(s.linePlan.find((p) => p.type === 'road').done);
  // Повторно дорога уже недоступна
  assert.equal(beginLineDrawing(s, 'road'), false);
  // Очистить/отменить без активной линии — false
  assert.equal(clearCurrentLine(s), false);
  assert.equal(cancelLineDrawing(s), false);
  // Начальные блоки не удаляются линиями
  assert.equal(s.cells[4][4], 'tree');
}

// 5b. Отменить проведение: линия остаётся доступна позже
{
  const s = newGame();
  unlock(s, 'road');
  assert.equal(beginLineDrawing(s, 'road'), true);
  assert.equal(extendLine(s, { o: 'h', x: 2, y: 2 }), 'extend');
  assert.equal(cancelLineDrawing(s), true);
  assert.equal(s.activeLine, null);
  assert.equal(beginLineDrawing(s, 'road'), true); // снова доступна
  assert.equal(s.editors.road.edges.length, 1); // начерченное сохранено
  assert.equal(clearCurrentLine(s), true); // «Очистить» сбрасывает
  assert.equal(s.editors.road.edges.length, 0);
  // Пустую линию подтвердить нельзя
  assert.equal(confirmLine(s), false);
  assert.equal(s.lines.road, null);
}

// 5c. Пропуск момента линии: блоки снова доступны, линия остаётся открытой
{
  const s = newGame();
  const roadAfter = level.lines.road.afterPlacements;
  while (s.placements < roadAfter) placeNext(s, firstEmpty(s));
  assert.equal(s.pendingLine, 'road');
  assert.equal(skipLinePrompt(s), true);
  assert.equal(s.pendingLine, null);
  assert.equal(s.activeLine, null, 'пропуск момента снимает фокус линии');
  assert.equal(skipLinePrompt(s), false); // повторять нечего
  // Блоки снова доступны
  const cell = firstEmpty(s);
  assert.equal(selectSlot(s, 0), true);
  assert.equal(placeBlock(s, cell[0], cell[1], blocksById), true);
  assert.equal(placeBlock(s, cell[0], cell[1], blocksById), true); // подтверждение
  // Линия всё ещё открыта — её можно провести позже кнопкой
  assert.ok(s.linePlan.find((p) => p.type === 'road').unlocked);
  assert.equal(beginLineDrawing(s, 'road'), true);
}

// 6. Вершинный шаг рисования: следование, шаг назад, игнор своих вершин
{
  const s = newGame();
  unlock(s, 'road');
  beginLineDrawing(s, 'road');
  assert.equal(linePointerStep(s, [2, 2]), 'start');
  assert.equal(linePointerStep(s, [3, 2]), 'extend');
  assert.equal(linePointerStep(s, [3, 3]), 'extend');
  assert.equal(linePointerStep(s, [4, 3]), 'extend');
  // Касание текущего конца — ничего
  assert.equal(linePointerStep(s, [4, 3]), null);
  assert.equal(s.editors.road.edges.length, 3);
  // Касание вершины прямо перед концом — шаг назад: линия ведётся обратно
  assert.equal(linePointerStep(s, [3, 3]), 'retract');
  assert.equal(s.editors.road.edges.length, 2);
  // Касания начала и середины оставшейся линии игнорируются: не обрывают
  assert.equal(linePointerStep(s, [2, 2]), null);
  assert.equal(s.editors.road.edges.length, 2);
  // Продолжение вперёд работает как обычно
  assert.equal(linePointerStep(s, [3, 4]), 'extend');
  assert.equal(s.editors.road.edges.length, 3);
}

// 6b. Разные линии: пересекать можно, поворачивать в одной точке — нельзя
{
  // Прямое пересечение: дорога идёт горизонтально через (4,4), река — вертикально
  const s = newGame();
  unlock(s, 'road');
  beginLineDrawing(s, 'road');
  linePointerStep(s, [3, 4]);
  linePointerStep(s, [4, 4]);
  linePointerStep(s, [5, 4]);
  confirmLine(s); // дорога: прямая через вершину (4,4), поворотов нет
  unlock(s, 'river');
  beginLineDrawing(s, 'river');
  assert.equal(linePointerStep(s, [4, 3]), 'start');
  assert.equal(linePointerStep(s, [4, 4]), 'extend');
  assert.equal(linePointerStep(s, [4, 5]), 'extend'); // пересечение дороги — разрешено
  assert.equal(s.editors.river.edges.length, 2);

  // Река не может занять ребро, которое уже принадлежит дороге (наложение)
  clearCurrentLine(s);
  beginLineDrawing(s, 'river');
  assert.equal(extendLine(s, { o: 'h', x: 4, y: 4 }), 'overlap');
  assert.equal(s.message, 'Это ребро уже занимает другая линия');

  // Поворот обоих в одной точке (5,4) — запрещён
  const s2 = newGame();
  unlock(s2, 'road');
  beginLineDrawing(s2, 'road');
  linePointerStep(s2, [4, 4]);
  linePointerStep(s2, [5, 4]);
  linePointerStep(s2, [5, 5]);
  confirmLine(s2); // дорога поворачивает в (5,4)
  unlock(s2, 'river');
  beginLineDrawing(s2, 'river');
  assert.equal(linePointerStep(s2, [6, 4]), 'start');
  assert.equal(linePointerStep(s2, [5, 4]), 'extend'); // конец реки у чужого поворота — можно
  assert.equal(linePointerStep(s2, [5, 3]), 'blocked'); // река тоже поворачивает в (5,4)
  assert.equal(s2.message, 'Линии не могут поворачивать в одной точке');
}

// 7. Забор: петля замыкается, ходы не тратятся, линия закрывается
{
  const lvlF = {
    ...level,
    lines: {
      ...level.lines,
      fence: { available: true, maxLength: 4, afterPlacements: 1 },
    },
  };
  const s = newGame(lvlF);
  assert.equal(beginLineDrawing(s, 'fence'), false); // порог ещё не достигнут
  unlock(s, 'fence');
  assert.equal(beginLineDrawing(s, 'fence'), true);
  // Замкнуть забор за один раз: петля 1×1 вокруг клетки (1,1) из 4 рёбер
  for (const e of [
    { o: 'h', x: 1, y: 1 },
    { o: 'v', x: 2, y: 1 },
    { o: 'h', x: 1, y: 2 },
    { o: 'v', x: 1, y: 1 },
  ]) {
    assert.equal(extendLine(s, e), 'extend');
  }
  const movesBefore = s.movesLeft;
  assert.equal(confirmLine(s), true);
  assert.equal(s.fences.length, 1);
  assert.equal(s.movesLeft, movesBefore); // забор НЕ тратит ход
  assert.equal(s.activeLine, null);
  assert.ok(s.linePlan.find((p) => p.type === 'fence').done);
  // Повторное подтверждение без активной линии невозможно
  assert.equal(confirmLine(s), false);
  // Забор уже размещён — повторно не начинается
  assert.equal(beginLineDrawing(s, 'fence'), false);
}

// 7b. Забор и дорога: пересекать/касаться можно, поворачивать в одной точке — нельзя
{
  const lvlF = {
    ...level,
    lines: {
      ...level.lines,
      fence: { available: true, maxLength: 8, afterPlacements: 1 },
    },
  };
  const s = newGame(lvlF);
  unlock(s, 'road');
  beginLineDrawing(s, 'road');
  extendLine(s, { o: 'h', x: 2, y: 2 });
  extendLine(s, { o: 'v', x: 3, y: 2 });
  confirmLine(s); // дорога (2,2)→(3,2)→(3,3): поворот в (3,2)
  unlock(s, 'fence');
  beginLineDrawing(s, 'fence');
  // Забор может коснуться вершины дороги концом ребра
  assert.equal(linePointerStep(s, [2, 3]), 'start');
  assert.equal(linePointerStep(s, [3, 3]), 'extend'); // (3,3) — конец дороги, поворота нет
  // Забор поворачивает там же, где поворачивает дорога, — запрещено
  assert.equal(linePointerStep(s, [4, 3]), 'extend');
  assert.equal(linePointerStep(s, [4, 2]), 'extend');
  assert.equal(linePointerStep(s, [3, 2]), 'extend'); // касание чужого поворота, свой ещё нет
  assert.equal(linePointerStep(s, [3, 1]), 'blocked'); // забор поворачивает в (3,2)
  assert.equal(s.message, 'Линии не могут поворачивать в одной точке');
}

// 7c. Забор обязательно замкнут: открытый не подтверждается, без уведомления
{
  const lvlF = {
    ...level,
    lines: {
      ...level.lines,
      fence: { available: true, maxLength: 8, afterPlacements: 1 },
    },
  };
  const s = newGame(lvlF);
  unlock(s, 'fence');
  assert.equal(beginLineDrawing(s, 'fence'), true);
  assert.equal(extendLine(s, { o: 'h', x: 2, y: 2 }), 'extend');
  assert.equal(extendLine(s, { o: 'v', x: 3, y: 2 }), 'extend');
  const movesBefore = s.movesLeft;
  assert.equal(confirmLine(s), false, 'открытый забор не подтверждается');
  assert.equal(s.message, null, 'отказ без уведомления');
  assert.equal(s.movesLeft, movesBefore);
  assert.equal(s.fences.length, 0);
  // Замкнуть петлю 2×2 — подтверждение succeeds
  assert.equal(extendLine(s, { o: 'h', x: 2, y: 3 }), 'extend');
  assert.equal(extendLine(s, { o: 'v', x: 2, y: 2 }), 'extend');
  assert.equal(confirmLine(s), true);
  assert.equal(s.fences.length, 1);
}

// 8. Уровень завершается при исчерпании ходов; после — действия невозможны
{
  const s = newGame();
  let guard = 0;
  while (s.status === 'playing' && guard++ < 100) {
    // Моменты открытых линий пропускаем, чтобы дойти до конца ходов
    if (s.pendingLine) skipLinePrompt(s);
    placeNext(s, firstEmpty(s));
  }
  assert.equal(s.status, 'finished');
  assert.equal(s.movesLeft, 0);
  assert.equal(selectSlot(s, 0), false);
  assert.equal(placeBlock(s, 0, 0, blocksById), false);
  // Даже разблокированные линии недоступны после завершения уровня
  const road = s.linePlan.find((p) => p.type === 'road');
  assert.ok(road.unlocked);
  assert.equal(beginLineDrawing(s, 'road'), false);
}

// 9. Область размещения: ограничивает ход; вне области блоки не ставятся
{
  const s = newGame();
  assert.ok(s.activeArea, 'область задана при старте игры');
  assert.ok(s.activeArea.mask.length === s.height && s.activeArea.mask[0].length === s.width);
  // В области есть хотя бы одна свободная клетка
  let free = 0;
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.activeArea.mask[y][x] && !s.cells[y][x]) free += 1;
    }
  }
  assert.ok(free > 0, 'в области есть свободная клетка');

  // Размещение вне области молча отклоняется: ход не тратится, сообщений нет
  let out = null;
  for (let y = 0; y < s.height && !out; y++) {
    for (let x = 0; x < s.width; x++) {
      if (!s.cells[y][x] && !game.areaAllows(s, x, y)) {
        out = [x, y];
        break;
      }
    }
  }
  assert.ok(out, 'есть пустая клетка вне области');
  assert.equal(selectSlot(s, 0), true);
  const movesBefore = s.movesLeft;
  assert.equal(placeBlock(s, out[0], out[1], blocksById), false);
  assert.equal(s.movesLeft, movesBefore);
  assert.equal(s.message, null);

  // Размещение внутри области работает
  const inside = firstEmpty(s);
  assert.equal(selectSlot(s, 0), true);
  assert.equal(placeBlock(s, inside[0], inside[1], blocksById), true);
  assert.equal(placeBlock(s, inside[0], inside[1], blocksById), true); // подтверждение

  // После размещения область перекроена и снова содержит свободную клетку
  free = 0;
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.activeArea.mask[y][x] && !s.cells[y][x]) free += 1;
    }
  }
  assert.ok(free > 0, 'после размещения в новой области есть свободная клетка');
}

// 10. Область: два случайных расположения на ход (повторы возможны); маска соответствует частям
{
  const s = newGame();
  const counts = {};
  let duplicated = 0;
  const emptyMask = () => Array.from({ length: s.height }, () => Array(s.width).fill(false));
  for (let i = 0; i < 500; i++) {
    game.rollActiveArea(s);
    const a = s.activeArea;
    assert.equal(a.parts.length, 2, 'на ход выбирается два расположения');
    if (a.parts[0].kind === a.parts[1].kind) duplicated += 1;
    // Полное совпадение запрещено: второе расположение отличается от первого
    const [p1, p2] = a.parts;
    const sameSpot =
      p1.kind === p2.kind &&
      (p1.kind === 'zone' ? p1.x === p2.x && p1.y === p2.y : p1.v === p2.v);
    assert.ok(!sameSpot, 'расположения не совпадают полностью');
    for (const p of a.parts) counts[p.kind] = (counts[p.kind] ?? 0) + 1;

    // Маска точно соответствует расположениям области
    const mask = emptyMask();
    for (const p of a.parts) {
      if (p.kind === 'col') {
        for (let y = 0; y < s.height; y++) mask[y][p.v] = true;
      } else if (p.kind === 'row') {
        for (let x = 0; x < s.width; x++) mask[p.v][x] = true;
      } else {
        for (let y = p.y; y < p.y + 3; y++) {
          for (let x = p.x; x < p.x + 3; x++) mask[y][x] = true;
        }
      }
    }
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        assert.equal(a.mask[y][x], mask[y][x], 'маска соответствует расположениям');
      }
    }

    // Все расположения в пределах поля
    for (const p of a.parts) {
      if (p.kind === 'col') assert.ok(p.v >= 0 && p.v < s.width, 'столбец в пределах поля');
      if (p.kind === 'row') assert.ok(p.v >= 0 && p.v < s.height, 'строка в пределах поля');
      if (p.kind === 'zone') {
        assert.ok(
          p.x >= 0 && p.x + 3 <= s.width && p.y >= 0 && p.y + 3 <= s.height,
          'зона в пределах поля'
        );
      }
    }

    // Зона 3×3 не пересекается с другим расположением
    for (const z of a.parts.filter((p) => p.kind === 'zone')) {
      for (const p of a.parts) {
        if (p === z) continue;
        if (p.kind === 'zone') {
          const overlap = z.x + 3 > p.x && p.x + 3 > z.x && z.y + 3 > p.y && p.y + 3 > z.y;
          assert.ok(!overlap, 'зоны не пересекаются');
        } else if (p.kind === 'col') {
          assert.ok(p.v < z.x || p.v >= z.x + 3, 'столбец не пересекается с зоной');
        } else {
          assert.ok(p.v < z.y || p.v >= z.y + 3, 'строка не пересекается с зоной');
        }
      }
    }
  }
  // Все три вида расположений встречаются при 500 бросках и повторы случаются
  for (const k of ['col', 'row', 'zone']) {
    assert.ok(counts[k] > 0, `расположение "${k}" встречается`);
  }
  assert.ok(duplicated > 0, 'повторы расположений встречаются (например, два столбца)');
}

console.log('Смоук-тест: все проверки пройдены ✔');
