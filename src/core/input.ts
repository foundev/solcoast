export interface InputSnapshot {
  forward: number; // -1..+1
  right: number; // -1..+1
  handbrakeOrJump: boolean;
  sprint: boolean;
  horn: boolean;
  blocking: boolean;
  mouseDX: number;
  mouseDY: number;
  wheelDelta: number;
  // Single-frame edge triggers
  interactPressed: boolean;
  attackPressed: boolean;
  punchPressed: boolean;
  heavyAttackPressed: boolean;
  blockHeld: boolean;
  journalPressed: boolean;
  cameraCyclePressed: boolean;
  timeCyclePressed: boolean;
  paintCyclePressed: boolean;
  headlightsPressed: boolean;
  trackMissionPressed: boolean;
  cancelMissionPressed: boolean;
  quickSavePressed: boolean;
  audioTogglePressed: boolean;
  pausePressed: boolean;
  floorDigitPressed: 0 | 1 | 2 | 3 | 4;
}

const GAME_CONTROL_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyE',
  'KeyF',
  'KeyG',
  'KeyJ',
  'KeyQ',
  'KeyR',
  'KeyV',
  'KeyC',
  'KeyT',
  'KeyP',
  'KeyL',
  'KeyH',
  'KeyM',
  'KeyX',
  'KeyU',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'F5',
]);

export type TouchActionName =
  | 'interact'
  | 'punch'
  | 'heavy'
  | 'journal'
  | 'camera'
  | 'time'
  | 'paint'
  | 'headlights'
  | 'trackMission'
  | 'cancelMission'
  | 'quickSave'
  | 'audioToggle'
  | 'pause';

export interface TouchContinuousState {
  forward: number; // -1..+1
  right: number; // -1..+1
  handbrakeOrJump: boolean;
  sprint: boolean;
  horn: boolean;
  blocking: boolean;
}

export class InputManager {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private wheelDelta = 0;
  private dragging = false;
  private rightMouseHeld = false;
  private lastX = 0;
  private lastY = 0;
  private downX = 0;
  private downY = 0;
  private downTime = 0;
  private downButton = -1;
  private dragMoved = false;
  private punchClickQueued = false;
  public pointerLocked = false;

  // Virtual touch controls state (iPhone / iPad keyboardless play)
  private touchState: TouchContinuousState = {
    forward: 0,
    right: 0,
    handbrakeOrJump: false,
    sprint: false,
    horn: false,
    blocking: false,
  };
  private touchActions = new Set<TouchActionName>();
  private touchFloorDigit: 0 | 1 | 2 | 3 | 4 = 0;
  private lastTouchEventTime = -10000;
  private onPhysicalKeyCallback: (() => void) | null = null;
  private onTouchUsedCallback: (() => void) | null = null;

  // Direct canvas multi-touch camera orbit & two-finger pinch zoom
  private activeCanvasTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('blur', this.onClearAll);
    window.addEventListener('focus', this.onClearAll);
    window.addEventListener('pagehide', this.onClearAll);
    window.addEventListener('compositionstart', this.onClearAll);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('touchstart', this.onCanvasTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.onCanvasTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onCanvasTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', this.onCanvasTouchEnd, { passive: true });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  /** Register callbacks for automatic keyboard <-> touch control switching (e.g. iPad Magic Keyboard). */
  public setDeviceSwitchCallbacks(
    onPhysicalKey: (() => void) | null,
    onTouchUsed: (() => void) | null,
  ): void {
    this.onPhysicalKeyCallback = onPhysicalKey;
    this.onTouchUsedCallback = onTouchUsed;
  }

  /** Update continuous virtual touch axes/holds from the on-screen iPhone/iPad controller. */
  public setTouchContinuous(partial: Partial<TouchContinuousState>): void {
    if (partial.forward !== undefined) this.touchState.forward = Math.max(-1, Math.min(1, partial.forward));
    if (partial.right !== undefined) this.touchState.right = Math.max(-1, Math.min(1, partial.right));
    if (partial.handbrakeOrJump !== undefined) this.touchState.handbrakeOrJump = partial.handbrakeOrJump;
    if (partial.sprint !== undefined) this.touchState.sprint = partial.sprint;
    if (partial.horn !== undefined) this.touchState.horn = partial.horn;
    if (partial.blocking !== undefined) this.touchState.blocking = partial.blocking;
  }

  /** Queue a single-frame edge-triggered virtual touch action. */
  public triggerTouchAction(action: TouchActionName): void {
    this.touchActions.add(action);
  }

  /** Queue a direct floor/dialogue digit tap (1..4) from touch UI. */
  public triggerTouchFloorDigit(digit: 1 | 2 | 3 | 4): void {
    this.touchFloorDigit = digit;
  }

  /** Add camera look delta from touch drag. */
  public addTouchLook(dx: number, dy: number): void {
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  /** Immediately releases all held keys, touch axes & mouse drag state (prevents stuck movement on pause/focus changes). */
  public clearAll(): void {
    this.keys.clear();
    this.justPressed.clear();
    this.touchState.forward = 0;
    this.touchState.right = 0;
    this.touchState.handbrakeOrJump = false;
    this.touchState.sprint = false;
    this.touchState.horn = false;
    this.touchState.blocking = false;
    this.touchActions.clear();
    this.touchFloorDigit = 0;
    this.activeCanvasTouches.clear();
    this.lastPinchDist = 0;
    this.dragging = false;
    this.rightMouseHeld = false;
    this.dragMoved = false;
    this.downButton = -1;
    this.punchClickQueued = false;
  }

  private syncModifierKeys(e: KeyboardEvent | MouseEvent): void {
    // Reconcile Shift state in case a Shift keyup was dropped by the OS
    if (!e.shiftKey) {
      this.keys.delete('ShiftLeft');
      this.keys.delete('ShiftRight');
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    // On macOS, holding Command/Meta (or Ctrl/Alt OS shortcuts) swallows subsequent keyup events for
    // already-held movement keys (e.g. W/A/S/D), causing stuck movement! Clear held keys immediately.
    if (
      code === 'MetaLeft' ||
      code === 'MetaRight' ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    ) {
      this.keys.clear();
      return;
    }

    // Prevent macOS press-and-hold character accent popups on A/E/S/W and browser scrolling on Space/Arrows!
    if (GAME_CONTROL_CODES.has(code)) {
      e.preventDefault();
      this.onPhysicalKeyCallback?.();
    }

    this.syncModifierKeys(e);

    if (!this.keys.has(code) && !e.repeat) {
      this.justPressed.add(code);
    }
    this.keys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    // Releasing macOS Command key: any key released while Command was down never sent keyup, so clear all!
    if (code === 'MetaLeft' || code === 'MetaRight') {
      this.keys.clear();
      return;
    }
    this.keys.delete(code);
    this.syncModifierKeys(e);
  };

  private onClearAll = (): void => {
    this.clearAll();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearAll();
    }
  };

  private isSyntheticMouseFromTouch(): boolean {
    return performance.now() - this.lastTouchEventTime < 700;
  }

  private onCanvasTouchStart = (e: TouchEvent): void => {
    this.lastTouchEventTime = performance.now();
    this.onTouchUsedCallback?.();
    e.preventDefault();
    if (
      typeof HTMLElement !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== this.canvas
    ) {
      document.activeElement.blur();
    }
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      this.activeCanvasTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    if (this.activeCanvasTouches.size === 2) {
      const pts = [...this.activeCanvasTouches.values()];
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    } else {
      this.lastPinchDist = 0;
    }
  };

  private onCanvasTouchMove = (e: TouchEvent): void => {
    this.lastTouchEventTime = performance.now();
    e.preventDefault();
    if (this.activeCanvasTouches.size === 1) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const prev = this.activeCanvasTouches.get(t.identifier);
        if (!prev) continue;
        // Slightly boosted sensitivity for effortless one-thumb camera look on iPhone/iPad glass
        this.mouseDX += (t.clientX - prev.x) * 1.45;
        this.mouseDY += (t.clientY - prev.y) * 1.25;
        prev.x = t.clientX;
        prev.y = t.clientY;
      }
    } else if (this.activeCanvasTouches.size >= 2) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const prev = this.activeCanvasTouches.get(t.identifier);
        if (prev) {
          prev.x = t.clientX;
          prev.y = t.clientY;
        }
      }
      const pts = [...this.activeCanvasTouches.values()];
      if (pts.length >= 2) {
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist > 0) {
          const delta = this.lastPinchDist - dist;
          if (Math.abs(delta) > 6) {
            this.wheelDelta += Math.sign(delta) * Math.min(2, Math.abs(delta) / 28);
            this.lastPinchDist = dist;
          }
        } else {
          this.lastPinchDist = dist;
        }
      }
    }
  };

  private onCanvasTouchEnd = (e: TouchEvent): void => {
    this.lastTouchEventTime = performance.now();
    for (let i = 0; i < e.changedTouches.length; i++) {
      this.activeCanvasTouches.delete(e.changedTouches[i].identifier);
    }
    if (this.activeCanvasTouches.size < 2) {
      this.lastPinchDist = 0;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.isSyntheticMouseFromTouch()) return;
    this.syncModifierKeys(e);
    if (
      typeof HTMLElement !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== this.canvas
    ) {
      document.activeElement.blur();
    }
    if (e.button === 0) {
      if (this.pointerLocked) {
        this.punchClickQueued = true;
        return;
      }
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.downTime = performance.now();
      this.downButton = 0;
      this.dragMoved = false;
    } else if (e.button === 2) {
      this.rightMouseHeld = true;
      if (!this.pointerLocked) {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.downX = e.clientX;
        this.downY = e.clientY;
        this.downTime = performance.now();
        this.downButton = 2;
        this.dragMoved = false;
      }
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (this.isSyntheticMouseFromTouch()) return;
    this.syncModifierKeys(e);
    const releaseDist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (
      !this.pointerLocked &&
      this.dragging &&
      this.downButton === 0 &&
      e.button === 0 &&
      !this.dragMoved &&
      releaseDist <= 6 &&
      performance.now() - this.downTime < 300
    ) {
      this.punchClickQueued = true;
    }
    if (e.button === 2) {
      this.rightMouseHeld = false;
    }
    this.dragging = false;
    this.downButton = -1;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.isSyntheticMouseFromTouch()) return;
    this.syncModifierKeys(e);
    if (this.pointerLocked) {
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    } else if (this.dragging) {
      if (!this.dragMoved && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 6) {
        this.dragMoved = true;
      }
      this.mouseDX += e.clientX - this.lastX;
      this.mouseDY += e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    this.wheelDelta += Math.sign(e.deltaY);
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (!this.pointerLocked) {
      this.dragging = false;
      this.rightMouseHeld = false;
    }
  };

  public requestPointerLock(): void {
    if (this.canvas.requestPointerLock) {
      try {
        this.canvas.requestPointerLock();
      } catch {
        // Fallback to drag-orbit if blocked by browser policy
      }
    }
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  public poll(): InputSnapshot {
    const keyFwd =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const keyRight =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const fwd = Math.max(-1, Math.min(1, keyFwd !== 0 ? keyFwd : this.touchState.forward));
    const right = Math.max(-1, Math.min(1, keyRight !== 0 ? keyRight : this.touchState.right));

    const attack =
      this.punchClickQueued ||
      this.justPressed.has('KeyG') ||
      this.justPressed.has('KeyV') ||
      this.touchActions.has('punch');
    const guard =
      this.keys.has('KeyQ') ||
      (this.pointerLocked && this.rightMouseHeld) ||
      this.touchState.blocking;

    const keyFloorDigit: 0 | 1 | 2 | 3 | 4 = this.justPressed.has('Digit1')
      ? 1
      : this.justPressed.has('Digit2')
        ? 2
        : this.justPressed.has('Digit3')
          ? 3
          : this.justPressed.has('Digit4')
            ? 4
            : 0;

    const snap: InputSnapshot = {
      forward: fwd,
      right,
      handbrakeOrJump: this.keys.has('Space') || this.touchState.handbrakeOrJump,
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchState.sprint,
      horn: this.keys.has('KeyH') || this.touchState.horn,
      blocking: guard,
      mouseDX: this.mouseDX,
      mouseDY: this.mouseDY,
      wheelDelta: this.wheelDelta,
      interactPressed:
        this.justPressed.has('KeyE') ||
        this.justPressed.has('KeyF') ||
        this.touchActions.has('interact'),
      attackPressed: attack,
      punchPressed: attack,
      heavyAttackPressed: this.justPressed.has('KeyR') || this.touchActions.has('heavy'),
      blockHeld: guard,
      journalPressed: this.justPressed.has('KeyJ') || this.touchActions.has('journal'),
      cameraCyclePressed: this.justPressed.has('KeyC') || this.touchActions.has('camera'),
      timeCyclePressed: this.justPressed.has('KeyT') || this.touchActions.has('time'),
      paintCyclePressed: this.justPressed.has('KeyP') || this.touchActions.has('paint'),
      headlightsPressed: this.justPressed.has('KeyL') || this.touchActions.has('headlights'),
      trackMissionPressed: this.justPressed.has('KeyM') || this.touchActions.has('trackMission'),
      cancelMissionPressed: this.justPressed.has('KeyX') || this.touchActions.has('cancelMission'),
      quickSavePressed: this.justPressed.has('F5') || this.touchActions.has('quickSave'),
      audioTogglePressed: this.justPressed.has('KeyU') || this.touchActions.has('audioToggle'),
      pausePressed: this.justPressed.has('Escape') || this.touchActions.has('pause'),
      floorDigitPressed: keyFloorDigit > 0 ? keyFloorDigit : this.touchFloorDigit,
    };

    this.justPressed.clear();
    this.touchActions.clear();
    this.touchFloorDigit = 0;
    this.punchClickQueued = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheelDelta = 0;
    return snap;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onClearAll);
    window.removeEventListener('focus', this.onClearAll);
    window.removeEventListener('pagehide', this.onClearAll);
    window.removeEventListener('compositionstart', this.onClearAll);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('touchstart', this.onCanvasTouchStart);
    this.canvas.removeEventListener('touchmove', this.onCanvasTouchMove);
    this.canvas.removeEventListener('touchend', this.onCanvasTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.onCanvasTouchEnd);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
