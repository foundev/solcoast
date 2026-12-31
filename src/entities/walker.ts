import * as THREE from 'three';
import { type Uniform, createPerson, dressed } from '../art/people';
import { groundShade } from '../art/vehicles';
import { type HumanRigController, type PersonPersonalityProfile, createHumanRigController } from './humanRig';

/** Someone standing on the ground, ready to be posed. */
export interface Walker {
  root: THREE.Group;
  avatarRoot: THREE.Object3D;
  rig: HumanRigController;
  personality: PersonPersonalityProfile;
}

/** Creates a figure in town clothes with a soft shade under the feet. Children keep their own height. */
export function createWalker(variant: number, personality: PersonPersonalityProfile, phase: number, uniform?: Uniform): Walker {
  const person = createPerson(uniform ? variant : dressed(variant), uniform), root = new THREE.Group();
  if (uniform !== 'kid') person.scene.scale.setScalar(personality.heightScale);
  root.add(person.scene, groundShade(0.8, 0.8, 0.4));
  const rig = createHumanRigController(person.scene, person.animations, personality.walkClip);
  rig.update(0.016, 0, false, true, phase);
  return { root, avatarRoot: person.scene, rig, personality };
}
