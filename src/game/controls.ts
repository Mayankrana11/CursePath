import type { ControlAction } from './types';

export interface ControlsOptions {
  target: HTMLElement;
  onAction: (action: ControlAction) => void;
  onFirstInteraction?: () => void;
  swipeThresholdPx?: number;
  doubleTapWindowMs?: number;
}

/**
 * Unified mobile touch-swipe + desktop keyboard input controller.
 * - Triggers swipes immediately once distance passes threshold during touchmove
 *   for zero-latency Temple Run responsiveness.
 * - Detects double-tap on the game surface to activate Curse Surge.
 * - Prevents accidental pull-to-refresh and pinch/double-tap zoom on the canvas
 *   while leaving interactive UI overlays (<button>, etc.) untouched.
 */
export class InputController {
  private readonly target: HTMLElement;
  private readonly onAction: (action: ControlAction) => void;
  private readonly onFirstInteraction?: () => void;
  private readonly swipeThreshold: number;
  private readonly doubleTapWindowMs: number;

  private attached = false;
  private touchId: number | null = null;
  private startX = 0;
  private startY = 0;
  private startTime = 0;
  private swipeConsumed = false;
  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private interacted = false;

  constructor(options: ControlsOptions) {
    this.target = options.target;
    this.onAction = options.onAction;
    this.onFirstInteraction = options.onFirstInteraction;
    this.swipeThreshold = options.swipeThresholdPx ?? 26;
    this.doubleTapWindowMs = options.doubleTapWindowMs ?? 290;
  }

  public attach(): void {
    if (this.attached) return;
    this.attached = true;

    this.target.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.target.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    this.target.addEventListener('touchend', this.handleTouchEnd, { passive: false });
    this.target.addEventListener('touchcancel', this.handleTouchCancel, { passive: true });
    this.target.addEventListener('mousedown', this.handleMouseDown, { passive: true });
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
  }

  public detach(): void {
    if (!this.attached) return;
    this.attached = false;

    this.target.removeEventListener('touchstart', this.handleTouchStart);
    this.target.removeEventListener('touchmove', this.handleTouchMove);
    this.target.removeEventListener('touchend', this.handleTouchEnd);
    this.target.removeEventListener('touchcancel', this.handleTouchCancel);
    this.target.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private notifyInteraction(): void {
    if (!this.interacted) {
      this.interacted = true;
      this.onFirstInteraction?.();
    }
  }

  private isInteractiveElement(el: EventTarget | null): boolean {
    if (!(el instanceof Element)) return false;
    return Boolean(el.closest('button, a, input, select, textarea, [data-ui-interactive="true"]'));
  }

  private readonly handleMouseDown = (e: MouseEvent): void => {
    this.notifyInteraction();
    if (this.isInteractiveElement(e.target)) return;
  };

  private readonly handleTouchStart = (e: TouchEvent): void => {
    this.notifyInteraction();
    if (this.isInteractiveElement(e.target)) return;

    // Prevent double-tap zoom / scroll bounce on the active canvas
    if (e.cancelable) {
      e.preventDefault();
    }

    if (this.touchId !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;

    this.touchId = touch.identifier;
    this.startX = touch.clientX;
    this.startY = touch.clientY;
    this.startTime = performance.now();
    this.swipeConsumed = false;
  };

  private readonly handleTouchMove = (e: TouchEvent): void => {
    if (this.touchId === null) return;
    if (e.cancelable) {
      e.preventDefault();
    }
    if (this.swipeConsumed) return;

    const touch = this.findTouch(e.changedTouches, this.touchId);
    if (!touch) return;

    const dx = touch.clientX - this.startX;
    const dy = touch.clientY - this.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) < this.swipeThreshold) return;

    this.swipeConsumed = true;
    if (absX >= absY) {
      this.onAction(dx > 0 ? 'right' : 'left');
    } else {
      this.onAction(dy < 0 ? 'jump' : 'slide');
    }
  };

  private readonly handleTouchEnd = (e: TouchEvent): void => {
    if (this.touchId === null) return;
    const touch = this.findTouch(e.changedTouches, this.touchId);
    if (!touch) return;

    if (e.cancelable && !this.isInteractiveElement(e.target)) {
      e.preventDefault();
    }

    const now = performance.now();
    const dx = touch.clientX - this.startX;
    const dy = touch.clientY - this.startY;
    const dist = Math.hypot(dx, dy);

    // Check for quick double-tap to trigger Curse Surge
    if (!this.swipeConsumed && dist < 16 && now - this.startTime < 220) {
      const dt = now - this.lastTapTime;
      const tapDist = Math.hypot(touch.clientX - this.lastTapX, touch.clientY - this.lastTapY);
      if (dt > 30 && dt < this.doubleTapWindowMs && tapDist < 56) {
        this.onAction('surge');
        this.lastTapTime = 0;
      } else {
        this.lastTapTime = now;
        this.lastTapX = touch.clientX;
        this.lastTapY = touch.clientY;
      }
    }

    this.touchId = null;
    this.swipeConsumed = false;
  };

  private readonly handleTouchCancel = (): void => {
    this.touchId = null;
    this.swipeConsumed = false;
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    this.notifyInteraction();

    // Ignore key repeats so holding left/right doesn't overshoot lanes
    if (e.repeat) return;

    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        e.preventDefault();
        this.onAction('left');
        break;
      case 'ArrowRight':
      case 'KeyD':
        e.preventDefault();
        this.onAction('right');
        break;
      case 'ArrowUp':
      case 'KeyW':
      case 'Space':
        e.preventDefault();
        this.onAction('jump');
        break;
      case 'ArrowDown':
      case 'KeyS':
      case 'ControlLeft':
        e.preventDefault();
        this.onAction('slide');
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
      case 'KeyE':
        e.preventDefault();
        this.onAction('surge');
        break;
      case 'Escape':
      case 'KeyP':
        e.preventDefault();
        this.onAction('pause');
        break;
    }
  };

  private findTouch(list: TouchList, id: number): Touch | null {
    for (let i = 0; i < list.length; i += 1) {
      const t = list.item(i);
      if (t && t.identifier === id) return t;
    }
    return null;
  }
}
