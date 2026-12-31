import type { MissionDef } from '../systems/missions';

export interface DialogueOption {
  id: string;
  label: string;
  sublabel?: string;
  tone?: 'quest' | 'service' | 'intel' | 'danger' | 'neutral';
  disabled?: boolean;
  onSelect: () => void;
}

export interface DialogueQuestCard {
  mission: MissionDef;
  status: 'available' | 'replayable' | 'active' | 'turn_in';
  bestTimeSec?: number;
  currentStepIndex?: number;
}

export interface DialogueVoiceControls {
  hasVoice: boolean;
  voiceEnabled: boolean;
  onReplay: () => void;
  onToggleVoice: () => boolean;
}

export interface NpcDialoguePayload {
  npcName: string;
  npcRole: string;
  locationLabel: string;
  accentColor: string;
  speechText: string;
  questCard?: DialogueQuestCard | null;
  options: DialogueOption[];
  voiceControls?: DialogueVoiceControls;
}

function getInitials(name: string): string {
  const parts = name
    .replace(/"[^"]*"/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export class NpcDialogueController {
  private readonly overlay = document.getElementById('npc-dialogue-overlay')!;
  private readonly portraitEl = document.getElementById('dlg-portrait')!;
  private readonly nameEl = document.getElementById('dlg-npc-name')!;
  private readonly roleEl = document.getElementById('dlg-npc-role')!;
  private readonly locationEl = document.getElementById('dlg-npc-location')!;
  private readonly speechEl = document.getElementById('dlg-speech')!;
  private readonly questCardEl = document.getElementById('dlg-quest-card')!;
  private readonly optionsEl = document.getElementById('dlg-options')!;
  private readonly closeBtn = document.getElementById('dlg-close-btn')!;
  private readonly voiceBarEl = document.getElementById('dlg-voice-bar');
  private readonly voiceWaveEl = document.getElementById('dlg-voice-wave');
  private readonly voiceStatusEl = document.getElementById('dlg-voice-status');
  private readonly voiceReplayBtn = document.getElementById('dlg-voice-replay');
  private readonly voiceToggleBtn = document.getElementById('dlg-voice-toggle');

  private currentOptions: DialogueOption[] = [];
  private currentVoiceControls: DialogueVoiceControls | null = null;
  private onCloseCallback: (() => void) | null = null;
  public isOpen = false;

  constructor() {
    this.closeBtn.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) {
        this.close();
      }
    });
    this.voiceReplayBtn?.addEventListener('click', () => {
      this.currentVoiceControls?.onReplay();
    });
    this.voiceToggleBtn?.addEventListener('click', () => {
      if (!this.currentVoiceControls) return;
      const enabled = this.currentVoiceControls.onToggleVoice();
      this.currentVoiceControls.voiceEnabled = enabled;
      this.syncVoiceUi(false);
    });
  }

  public setSpeaking(speaking: boolean): void {
    if (!this.isOpen) return;
    this.syncVoiceUi(speaking);
  }

  public setHasVoice(hasVoice: boolean): void {
    if (!this.currentVoiceControls) return;
    this.currentVoiceControls.hasVoice = hasVoice;
    this.syncVoiceUi(false);
  }

  private syncVoiceUi(speaking: boolean): void {
    if (!this.voiceBarEl) return;
    const vc = this.currentVoiceControls;
    if (!vc || !vc.hasVoice) {
      this.voiceBarEl.classList.add('hidden');
      return;
    }
    this.voiceBarEl.classList.remove('hidden');
    if (this.voiceWaveEl) {
      this.voiceWaveEl.classList.toggle('speaking', speaking && vc.voiceEnabled);
    }
    if (this.voiceStatusEl) {
      this.voiceStatusEl.textContent = !vc.voiceEnabled
        ? 'VOICE MUTED'
        : speaking
          ? 'SPEAKING...'
          : 'VOICE READY';
    }
    if (this.voiceToggleBtn) {
      this.voiceToggleBtn.textContent = vc.voiceEnabled ? 'Voice: ON' : 'Voice: OFF';
    }
  }

  public open(payload: NpcDialoguePayload, onClose?: () => void): void {
    this.onCloseCallback = onClose ?? null;
    this.isOpen = true;
    this.render(payload);
    this.overlay.classList.remove('hidden');
  }

  public update(payload: NpcDialoguePayload): void {
    if (!this.isOpen) return;
    this.render(payload);
  }

  public setSpeech(text: string): void {
    this.speechEl.textContent = `"${text}"`;
  }

  public triggerOptionIndex(index: number): boolean {
    if (!this.isOpen) return false;
    const opt = this.currentOptions[index];
    if (!opt || opt.disabled) return false;
    opt.onSelect();
    return true;
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.currentOptions = [];
    this.currentVoiceControls = null;
    this.voiceWaveEl?.classList.remove('speaking');
    this.overlay.classList.add('hidden');
    const cb = this.onCloseCallback;
    this.onCloseCallback = null;
    cb?.();
  }

  private render(payload: NpcDialoguePayload): void {
    this.currentVoiceControls = payload.voiceControls ? { ...payload.voiceControls } : null;
    this.syncVoiceUi(false);
    this.portraitEl.textContent = getInitials(payload.npcName);
    this.portraitEl.style.borderColor = payload.accentColor;
    this.portraitEl.style.color = payload.accentColor;
    this.portraitEl.style.boxShadow = `0 0 18px ${payload.accentColor}44`;

    this.nameEl.textContent = payload.npcName;
    this.nameEl.style.color = payload.accentColor;
    this.roleEl.textContent = payload.npcRole;
    this.locationEl.textContent = payload.locationLabel;
    // Venue lines are written as `Name: "..."` for the toasts; the panel already shows the name.
    const said = /^[^":]+: "(.*)"$/s.exec(payload.speechText)?.[1] ?? payload.speechText;
    this.speechEl.textContent = `"${said}"`;

    // Render Quest Offer / Briefing Card if present
    this.questCardEl.replaceChildren();
    if (payload.questCard) {
      const { mission, status, bestTimeSec, currentStepIndex } = payload.questCard;
      this.questCardEl.classList.remove('hidden');

      const header = document.createElement('div');
      header.className = 'dlg-quest-header';

      const leftMeta = document.createElement('div');
      leftMeta.className = 'dlg-quest-left';

      const catPill = document.createElement('span');
      catPill.className = 'pill pill-mission';
      catPill.textContent = mission.category;

      const titleEl = document.createElement('span');
      titleEl.className = 'dlg-quest-title';
      titleEl.textContent = mission.title;

      const diffEl = document.createElement('span');
      diffEl.className = 'dlg-quest-diff';
      diffEl.textContent = '★'.repeat(mission.difficulty) + '☆'.repeat(3 - mission.difficulty);

      leftMeta.append(catPill, titleEl, diffEl);

      const rightMeta = document.createElement('div');
      rightMeta.className = 'dlg-quest-right';

      const rewardEl = document.createElement('span');
      rewardEl.className = 'dlg-quest-reward';
      rewardEl.textContent = `+$${mission.rewardCash.toLocaleString()}`;

      const timeEl = document.createElement('span');
      timeEl.className = 'dlg-quest-time';
      if (bestTimeSec !== undefined) {
        timeEl.textContent = `BEST ${bestTimeSec}s`;
      } else {
        timeEl.textContent = mission.timeLimitSec > 0 ? `${mission.timeLimitSec}s LIMIT` : 'UNTIMED';
      }

      rightMeta.append(rewardEl, timeEl);
      header.append(leftMeta, rightMeta);

      const statusTag = document.createElement('div');
      statusTag.className = `dlg-quest-status status-${status}`;
      statusTag.textContent =
        status === 'turn_in'
          ? '● READY TO PROGRESS / TURN IN'
          : status === 'active'
            ? '● MISSION IN PROGRESS'
            : status === 'replayable'
              ? '✓ COMPLETED — REPLAYABLE'
              : '! NEW MISSION AVAILABLE';

      const briefEl = document.createElement('p');
      briefEl.className = 'dlg-quest-brief';
      briefEl.textContent = mission.giver.briefing;

      const stepsList = document.createElement('ol');
      stepsList.className = 'dlg-quest-steps';
      mission.steps.forEach((s, idx) => {
        const li = document.createElement('li');
        if (currentStepIndex !== undefined) {
          if (idx < currentStepIndex) li.className = 'step-done';
          else if (idx === currentStepIndex) li.className = 'step-current';
        }
        li.textContent = s.label;
        stepsList.appendChild(li);
      });

      this.questCardEl.append(header, statusTag, briefEl, stepsList);
    } else {
      this.questCardEl.classList.add('hidden');
    }

    // Render Dialogue Options
    this.currentOptions = payload.options;
    this.optionsEl.replaceChildren();
    payload.options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlg-option dlg-tone-${opt.tone ?? 'neutral'}`;
      if (opt.disabled) btn.disabled = true;

      const keyBadge = document.createElement('span');
      keyBadge.className = 'dlg-opt-key';
      keyBadge.textContent = String(idx + 1);

      const textWrap = document.createElement('span');
      textWrap.className = 'dlg-opt-text';

      const mainLabel = document.createElement('span');
      mainLabel.className = 'dlg-opt-label';
      mainLabel.textContent = opt.label;
      textWrap.appendChild(mainLabel);

      if (opt.sublabel) {
        const sub = document.createElement('span');
        sub.className = 'dlg-opt-sub';
        sub.textContent = opt.sublabel;
        textWrap.appendChild(sub);
      }

      btn.append(keyBadge, textWrap);
      btn.addEventListener('click', () => {
        if (!opt.disabled) opt.onSelect();
      });
      this.optionsEl.appendChild(btn);
    });
  }
}
