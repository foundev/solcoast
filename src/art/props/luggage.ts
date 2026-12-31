import type { Kits } from '../meshKit';
import { type Draw, CHROME, INK, RUBBER, mix, pad, pose, wheels, within } from './core';

/** Every bag faces +Z, with its pull handle at the back. */
interface Bag { w: number; h: number; d: number; shell: number; trim: number; soft?: boolean; ribs?: number; pocket?: boolean; tall?: number }

function bag(k: Kits, { w, h, d, shell, trim, soft, ribs = 0, pocket, tall = 1.03 }: Bag): void {
  const y = 0.055; wheels(k.solid, w * 0.8, d * 0.72, 0.03);
  pad(k.solid, -w / 2, y, -d / 2, w / 2, y + h, d / 2, shell, soft ? 0.035 : 0.055);
  for (let i = 0; i < ribs; i++) { const x = -w * 0.38 + (i * w * 0.76) / (ribs - 1); pad(k.solid, x - 0.009, y + 0.05, d / 2 - 0.01, x + 0.009, y + h - 0.05, d / 2 + 0.008, mix(shell, 0xffffff, 0.16), 0.004); }
  if (!soft) k.solid.box(-w / 2 - 0.004, y + 0.05, -0.006, w / 2 + 0.004, y + h - 0.05, 0.006, trim);
  if (pocket) { pad(k.solid, -w * 0.4, y + 0.05, d / 2 - 0.02, w * 0.4, y + h * 0.52, d / 2 + 0.035, mix(shell, 0, 0.12), 0.02); k.solid.box(-w * 0.36, y + h * 0.48, d / 2 + 0.03, w * 0.36, y + h * 0.5, d / 2 + 0.038, trim); pad(k.solid, -w * 0.38, y + h * 0.6, d / 2 - 0.02, w * 0.38, y + h * 0.9, d / 2 + 0.02, mix(shell, 0xffffff, 0.08), 0.015); }
  for (const x of [-0.08, 0.08]) k.glass.rod([x, y + h - 0.02, -d / 2 + 0.02], [x, tall, -d / 2 + 0.02], 0.007, CHROME, 5);
  k.solid.rod([-0.09, tall, -d / 2 + 0.02], [0.09, tall, -d / 2 + 0.02], 0.014, INK, 7); pad(k.solid, -0.07, y + h, -0.015, 0.07, y + h + 0.025, 0.015, trim, 0.01);
}

export const luggage = {
  airport_rolling_suitcase: (k, t) => bag(k, { w: 0.42, h: 0.58, d: 0.24, shell: t.fabric, trim: INK, ribs: 6 }),
  luggage_hardshell_ribbed: (k, t) => bag(k, { w: 0.4, h: 0.56, d: 0.22, shell: t.fabric, trim: t.second, ribs: 9 }),
  luggage_hardshell_checked: (k, t) => bag(k, { w: 0.5, h: 0.72, d: 0.28, shell: t.fabric, trim: t.second, ribs: 5, tall: 1.1 }),
  luggage_softside_carryon: (k, t) => bag(k, { w: 0.37, h: 0.54, d: 0.2, shell: t.fabric, trim: t.second, soft: true, pocket: true }),
  luggage_softside_checked: (k, t) => bag(k, { w: 0.48, h: 0.7, d: 0.28, shell: t.fabric, trim: t.second, soft: true, pocket: true, tall: 1.1 }),
  luggage_compact_dome: (k, t) => { bag(k, { w: 0.38, h: 0.44, d: 0.22, shell: t.fabric, trim: t.second, ribs: 4 }); k.solid.ball(0, 0.48, 0, 0.185, 0.1, 0.11, t.fabric, 14); },
  luggage_pilot_case: (k, t) => { bag(k, { w: 0.48, h: 0.42, d: 0.26, shell: t.fabric, trim: t.second, soft: true }); for (const x of [-0.13, 0.13]) { k.solid.box(x - 0.02, 0.08, 0.13, x + 0.02, 0.48, 0.138, t.second); k.glass.box(x - 0.026, 0.3, 0.138, x + 0.026, 0.35, 0.146, CHROME); } },
  luggage_garment_roller: (k, t) => { bag(k, { w: 0.52, h: 0.62, d: 0.15, shell: t.fabric, trim: t.second, soft: true, tall: 1.05 }); k.solid.box(-0.004, 0.1, 0.075, 0.004, 0.64, 0.08, t.second); k.solid.box(-0.2, 0.62, 0.02, 0.2, 0.68, 0.06, t.second); },
  luggage_backpack_roller: (k, t) => { bag(k, { w: 0.35, h: 0.5, d: 0.2, shell: t.fabric, trim: t.second, soft: true, pocket: true }); for (const x of [-0.1, 0.1]) k.solid.rod([x, 0.5, -0.12], [x, 0.16, -0.12], 0.018, INK, 6); },
  luggage_duffel_wheeled: (k, t) => { wheels(k.solid, 0.3, 0.16, 0.032); k.solid.rod([0, 0.06, 0], [0, 0.62, 0], 0.16, t.fabric, 18); for (const y of [0.18, 0.48]) k.solid.rod([0, y - 0.015, 0], [0, y + 0.015, 0], 0.165, t.second, 18); for (const x of [-0.07, 0.07]) k.glass.rod([x, 0.1, -0.15], [x, 1.03, -0.15], 0.007, CHROME, 5); k.solid.rod([-0.08, 1.03, -0.15], [0.08, 1.03, -0.15], 0.014, INK, 7); },
  luggage_weekender_duffel: (k, t) => { pad(k.solid, -0.26, 0, -0.15, 0.26, 0.28, 0.15, t.fabric, 0.09); for (const x of [-0.13, 0.13]) k.solid.box(x - 0.016, 0.01, -0.156, x + 0.016, 0.285, 0.156, t.second); for (const z of [-0.07, 0.07]) { k.solid.rod([-0.13, 0.28, z], [-0.08, 0.4, z * 0.5], 0.011, t.second, 6); k.solid.rod([-0.08, 0.4, z * 0.5], [0.08, 0.4, z * 0.5], 0.013, t.second, 6); k.solid.rod([0.08, 0.4, z * 0.5], [0.13, 0.28, z], 0.011, t.second, 6); } k.glass.box(-0.2, 0.279, -0.004, 0.2, 0.284, 0.004, CHROME); },
  luggage_trunk_vintage: (k, t) => { bag(k, { w: 0.44, h: 0.56, d: 0.34, shell: t.fabric, trim: t.second, tall: 1.08 }); for (const x of [-0.14, 0.14]) k.solid.box(x - 0.02, 0.06, -0.175, x + 0.02, 0.62, 0.178, t.second); for (const x of [-0.21, 0.21]) for (const y of [0.075, 0.6]) for (const z of [-0.16, 0.16]) k.glass.ball(x, y, z, 0.026, 0.026, 0.026, 0xe3b866, 6); },
  luggage_stacked_set: (k, t) => { bag(k, { w: 0.41, h: 0.56, d: 0.24, shell: t.fabric, trim: t.second, ribs: 6, tall: 1.05 }); within(k, pose(0, 0.62, 0.02), () => { pad(k.solid, -0.17, 0, -0.1, 0.17, 0.26, 0.1, t.second, 0.06); k.solid.box(-0.172, 0.12, -0.102, 0.172, 0.14, 0.102, t.fabric); }); },
  airport_luggage_pile: (k) => {
    const s = k.solid; pad(s, -0.6, 0, -0.22, 0.12, 0.28, 0.2, 0x2b4a7f, 0.05); pad(s, -0.52, 0.28, -0.18, 0.06, 0.5, 0.18, 0x36a3a0, 0.05); within(k, pose(-0.22, 0.5, 0, 0.15), () => { pad(s, -0.24, 0, -0.14, 0.24, 0.24, 0.14, 0x8a8f4a, 0.09); s.box(-0.1, 0, -0.145, -0.07, 0.245, 0.145, INK); }); within(k, pose(0.37, 0, 0.02, -0.12), () => bag(k, { w: 0.4, h: 0.6, d: 0.24, shell: 0xa8324a, trim: INK, ribs: 5, tall: 1.02 })); within(k, pose(-0.44, 0, -0.32, 0.3), () => { pad(s, -0.14, 0, -0.08, 0.14, 0.36, 0.08, 0xffb52e, 0.05); pad(s, -0.1, 0.05, 0.06, 0.1, 0.2, 0.11, 0xe8505b, 0.03); }); s.box(0.02, 0, -0.38, 0.28, 0.32, -0.24, 0xfbf3df); s.box(0.018, 0.14, -0.382, 0.282, 0.2, -0.238, 0xe8505b);
  },
  airport_baby_stroller: (k, t) => {
    const s = k.solid; for (const x of [-0.22, 0.22]) { for (const [z, r] of [[-0.3, 0.09], [0.32, 0.12]]) { s.rod([x - 0.016, r, z], [x + 0.016, r, z], r, RUBBER, 16); k.glass.rod([x - 0.018, r, z], [x + 0.018, r, z], r * 0.55, CHROME, 12); } k.glass.rod([x, 0.12, 0.32], [x, 0.7, -0.05], 0.013, CHROME, 7); k.glass.rod([x, 0.09, -0.3], [x, 0.62, 0.1], 0.013, CHROME, 7); k.glass.rod([x, 0.62, 0.1], [x, 1.02, 0.44], 0.013, CHROME, 7); } s.rod([-0.23, 1.02, 0.44], [0.23, 1.02, 0.44], 0.02, INK, 8);
    pad(s, -0.2, 0.4, -0.28, 0.2, 0.5, 0.18, t.fabric, 0.045); within(k, pose(0, 0.46, 0.14, 0, 0.35), () => pad(s, -0.2, 0, -0.04, 0.2, 0.5, 0.04, t.fabric, 0.04)); for (let i = 0; i < 5; i++) { const a = i * 0.32, b = a + 0.32, p = (q: number, x: number) => [x, 0.72 + Math.sin(q + 0.35) * 0.36, 0.14 - Math.cos(q + 0.35) * 0.36 + 0.1] as const; k.leaf.quad(p(a, -0.21), p(a, 0.21), p(b, 0.21), p(b, -0.21), i % 2 ? t.accent : mix(t.accent, 0xffffff, 0.35)); } pad(s, -0.17, 0.16, -0.18, 0.17, 0.3, 0.2, mix(t.fabric, 0, 0.3), 0.03); s.ball(0, 0.58, -0.02, 0.09, 0.09, 0.08, 0xfff1d6, 10);
  },
} satisfies Record<string, Draw>;
