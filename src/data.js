// Загрузка и валидация данных из data/*.json (blocks.json, level*.json).
// Эти файлы — единственный источник истины по блокам, линиям и параметрам
// уровней, поэтому в коде игры параметры не хардкодятся.
// У блоков нет фиксированных очков в коде: каждый блок имеет ровно один
// зафиксированный источник очков (scoreSource в blocks.json), который
// проверяется при загрузке каталога.

import { LEVEL_IDS } from './levels.js';
import { SCORE_MECHANICS, SCORE_VALUE_MIN, SCORE_VALUE_MAX } from './scoring.js';

export async function loadData() {
  const res = await fetch('data/blocks.json');
  if (!res.ok) throw new Error(`Не удалось загрузить data/blocks.json: HTTP ${res.status}`);
  const blocks = await res.json();

  const errors = validateBlocks(blocks);
  if (errors.length) throw new Error('Ошибка валидации blocks.json: ' + errors.join('; '));

  const blocksById = Object.fromEntries(blocks.blocks.map((b) => [b.id, b]));
  return { blocks, blocksById };
}

export async function loadAllLevels() {
  const out = [];
  for (const id of LEVEL_IDS) {
    const res = await fetch(`data/${id}.json`);
    if (!res.ok) throw new Error(`Не удалось загрузить data/${id}.json: HTTP ${res.status}`);
    const level = await res.json();
    const errors = validateLevel(level);
    if (errors.length) throw new Error(`Ошибка валидации ${id}: ` + errors.join('; '));
    out.push(level);
  }
  return out;
}

// Валидация каталога блоков
export function validateBlocks(blocks) {
  const errors = [];
  if (!Array.isArray(blocks.blocks) || blocks.blocks.length === 0) {
    errors.push('пустой каталог блоков');
    return errors;
  }
  const ids = new Set();
  for (const b of blocks.blocks) {
    if (!b.id) errors.push('блок без id');
    if (ids.has(b.id)) errors.push(`дубликат id блока "${b.id}"`);
    ids.add(b.id);
    if (!b.name) errors.push(`блок "${b.id}": нет названия`);
    if (!b.color) errors.push(`блок "${b.id}": нет цвета`);
    if (!b.glyph) errors.push(`блок "${b.id}": нет глифа`);
    // Единственный источник очков блока зафиксирован в каталоге
    const src = b.scoreSource;
    if (!src || typeof src !== 'object') {
      errors.push(`блок "${b.id}": нет scoreSource — источник очков не задан`);
    } else {
      if (!SCORE_MECHANICS.includes(src.mechanic)) {
        errors.push(`блок "${b.id}": неизвестная механика очков "${src.mechanic}"`);
      }
      if (
        !Number.isInteger(src.value) ||
        src.value < SCORE_VALUE_MIN ||
        src.value > SCORE_VALUE_MAX
      ) {
        errors.push(`блок "${b.id}": value очков должно быть целым ${SCORE_VALUE_MIN}–${SCORE_VALUE_MAX}`);
      }
    }
  }
  return errors;
}

// Валидация конфига уровня
export function validateLevel(level) {
  const errors = [];
  if (!level.id) errors.push('нет id');
  if (!level.grid?.width || !level.grid?.height) errors.push('не задан размер поля');
  if (!Number.isInteger(level.moves) || level.moves <= 0) errors.push('некорректное число ходов');
  if (!Number.isInteger(level.targetScore) || level.targetScore < 0) errors.push('некорректный targetScore');
  if (!Array.isArray(level.blockPool) || level.blockPool.length === 0) errors.push('пустой blockPool');

  const lines = level.lines ?? {};
  for (const type of ['road', 'river', 'fence']) {
    const cfg = lines[type];
    if (!cfg || typeof cfg !== 'object') {
      errors.push(`нет конфига линии "${type}"`);
      continue;
    }
    if (typeof cfg.available !== 'boolean') errors.push(`линия "${type}": available не boolean`);
    if (!Number.isInteger(cfg.maxLength) || cfg.maxLength < 0) errors.push(`линия "${type}": maxLength не целое >= 0`);
    if (cfg.available) {
      // Порог открытия: линия появляется в процессе игры после N размещений
      if (!Number.isInteger(cfg.afterPlacements) || cfg.afterPlacements < 1) {
        errors.push(`линия "${type}": afterPlacements должно быть целым >= 1`);
      } else if (cfg.afterPlacements > level.moves) {
        errors.push(`линия "${type}": afterPlacements больше числа ходов — линия никогда не откроется`);
      }
      if (cfg.maxLength <= 0) errors.push(`линия "${type}": доступна, но maxLength = 0`);
    }
    // Дорога и река обязаны мочь пересечь поле в одну сторону: длина не
    // меньше стороны поля (максимум из ширины и высоты)
    if (cfg.available && (type === 'road' || type === 'river')) {
      const side = Math.max(level.grid.width, level.grid.height);
      if (cfg.maxLength < side) {
        errors.push(
          `линия "${type}": maxLength < стороны поля (${side}) — линия не сможет пересечь поле`,
        );
      }
    }
  }
  // Забор в процессе прохождения: длина обязана позволять замкнуть петлю за один раз (GDD §4.2)
  if (lines.fence?.available && lines.fence.maxLength < 4) {
    errors.push('линия "fence": maxLength < 4 — забор не замкнуть за один раз');
  }

  // Свободные поля (валидация каталога выполняется вызывающей стороной)
  return errors;
}

// Полная валидация уровня вместе с каталогом блоков (используется в loadAllLevels indirectly)
export function validateLevelWithBlocks(level, blocksById) {
  const errors = validateLevel(level);
  for (const id of level.blockPool ?? []) {
    if (!blocksById[id]) errors.push(`блок "${id}" из пула не найден в каталоге`);
  }
  for (const b of level.initialBlocks ?? []) {
    if (!blocksById[b.blockId]) errors.push(`initialBlocks: неизвестный блок "${b.blockId}"`);
    if (!Number.isInteger(b.x) || !Number.isInteger(b.y)) errors.push('initialBlocks: некорректные координаты');
    if (b.x < 0 || b.y < 0 || b.x >= level.grid.width || b.y >= level.grid.height) {
      errors.push(`initialBlocks: клетка (${b.x},${b.y}) вне поля`);
    }
  }
  return errors;
}
