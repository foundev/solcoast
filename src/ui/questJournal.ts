import { MISSIONS, type MissionCategory, type MissionDef, type MissionManager } from '../systems/missions';

type StatusFilter = 'ALL' | 'ACTIVE' | 'AVAILABLE' | 'COMPLETED';

export interface QuestJournalCallbacks {
  onTrackMission: (missionId: string) => void;
  onAbandonMission: () => void;
  onClose: () => void;
}

const CATEGORIES: ('ALL' | MissionCategory)[] = [
  'ALL',
  'HEIST',
  'CONTRACT',
  'SMUGGLER',
  'PURSUIT',
  'RACE',
  'COURIER',
  'EXPLORE',
  'VALET',
];

export class QuestJournalController {
  private readonly overlay = document.getElementById('journal-overlay')!;
  private readonly summaryEl = document.getElementById('journal-summary')!;
  private readonly statusTabsEl = document.getElementById('journal-status-tabs')!;
  private readonly catTabsEl = document.getElementById('journal-cat-tabs')!;
  private readonly listEl = document.getElementById('journal-list')!;
  private readonly detailEl = document.getElementById('journal-detail')!;
  private readonly closeBtn = document.getElementById('journal-close-btn')!;

  private statusFilter: StatusFilter = 'ALL';
  private catFilter: 'ALL' | MissionCategory = 'ALL';
  private selectedMissionId: string = MISSIONS[0].id;
  private missionsRef: MissionManager | null = null;
  private callbacks: QuestJournalCallbacks | null = null;

  public isOpen = false;

  constructor() {
    this.closeBtn.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) {
        this.close();
      }
    });
  }

  public open(missions: MissionManager, callbacks: QuestJournalCallbacks): void {
    this.missionsRef = missions;
    this.callbacks = callbacks;
    if (missions.active) {
      this.selectedMissionId = missions.active.def.id;
    } else if (missions.trackedMissionId) {
      this.selectedMissionId = missions.trackedMissionId;
    }
    this.isOpen = true;
    this.overlay.classList.remove('hidden');
    this.render();
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlay.classList.add('hidden');
    this.callbacks?.onClose();
  }

  private getFilteredMissions(missions: MissionManager): MissionDef[] {
    return MISSIONS.filter((m) => {
      if (this.catFilter !== 'ALL' && m.category !== this.catFilter) return false;
      const isActive = missions.active?.def.id === m.id;
      const isDone = missions.completedIds.has(m.id);
      if (this.statusFilter === 'ACTIVE') return isActive;
      if (this.statusFilter === 'AVAILABLE') return !isDone && !isActive;
      if (this.statusFilter === 'COMPLETED') return isDone;
      return true;
    });
  }

  private render(): void {
    const missions = this.missionsRef;
    if (!missions) return;

    const totalPool = MISSIONS.reduce((acc, m) => acc + m.rewardCash, 0);
    this.summaryEl.textContent = `${missions.completedIds.size} / ${MISSIONS.length} Completed · $${totalPool.toLocaleString()} Total Contracts`;

    // Status filter tabs
    this.statusTabsEl.replaceChildren();
    for (const st of ['ALL', 'ACTIVE', 'AVAILABLE', 'COMPLETED'] as StatusFilter[]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `j-tab ${this.statusFilter === st ? 'active' : ''}`;
      btn.textContent = st;
      btn.addEventListener('click', () => {
        this.statusFilter = st;
        this.render();
      });
      this.statusTabsEl.appendChild(btn);
    }

    // Category filter chips
    this.catTabsEl.replaceChildren();
    for (const cat of CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `j-chip ${this.catFilter === cat ? 'active' : ''}`;
      btn.textContent = cat;
      btn.addEventListener('click', () => {
        this.catFilter = cat;
        this.render();
      });
      this.catTabsEl.appendChild(btn);
    }

    // Left mission list
    const filtered = this.getFilteredMissions(missions);
    if (filtered.length > 0 && !filtered.some((m) => m.id === this.selectedMissionId)) {
      this.selectedMissionId = filtered[0].id;
    }

    this.listEl.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'j-empty';
      empty.textContent = 'No missions match this filter.';
      this.listEl.appendChild(empty);
    } else {
      for (const m of filtered) {
        const isActive = missions.active?.def.id === m.id;
        const isTracked = missions.trackedMissionId === m.id;
        const isDone = missions.completedIds.has(m.id);

        const row = document.createElement('button');
        row.type = 'button';
        row.className = `j-row ${m.id === this.selectedMissionId ? 'selected' : ''} ${isActive ? 'is-active' : ''}`;

        const icon = document.createElement('span');
        icon.className = `j-icon ${isActive ? 'icon-active' : isDone ? 'icon-done' : 'icon-new'}`;
        icon.textContent = isActive ? '?' : isDone ? '✓' : '!';

        const info = document.createElement('div');
        info.className = 'j-row-info';

        const title = document.createElement('div');
        title.className = 'j-row-title';
        title.textContent = m.title + (isTracked ? ' · GPS' : '');

        const meta = document.createElement('div');
        meta.className = 'j-row-meta';
        meta.textContent = `${m.giver.name} · ${m.district}`;

        info.append(title, meta);

        const payout = document.createElement('span');
        payout.className = 'j-row-cash';
        payout.textContent = `$${m.rewardCash.toLocaleString()}`;

        row.append(icon, info, payout);
        row.addEventListener('click', () => {
          this.selectedMissionId = m.id;
          this.render();
        });
        this.listEl.appendChild(row);
      }
    }

    // Right mission detail panel
    const selected = MISSIONS.find((m) => m.id === this.selectedMissionId) ?? filtered[0] ?? null;
    this.detailEl.replaceChildren();
    if (!selected) {
      const empty = document.createElement('div');
      empty.className = 'j-empty';
      empty.textContent = 'Select a mission on the left to inspect its briefing and contact.';
      this.detailEl.appendChild(empty);
      return;
    }

    const isActive = missions.active?.def.id === selected.id;
    const isDone = missions.completedIds.has(selected.id);
    const rawBest = Object.prototype.hasOwnProperty.call(missions.bestTimes, selected.id)
      ? missions.bestTimes[selected.id]
      : undefined;
    const bestTime = typeof rawBest === 'number' && Number.isFinite(rawBest) && rawBest > 0 ? rawBest : undefined;

    const topMeta = document.createElement('div');
    topMeta.className = 'j-det-meta';

    const catPill = document.createElement('span');
    catPill.className = 'pill pill-mission';
    catPill.textContent = selected.category;

    const diffBadge = document.createElement('span');
    diffBadge.className = 'dlg-quest-diff';
    diffBadge.textContent = '★'.repeat(selected.difficulty) + '☆'.repeat(3 - selected.difficulty);

    const rewardBadge = document.createElement('span');
    rewardBadge.className = 'dlg-quest-reward';
    rewardBadge.textContent = `+$${selected.rewardCash.toLocaleString()}`;

    const timeBadge = document.createElement('span');
    timeBadge.className = 'dlg-quest-time';
    timeBadge.textContent =
      bestTime !== undefined
        ? `BEST ${bestTime}s`
        : selected.timeLimitSec > 0
          ? `${selected.timeLimitSec}s LIMIT`
          : 'UNTIMED';

    topMeta.append(catPill, diffBadge, rewardBadge, timeBadge);

    const h2 = document.createElement('h2');
    h2.className = 'j-det-title';
    h2.textContent = selected.title;

    // Contact card
    const giverCard = document.createElement('div');
    giverCard.className = 'j-giver-card';

    const giverName = document.createElement('div');
    giverName.className = 'j-giver-name';
    giverName.style.color = selected.giver.accentColor;
    giverName.textContent = `${selected.giver.name} — ${selected.giver.role}`;

    const giverLoc = document.createElement('div');
    giverLoc.className = 'j-giver-loc';
    giverLoc.textContent = `Meet at: ${selected.giver.locationLabel} (${selected.district})`;

    giverCard.append(giverName, giverLoc);

    const brief = document.createElement('p');
    brief.className = 'j-det-brief';
    brief.textContent = selected.giver.briefing;

    const objHeading = document.createElement('h4');
    objHeading.className = 'j-det-subhead';
    objHeading.textContent = isActive ? 'ACTIVE OBJECTIVES' : 'MISSION STEPS';

    const stepList = document.createElement('ol');
    stepList.className = 'dlg-quest-steps';
    const curIdx = isActive ? missions.active!.stepIndex : -1;
    selected.steps.forEach((step, idx) => {
      const li = document.createElement('li');
      if (isActive) {
        if (idx < curIdx) li.className = 'step-done';
        else if (idx === curIdx) li.className = 'step-current';
      } else if (isDone) {
        li.className = 'step-done';
      }
      li.textContent = step.label;
      stepList.appendChild(li);
    });

    const actions = document.createElement('div');
    actions.className = 'j-det-actions';

    if (isActive) {
      const abandonBtn = document.createElement('button');
      abandonBtn.type = 'button';
      abandonBtn.className = 'btn btn-danger';
      abandonBtn.textContent = 'Abandon Mission';
      abandonBtn.addEventListener('click', () => {
        this.callbacks?.onAbandonMission();
        this.render();
      });
      actions.appendChild(abandonBtn);
    } else {
      const gpsBtn = document.createElement('button');
      gpsBtn.type = 'button';
      gpsBtn.className = 'btn btn-primary';
      gpsBtn.textContent = selected.giver.indoorVenueId
        ? `Set GPS to ${selected.giver.name} (Venue)`
        : `Set GPS to ${selected.giver.name}`;
      gpsBtn.addEventListener('click', () => {
        this.callbacks?.onTrackMission(selected.id);
        this.close();
      });
      actions.appendChild(gpsBtn);
    }

    this.detailEl.append(topMeta, h2, giverCard, brief, objHeading, stepList, actions);
  }
}
