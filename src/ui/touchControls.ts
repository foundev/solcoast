import type { InputManager, TouchActionName } from '../core/input';

export const TOUCH_MODE_STORAGE_KEY = 'solcoast_touch_mode_v1';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface TouchEnvironmentProbe {
  userAgent?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  anyCoarsePointer?: boolean;
  hasFinePointer?: boolean;
  search?: string;
}

export interface TouchHudSyncState {
  driving: boolean;
  indoors: boolean;
  modalOpen: boolean;
  interactPrompt: string | null;
  hasActiveMission: boolean;
  elevatorFloors: { floorNumber: 1 | 2 | 3 | 4; label: string; locked: boolean; current: boolean }[];
}

/**
 * Pure detection helper for iPhone, iPad (including iPadOS 13+ desktop Safari UA),
 * Android, and generic touch-first tablets/phones.
 */
export function detectTouchFirstDevice(probe?: TouchEnvironmentProbe): {
  isTouchDevice: boolean;
  isIOSOrIPadOS: boolean;
  forcedByQuery: TouchControlsMode | null;
} {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;

  const ua = probe?.userAgent ?? nav?.userAgent ?? '';
  const maxTouchPoints = probe?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;
  const search = probe?.search ?? win?.location?.search ?? '';

  const params = new URLSearchParams(search);
  const queryVal = params.get('touch');
  const forcedByQuery: TouchControlsMode | null =
    queryVal === '1' || queryVal === 'on' || queryVal === 'true'
      ? 'on'
      : queryVal === '0' || queryVal === 'off' || queryVal === 'false'
        ? 'off'
        : null;

  const isIOSOrIPadOS =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  const isMobileUa =
    isIOSOrIPadOS || /Android|Mobile|Tablet|Silk|Kindle|SamsungBrowser/i.test(ua);

  const coarsePointer =
    probe?.coarsePointer ??
    (win?.matchMedia ? win.matchMedia('(pointer: coarse)').matches : false);
  const anyCoarsePointer =
    probe?.anyCoarsePointer ??
    (win?.matchMedia ? win.matchMedia('(any-pointer: coarse)').matches : false);
  const hasFinePointer =
    probe?.hasFinePointer ??
    (win?.matchMedia ? win.matchMedia('(pointer: fine)').matches : false);

  const isTouchDevice =
    isMobileUa || coarsePointer || (maxTouchPoints > 0 && anyCoarsePointer && !hasFinePointer);

  return { isTouchDevice, isIOSOrIPadOS, forcedByQuery };
}

export function loadTouchControlsMode(): TouchControlsMode {
  try {
    const raw = window.localStorage.getItem(TOUCH_MODE_STORAGE_KEY);
    if (raw === 'auto' || raw === 'on' || raw === 'off') return raw;
  } catch {
    // Ignore restricted storage (e.g. Safari Private Browsing)
  }
  return 'auto';
}

export function saveTouchControlsMode(mode: TouchControlsMode): void {
  try {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy errors
  }
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function summarizeInteractLabel(prompt: string): string {
  const lower = prompt.toLowerCase();
  if (lower.includes('exit') && lower.includes('foot')) return 'EXIT';
  if (lower.includes('exit') || lower.includes('step outside') || lower.includes('back out')) {
    return 'EXIT';
  }
  if (lower.includes('talk') || lower.includes('speak')) return 'TALK';
  if (lower.includes('elevator') || lower.includes('floor')) return 'LIFT';
  if (lower.includes('repair') || lower.includes('respray')) return 'FIX';
  if (lower.includes('take') || lower.includes('enter') || lower.includes('drive') || lower.includes('board')) {
    return 'ENTER';
  }
  return 'ACT';
}

/**
 * Ergonomic multi-touch controller for iPhone and iPad when playing without a physical keyboard.
 *
 * - Automatically enabled on iOS/iPadOS/mobile/coarse-pointer devices
 * - Auto-hides if a physical keyboard (e.g. iPad Magic Keyboard) is pressed in 'auto' mode,
 *   and wakes back up immediately on touch
 * - Context-switches cleanly between On-Foot (floating analog thumbstick + auto-sprint + melee/jump)
 *   and Driving (wide slide-capable steering pad + Gas/Brake/Drift/Horn/Exit pedals)
 * - Uses strict DOM APIs (no innerHTML) and independent multi-touch tracking by touch identifier
 */
export class TouchControlsController {
  private readonly root: HTMLDivElement;
  private readonly topUtilityBar: HTMLDivElement;
  private readonly leftZone: HTMLDivElement;
  private readonly rightZone: HTMLDivElement;

  // On-foot left stick
  private readonly stickBase: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;
  private readonly stickSprintPill: HTMLSpanElement;

  // Driving left steering pad (supports both tap left/right and smooth horizontal thumb slide!)
  private readonly steerPad: HTMLDivElement;
  private readonly steerLeftInd: HTMLSpanElement;
  private readonly steerRightInd: HTMLSpanElement;
  private readonly steerThumb: HTMLDivElement;

  // Mode-switched right clusters
  private readonly footCluster: HTMLDivElement;
  private readonly driveCluster: HTMLDivElement;

  // Context action & elevator buttons
  private readonly contextActionWrap: HTMLDivElement;
  private readonly contextActionBtn: HTMLButtonElement;
  private readonly contextActionSub: HTMLSpanElement;
  private readonly elevatorBar: HTMLDivElement;

  // Dynamic utility buttons
  private readonly btnCancelMission: HTMLButtonElement;
  private readonly btnLights: HTMLButtonElement;
  private readonly btnPaint: HTMLButtonElement;
  private readonly btnExitVehicle: HTMLButtonElement;

  private mode: TouchControlsMode;
  private readonly envInfo: ReturnType<typeof detectTouchFirstDevice>;
  private physicalKeyboardActive = false;
  private visible = false;
  private lastDriving = false;
  private lastModalOpen = false;
  private lastInteractText: string | null = null;
  private lastElevatorKey = '';
  private lastHasMission = false;

  // Active multi-touch tracking
  private stickTouchId: number | null = null;
  private steerTouchId: number | null = null;
  private gasTouchIds = new Set<number>();
  private brakeTouchIds = new Set<number>();
  private driftTouchIds = new Set<number>();
  private hornTouchIds = new Set<number>();
  private jumpTouchIds = new Set<number>();
  private blockTouchIds = new Set<number>();

  private stickForward = 0;
  private stickRight = 0;
  private stickSprint = false;
  private steerRight = 0;

  private readonly onAudioUnlock: (() => void) | null;
  private readonly onModeChanged: ((mode: TouchControlsMode, active: boolean) => void) | null;

  constructor(
    private readonly input: InputManager,
    opts?: {
      onAudioUnlock?: () => void;
      onModeChanged?: (mode: TouchControlsMode, active: boolean) => void;
    },
  ) {
    this.onAudioUnlock = opts?.onAudioUnlock ?? null;
    this.onModeChanged = opts?.onModeChanged ?? null;
    this.envInfo = detectTouchFirstDevice();
    this.mode = this.envInfo.forcedByQuery ?? loadTouchControlsMode();

    this.root = createEl('div', 'touch-controls hidden');
    this.root.id = 'touch-controls';
    this.root.setAttribute('aria-label', 'Touch Controls');

    // 1. Compact Top Utility Strip (Journal, GPS, Camera, Time, Vehicle Lights/Paint, Cancel Mission)
    this.topUtilityBar = createEl('div', 'tc-utility-bar');
    this.topUtilityBar.appendChild(this.makeTapPill('JOURNAL', 'tc-pill', 'journal'));
    this.topUtilityBar.appendChild(this.makeTapPill('GPS', 'tc-pill', 'trackMission'));
    this.topUtilityBar.appendChild(this.makeTapPill('CAM', 'tc-pill', 'camera'));
    this.topUtilityBar.appendChild(this.makeTapPill('TIME', 'tc-pill', 'time'));

    this.btnLights = this.makeTapPill('LIGHTS', 'tc-pill tc-drive-only hidden', 'headlights');
    this.btnPaint = this.makeTapPill('PAINT', 'tc-pill tc-drive-only hidden', 'paint');
    this.btnCancelMission = this.makeTapPill('✕ MISSION', 'tc-pill tc-pill-danger hidden', 'cancelMission');
    this.topUtilityBar.append(this.btnLights, this.btnPaint, this.btnCancelMission);
    this.root.appendChild(this.topUtilityBar);

    // 2. Bottom-Left Zone: Analog Stick (On Foot) + Slide Steering Pad (Driving)
    this.leftZone = createEl('div', 'tc-left-zone');

    this.stickBase = createEl('div', 'tc-stick-base');
    const stickRing = createEl('div', 'tc-stick-ring');
    this.stickKnob = createEl('div', 'tc-stick-knob');
    this.stickSprintPill = createEl('span', 'tc-sprint-badge', 'SPRINT');
    this.stickBase.append(stickRing, this.stickKnob, this.stickSprintPill);
    this.bindStickEvents(this.stickBase);

    this.steerPad = createEl('div', 'tc-steer-pad hidden');
    this.steerLeftInd = createEl('span', 'tc-steer-arrow tc-steer-left', '◀');
    this.steerRightInd = createEl('span', 'tc-steer-arrow tc-steer-right', '▶');
    const steerCenterLine = createEl('div', 'tc-steer-center');
    this.steerThumb = createEl('div', 'tc-steer-thumb');
    this.steerPad.append(this.steerLeftInd, steerCenterLine, this.steerThumb, this.steerRightInd);
    this.bindSteerEvents(this.steerPad);

    this.leftZone.append(this.stickBase, this.steerPad);
    this.root.appendChild(this.leftZone);

    // 3. Bottom-Right Zone: Context Interact + Elevator Floors + On-Foot Combat/Jump + Driving Pedals
    this.rightZone = createEl('div', 'tc-right-zone');

    // Contextual interact button & elevator floor buttons
    this.contextActionWrap = createEl('div', 'tc-context-wrap hidden');
    this.elevatorBar = createEl('div', 'tc-elevator-bar hidden');
    this.contextActionBtn = createEl('button', 'tc-context-btn');
    this.contextActionBtn.type = 'button';
    const ctxTitle = createEl('span', 'tc-context-title', 'ACT');
    this.contextActionSub = createEl('span', 'tc-context-sub', '');
    this.contextActionBtn.append(ctxTitle, this.contextActionSub);
    this.bindTapButton(this.contextActionBtn, 'interact');
    this.contextActionWrap.append(this.elevatorBar, this.contextActionBtn);

    // On-Foot Action Cluster (Punch, Heavy, Block, Jump)
    this.footCluster = createEl('div', 'tc-foot-cluster');
    const btnPunch = this.makeActionCircle('PUNCH', 'tc-btn tc-btn-punch');
    this.bindTapButton(btnPunch, 'punch');

    const btnHeavy = this.makeActionCircle('HEAVY', 'tc-btn tc-btn-heavy');
    this.bindTapButton(btnHeavy, 'heavy');

    const btnBlock = this.makeActionCircle('BLOCK', 'tc-btn tc-btn-block');
    this.bindHoldButton(btnBlock, this.blockTouchIds);

    const btnJump = this.makeActionCircle('JUMP', 'tc-btn tc-btn-jump');
    this.bindHoldButton(btnJump, this.jumpTouchIds);

    this.footCluster.append(btnHeavy, btnBlock, btnJump, btnPunch);

    // Driving Pedal Cluster (Exit, Horn, Drift, Brake/Rev, Gas)
    this.driveCluster = createEl('div', 'tc-drive-cluster hidden');
    const driveTopRow = createEl('div', 'tc-drive-top-row');
    this.btnExitVehicle = this.makeActionCircle('EXIT', 'tc-btn tc-btn-exit');
    this.bindTapButton(this.btnExitVehicle, 'interact');

    const btnHorn = this.makeActionCircle('HORN', 'tc-btn tc-btn-horn');
    this.bindHoldButton(btnHorn, this.hornTouchIds);

    const btnDrift = this.makeActionCircle('DRIFT', 'tc-btn tc-btn-drift');
    this.bindHoldButton(btnDrift, this.driftTouchIds);
    driveTopRow.append(btnHorn, btnDrift, this.btnExitVehicle);

    const pedalRow = createEl('div', 'tc-pedal-row');
    const btnBrake = createEl('button', 'tc-pedal tc-pedal-brake');
    btnBrake.type = 'button';
    btnBrake.append(
      createEl('span', 'tc-pedal-label', 'BRAKE'),
      createEl('span', 'tc-pedal-sub', 'REV'),
    );
    this.bindHoldButton(btnBrake, this.brakeTouchIds);

    const btnGas = createEl('button', 'tc-pedal tc-pedal-gas');
    btnGas.type = 'button';
    btnGas.append(
      createEl('span', 'tc-pedal-label', 'GAS'),
      createEl('span', 'tc-pedal-sub', 'GO'),
    );
    this.bindHoldButton(btnGas, this.gasTouchIds);

    pedalRow.append(btnBrake, btnGas);
    this.driveCluster.append(driveTopRow, pedalRow);

    this.rightZone.append(this.contextActionWrap, this.footCluster, this.driveCluster);
    this.root.appendChild(this.rightZone);

    // Append inside #hud so it shares layering with HUD panels while staying below Pause/Dialogue/Journal modals
    const hudRoot = document.getElementById('hud') ?? document.body;
    hudRoot.appendChild(this.root);

    // Also make the existing #interact-prompt pill tappable on touch devices!
    const interactPromptEl = document.getElementById('interact-prompt');
    if (interactPromptEl) {
      interactPromptEl.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.onAudioUnlock?.();
          this.input.triggerTouchAction('interact');
        },
        { passive: false },
      );
      interactPromptEl.addEventListener('click', () => {
        if (!this.visible) return;
        this.onAudioUnlock?.();
        this.input.triggerTouchAction('interact');
      });
    }

    // Hook InputManager device switch notifications (iPad keyboard connect/use vs touchscreen tap)
    this.input.setDeviceSwitchCallbacks(
      () => this.notifyPhysicalKeyboardUsed(),
      () => this.notifyTouchUsed(),
    );

    window.addEventListener('blur', this.resetAllTouches);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.refreshVisibility();
  }

  public getMode(): TouchControlsMode {
    return this.mode;
  }

  public isActive(): boolean {
    return this.visible;
  }

  public setMode(nextMode: TouchControlsMode): void {
    this.mode = nextMode;
    saveTouchControlsMode(nextMode);
    if (nextMode === 'on') {
      this.physicalKeyboardActive = false;
    }
    this.refreshVisibility();
  }

  public notifyPhysicalKeyboardUsed(): void {
    if (this.mode !== 'auto') return;
    if (!this.physicalKeyboardActive) {
      this.physicalKeyboardActive = true;
      this.refreshVisibility();
    }
  }

  public notifyTouchUsed(): void {
    this.onAudioUnlock?.();
    if (this.mode !== 'auto') return;
    if (this.physicalKeyboardActive || !this.visible) {
      this.physicalKeyboardActive = false;
      this.refreshVisibility(true);
    }
  }

  private shouldShowControls(forceTouchSeen = false): boolean {
    if (this.mode === 'on') return true;
    if (this.mode === 'off') return false;
    if (this.physicalKeyboardActive) return false;
    return this.envInfo.isTouchDevice || forceTouchSeen;
  }

  private refreshVisibility(forceTouchSeen = false): void {
    const nextVisible = this.shouldShowControls(forceTouchSeen);
    const changed = nextVisible !== this.visible;
    this.visible = nextVisible;
    document.body.classList.toggle('touch-ui-active', this.visible);
    this.root.classList.toggle('hidden', !this.visible || this.lastModalOpen);
    if (!this.visible) {
      this.resetAllTouches();
    }
    if (changed) {
      this.onModeChanged?.(this.mode, this.visible);
    }
  }

  /** Called every frame from main loop to keep layout synced with Driving/On-Foot, Modals & Context Prompts. */
  public syncState(state: TouchHudSyncState): void {
    if (state.modalOpen !== this.lastModalOpen) {
      this.lastModalOpen = state.modalOpen;
      if (state.modalOpen) {
        this.resetAllTouches();
      }
      this.root.classList.toggle('hidden', !this.visible || this.lastModalOpen);
    }

    if (!this.visible) return;

    if (state.driving !== this.lastDriving) {
      this.lastDriving = state.driving;
      this.resetAllTouches();
      this.stickBase.classList.toggle('hidden', state.driving);
      this.steerPad.classList.toggle('hidden', !state.driving);
      this.footCluster.classList.toggle('hidden', state.driving);
      this.driveCluster.classList.toggle('hidden', !state.driving);
      this.btnLights.classList.toggle('hidden', !state.driving);
      this.btnPaint.classList.toggle('hidden', !state.driving);
    }

    if (state.hasActiveMission !== this.lastHasMission) {
      this.lastHasMission = state.hasActiveMission;
      this.btnCancelMission.classList.toggle('hidden', !state.hasActiveMission);
    }

    // Sync contextual interact action pill (when driving, Exit already lives in the pedal cluster,
    // so only show the extra context banner if it's a special action like Respray/Mission/NPC!)
    const effectivePrompt =
      state.driving && state.interactPrompt && /^Exit\s/i.test(state.interactPrompt)
        ? null
        : state.interactPrompt;

    if (effectivePrompt !== this.lastInteractText) {
      this.lastInteractText = effectivePrompt;
      const showCtx = Boolean(effectivePrompt) || state.elevatorFloors.length > 0;
      this.contextActionWrap.classList.toggle('hidden', !showCtx);
      if (effectivePrompt) {
        this.contextActionBtn.classList.remove('hidden');
        const titleEl = this.contextActionBtn.firstElementChild;
        if (titleEl) titleEl.textContent = summarizeInteractLabel(effectivePrompt);
        this.contextActionSub.textContent =
          effectivePrompt.length > 26 ? `${effectivePrompt.slice(0, 24)}…` : effectivePrompt;
      } else {
        this.contextActionBtn.classList.add('hidden');
      }
    }

    // Sync elevator floor buttons (1F / 2F / 3F / 4F) indoors
    const elevKey = state.elevatorFloors
      .map((f) => `${f.floorNumber}:${f.locked ? 1 : 0}:${f.current ? 1 : 0}`)
      .join('|');
    if (elevKey !== this.lastElevatorKey) {
      this.lastElevatorKey = elevKey;
      this.elevatorBar.replaceChildren();
      if (state.elevatorFloors.length > 1) {
        this.elevatorBar.classList.remove('hidden');
        for (const fl of state.elevatorFloors) {
          const btn = createEl(
            'button',
            `tc-floor-btn${fl.current ? ' current' : ''}${fl.locked ? ' locked' : ''}`,
            fl.locked ? `🔒${fl.floorNumber}F` : `${fl.floorNumber}F`,
          );
          btn.type = 'button';
          btn.addEventListener(
            'touchstart',
            (e) => {
              e.preventDefault();
              e.stopPropagation();
              this.onAudioUnlock?.();
              this.input.triggerTouchFloorDigit(fl.floorNumber);
            },
            { passive: false },
          );
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.onAudioUnlock?.();
            this.input.triggerTouchFloorDigit(fl.floorNumber);
          });
          this.elevatorBar.appendChild(btn);
        }
      } else {
        this.elevatorBar.classList.add('hidden');
      }
    }
  }

  private pushContinuousState(): void {
    if (this.lastDriving) {
      const forward =
        (this.gasTouchIds.size > 0 ? 1 : 0) - (this.brakeTouchIds.size > 0 ? 1 : 0);
      this.input.setTouchContinuous({
        forward,
        right: this.steerRight,
        handbrakeOrJump: this.driftTouchIds.size > 0,
        sprint: false,
        horn: this.hornTouchIds.size > 0,
        blocking: false,
      });
    } else {
      this.input.setTouchContinuous({
        forward: this.stickForward,
        right: this.stickRight,
        handbrakeOrJump: this.jumpTouchIds.size > 0,
        sprint: this.stickSprint,
        horn: false,
        blocking: this.blockTouchIds.size > 0,
      });
    }
  }

  private resetAllTouches = (): void => {
    this.stickTouchId = null;
    this.steerTouchId = null;
    this.gasTouchIds.clear();
    this.brakeTouchIds.clear();
    this.driftTouchIds.clear();
    this.hornTouchIds.clear();
    this.jumpTouchIds.clear();
    this.blockTouchIds.clear();
    this.stickForward = 0;
    this.stickRight = 0;
    this.stickSprint = false;
    this.steerRight = 0;
    this.stickKnob.style.transform = 'translate(-50%, -50%)';
    this.stickBase.classList.remove('active', 'sprinting');
    this.steerThumb.style.transform = 'translate(-50%, -50%)';
    this.steerPad.classList.remove('active', 'steer-left', 'steer-right');
    for (const el of this.root.querySelectorAll('.pressed')) {
      el.classList.remove('pressed');
    }
    this.input.setTouchContinuous({
      forward: 0,
      right: 0,
      handbrakeOrJump: false,
      sprint: false,
      horn: false,
      blocking: false,
    });
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.resetAllTouches();
    }
  };

  private makeActionCircle(label: string, className: string): HTMLButtonElement {
    const btn = createEl('button', className);
    btn.type = 'button';
    btn.appendChild(createEl('span', 'tc-btn-label', label));
    return btn;
  }

  private makeTapPill(label: string, className: string, action: TouchActionName): HTMLButtonElement {
    const btn = createEl('button', className, label);
    btn.type = 'button';
    this.bindTapButton(btn, action);
    return btn;
  }

  private bindTapButton(el: HTMLElement, action: TouchActionName): void {
    let lastTouchTap = -10000;
    el.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        lastTouchTap = performance.now();
        this.onAudioUnlock?.();
        el.classList.add('pressed');
        this.input.triggerTouchAction(action);
      },
      { passive: false },
    );
    const clear = () => el.classList.remove('pressed');
    el.addEventListener('touchend', clear, { passive: true });
    el.addEventListener('touchcancel', clear, { passive: true });
    // Mouse fallback when testing with ?touch=1 or Touch Controls: Always On
    el.addEventListener('click', (e) => {
      if (performance.now() - lastTouchTap < 600) return;
      e.stopPropagation();
      this.onAudioUnlock?.();
      this.input.triggerTouchAction(action);
    });
  }

  private bindHoldButton(el: HTMLElement, activeSet: Set<number>): void {
    const syncPressed = () => {
      el.classList.toggle('pressed', activeSet.size > 0);
      this.pushContinuousState();
    };
    el.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onAudioUnlock?.();
        for (let i = 0; i < e.changedTouches.length; i++) {
          activeSet.add(e.changedTouches[i].identifier);
        }
        syncPressed();
      },
      { passive: false },
    );
    const releaseTouch = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        activeSet.delete(e.changedTouches[i].identifier);
      }
      syncPressed();
    };
    el.addEventListener('touchend', releaseTouch, { passive: true });
    el.addEventListener('touchcancel', releaseTouch, { passive: true });

    // Mouse hold fallback for desktop testing (?touch=1 / Always On)
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.onAudioUnlock?.();
      activeSet.add(-1);
      syncPressed();
    });
    const releaseMouse = () => {
      if (activeSet.delete(-1)) {
        syncPressed();
      }
    };
    window.addEventListener('mouseup', releaseMouse);
  }

  private bindStickEvents(base: HTMLDivElement): void {
    const updateFromPoint = (clientX: number, clientY: number) => {
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = Math.max(24, rect.width * 0.40);
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      const normMag = Math.min(1, dist / maxR);
      const deadzone = 0.13;
      if (normMag < deadzone) {
        this.stickRight = 0;
        this.stickForward = 0;
        this.stickSprint = false;
      } else {
        const scaled = (normMag - deadzone) / (1 - deadzone);
        const ux = dx / Math.max(dist, 0.001);
        const uy = dy / Math.max(dist, 0.001);
        this.stickRight = Math.max(-1, Math.min(1, ux * scaled));
        this.stickForward = Math.max(-1, Math.min(1, -uy * scaled));
        // Auto-sprint when pushing past 82% outer ring (effortless one-thumb sprint on iOS!)
        this.stickSprint = normMag >= 0.82 && this.stickForward > 0.25;
      }
      this.stickKnob.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
      base.classList.add('active');
      base.classList.toggle('sprinting', this.stickSprint);
      this.pushContinuousState();
    };

    const resetStick = () => {
      this.stickTouchId = null;
      this.stickForward = 0;
      this.stickRight = 0;
      this.stickSprint = false;
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
      base.classList.remove('active', 'sprinting');
      this.pushContinuousState();
    };

    base.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onAudioUnlock?.();
        if (this.stickTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this.stickTouchId = t.identifier;
          updateFromPoint(t.clientX, t.clientY);
        }
      },
      { passive: false },
    );

    base.addEventListener(
      'touchmove',
      (e) => {
        if (this.stickTouchId === null) return;
        e.preventDefault();
        e.stopPropagation();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.stickTouchId) {
            updateFromPoint(t.clientX, t.clientY);
            break;
          }
        }
      },
      { passive: false },
    );

    const onTouchEnd = (e: TouchEvent) => {
      if (this.stickTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.stickTouchId) {
          resetStick();
          break;
        }
      }
    };
    base.addEventListener('touchend', onTouchEnd, { passive: true });
    base.addEventListener('touchcancel', onTouchEnd, { passive: true });

    // Mouse fallback for desktop previewing (?touch=1)
    let mouseDragging = false;
    base.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.onAudioUnlock?.();
      mouseDragging = true;
      updateFromPoint(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => {
      if (mouseDragging) updateFromPoint(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', () => {
      if (mouseDragging) {
        mouseDragging = false;
        resetStick();
      }
    });
  }

  private bindSteerEvents(pad: HTMLDivElement): void {
    const updateSteer = (clientX: number) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const halfW = Math.max(30, rect.width * 0.44);
      const raw = Math.max(-1, Math.min(1, (clientX - cx) / halfW));
      // Small center deadzone with snappy response on left/right sides (works great for both tapping & sliding!)
      const abs = Math.abs(raw);
      const steer = abs < 0.08 ? 0 : Math.sign(raw) * Math.min(1, 0.25 + ((abs - 0.08) / 0.92) * 0.75);
      this.steerRight = steer;
      const dxPx = raw * halfW * 0.78;
      this.steerThumb.style.transform = `translate(calc(-50% + ${dxPx.toFixed(1)}px), -50%)`;
      pad.classList.add('active');
      pad.classList.toggle('steer-left', steer < -0.05);
      pad.classList.toggle('steer-right', steer > 0.05);
      this.pushContinuousState();
    };

    const resetSteer = () => {
      this.steerTouchId = null;
      this.steerRight = 0;
      this.steerThumb.style.transform = 'translate(-50%, -50%)';
      pad.classList.remove('active', 'steer-left', 'steer-right');
      this.pushContinuousState();
    };

    pad.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onAudioUnlock?.();
        if (this.steerTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this.steerTouchId = t.identifier;
          updateSteer(t.clientX);
        }
      },
      { passive: false },
    );

    pad.addEventListener(
      'touchmove',
      (e) => {
        if (this.steerTouchId === null) return;
        e.preventDefault();
        e.stopPropagation();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.steerTouchId) {
            updateSteer(t.clientX);
            break;
          }
        }
      },
      { passive: false },
    );

    const onEnd = (e: TouchEvent) => {
      if (this.steerTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.steerTouchId) {
          resetSteer();
          break;
        }
      }
    };
    pad.addEventListener('touchend', onEnd, { passive: true });
    pad.addEventListener('touchcancel', onEnd, { passive: true });

    // Mouse fallback for desktop previewing (?touch=1)
    let mouseDragging = false;
    pad.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.onAudioUnlock?.();
      mouseDragging = true;
      updateSteer(e.clientX);
    });
    window.addEventListener('mousemove', (e) => {
      if (mouseDragging) updateSteer(e.clientX);
    });
    window.addEventListener('mouseup', () => {
      if (mouseDragging) {
        mouseDragging = false;
        resetSteer();
      }
    });
  }

  public dispose(): void {
    this.resetAllTouches();
    window.removeEventListener('blur', this.resetAllTouches);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.input.setDeviceSwitchCallbacks(null, null);
    document.body.classList.remove('touch-ui-active');
    this.root.remove();
  }
}
