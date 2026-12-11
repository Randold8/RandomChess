import type { Square } from '../src/engine.ts';

type DragVisual = {
  move(x: number, y: number, target: Square | null): void;
  settle(x: number, y: number, target: HTMLButtonElement): (progress: number) => void;
  remove(): void;
};
type DropPreview = { finish(done: () => void): void; cancel(): void };
export type SettleDrop = () => DropPreview;

type DragHooks = {
  begin(source: Square): ReadonlySet<Square>;
  drop(destination: Square, settle: SettleDrop): void;
  visual?(source: Square): DragVisual | undefined;
};

type Gesture = {
  pointerId: number;
  source: Square;
  button: HTMLButtonElement;
  startX: number;
  startY: number;
  active?: {
    visual: DragVisual;
    targets: ReadonlySet<Square>;
    hovered: HTMLButtonElement | null;
  };
};

const dragThreshold = 5;
const dropDuration = 80;

function floatingGlyph(button: HTMLButtonElement): DragVisual | undefined {
  const glyph = button.querySelector<HTMLElement>('.piece');
  if (!glyph) return;
  const style = getComputedStyle(glyph);
  const piece = glyph.cloneNode(true) as HTMLElement;
  const stars = button.querySelector('.stars-effects');
  if (stars) piece.append(stars.cloneNode(true));
  piece.style.fontSize = style.fontSize;
  piece.style.webkitTextStrokeWidth = style.webkitTextStrokeWidth;
  piece.classList.add('floating-piece');
  document.body.append(piece);
  return {
    move(x, y) {
      piece.style.left = x + 'px';
      piece.style.top = y + 'px';
    },
    settle(x, y, target) {
      return progress => {
        const box = target.getBoundingClientRect();
        piece.style.left = x + (box.left + box.width / 2 - x) * progress + 'px';
        piece.style.top = y + (box.top + box.height / 2 - y) * progress + 'px';
      };
    },
    remove: () => piece.remove(),
  };
}

export function connectBoardDrag(board: HTMLElement, hooks: DragHooks): () => void {
  let gesture: Gesture | null = null;
  let suppressClick = false;

  function squareButton(target: EventTarget | null): HTMLButtonElement | null {
    if (!(target instanceof Element)) return null;
    const button = target.closest<HTMLButtonElement>('button[data-square]');
    return button && board.contains(button) ? button : null;
  }

  function destination(event: PointerEvent, active: NonNullable<Gesture['active']>) {
    const button = squareButton(document.elementFromPoint(event.clientX, event.clientY));
    return button && active.targets.has(button.dataset.square as Square) ? button : null;
  }

  function endGesture(keepVisual = false) {
    const previous = gesture;
    gesture = null;
    if (!previous) return;

    if (previous.active) {
      suppressClick = true;
      if (!keepVisual) {
        previous.active.visual.remove();
        previous.button.classList.remove('drag-source');
      }
      previous.active.hovered?.classList.remove('drop-target');
      board.classList.remove('dragging');
    }
    if (previous.button.hasPointerCapture(previous.pointerId)) {
      previous.button.releasePointerCapture(previous.pointerId);
    }
  }

  const cancel = () => endGesture();

  board.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    suppressClick = false;
    const button = squareButton(event.target);
    if (!button?.classList.contains('can-drag')) return;

    button.setPointerCapture(event.pointerId);
    gesture = {
      pointerId: event.pointerId,
      source: button.dataset.square as Square,
      button,
      startX: event.clientX,
      startY: event.clientY,
    };
  });

  board.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const current = gesture;
    if (!current.active) {
      const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
      if (distance < dragThreshold) return;
      const visual = hooks.visual?.(current.source) ?? floatingGlyph(current.button);
      if (!visual) return;
      const targets = hooks.begin(current.source);
      current.button.classList.add('drag-source');
      board.classList.add('dragging');
      current.active = { visual, targets, hovered: null };
    }

    const { active } = current;
    const hovered = destination(event, active);
    if (hovered !== active.hovered) {
      active.hovered?.classList.remove('drop-target');
      hovered?.classList.add('drop-target');
      active.hovered = hovered;
    }
    active.visual.move(event.clientX, event.clientY, hovered ? hovered.dataset.square as Square : null);
  });

  board.addEventListener('pointerup', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const { active, button } = gesture;
    const target = active && destination(event, active);
    if (!active || !target) {
      cancel();
      return;
    }

    endGesture(true);
    const { visual } = active;
    const { clientX, clientY } = event;
    function remove() {
      visual.remove();
      button.classList.remove('drag-source');
    }

    let settling = false;
    try {
      hooks.drop(target.dataset.square as Square, () => {
        settling = true;
        const settleAt = visual.settle(clientX, clientY, target);
        const started = performance.now();
        let frame = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const step = (now: number) => {
          const t = Math.min(1, Math.max(0, (now - started) / dropDuration));
          settleAt(1 - (1 - t) ** 2);
          frame = t < 1 ? requestAnimationFrame(step) : 0;
        };
        function cancelDrop() {
          cancelAnimationFrame(frame);
          clearTimeout(timer);
          remove();
        }
        step(started);
        return {
          finish(done) {
            const complete = () => {
              cancelDrop();
              done();
            };
            const remaining = started + dropDuration - performance.now();
            if (remaining > 0 && !document.hidden) timer = setTimeout(complete, remaining);
            else complete();
          },
          cancel: cancelDrop,
        };
      });
    } finally {
      if (!settling) remove();
    }
  });

  function cancelPointer(event: PointerEvent) {
    if (gesture?.pointerId === event.pointerId) cancel();
  }

  board.addEventListener('pointercancel', cancelPointer);
  board.addEventListener('lostpointercapture', cancelPointer);
  window.addEventListener('blur', cancel);

  // A captured pointer can still dispatch a click after a completed drag.
  board.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });

  return cancel;
}

type CameraDragHooks = {
  enabled(): boolean;
  begin(): boolean;
  move(deltaX: number, deltaY: number): void;
  end(): void;
};

export function connectCameraDrag(stage: HTMLElement, hooks: CameraDragHooks): () => void {
  let held: { id: number; x: number; y: number } | null = null;

  function cancel() {
    const previous = held;
    held = null;
    if (previous && stage.hasPointerCapture(previous.id)) stage.releasePointerCapture(previous.id);
  }

  function release(event?: PointerEvent) {
    if (!held || (event && event.pointerId !== held.id)) return;
    cancel();
    hooks.end();
  }

  stage.addEventListener('contextmenu', event => {
    if (hooks.enabled()) event.preventDefault();
  });
  stage.addEventListener('pointerdown', event => {
    if (event.button !== 2 || !event.isPrimary || held || !hooks.begin()) return;
    event.preventDefault();
    held = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (!held || event.pointerId !== held.id) return;
    if (!(event.buttons & 2)) {
      release(event);
      return;
    }
    const x = event.clientX;
    const y = event.clientY;
    hooks.move(x - held.x, y - held.y);
    held = { id: held.id, x, y };
  });
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', () => release());
  return cancel;
}
