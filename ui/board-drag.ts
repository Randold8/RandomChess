import type { Square } from '../src/engine.ts';

type DragVisual = { move(x: number, y: number, target: Square | null): void; remove(): void };

type DragHooks = {
  begin(source: Square): ReadonlySet<Square>;
  drop(destination: Square): void;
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

  function cancel() {
    const previous = gesture;
    gesture = null;
    if (!previous) return;

    if (previous.active) {
      suppressClick = true;
      previous.active.visual.remove();
      previous.active.hovered?.classList.remove('drop-target');
      previous.button.classList.remove('drag-source');
      board.classList.remove('dragging');
    }
    if (previous.button.hasPointerCapture(previous.pointerId)) {
      previous.button.releasePointerCapture(previous.pointerId);
    }
  }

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
    const target = gesture.active && destination(event, gesture.active);
    cancel();
    if (target) hooks.drop(target.dataset.square as Square);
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
