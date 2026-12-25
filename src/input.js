// Обработка ввода (мышь и тач через Pointer Events, GDD §6.3 и мобильная адаптация).
// Два режима:
//  - рисование линии: pointerdown/move продлевают линию под курсором;
//  - клики: короткое нажатие без смещения = выбор элемента или размещение блока.

const TAP_SLOP_PX2 = 10 * 10; // допуск смещения для «клика»

/**
 * @param canvas элемент canvas
 * @param handlers {
 *   isDrawing: (x, y) => boolean,     // нажатие в точке (x, y) начинает рисование линии?
 *   drawAt: (x, y) => void,          // точка в координатах canvas при рисовании
 *   tap: (x, y) => void,             // клик/тап в координатах canvas
 * }
 */
export function attachInput(canvas, handlers) {
  let down = null;
  let drawing = false;

  // Сбросить режим рисования (например, линия подтверждена/отменена кнопкой)
  const resetDrawing = () => {
    drawing = false;
  };

  const toCanvas = (ev) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
      y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  canvas.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const p = toCanvas(ev);
    down = p;
    // Рисование начинается только если нажатие на поле: тапы по карточкам
    // и кнопкам canvas должны доходить до tap, даже когда линия выбрана
    drawing = handlers.isDrawing(p.x, p.y);
    if (handlers.gestureStart) handlers.gestureStart();
    if (drawing) handlers.drawAt(p.x, p.y);
    canvas.setPointerCapture(ev.pointerId);
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!down || !drawing) return;
    const p = toCanvas(ev);
    handlers.drawAt(p.x, p.y);
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (!down) return;
    const p = toCanvas(ev);
    const dx = p.x - down.x;
    const dy = p.y - down.y;
    if (!drawing && dx * dx + dy * dy <= TAP_SLOP_PX2) handlers.tap(p.x, p.y);
    down = null;
    drawing = false;
  });

  canvas.addEventListener('pointercancel', () => {
    down = null;
    drawing = false;
  });

  return { resetDrawing };
}
