// DOM-экраны приложения: меню, выбор уровня и оверлей завершения (GDD §6).
// Логика игры здесь не живёт.

const $ = (sel) => document.querySelector(sel);

export function showScreen(name) {
  for (const s of document.querySelectorAll('.screen')) {
    s.classList.toggle('active', s.id === `screen-${name}`);
  }
}

/* ---- Выбор уровня (GDD §6.2) ---- */

/**
 * @param items [{ level, unlocked, completed, best }]
 * @param onPick (levelId) => void
 */
export function renderLevelList(items, onPick) {
  const list = $('#level-list');
  list.innerHTML = '';
  items.forEach((item, idx) => {
    const { level, levelId, unlocked, completed, best } = item;
    const card = document.createElement('button');
    card.className = `level-card ${completed ? 'completed' : unlocked ? 'available' : 'locked'}`;
    card.disabled = !unlocked;

    const status = completed
      ? `Пройден · лучший результат: ${best}`
      : unlocked
        ? 'Доступен'
        : 'Заблокирован';

    card.innerHTML = `
      <span class="level-num">${idx + 1}</span>
      <span class="level-name">${level.name}</span>
      <span class="level-status">${status}</span>
      <span class="level-meta">Ходов: ${level.moves} · Цель: ${level.targetScore} очков · Поле ${level.grid.width}×${level.grid.height}</span>
    `;
    if (unlocked) card.addEventListener('click', () => onPick(levelId));
    list.appendChild(card);
  });
}

/* ---- Оверлей завершения уровня (GDD §3.5, §6.4) ---- */

export function showEndOverlay({ won, score, target, hasNext, onRestart, onNext }) {
  $('#end-title').textContent = won ? 'Уровень пройден!' : 'Уровень не пройден';
  $('#end-score').textContent = `Очки: ${score}`;
  const targetEl = $('#end-target');
  // При успехе показываем цель, чтобы видеть превышение порога (GDD §3.5)
  targetEl.textContent = won ? `Цель была: ${target}` : `Цель: ${target} очков`;
  targetEl.classList.toggle('hidden', false);
  const nextBtn = $('#btn-end-next');
  nextBtn.disabled = !won || !hasNext;
  nextBtn.textContent = hasNext ? 'Следующий уровень' : 'Уровней больше нет';
  $('#btn-end-restart').onclick = onRestart;
  nextBtn.onclick = hasNext ? onNext : null;
  $('#end-overlay').classList.remove('hidden');
}

export function hideEndOverlay() {
  $('#end-overlay').classList.add('hidden');
}
