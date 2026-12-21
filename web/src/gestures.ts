export interface GestureHandlers {
  /** Zoom around `x` (0..1 across the element). A factor below 1 zooms in. */
  zoom(x: number, factor: number): void;
  /** Move the view by a fraction of the element's width. */
  pan(fraction: number): void;
  /** A click or tap that was not a drag. */
  tap(x: number): void;
}

/** Movement below this many pixels still counts as a tap. */
const TAP_SLOP = 4;

/** Safari's trackpad pinch events, which are missing from TypeScript's DOM types. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
}

/** Wheel, trackpad, drag and touch input for the plot. */
export function attachGestures(element: HTMLElement, handlers: GestureHandlers): void {
  const fraction = (clientX: number) => {
    const box = element.getBoundingClientRect();
    return Math.min(Math.max((clientX - box.left) / box.width, 0), 1);
  };

  element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      // Firefox can report lines instead of pixels.
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        // Trackpad pinches send small deltas and mouse wheels large ones, so limit each step.
        const delta = Math.min(Math.max(event.deltaY * unit, -40), 40);
        handlers.zoom(fraction(event.clientX), Math.exp(delta * 0.01));
      } else {
        const { deltaX, deltaY } = event;
        const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
        handlers.pan((delta * unit) / element.clientWidth);
      }
    },
    { passive: false },
  );

  let lastScale = 1;
  element.addEventListener('gesturestart', (event) => {
    event.preventDefault();
    lastScale = 1;
  });
  element.addEventListener('gesturechange', (event) => {
    event.preventDefault();
    // Touch pinches also arrive as pointer events, which are handled below.
    if (pointers.size > 0) return;
    const { scale, clientX } = event as GestureEvent;
    handlers.zoom(fraction(clientX), lastScale / scale);
    lastScale = scale;
  });

  const pointers = new Map<number, number>();
  let travelled = 0;
  let pinched = false;

  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    element.setPointerCapture(event.pointerId);
    if (pointers.size === 0) {
      travelled = 0;
      pinched = false;
    }
    pointers.set(event.pointerId, event.clientX);
    if (pointers.size > 1) pinched = true;
  });

  element.addEventListener('pointermove', (event) => {
    const previous = pointers.get(event.pointerId);
    if (previous === undefined) return;
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, event.clientX);
    if (other === undefined) {
      travelled += Math.abs(event.clientX - previous);
      if (travelled < TAP_SLOP) return;
      handlers.pan((previous - event.clientX) / element.clientWidth);
    } else {
      const before = Math.max(Math.abs(previous - other), 20);
      const after = Math.max(Math.abs(event.clientX - other), 20);
      handlers.zoom(fraction(other), before / after);
    }
  });

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
    if (event.type === 'pointerup' && !pinched && travelled < TAP_SLOP) {
      handlers.tap(fraction(event.clientX));
    }
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
}
