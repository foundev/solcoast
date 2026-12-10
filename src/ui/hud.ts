import { distXZ } from '../core/math';
import type { PlayerState } from '../entities/player';
import {
  PAINT_FINISHES,
  formatVehicleGear,
  speedToMph,
  type VehicleState,
} from '../entities/vehicle';
import {
  createPresetSettings,
  matchPresetName,
  type DrawDistanceLevel,
  type GraphicsPresetId,
  type GraphicsSettings,
  type HardwareProfile,
  type MinimapMode,
  type OceanQuality,
  type PostProcessingMode,
  type ReflectionsQuality,
  type ShadowQuality,
  type WindowPeekMode,
} from '../systems/graphicsSettings';
import { MISSIONS, type MissionManager } from '../systems/missions';
import { computePlayerRank } from '../systems/persistence';
import type { CombatTargetInfo } from '../systems/combat';
import { CASH_STASHES } from '../systems/worldActivities';
import { ALL_DISTRICT_IDS } from '../world/cityData';
import type { InteriorId } from '../world/interiors';
import type { DistrictInfo } from '../world/types';

export class HudController {
  private readonly clockEl = document.getElementById('hud-clock')!;
  private readonly districtEl = document.getElementById('hud-district')!;
  private readonly cashEl = document.getElementById('hud-cash')!;
  private readonly rankEl = document.getElementById('hud-rank')!;
  private readonly modeEl = document.getElementById('hud-mode')!;
  private readonly heatEl = document.getElementById('hud-heat');
  private readonly duffleEl = document.getElementById('hud-duffle');
  private readonly alarmEl = document.getElementById('hud-alarm');
  private readonly hpFillEl = document.getElementById('hp-bar-fill')!;
  private readonly hpValueEl = document.getElementById('hp-value')!;
  private readonly progressEl = document.getElementById('hud-progress')!;
  private readonly wantedPanel = document.getElementById('wanted-panel');
  private readonly wantedKickerEl = document.getElementById('wanted-kicker');
  private readonly wantedStarsEl = document.getElementById('wanted-stars');
  private readonly wantedChargeEl = document.getElementById('wanted-charge');
  private readonly wantedEvadeWrap = document.getElementById('wanted-evade-wrap');
  private readonly wantedEvadeLabelEl = document.getElementById('wanted-evade-label');
  private readonly wantedEvadeFill = document.getElementById('wanted-evade-fill');
  private readonly arrestWarningEl = document.getElementById('arrest-warning');
  private readonly arrestBarFill = document.getElementById('arrest-bar-fill');

  public readonly bustedOverlay = document.getElementById('busted-overlay');
  private readonly bustedChargesList = document.getElementById('busted-charges-list');
  private readonly bustedFineEl = document.getElementById('busted-fine');
  public readonly btnBustedContinue = document.getElementById('btn-busted-continue');
  private readonly perfEl = document.getElementById('hud-perf')!;
  private readonly minimapPanel = document.getElementById('minimap-panel')!;
  public readonly btnHudMenu = document.getElementById('btn-hud-menu')!;

  private readonly missionPanel = document.getElementById('mission-panel')!;
  private readonly missionCatEl = document.getElementById('mission-category')!;
  private readonly missionTitleEl = document.getElementById('mission-title')!;
  private readonly missionTimerEl = document.getElementById('mission-timer')!;
  private readonly missionObjEl = document.getElementById('mission-objective')!;
  private readonly missionStepEl = document.getElementById('mission-step')!;
  private readonly missionDistEl = document.getElementById('mission-distance')!;

  private readonly speedoPanel = document.getElementById('speedo-panel')!;
  private readonly vehicleNameEl = document.getElementById('vehicle-name')!;
  private readonly vehicleBadgeEl = document.getElementById('vehicle-badge')!;
  private readonly speedValEl = document.getElementById('speed-value')!;
  private readonly gearValEl = document.getElementById('gear-value')!;
  private readonly gearLabelEl = document.getElementById('gear-label');
  private readonly rpmFillEl = document.getElementById('rpm-bar-fill')!;
  private readonly vehHpFillEl = document.getElementById('veh-hp-bar-fill')!;
  private readonly vehHpValueEl = document.getElementById('veh-hp-value')!;
  private readonly paintNameEl = document.getElementById('paint-name')!;
  private readonly odoValEl = document.getElementById('odometer-value')!;

  private readonly targetHpPanel = document.getElementById('target-hp-panel')!;
  private readonly targetHpNameEl = document.getElementById('target-hp-name')!;
  private readonly targetHpValueEl = document.getElementById('target-hp-value')!;
  private readonly targetHpFillEl = document.getElementById('target-hp-fill')!;
  private readonly damageFlashEl = document.getElementById('damage-flash')!;
  private readonly koBannerEl = document.getElementById('ko-banner')!;
  private readonly koSubEl = document.getElementById('ko-sub')!;

  private readonly onFootPanel = document.getElementById('onfoot-panel')!;
  private readonly onFootStatusEl = document.getElementById('onfoot-status')!;
  private readonly nearestCarDistEl = document.getElementById('nearest-car-dist')!;

  private readonly interactPrompt = document.getElementById('interact-prompt')!;
  private readonly interactText = document.getElementById('interact-text')!;
  private readonly districtBanner = document.getElementById('district-banner')!;
  private readonly combatComboBadge = document.getElementById('combat-combo-badge');
  private readonly toastContainer = document.getElementById('toast-container')!;
  private readonly saveIndicator = document.getElementById('save-indicator')!;

  public readonly pauseOverlay = document.getElementById('pause-overlay')!;
  private readonly pauseMissionList = document.getElementById('pause-mission-list')!;
  private readonly tabBtnPerf = document.getElementById('tab-btn-perf')!;
  private readonly tabBtnWorld = document.getElementById('tab-btn-world')!;
  private readonly tabPanelPerf = document.getElementById('tab-panel-perf')!;
  private readonly tabPanelWorld = document.getElementById('tab-panel-world')!;
  private readonly gfxHwSummaryEl = document.getElementById('gfx-hardware-summary')!;
  private readonly gfxLiveMetricsEl = document.getElementById('gfx-live-metrics')!;
  private readonly gfxReloadBanner = document.getElementById('gfx-reload-banner')!;
  public readonly btnReloadNow = document.getElementById('btn-reload-now')!;
  private readonly presetCustomBadge = document.getElementById('preset-custom-badge')!;
  private readonly presetBtns: Record<'auto' | GraphicsPresetId, HTMLButtonElement> = {
    auto: document.getElementById('preset-auto') as HTMLButtonElement,
    low: document.getElementById('preset-low') as HTMLButtonElement,
    medium: document.getElementById('preset-medium') as HTMLButtonElement,
    high: document.getElementById('preset-high') as HTMLButtonElement,
    ultra: document.getElementById('preset-ultra') as HTMLButtonElement,
  };
  private readonly selResScale = document.getElementById('gfx-res-scale') as HTMLSelectElement;
  private readonly selFpsLimit = document.getElementById('gfx-fps-limit') as HTMLSelectElement;
  private readonly selShadows = document.getElementById('gfx-shadows') as HTMLSelectElement;
  private readonly selPostFx = document.getElementById('gfx-postfx') as HTMLSelectElement;
  private readonly selReflections = document.getElementById('gfx-reflections') as HTMLSelectElement;
  private readonly selOcean = document.getElementById('gfx-ocean') as HTMLSelectElement;
  private readonly selInteriorLights = document.getElementById('gfx-interior-lights') as HTMLSelectElement;
  private readonly selAnisotropy = document.getElementById('gfx-anisotropy') as HTMLSelectElement;
  private readonly selDrawDist = document.getElementById('gfx-draw-dist') as HTMLSelectElement;
  private readonly selTraffic = document.getElementById('gfx-traffic') as HTMLSelectElement;
  private readonly selPeds = document.getElementById('gfx-peds') as HTMLSelectElement;
  private readonly selWindowPeek = document.getElementById('gfx-window-peek') as HTMLSelectElement;
  private readonly selMinimap = document.getElementById('gfx-minimap') as HTMLSelectElement;
  private readonly chkDynamicRes = document.getElementById('gfx-dynamic-res') as HTMLInputElement;
  private readonly chkAntialias = document.getElementById('gfx-antialias') as HTMLInputElement;
  private readonly chkStreetProps = document.getElementById('gfx-street-props') as HTMLInputElement;
  private readonly chkPalms = document.getElementById('gfx-palms') as HTMLInputElement;
  private readonly chkBoats = document.getElementById('gfx-boats') as HTMLInputElement;
  private readonly chkFountains = document.getElementById('gfx-fountains') as HTMLInputElement;
  private readonly chkParticles = document.getElementById('gfx-particles') as HTMLInputElement;
  private readonly chkRagdolls = document.getElementById('gfx-ragdolls') as HTMLInputElement;
  private readonly chkPerfHud = document.getElementById('gfx-perf-hud') as HTMLInputElement;
  public readonly btnResume = document.getElementById('btn-resume')!;
  public readonly btnSave = document.getElementById('btn-save')!;
  public readonly btnExport = document.getElementById('btn-export')!;
  public readonly btnAudio = document.getElementById('btn-audio')!;
  public readonly btnReset = document.getElementById('btn-reset')!;

  private initialAntialias = true;
  private currentSettings: GraphicsSettings | null = null;

  private bannerTimer: number | null = null;
  private comboTimer: number | null = null;
  private saveTimer: number | null = null;
  private readonly textCache = new Map<HTMLElement, string>();
  private readonly hiddenCache = new Map<HTMLElement, boolean>();
  private lastRpmPct = -1;
  private lastPlayerHpPct = -1;
  private lastVehHpPct = -1;
  private lastTargetHpPct = -1;

  private setText(el: HTMLElement, text: string): void {
    if (this.textCache.get(el) === text) return;
    this.textCache.set(el, text);
    el.textContent = text;
  }

  private setHidden(el: HTMLElement, hidden: boolean): void {
    if (this.hiddenCache.get(el) === hidden) return;
    this.hiddenCache.set(el, hidden);
    el.classList.toggle('hidden', hidden);
  }

  public showToast(message: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    while (this.toastContainer.childElementCount >= 6) {
      this.toastContainer.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = `toast ${tone === 'success' ? 'toast-success' : tone === 'warn' ? 'toast-warn' : ''}`;
    el.textContent = message;
    this.toastContainer.appendChild(el);
    window.setTimeout(() => el.remove(), 4200);
  }

  public showDistrictBanner(title: string): void {
    this.districtBanner.textContent = title;
    this.districtBanner.classList.remove('hidden');
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      this.districtBanner.classList.add('hidden');
    }, 3200);
  }

  public showCombatCombo(label: string): void {
    if (!this.combatComboBadge) return;
    this.combatComboBadge.textContent = label;
    this.combatComboBadge.classList.remove('hidden');
    if (this.comboTimer !== null) window.clearTimeout(this.comboTimer);
    this.comboTimer = window.setTimeout(() => {
      this.combatComboBadge?.classList.add('hidden');
    }, 1150);
  }

  public showBustedSlip(charges: string[], fineCash: number, remainingCash: number): void {
    if (!this.bustedOverlay || !this.bustedChargesList || !this.bustedFineEl) return;
    this.bustedChargesList.replaceChildren();
    for (const c of charges) {
      const li = document.createElement('li');
      li.textContent = c;
      this.bustedChargesList.appendChild(li);
    }
    this.bustedFineEl.textContent = `Bail & Impound Fine: -$${fineCash.toLocaleString()} (Balance: $${remainingCash.toLocaleString()})`;
    this.bustedOverlay.classList.remove('hidden');
  }

  public hideBustedSlip(): void {
    this.bustedOverlay?.classList.add('hidden');
  }

  public flashSaved(): void {
    this.saveIndicator.classList.remove('hidden');
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveIndicator.classList.add('hidden');
    }, 1800);
  }

  public setAudioButton(enabled: boolean): void {
    this.btnAudio.textContent = `Audio: ${enabled ? 'ON' : 'OFF'}`;
  }

  public setPauseTab(tab: 'perf' | 'world'): void {
    const isPerf = tab === 'perf';
    this.tabBtnPerf.classList.toggle('active', isPerf);
    this.tabBtnWorld.classList.toggle('active', !isPerf);
    this.tabBtnPerf.setAttribute('aria-selected', String(isPerf));
    this.tabBtnWorld.setAttribute('aria-selected', String(!isPerf));
    this.tabPanelPerf.classList.toggle('hidden', !isPerf);
    this.tabPanelWorld.classList.toggle('hidden', isPerf);
  }

  public initGraphicsControls(
    hw: HardwareProfile,
    initialSettings: GraphicsSettings,
    activeWebGLAntialias: boolean,
    onChange: (next: GraphicsSettings) => void,
  ): void {
    this.initialAntialias = activeWebGLAntialias;
    this.gfxHwSummaryEl.textContent = `Detected: ${hw.summary}`;
    this.syncGraphicsControls(initialSettings);

    this.tabBtnPerf.addEventListener('click', () => this.setPauseTab('perf'));
    this.tabBtnWorld.addEventListener('click', () => this.setPauseTab('world'));
    this.btnReloadNow.addEventListener('click', () => window.location.reload());

    const applyUpdate = (mutator: (draft: GraphicsSettings) => void) => {
      if (!this.currentSettings) return;
      const next: GraphicsSettings = { ...this.currentSettings };
      mutator(next);
      next.preset = matchPresetName(next);
      this.syncGraphicsControls(next);
      onChange(next);
    };

    const applyPreset = (id: GraphicsPresetId) => {
      const prevPerfHud = this.currentSettings?.showPerfOverlay ?? true;
      const next = createPresetSettings(id);
      next.showPerfOverlay = prevPerfHud;
      this.syncGraphicsControls(next);
      onChange(next);
    };

    this.presetBtns.auto.addEventListener('click', () => applyPreset(hw.recommendedPreset));
    this.presetBtns.low.addEventListener('click', () => applyPreset('low'));
    this.presetBtns.medium.addEventListener('click', () => applyPreset('medium'));
    this.presetBtns.high.addEventListener('click', () => applyPreset('high'));
    this.presetBtns.ultra.addEventListener('click', () => applyPreset('ultra'));

    this.selResScale.addEventListener('change', () =>
      applyUpdate((d) => {
        d.resolutionScale = Number(this.selResScale.value);
      }),
    );
    this.selFpsLimit.addEventListener('change', () =>
      applyUpdate((d) => {
        d.fpsLimit = Number(this.selFpsLimit.value) as 0 | 30 | 60;
      }),
    );
    this.selShadows.addEventListener('change', () =>
      applyUpdate((d) => {
        d.shadows = this.selShadows.value as ShadowQuality;
      }),
    );
    this.selPostFx.addEventListener('change', () =>
      applyUpdate((d) => {
        d.postProcessing = this.selPostFx.value as PostProcessingMode;
      }),
    );
    this.selReflections.addEventListener('change', () =>
      applyUpdate((d) => {
        d.reflections = this.selReflections.value as ReflectionsQuality;
      }),
    );
    this.selOcean.addEventListener('change', () =>
      applyUpdate((d) => {
        d.oceanQuality = this.selOcean.value as OceanQuality;
      }),
    );
    this.selInteriorLights.addEventListener('change', () =>
      applyUpdate((d) => {
        d.interiorLightBudget = Number(this.selInteriorLights.value) as 2 | 4 | 8;
      }),
    );
    this.selAnisotropy.addEventListener('change', () =>
      applyUpdate((d) => {
        d.anisotropy = Number(this.selAnisotropy.value) as 1 | 2 | 4 | 8;
      }),
    );
    this.selDrawDist.addEventListener('change', () =>
      applyUpdate((d) => {
        d.drawDistance = this.selDrawDist.value as DrawDistanceLevel;
      }),
    );
    this.selTraffic.addEventListener('change', () =>
      applyUpdate((d) => {
        d.trafficDensity = Number(this.selTraffic.value);
      }),
    );
    this.selPeds.addEventListener('change', () =>
      applyUpdate((d) => {
        d.pedestrianDensity = Number(this.selPeds.value);
      }),
    );
    this.selWindowPeek.addEventListener('change', () =>
      applyUpdate((d) => {
        d.windowPeek = this.selWindowPeek.value as WindowPeekMode;
      }),
    );
    this.selMinimap.addEventListener('change', () =>
      applyUpdate((d) => {
        d.minimap = this.selMinimap.value as MinimapMode;
      }),
    );

    this.chkDynamicRes.addEventListener('change', () =>
      applyUpdate((d) => {
        d.dynamicResolution = this.chkDynamicRes.checked;
      }),
    );
    this.chkAntialias.addEventListener('change', () =>
      applyUpdate((d) => {
        d.antialias = this.chkAntialias.checked;
      }),
    );
    this.chkStreetProps.addEventListener('change', () =>
      applyUpdate((d) => {
        d.streetProps = this.chkStreetProps.checked;
      }),
    );
    this.chkPalms.addEventListener('change', () =>
      applyUpdate((d) => {
        d.palmTrees = this.chkPalms.checked;
      }),
    );
    this.chkBoats.addEventListener('change', () =>
      applyUpdate((d) => {
        d.boats = this.chkBoats.checked;
      }),
    );
    this.chkFountains.addEventListener('change', () =>
      applyUpdate((d) => {
        d.fountainsAndBirds = this.chkFountains.checked;
      }),
    );
    this.chkParticles.addEventListener('change', () =>
      applyUpdate((d) => {
        d.particlesAndSkids = this.chkParticles.checked;
      }),
    );
    this.chkRagdolls.addEventListener('change', () =>
      applyUpdate((d) => {
        d.rapierRagdolls = this.chkRagdolls.checked;
      }),
    );
    this.chkPerfHud.addEventListener('change', () =>
      applyUpdate((d) => {
        d.showPerfOverlay = this.chkPerfHud.checked;
      }),
    );
  }

  public syncGraphicsControls(s: GraphicsSettings): void {
    this.currentSettings = { ...s };
    for (const id of ['low', 'medium', 'high', 'ultra'] as const) {
      this.presetBtns[id].classList.toggle('active', s.preset === id);
    }
    this.presetBtns.auto.classList.remove('active');
    this.presetCustomBadge.classList.toggle('hidden', s.preset !== 'custom');
    this.gfxReloadBanner.classList.toggle('hidden', s.antialias === this.initialAntialias);

    this.selResScale.value = String(s.resolutionScale);
    this.selFpsLimit.value = String(s.fpsLimit);
    this.selShadows.value = s.shadows;
    this.selPostFx.value = s.postProcessing;
    this.selReflections.value = s.reflections;
    this.selOcean.value = s.oceanQuality;
    this.selInteriorLights.value = String(s.interiorLightBudget);
    this.selAnisotropy.value = String(s.anisotropy);
    this.selDrawDist.value = s.drawDistance;
    this.selTraffic.value = String(s.trafficDensity);
    this.selPeds.value = String(s.pedestrianDensity);
    this.selWindowPeek.value = s.windowPeek;
    this.selMinimap.value = s.minimap;

    this.chkDynamicRes.checked = s.dynamicResolution;
    this.chkAntialias.checked = s.antialias;
    this.chkStreetProps.checked = s.streetProps;
    this.chkPalms.checked = s.palmTrees;
    this.chkBoats.checked = s.boats;
    this.chkFountains.checked = s.fountainsAndBirds;
    this.chkParticles.checked = s.particlesAndSkids;
    this.chkRagdolls.checked = s.rapierRagdolls;
    this.chkPerfHud.checked = s.showPerfOverlay;

    this.setHidden(this.minimapPanel, s.minimap === 'off');
    this.setHidden(this.perfEl, !s.showPerfOverlay);
  }

  public updatePerfMetrics(summary: string): void {
    this.setText(this.gfxLiveMetricsEl, summary);
  }

  public setPauseMenu(
    open: boolean,
    missions: MissionManager,
    onSelectMission?: (missionId: string) => void,
  ): void {
    this.pauseOverlay.classList.toggle('hidden', !open);
    if (open) {
      this.pauseMissionList.replaceChildren();
      for (const m of MISSIONS) {
        const done = missions.completedIds.has(m.id);
        const rawBest = Object.prototype.hasOwnProperty.call(missions.bestTimes, m.id)
          ? missions.bestTimes[m.id]
          : undefined;
        const best = typeof rawBest === 'number' && Number.isFinite(rawBest) && rawBest > 0 ? rawBest : undefined;

        const row = document.createElement('div');
        row.className = `pause-mission-item ${done ? 'done' : ''}`;
        if (onSelectMission) {
          row.style.cursor = 'pointer';
          row.title = 'Click to set GPS waypoint to this mission';
          row.addEventListener('click', () => onSelectMission(m.id));
        }

        const infoWrap = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'm-name';
        nameEl.textContent = m.title;

        const subEl = document.createElement('div');
        subEl.className = 'm-sub';
        subEl.textContent = `${m.district} · $${m.rewardCash.toLocaleString()}`;

        infoWrap.append(nameEl, subEl);

        const pillEl = document.createElement('span');
        pillEl.className = `pill ${done ? 'pill-time' : 'pill-mission'}`;
        pillEl.textContent = done ? (best !== undefined ? `DONE ${best}s` : 'DONE') : m.category;

        row.append(infoWrap, pillEl);
        this.pauseMissionList.appendChild(row);
      }
    }
  }

  public update(params: {
    timeLabel: string;
    district: DistrictInfo;
    cash: number;
    discoveredCount: number;
    player: PlayerState;
    activeVehicle: VehicleState | null;
    vehicles: VehicleState[];
    missions: MissionManager;
    promptText: string | null;
    heatLevel?: number;
    wantedCharge?: string | null;
    wantedPhase?: 'clear' | 'dispatched' | 'chase' | 'searching';
    wantedEvading?: boolean;
    wantedEvadePct?: number;
    wantedDispatchEtaSec?: number;
    wantedDispatchPct?: number;
    wantedHelicopterActive?: boolean;
    wantedIndoorStakedOut?: boolean;
    arrestProgress?: number;
    collectedStashCount?: number;
    activeInteriorId?: InteriorId | null;
    fps?: number;
    frameMs?: number;
    drawCalls?: number;
    triangles?: number;
    renderWidth?: number;
    renderHeight?: number;
    effectiveScale?: number;
    showPerfOverlay?: boolean;
    targetInfo?: CombatTargetInfo | null;
    duffleCount?: number;
    dufflePayout?: number;
    alarmCountdownSec?: number | null;
  }): void {
    const {
      timeLabel,
      district,
      cash,
      discoveredCount,
      player,
      activeVehicle,
      vehicles,
      missions,
      promptText,
      heatLevel = 0,
      wantedCharge = null,
      wantedPhase = 'clear',
      wantedEvading = false,
      wantedEvadePct = 0,
      wantedDispatchEtaSec = 0,
      wantedDispatchPct = 0,
      wantedHelicopterActive = false,
      wantedIndoorStakedOut = false,
      arrestProgress = 0,
      collectedStashCount = 0,
      activeInteriorId = null,
      fps,
      frameMs,
      drawCalls,
      triangles,
      renderWidth,
      renderHeight,
      effectiveScale,
      showPerfOverlay = true,
      targetInfo = null,
    } = params;

    this.setText(this.clockEl, timeLabel);
    this.setText(this.districtEl, district.name.toUpperCase());
    this.setText(this.cashEl, `$${cash.toLocaleString()}`);
    this.setText(this.rankEl, computePlayerRank(cash, missions.completedIds.size));
    this.setText(
      this.modeEl,
      activeVehicle
        ? 'DRIVING'
        : player.blocking
          ? 'GUARDING'
          : activeInteriorId
            ? 'INDOORS'
            : 'ON FOOT',
    );
    if (this.heatEl) {
      this.setHidden(this.heatEl, heatLevel <= 0);
      if (heatLevel > 0) {
        this.setText(this.heatEl, `WANTED ${'★'.repeat(Math.min(5, heatLevel))}`);
      }
    }
    if (this.alarmEl) {
      const alarmSecs = params.alarmCountdownSec ?? null;
      this.setHidden(this.alarmEl, alarmSecs === null);
      if (alarmSecs !== null) {
        this.setText(this.alarmEl, `ALARM ${Math.ceil(alarmSecs)}s`);
      }
    }
    if (this.duffleEl) {
      const count = params.duffleCount ?? 0;
      this.setHidden(this.duffleEl, count <= 0);
      if (count > 0) {
        this.setText(this.duffleEl, `DUFFLE $${(params.dufflePayout ?? 0).toLocaleString()} · ${count} ITEM${count === 1 ? '' : 'S'}`);
      }
    }
    if (this.wantedPanel && this.wantedStarsEl && this.wantedChargeEl) {
      this.setHidden(this.wantedPanel, heatLevel <= 0);
      if (heatLevel > 0) {
        const clampedStars = Math.min(5, Math.max(1, heatLevel));
        const isDispatched = wantedPhase === 'dispatched';
        const isSearching = !isDispatched && (wantedEvading || wantedPhase === 'searching');
        this.setText(
          this.wantedStarsEl,
          `${'★'.repeat(clampedStars)}${'☆'.repeat(5 - clampedStars)}`,
        );
        this.wantedPanel.classList.toggle('evading', isSearching || isDispatched);
        if (this.wantedKickerEl) {
          this.setText(
            this.wantedKickerEl,
            isDispatched
              ? `911 DISPATCH · ETA ${Math.max(1, Math.ceil(wantedDispatchEtaSec))}s`
              : isSearching
                ? activeInteriorId
                  ? 'LAYING LOW INDOORS'
                  : wantedHelicopterActive
                    ? 'SCPD AIR-1 SEARCHING'
                    : 'SCPD SEARCHING'
                : wantedIndoorStakedOut
                  ? 'SCPD OUTSIDE DOOR'
                  : wantedHelicopterActive
                    ? 'SCPD AIR-1 LOCKDOWN'
                    : 'SCPD PURSUIT',
          );
        }
        const chargeText = wantedCharge ? wantedCharge.toUpperCase() : 'SOL COAST METRO PURSUIT';
        const hintText = isDispatched
          ? 'LEAVE SCENE BEFORE UNITS ARRIVE'
          : isSearching
            ? activeInteriorId
              ? 'STAY HIDDEN INSIDE'
              : wantedHelicopterActive
                ? 'DODGE HELI SPOTLIGHT & CONES'
                : 'STAY OUT OF SIGHT CONES'
            : wantedIndoorStakedOut
              ? 'WAIT OR BOLT OUT'
              : 'BREAK LINE OF SIGHT';
        this.setText(this.wantedChargeEl, `${chargeText} · ${hintText}`);
        if (this.wantedEvadeWrap && this.wantedEvadeFill) {
          const showBar = isSearching || isDispatched;
          this.setHidden(this.wantedEvadeWrap, !showBar);
          if (isDispatched) {
            const pct = Math.round(wantedDispatchPct * 100);
            if (this.wantedEvadeLabelEl) {
              this.setText(
                this.wantedEvadeLabelEl,
                `UNITS EN ROUTE · ${Math.max(1, Math.ceil(wantedDispatchEtaSec))}s`,
              );
            }
            this.wantedEvadeFill.style.width = `${pct}%`;
          } else if (isSearching) {
            const pct = Math.round(wantedEvadePct * 100);
            if (this.wantedEvadeLabelEl) {
              this.setText(
                this.wantedEvadeLabelEl,
                activeInteriorId ? `COOLDOWN INDOORS · ${pct}%` : `LOSING POLICE · ${pct}%`,
              );
            }
            this.wantedEvadeFill.style.width = `${pct}%`;
          }
        }
      }
    }
    if (this.arrestWarningEl && this.arrestBarFill) {
      const showArrest = arrestProgress > 0.02 && heatLevel > 0;
      this.setHidden(this.arrestWarningEl, !showArrest);
      if (showArrest) {
        this.arrestBarFill.style.width = `${Math.round(arrestProgress * 100)}%`;
      }
    }

    const hpFrac = Math.min(1, Math.max(0, player.maxHp > 0 ? player.hp / player.maxHp : 1));
    const hpPct = Math.round(hpFrac * 100);
    if (hpPct !== this.lastPlayerHpPct) {
      this.lastPlayerHpPct = hpPct;
      this.hpFillEl.style.transform = `scaleX(${hpFrac.toFixed(3)})`;
      this.hpFillEl.classList.toggle('low', hpFrac <= 0.25);
      this.hpFillEl.classList.toggle('warn', hpFrac > 0.25 && hpFrac <= 0.55);
    }
    this.setText(this.hpValueEl, String(Math.max(0, Math.ceil(player.hp))));

    this.setHidden(this.damageFlashEl, player.hitFlashTimer <= 0);
    if (player.koTimer > 0) {
      this.setHidden(this.koBannerEl, false);
      this.setText(this.koSubEl, `Recovering in ${Math.max(1, Math.ceil(player.koTimer))}s...`);
    } else {
      this.setHidden(this.koBannerEl, true);
    }

    if (targetInfo && targetInfo.maxHp > 0) {
      const tFrac = Math.min(1, Math.max(0, targetInfo.hp / targetInfo.maxHp));
      const tPct = Math.round(tFrac * 100);
      this.setHidden(this.targetHpPanel, false);
      this.setText(this.targetHpNameEl, targetInfo.label);
      this.setText(
        this.targetHpValueEl,
        targetInfo.hp <= 0 ? 'DESTROYED' : `${Math.ceil(targetInfo.hp)} / ${Math.round(targetInfo.maxHp)}`,
      );
      if (tPct !== this.lastTargetHpPct) {
        this.lastTargetHpPct = tPct;
        this.targetHpFillEl.style.transform = `scaleX(${tFrac.toFixed(3)})`;
      }
    } else {
      this.setHidden(this.targetHpPanel, true);
    }
    this.setText(
      this.progressEl,
      `Missions ${missions.completedIds.size}/${MISSIONS.length} · Districts ${discoveredCount}/${ALL_DISTRICT_IDS.length} · Stashes ${collectedStashCount}/${CASH_STASHES.length}`,
    );
    const trisK = triangles !== undefined ? `${Math.round(triangles / 1000)}k tris` : '';
    const resStr =
      renderWidth !== undefined && renderHeight !== undefined
        ? `${renderWidth}×${renderHeight}${effectiveScale !== undefined ? ` (${effectiveScale.toFixed(2)}×)` : ''}`
        : '';
    const msStr = frameMs !== undefined ? `${frameMs.toFixed(1)}ms` : '';
    const perfLine =
      fps !== undefined
        ? `${fps} FPS${msStr ? ` · ${msStr}` : ''} · ${drawCalls ?? 0} draws${trisK ? ` · ${trisK}` : ''}${resStr ? ` · ${resStr}` : ''}`
        : '';
    this.setHidden(this.perfEl, !showPerfOverlay || perfLine.length === 0);
    if (perfLine) {
      this.setText(this.perfEl, perfLine);
      this.setText(this.gfxLiveMetricsEl, perfLine);
    }

    // Mission panel
    if (missions.active) {
      const m = missions.active;
      const step = m.def.steps[m.stepIndex];
      const useIndoor =
        step.requireInteriorId &&
        activeInteriorId === step.requireInteriorId &&
        step.interiorX !== undefined &&
        step.interiorZ !== undefined;
      const tx = useIndoor ? step.interiorX! : step.x;
      const tz = useIndoor ? step.interiorZ! : step.z;
      const dist = Math.round(distXZ(player.x, player.z, tx, tz));
      this.setHidden(this.missionPanel, false);
      this.setText(this.missionCatEl, m.def.category);
      this.setText(this.missionTitleEl, m.def.title.toUpperCase());
      this.setText(this.missionObjEl, step.label);
      this.setText(this.missionStepEl, `Objective ${m.stepIndex + 1} / ${m.def.steps.length}`);
      this.setText(this.missionDistEl, useIndoor ? `${dist}m (Inside)` : `${dist}m`);
      if (m.def.timeLimitSec > 0) {
        const secs = Math.max(0, Math.ceil(m.remainingSec));
        const mm = Math.floor(secs / 60);
        const ss = secs % 60;
        this.setText(this.missionTimerEl, `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`);
        this.setHidden(this.missionTimerEl, false);
      } else {
        this.setHidden(this.missionTimerEl, true);
      }
    } else {
      this.setHidden(this.missionPanel, true);
    }

    // Context interact prompt
    if (promptText) {
      this.setHidden(this.interactPrompt, false);
      this.setText(this.interactText, promptText);
    } else {
      this.setHidden(this.interactPrompt, true);
    }

    // Speedometer vs On-Foot panel
    if (activeVehicle) {
      this.setHidden(this.speedoPanel, false);
      this.setHidden(this.onFootPanel, true);
      const mph = speedToMph(activeVehicle.speed);
      this.setText(this.vehicleNameEl, activeVehicle.name.toUpperCase());
      this.setText(this.speedValEl, String(mph));
      this.setText(this.gearValEl, formatVehicleGear(activeVehicle));
      if (this.gearLabelEl) {
        this.setText(this.gearLabelEl, activeVehicle.style === 'bicycle' ? 'CADENCE' : 'GEAR');
      }
      this.setHidden(this.vehicleBadgeEl, !activeVehicle.drifting);
      const rpmPct = Math.round(6 + Math.min(1, Math.max(0, activeVehicle.rpm)) * 94);
      if (rpmPct !== this.lastRpmPct) {
        this.lastRpmPct = rpmPct;
        this.rpmFillEl.style.transform = `scaleX(${(rpmPct / 100).toFixed(2)})`;
      }
      const vehHpFrac = Math.min(
        1,
        Math.max(0, activeVehicle.maxHp > 0 ? activeVehicle.hp / activeVehicle.maxHp : 1),
      );
      const vehHpPct = Math.round(vehHpFrac * 100);
      if (vehHpPct !== this.lastVehHpPct) {
        this.lastVehHpPct = vehHpPct;
        this.vehHpFillEl.style.transform = `scaleX(${vehHpFrac.toFixed(3)})`;
        this.vehHpFillEl.classList.toggle('low', vehHpFrac <= 0.25);
        this.vehHpFillEl.classList.toggle('warn', vehHpFrac > 0.25 && vehHpFrac <= 0.6);
      }
      this.setText(this.vehHpValueEl, activeVehicle.wrecked ? 'WRECK' : `${vehHpPct}%`);
      const safePaintIdx =
        ((Math.trunc(activeVehicle.paintIndex) % PAINT_FINISHES.length) + PAINT_FINISHES.length) %
        PAINT_FINISHES.length;
      const finish = PAINT_FINISHES[safePaintIdx];
      this.setText(this.paintNameEl, finish.name);
      this.setText(this.odoValEl, `${(activeVehicle.odometerMeters / 1609.34).toFixed(1)} mi`);
    } else {
      this.setHidden(this.speedoPanel, true);
      this.setHidden(this.onFootPanel, false);
      const activeCombo = player.combatComboStep > 0 ? player.combatComboStep : player.comboStep;
      const footStateLabel =
        player.koTimer > 0
          ? `Knocked out in ${district.name}`
          : player.blocking
            ? 'High Guard — Blocking [Q / RMB]'
            : player.attackTimer > 0 || player.combatMove !== 'none'
              ? `${player.attackKind === 'heavy' ? 'Heavy Kick' : `Melee Strike (${activeCombo}/3)`} in ${district.name}`
              : player.combatStanceTimer > 0 && player.speed < 0.4
                ? 'Combat Stance · [LMB/G] Punch · [R] Heavy · [Q] Block'
                : player.sprinting
                  ? `Sprinting in ${district.name}`
                  : player.speed > 0.4
                    ? `Walking in ${district.name}`
                    : `Exploring ${district.name}`;
      this.setText(this.onFootStatusEl, footStateLabel);
      let minDistSq = Infinity;
      let nearestName = '';
      for (const v of vehicles) {
        const dx = player.x - v.x;
        const dz = player.z - v.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) {
          minDistSq = dSq;
          nearestName = v.name;
        }
      }
      this.setText(this.nearestCarDistEl, `Nearest: ${nearestName} (${Math.round(Math.sqrt(minDistSq))}m)`);
    }
  }
}
