// Реестр уровней и прогресс прохождения (Этап 4/10, GDD §7).
// Параметры уровней — только в data/<id>.json; здесь лишь список файлов
// и сохранение прогресса в localStorage.

const PROGRESS_KEY = 'squareland.progress.v1';

// Порядок уровней в кампании. Файлы: data/level1.json и т.д.
export const LEVEL_IDS = ['level1', 'level2', 'level3'];

export function levelFile(id) {
  return `data/${id}.json`;
}

/** Загрузка и валидация файла уровня вместе с каталогом блоков. */
export async function loadLevel(id, blocksById) {
  const { validateLevelWithBlocks } = await import('./data.js');
  const res = await fetch(levelFile(id));
  if (!res.ok) throw new Error(`Не удалось загрузить ${levelFile(id)}: HTTP ${res.status}`);
  const level = await res.json();
  const errors = validateLevelWithBlocks(level, blocksById);
  if (errors.length) throw new Error(`Ошибка валидации ${id}: ` + errors.join('; '));
  return level;
}

/** Прогресс: { [levelId]: { completed: bool, best: number } } */
export function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveProgress(progress) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // localStorage может быть недоступен (приватный режим) — играем без сохранения
  }
}

/**
 * Записать результат прохождения. Лучший результат сохраняется,
 * а не заменяется (GDD §7.2); completed ставится только при победе.
 */
export function recordResult(progress, levelId, score, won) {
  const prev = progress[levelId] ?? { completed: false, best: 0 };
  const next = {
    completed: prev.completed || won,
    best: won ? Math.max(prev.best, score) : prev.best,
  };
  progress[levelId] = next;
  saveProgress(progress);
  return progress;
}

/** Уровень открыт, если это первый уровень или предыдущий пройден (GDD §6.2). */
export function isUnlocked(levelId, progress) {
  const idx = LEVEL_IDS.indexOf(levelId);
  if (idx <= 0) return idx === 0;
  const prevId = LEVEL_IDS[idx - 1];
  return Boolean(progress[prevId]?.completed);
}

export function nextLevelId(levelId) {
  const idx = LEVEL_IDS.indexOf(levelId);
  return idx >= 0 && idx < LEVEL_IDS.length - 1 ? LEVEL_IDS[idx + 1] : null;
}
