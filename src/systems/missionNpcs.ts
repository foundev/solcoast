import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, distXZ, lerpAngle, yawFromDir } from '../core/math';
import { createHumanRigController, type HumanRigController } from '../entities/humanRig';
import type { ClonedPerson, NpcUniformKind } from '../world/assets';
import { FENCE_SPEC, getGroundHeight } from '../world/cityData';
import {
  INTERIORS,
  INTERIOR_ORIGIN_Y,
  interiorLocalToWorld,
  type InteriorDef,
  type InteriorId,
} from '../world/interiors';
import { createContactShadowTexture } from '../world/textures';
import { MISSIONS, type MissionDef, type MissionManager, type QuestMarkerState } from './missions';

interface OutdoorGiverInstance {
  mission: MissionDef;
  root: THREE.Group;
  avatarHolder: THREE.Group;
  rig: HumanRigController | null;
  marker: THREE.Group;
  ringMesh: THREE.Mesh;
  currentYaw: number;
}

interface FenceInstance {
  root: THREE.Group;
  avatarHolder: THREE.Group;
  rig: HumanRigController | null;
  ringMesh: THREE.Mesh;
  currentYaw: number;
}

interface IndoorMarkerInstance {
  venueId: InteriorId;
  npcId: string;
  floor: number;
  marker: THREE.Group;
  worldX: number;
  worldY: number;
  worldZ: number;
}

interface DoorwayBadgeInstance {
  missions: MissionDef[];
  venueId: InteriorId;
  x: number;
  y: number;
  z: number;
  marker: THREE.Group;
}

export interface MissionNpcRenderer {
  root: THREE.Group;
  attachGltfPeople: (
    clonePerson: (variantIndex?: number, uniform?: NpcUniformKind) => ClonedPerson | null,
  ) => void;
  update: (
    dt: number,
    elapsed: number,
    camera: THREE.Camera,
    playerWorldX: number,
    playerWorldZ: number,
    missions: MissionManager,
    activeInterior: InteriorDef | null,
    hideNameplates?: boolean,
    activeFloor?: number,
  ) => void;
}

// Each glyph is merged into ONE geometry (shared by every marker) so a quest marker costs a
// single draw call instead of 2-3 separate primitive meshes.
let exclGeo: THREE.BufferGeometry | null = null;
let questGeo: THREE.BufferGeometry | null = null;

function getMarkerGeometry(isQuestion: boolean): THREE.BufferGeometry {
  if (!isQuestion) {
    if (!exclGeo) {
      // Classic tapered golden Exclamation Mark (!)
      const stem = new THREE.CylinderGeometry(0.115, 0.055, 0.56, 10).translate(0, 0.44, 0);
      const dot = new THREE.SphereGeometry(0.088, 10, 8).translate(0, 0.06, 0);
      exclGeo = mergeGeometries([stem, dot]);
      stem.dispose();
      dot.dispose();
    }
    return exclGeo!;
  }
  if (!questGeo) {
    // Classic glowing Question Mark (?) for turn-in / in-progress
    const hook = new THREE.TorusGeometry(0.16, 0.058, 8, 16, Math.PI * 1.45)
      .rotateZ(-Math.PI * 0.12)
      .translate(0, 0.52, 0);
    const neck = new THREE.CylinderGeometry(0.058, 0.052, 0.16, 8).translate(0, 0.3, 0);
    const dot = new THREE.SphereGeometry(0.082, 10, 8).translate(0, 0.08, 0);
    questGeo = mergeGeometries([hook, neck, dot]);
    hook.dispose();
    neck.dispose();
    dot.dispose();
  }
  return questGeo!;
}

/** Builds an iconic spinning 3D RPG quest marker (`!` or `?`) using crisp low-poly emissive primitives. */
function buildQuestMarkerMesh(isQuestion: boolean): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffcf5c,
    emissive: 0xffcf5c,
    emissiveIntensity: 1.85,
    roughness: 0.22,
    metalness: 0.35,
  });
  g.add(new THREE.Mesh(getMarkerGeometry(isQuestion), mat));
  return g;
}

/** Dual-state container holding both `!` and `?` geometries so toggling state is zero-allocation. */
function createQuestMarkerGroup(): THREE.Group {
  const wrapper = new THREE.Group();
  const excl = buildQuestMarkerMesh(false);
  excl.name = 'marker-excl';
  const quest = buildQuestMarkerMesh(true);
  quest.name = 'marker-quest';
  quest.visible = false;
  wrapper.add(excl, quest);
  return wrapper;
}

function applyMarkerState(marker: THREE.Group, state: QuestMarkerState, elapsed: number, baseY: number): void {
  if (state === 'none') {
    marker.visible = false;
    return;
  }
  marker.visible = true;
  const isQuestion = state === 'turn_in' || state === 'in_progress';
  const excl = marker.children[0];
  const quest = marker.children[1];
  excl.visible = !isQuestion;
  quest.visible = isQuestion;

  const prevState = marker.userData.lastState as QuestMarkerState | undefined;
  if (prevState !== state) {
    marker.userData.lastState = state;
    const colorHex =
      state === 'available' || state === 'turn_in'
        ? 0xffcf5c
        : state === 'replayable'
          ? 0x46f7b4
          : 0xa8b8d4;
    const emissiveIntensity = state === 'turn_in' ? 1.35 : state === 'available' ? 1.15 : 0.85;

    const activeGroup = isQuestion ? quest : excl;
    for (const child of activeGroup.children) {
      const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.color.setHex(colorHex);
      mat.emissive.setHex(colorHex);
      mat.emissiveIntensity = emissiveIntensity;
    }
  }

  marker.position.y = baseY + Math.sin(elapsed * 3.2) * 0.11;
  marker.rotation.y = elapsed * (state === 'turn_in' ? 2.8 : 1.9);
}

interface NameplateSlot {
  el: HTMLDivElement;
  badgeEl: HTMLSpanElement;
  nameEl: HTMLSpanElement;
  roleEl: HTMLSpanElement;
  hidden: boolean;
  lastTransform: string;
  lastName: string;
  lastRole: string;
  lastColor: string;
  lastBadgeText: string;
  lastBadgeClass: string;
}

const MAX_NAMEPLATES = 12;
const _projVec = new THREE.Vector3();
const QUEST_PRIORITY_ORDER: Record<QuestMarkerState, number> = {
  turn_in: 4,
  available: 3,
  replayable: 2,
  in_progress: 1,
  none: 0,
};

export function createMissionNpcRenderer(scene: THREE.Scene): MissionNpcRenderer {
  const root = new THREE.Group();
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.45,
  });
  const shadowGeo = new THREE.PlaneGeometry(1.05, 1.05);
  shadowGeo.rotateX(-Math.PI * 0.5);

  const outdoorGivers: OutdoorGiverInstance[] = [];
  const indoorMarkers: IndoorMarkerInstance[] = [];
  const doorwayBadges: DoorwayBadgeInstance[] = [];

  const doorwayByVenue = new Map<InteriorId, DoorwayBadgeInstance>();

  for (const m of MISSIONS) {
    if (m.giver.indoorVenueId) {
      const existing = doorwayByVenue.get(m.giver.indoorVenueId);
      if (existing) {
        existing.missions.push(m);
      } else {
        // One crisp floating `!` emblem per venue entrance (aggregates all contacts inside!)
        const badge = createQuestMarkerGroup();
        const gy = getGroundHeight(m.startX, m.startZ);
        badge.position.set(m.startX, gy + 3.25, m.startZ);
        badge.scale.setScalar(1.05);
        root.add(badge);
        const inst: DoorwayBadgeInstance = {
          missions: [m],
          venueId: m.giver.indoorVenueId,
          x: m.startX,
          y: gy,
          z: m.startZ,
          marker: badge,
        };
        doorwayByVenue.set(m.giver.indoorVenueId, inst);
        doorwayBadges.push(inst);
      }
      continue;
    }

    // Outdoor sidewalk / plaza / boardwalk Mission Giver NPC
    const gRoot = new THREE.Group();
    const gy = getGroundHeight(m.startX, m.startZ);
    gRoot.position.set(m.startX, gy, m.startZ);
    gRoot.rotation.y = -m.giver.facingYaw;

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.04;
    gRoot.add(shadow);

    // Subtle warm sidewalk ring under the contact's feet (never blocks traffic!)
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffcf5c,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.08, 24), ringMat);
    ringMesh.rotation.x = -Math.PI * 0.5;
    ringMesh.position.y = 0.05;
    gRoot.add(ringMesh);

    const avatarHolder = new THREE.Group();
    gRoot.add(avatarHolder);

    const marker = createQuestMarkerGroup();
    marker.position.set(0, 2.25, 0);
    gRoot.add(marker);

    root.add(gRoot);
    outdoorGivers.push({
      mission: m,
      root: gRoot,
      avatarHolder,
      rig: null,
      marker,
      ringMesh,
      currentYaw: m.giver.facingYaw,
    });
  }

  // Marlowe the fence: a standing outdoor contact by the Sunset Village park
  // office who buys stolen estate loot carried in the player's duffle bag.
  let fenceInstance: FenceInstance | null = null;
  {
    const fRoot = new THREE.Group();
    const fgy = getGroundHeight(FENCE_SPEC.x, FENCE_SPEC.z);
    fRoot.position.set(FENCE_SPEC.x, fgy, FENCE_SPEC.z);
    fRoot.rotation.y = -FENCE_SPEC.facingYaw;
    const fShadow = new THREE.Mesh(shadowGeo, shadowMat);
    fShadow.position.y = 0.04;
    fRoot.add(fShadow);
    const fRingMat = new THREE.MeshBasicMaterial({
      color: 0x46f7b4, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false,
    });
    const fRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.08, 24), fRingMat);
    fRing.rotation.x = -Math.PI * 0.5;
    fRing.position.y = 0.05;
    fRoot.add(fRing);
    const fHolder = new THREE.Group();
    fRoot.add(fHolder);
    root.add(fRoot);
    fenceInstance = { root: fRoot, avatarHolder: fHolder, rig: null, ringMesh: fRing, currentYaw: FENCE_SPEC.facingYaw };
  }

  // Create overhead markers for every indoor NPC who either gives a mission OR is a mission target
  const relevantIndoorNpcIds = new Set<string>();
  for (const m of MISSIONS) {
    if (m.giver.indoorVenueId) relevantIndoorNpcIds.add(m.giver.npcId);
    for (const step of m.steps) {
      if (step.targetNpcId) relevantIndoorNpcIds.add(step.targetNpcId);
    }
  }

  for (const venue of INTERIORS) {
    for (const npc of venue.npcs) {
      if (!relevantIndoorNpcIds.has(npc.id)) continue;
      const wp = interiorLocalToWorld(venue, npc.x, INTERIOR_ORIGIN_Y, npc.z, npc.floor ?? 0);
      const marker = createQuestMarkerGroup();
      marker.position.set(wp.x, wp.y + 2.2, wp.z);
      marker.scale.setScalar(0.85);
      marker.visible = false;
      root.add(marker);
      indoorMarkers.push({
        venueId: venue.id,
        npcId: npc.id,
        floor: npc.floor ?? 0,
        marker,
        worldX: wp.x,
        worldY: wp.y,
        worldZ: wp.z,
      });
    }
  }

  scene.add(root);

  // Screen-space RPG nameplate pool
  const nameplateLayer = document.getElementById('npc-nameplates');
  const slots: NameplateSlot[] = [];
  if (nameplateLayer) {
    for (let i = 0; i < MAX_NAMEPLATES; i++) {
      const el = document.createElement('div');
      el.className = 'npc-nameplate hidden';
      const topRow = document.createElement('div');
      topRow.className = 'npc-np-top';
      const badgeEl = document.createElement('span');
      badgeEl.className = 'npc-np-badge';
      const nameEl = document.createElement('span');
      nameEl.className = 'npc-np-name';
      topRow.append(badgeEl, nameEl);

      const roleEl = document.createElement('div');
      roleEl.className = 'npc-np-role';
      el.append(topRow, roleEl);
      nameplateLayer.appendChild(el);
      slots.push({
        el,
        badgeEl,
        nameEl,
        roleEl,
        hidden: true,
        lastTransform: '',
        lastName: '',
        lastRole: '',
        lastColor: '',
        lastBadgeText: '',
        lastBadgeClass: 'npc-np-badge',
      });
    }
  }

  const hideAllNameplates = () => {
    for (const s of slots) {
      if (!s.hidden) {
        s.hidden = true;
        s.el.classList.add('hidden');
      }
    }
  };

  return {
    root,
    attachGltfPeople(clonePerson) {
      if (fenceInstance) {
        const cloned = clonePerson(FENCE_SPEC.avatarIndex + 7);
        if (cloned) {
          cloned.scene.position.y = 0;
          cloned.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = false;
              obj.receiveShadow = false;
            }
          });
          fenceInstance.avatarHolder.add(cloned.scene);
          const rig = createHumanRigController(cloned.scene, cloned.animations, cloned.preferredWalkClip);
          rig.update(0.016, 0, false, true, 1.3);
          fenceInstance.rig = rig;
        }
      }
      for (const inst of outdoorGivers) {
        const cloned = clonePerson(inst.mission.giver.avatarIndex + 7, inst.mission.giver.uniform);
        if (!cloned) continue;
        cloned.scene.position.y = 0;
        cloned.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        inst.avatarHolder.add(cloned.scene);
        const rig = createHumanRigController(cloned.scene, cloned.animations, cloned.preferredWalkClip);
        rig.update(0.016, 0, false, true, inst.mission.giver.avatarIndex * 0.9);
        inst.rig = rig;
      }
    },

    update(
      dt,
      elapsed,
      camera,
      playerWorldX,
      playerWorldZ,
      missions,
      activeInterior,
      hideNameplates = false,
      activeFloor = 0,
    ) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let usedSlots = 0;

      const projectNameplate = (
        wx: number,
        wy: number,
        wz: number,
        name: string,
        role: string,
        markerState: QuestMarkerState,
        accentColor: string,
      ) => {
        if (hideNameplates || usedSlots >= slots.length) return;
        _projVec.set(wx, wy, wz).project(camera);
        if (_projVec.z < -1 || _projVec.z > 1) return;
        const sx = (_projVec.x * 0.5 + 0.5) * vw;
        const sy = (-_projVec.y * 0.5 + 0.5) * vh;
        if (sx < -60 || sx > vw + 60 || sy < -40 || sy > vh + 40) return;

        const slot = slots[usedSlots++];
        if (slot.hidden) {
          slot.hidden = false;
          slot.el.classList.remove('hidden');
        }
        const transformStr = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
        if (slot.lastTransform !== transformStr) {
          slot.lastTransform = transformStr;
          slot.el.style.transform = transformStr;
        }
        if (slot.lastName !== name) {
          slot.lastName = name;
          slot.nameEl.textContent = name;
        }
        if (slot.lastRole !== role) {
          slot.lastRole = role;
          slot.roleEl.textContent = `<${role}>`;
        }
        if (slot.lastColor !== accentColor) {
          slot.lastColor = accentColor;
          slot.nameEl.style.color = accentColor;
        }

        let badgeText = '';
        let badgeClass = 'npc-np-badge hidden';
        if (markerState === 'available') {
          badgeText = '!';
          badgeClass = 'npc-np-badge badge-gold';
        } else if (markerState === 'turn_in') {
          badgeText = '?';
          badgeClass = 'npc-np-badge badge-gold';
        } else if (markerState === 'replayable') {
          badgeText = '!';
          badgeClass = 'npc-np-badge badge-mint';
        } else if (markerState === 'in_progress') {
          badgeText = '?';
          badgeClass = 'npc-np-badge badge-silver';
        }
        if (slot.lastBadgeText !== badgeText) {
          slot.lastBadgeText = badgeText;
          slot.badgeEl.textContent = badgeText;
        }
        if (slot.lastBadgeClass !== badgeClass) {
          slot.lastBadgeClass = badgeClass;
          slot.badgeEl.className = badgeClass;
        }
      };

      // 1. Update outdoor Mission Giver NPCs
      for (const inst of outdoorGivers) {
        const d = distXZ(playerWorldX, playerWorldZ, inst.mission.startX, inst.mission.startZ);
        const visible = activeInterior === null && d < 125;
        inst.root.visible = visible;
        if (!visible) continue;

        // Smoothly turn to face the player when nearby!
        const desiredYaw =
          d < 9.5
            ? yawFromDir(playerWorldX - inst.mission.startX, playerWorldZ - inst.mission.startZ)
            : inst.mission.giver.facingYaw;
        inst.currentYaw = lerpAngle(inst.currentYaw, desiredYaw, clamp(dt * 5.0, 0, 1));
        inst.root.rotation.y = -inst.currentYaw;

        if (inst.rig && d < 65) {
          inst.rig.update(dt, 0, false, true, elapsed);
        }

        const state = missions.getNpcQuestMarkerState(inst.mission.giver.npcId);
        applyMarkerState(inst.marker, state, elapsed, 2.25);

        const ringMat = inst.ringMesh.material as THREE.MeshBasicMaterial;
        inst.ringMesh.visible = state !== 'none';
        if (inst.ringMesh.visible) {
          ringMat.color.setHex(
            state === 'available' || state === 'turn_in'
              ? 0xffcf5c
              : state === 'replayable'
                ? 0x46f7b4
                : 0x8fa6c8,
          );
          const pulse = 1 + Math.sin(elapsed * 2.8) * 0.06;
          inst.ringMesh.scale.set(pulse, pulse, 1);
        }

        if (d < 22) {
          const gy = inst.root.position.y;
          projectNameplate(
            inst.mission.startX,
            gy + (state === 'none' ? 2.15 : 2.95),
            inst.mission.startZ,
            inst.mission.giver.name,
            inst.mission.giver.role,
            state,
            inst.mission.giver.accentColor,
          );
        }
      }

      // 1b. Update Marlowe the fence (standing contact, no quest marker)
      if (fenceInstance) {
        const fd = distXZ(playerWorldX, playerWorldZ, FENCE_SPEC.x, FENCE_SPEC.z);
        const fVisible = activeInterior === null && fd < 125;
        fenceInstance.root.visible = fVisible;
        if (fVisible) {
          const desiredYaw = fd < 9.5 ? yawFromDir(playerWorldX - FENCE_SPEC.x, playerWorldZ - FENCE_SPEC.z) : FENCE_SPEC.facingYaw;
          fenceInstance.currentYaw = lerpAngle(fenceInstance.currentYaw, desiredYaw, clamp(dt * 5.0, 0, 1));
          fenceInstance.root.rotation.y = -fenceInstance.currentYaw;
          if (fenceInstance.rig && fd < 65) {
            fenceInstance.rig.update(dt, 0, false, true, elapsed);
          }
          const pulse = 1 + Math.sin(elapsed * 2.8) * 0.06;
          fenceInstance.ringMesh.scale.set(pulse, pulse, 1);
          if (fd < 22) {
            projectNameplate(
              FENCE_SPEC.x,
              fenceInstance.root.position.y + 2.15,
              FENCE_SPEC.z,
              FENCE_SPEC.name,
              FENCE_SPEC.role,
              'none',
              '#46f7b4',
            );
          }
        }
      }

      // 2. Update doorway `!` badges for indoor-giver venues when outdoors (highest priority state wins!)
      for (const db of doorwayBadges) {
        if (activeInterior !== null) {
          db.marker.visible = false;
          continue;
        }
        const d = distXZ(playerWorldX, playerWorldZ, db.x, db.z);
        if (d > 110) {
          db.marker.visible = false;
          continue;
        }
        let bestState: QuestMarkerState = 'none';
        for (const m of db.missions) {
          const st = missions.getNpcQuestMarkerState(m.giver.npcId);
          if (QUEST_PRIORITY_ORDER[st] > QUEST_PRIORITY_ORDER[bestState]) {
            bestState = st;
          }
        }
        applyMarkerState(db.marker, bestState, elapsed, db.y + 3.25);
      }

      // 3. Update indoor overhead markers + floating nameplates for indoor NPCs on the player's CURRENT floor!
      for (const im of indoorMarkers) {
        if (!activeInterior || activeInterior.id !== im.venueId || im.floor !== activeFloor) {
          im.marker.visible = false;
          continue;
        }
        const state = missions.getNpcQuestMarkerState(im.npcId);
        applyMarkerState(im.marker, state, elapsed, im.worldY + 2.12);
      }

      if (activeInterior && !hideNameplates) {
        for (const npc of activeInterior.npcs) {
          if (npc.knockedOut) continue;
          // Strictly hide nameplates for NPCs on other floors (never bleed through floors/ceilings!)
          if ((npc.floor ?? 0) !== activeFloor) continue;
          const state = missions.getNpcQuestMarkerState(npc.id);
          // Never show floating nameplates over random passengers / ambient crowd patrons unless quest-relevant!
          if (npc.hideNameplate && state === 'none') continue;
          const wp = interiorLocalToWorld(activeInterior, npc.x, INTERIOR_ORIGIN_Y, npc.z, activeFloor);
          const d = distXZ(playerWorldX, playerWorldZ, wp.x, wp.z);
          if (d > 14) continue;
          const accent =
            state === 'available' || state === 'turn_in'
              ? '#ffcf5c'
              : state === 'replayable'
                ? '#46f7b4'
                : '#eaf1ff';
          projectNameplate(
            wp.x,
            wp.y + (state === 'none' ? 2.08 : 2.85),
            wp.z,
            npc.name,
            npc.role,
            state,
            accent,
          );
        }
      }

      // Hide any unused nameplate slots cleanly
      for (let i = usedSlots; i < slots.length; i++) {
        if (!slots[i].hidden) {
          slots[i].hidden = true;
          slots[i].el.classList.add('hidden');
        }
      }

      if (hideNameplates) hideAllNameplates();
    },
  };
}
