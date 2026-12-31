import type { Kits } from '../meshKit';
import { type Draw, CHROME, DARK, INK, RUBBER, WHITE, books, bottle, fronds, legs, mix, pad, pose, pot, within } from './core';

/** Sofas and easy chairs: `seats` cushions between arms, facing +Z. */
function couch(k: Kits, w: number, d: number, h: number, seats: number, fabric: number, second: number, metal: number, wood: number): void {
  const s = k.solid, a = 0.15, inner = w - a * 2, low = 0.16;
  pad(s, -w / 2, low, -d / 2, w / 2, 0.34, d / 2, mix(fabric, 0, 0.14), 0.05);
  for (const e of [-1, 1]) pad(s, e * (w / 2 - a / 2) - a / 2, low + 0.04, -d / 2 + 0.02, e * (w / 2 - a / 2) + a / 2, 0.58, d / 2, fabric, 0.07);
  within(k, pose(0, 0.3, -d / 2 + 0.11, 0, -0.1), () => pad(s, -w / 2 + 0.02, 0, -0.1, w / 2 - 0.02, h - 0.32, 0.08, fabric, 0.08));
  for (let i = 0; i < seats; i++) {
    const x0 = -inner / 2 + (inner * i) / seats, x1 = x0 + inner / seats;
    pad(s, x0 + 0.006, 0.32, -d / 2 + 0.18, x1 - 0.006, 0.47, d / 2 + 0.015, mix(fabric, 0xffffff, 0.08), 0.06);
    within(k, pose((x0 + x1) / 2, 0.45, -d / 2 + 0.25, 0, -0.17), () => pad(s, -(x1 - x0) / 2 + 0.012, 0, -0.07, (x1 - x0) / 2 - 0.012, h - 0.5, 0.07, mix(fabric, 0xffffff, 0.05), 0.065));
  }
  if (w > 1.4) for (const e of [-1, 1]) within(k, pose(e * (inner / 2 - 0.2), 0.47, 0.02, e * -0.5, -0.36), () => pad(s, -0.19, 0, -0.055, 0.19, 0.36, 0.055, e > 0 ? second : mix(second, 0xffffff, 0.4), 0.055));
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.glass.rod([x * (w / 2 - 0.1), low + 0.02, z * (d / 2 - 0.09)], [x * (w / 2 - 0.08), 0, z * (d / 2 - 0.07)], 0.02, z > 0 ? metal : wood, 8, 0.012);
}

function plant(k: Kits, tone: number, kind: 0 | 1): void {
  if (kind) {
    pot(k.solid, 0.24, 0.34, tone); fronds(k, 0, 0.32, 0, 0.42, 0.42, 13, 0.07, 3);
    return;
  }
  pot(k.solid, 0.2, 0.4, tone);
  k.solid.rod([0, 0.4, 0], [0.02, 0.86, 0.01], 0.018, 0x7d5a3a, 6); k.solid.rod([0.03, 0.4, 0.04], [0.1, 0.72, 0.1], 0.013, 0x7d5a3a, 6);
  fronds(k, 0.02, 0.84, 0.01, 0.38, 0.4, 9, 0.085, 1); fronds(k, 0.1, 0.7, 0.1, 0.27, 0.2, 6, 0.06, 2);
}

function chairFrame(k: Kits, seat: number, h: number, fabric: number, wood: number): void {
  const s = k.solid;
  legs(s, 0.44, 0.46, seat, wood, 0.016, 0.03);
  pad(s, -0.215, seat, -0.22, 0.215, seat + 0.07, 0.23, fabric, 0.03);
  for (const x of [-0.17, 0.17]) s.rod([x, seat, -0.2], [x * 0.92, h - 0.05, -0.27], 0.014, wood, 6);
  within(k, pose(0, seat + 0.22, -0.245, 0, -0.13), () => pad(s, -0.2, 0, -0.022, 0.2, h - seat - 0.24, 0.022, fabric, 0.02));
}

function table(k: Kits, w: number, d: number, h: number, top: number, leg: number, thick = 0.05): void {
  pad(k.solid, -w / 2, h - thick, -d / 2, w / 2, h, d / 2, top, 0.02);
  legs(k.solid, w - 0.1, d - 0.1, h - thick, leg, 0.026, 0.05);
}

function setPlace(k: Kits, x: number, z: number, y: number, yaw: number, rim: number): void {
  within(k, pose(x, y, z, yaw), () => {
    k.solid.round(0, 0, 0, 0.09, 0.125, 0.012, WHITE, 18); k.solid.round(0, 0.0125, 0, 0.1, 0.1, 0.001, rim, 18);
    k.glass.box(0.15, 0, -0.09, 0.165, 0.006, 0.09, CHROME); k.glass.box(-0.165, 0, -0.09, -0.15, 0.006, 0.09, CHROME);
    k.clear.round(0.13, 0.06, -0.17, 0.022, 0.036, 0.1, 0xcfeeff, 10); k.glass.round(0.13, 0, -0.17, 0.028, 0.005, 0.06, 0xe9f4f7, 10);
  });
}

export const furniture = {
  sofa_luxury: (k, t) => couch(k, 2.72, 0.94, 0.94, 3, t.fabric, t.second, t.metal, t.wood),
  sofa_club: (k, t) => couch(k, 1.56, 0.72, 0.8, 2, t.second, t.fabric, t.metal, t.wood),
  armchair: (k, t) => couch(k, 0.84, 0.86, 0.92, 1, t.accent, t.second, t.metal, t.wood),

  lounge_chair: (k, t) => {
    const s = k.solid;
    for (const x of [-0.3, 0.3]) { s.rod([x, 0.36, 0.28], [x * 1.12, 0, 0.42], 0.018, t.wood, 8, 0.012); s.rod([x, 0.3, -0.24], [x * 1.12, 0, -0.42], 0.018, t.wood, 8, 0.012); s.rod([x * 1.12, 0.58, 0.3], [x * 1.1, 0.62, -0.32], 0.022, t.wood, 8); s.rod([x, 0.34, 0.24], [x * 1.12, 0.58, 0.28], 0.015, t.wood, 6); s.rod([x, 0.3, -0.24], [x * 1.1, 0.61, -0.3], 0.015, t.wood, 6); }
    within(k, pose(0, 0.34, 0.02, 0, 0.1), () => { pad(s, -0.3, -0.02, -0.34, 0.3, 0.03, 0.36, t.wood, 0.02); pad(s, -0.29, 0.03, -0.3, 0.29, 0.14, 0.37, t.fabric, 0.05); });
    within(k, pose(0, 0.36, -0.3, 0, -0.36), () => { pad(s, -0.3, 0, -0.05, 0.3, 0.76, -0.01, t.wood, 0.02); pad(s, -0.28, 0.06, 0, 0.28, 0.5, 0.11, t.fabric, 0.05); pad(s, -0.26, 0.51, 0, 0.26, 0.74, 0.12, t.second, 0.055); });
  },

  bar_stool: (k, t) => {
    k.glass.round(0, 0, 0, 0.2, 0.17, 0.025, t.metal, 20); k.glass.round(0, 0.025, 0, 0.03, 0.024, 0.62, t.metal, 10);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832, b = ((i + 1) / 14) * 6.2832; k.glass.rod([Math.sin(a) * 0.16, 0.24, Math.cos(a) * 0.16], [Math.sin(b) * 0.16, 0.24, Math.cos(b) * 0.16], 0.009, t.metal, 5); }
    k.solid.round(0, 0.64, 0, 0.15, 0.2, 0.04, t.wood, 18); k.solid.round(0, 0.68, 0, 0.21, 0.2, 0.06, t.fabric, 20); k.solid.round(0, 0.74, 0, 0.2, 0.15, 0.015, mix(t.fabric, 0xffffff, 0.12), 20);
  },
  dining_chair: (k, t) => chairFrame(k, 0.44, 0.92, t.second, t.wood),
  gallery_bench: (k, t) => {
    for (const x of [-0.42, 0.42]) { k.glass.box(x - 0.02, 0, -0.18, x + 0.02, 0.4, -0.14, t.metal); k.glass.box(x - 0.02, 0, 0.14, x + 0.02, 0.4, 0.18, t.metal); k.glass.box(x - 0.02, 0, -0.18, x + 0.02, 0.03, 0.18, t.metal); }
    pad(k.solid, -0.58, 0.39, -0.22, 0.58, 0.49, 0.22, t.fabric, 0.04);
  },
  coffee_table: (k, t) => {
    const top = 0.37, ring = (y: number, h: number, w: number, d: number, m: typeof k.solid, c: number) => m.prism(Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * 6.2832, x = Math.sin(a), z = Math.cos(a); return [Math.sign(x) * Math.abs(x) ** 0.7 * w, Math.sign(z) * Math.abs(z) ** 0.7 * d] as const; }), y, y + h, c);
    ring(top, 0.04, 0.32, 0.6, k.solid, t.stone);
    for (const z of [-0.3, 0.3]) { k.glass.round(0, 0, z, 0.15, 0.13, 0.02, t.metal, 16); k.glass.round(0, 0.02, z, 0.028, 0.028, 0.35, t.metal, 10); }
    k.solid.box(-0.13, top + 0.04, -0.34, 0.12, top + 0.066, -0.02, t.accent); k.solid.turned(0.0, top + 0.066, -0.19, 0.2, 0.022, 0.26, 0.2, WHITE);
    k.solid.round(0.06, top + 0.04, 0.26, 0.05, 0.075, 0.09, t.fabric, 14); fronds(k, 0.06, top + 0.12, 0.26, 0.12, 0.13, 6, 0.025, 1);
  },
  bistro_table: (k, t) => {
    k.solid.round(0, 0, 0, 0.23, 0.2, 0.03, INK, 18); k.solid.round(0, 0.03, 0, 0.032, 0.026, 0.69, INK, 10); k.solid.round(0, 0.72, 0, 0.35, 0.36, 0.035, t.stone, 26); k.glass.round(0, 0.715, 0, 0.364, 0.364, 0.02, t.metal, 26);
    for (const a of [0.4, 0.4 + Math.PI]) within(k, pose(Math.sin(a) * 0.48, 0, Math.cos(a) * 0.48, a + Math.PI, 0, 0, 0.94), () => chairFrame(k, 0.44, 0.88, t.accent, t.wood));
    k.solid.round(0.12, 0.755, 0.05, 0.055, 0.075, 0.01, WHITE, 14); k.solid.round(0.12, 0.765, 0.05, 0.028, 0.038, 0.055, WHITE, 12); k.solid.round(-0.13, 0.755, -0.08, 0.026, 0.02, 0.1, t.fabric, 10); fronds(k, -0.13, 0.84, -0.08, 0.07, 0.1, 5, 0.018, 2);
  },
  dining_table: (k, t) => {
    table(k, 2.18, 1.32, 0.76, t.wood, mix(t.wood, 0, 0.25), 0.05);
    k.solid.box(-0.95, 0.761, -0.16, 0.95, 0.766, 0.16, t.second);
    for (const x of [-0.68, 0, 0.68]) { setPlace(k, x, 0.42, 0.761, 0, t.accent); setPlace(k, x, -0.42, 0.761, Math.PI, t.accent); }
    k.solid.round(0, 0.766, 0, 0.07, 0.1, 0.13, t.stone, 16); fronds(k, 0, 0.88, 0, 0.18, 0.2, 9, 0.035, 2);
    for (const x of [-0.42, 0.42]) { k.glass.round(x, 0.766, 0, 0.035, 0.012, 0.13, t.metal, 10); k.solid.round(x, 0.896, 0, 0.01, 0.01, 0.14, WHITE, 6); k.glow.round(x, 1.036, 0, 0.007, 0.001, 0.03, 0xffc766, 6); }
  },
  console_table: (k, t) => {
    pad(k.solid, -0.76, 0.8, -0.26, 0.76, 0.85, 0.26, t.stone, 0.015); k.solid.box(-0.7, 0.68, -0.22, 0.7, 0.8, 0.23, t.wood);
    for (const x of [-0.24, 0.24]) k.glass.rod([x - 0.05, 0.74, 0.245], [x + 0.05, 0.74, 0.245], 0.009, t.metal, 6);
    k.solid.box(-0.007, 0.69, 0.225, 0.007, 0.79, 0.232, mix(t.wood, 0, 0.35));
    for (const x of [-0.66, 0.66]) for (const z of [-0.18, 0.18]) k.glass.rod([x, 0.68, z], [x, 0, z], 0.017, t.metal, 8);
    k.glass.box(-0.66, 0.16, -0.18, 0.66, 0.175, 0.18, t.metal);
    k.solid.round(-0.5, 0.85, 0, 0.07, 0.05, 0.24, t.accent, 14); k.solid.round(-0.5, 1.09, 0, 0.15, 0.1, 0.16, WHITE, 18); k.glow.round(-0.5, 1.1, 0, 0.09, 0.09, 0.02, 0xffd9a0, 12);
    books(k.solid, 0.12, 0.42, 0.85, 0, 0.2, 3);
  },
  cabinet: (k, t) => {
    const s = k.solid;
    pad(s, -1.2, 0.14, -0.24, 1.2, 0.68, 0.24, t.wood, 0.015); legs(s, 2.3, 0.44, 0.14, mix(t.wood, 0, 0.3), 0.022, 0.02);
    for (let i = 0; i < 4; i++) { const x = -1.17 + i * 0.585; s.box(x + 0.008, 0.17, 0.24, x + 0.577, 0.65, 0.252, i === 1 || i === 2 ? mix(t.wood, 0xffffff, 0.16) : mix(t.wood, 0, 0.08)); if (i === 1 || i === 2) for (let n = 0; n < 9; n++) s.box(x + 0.04 + n * 0.057, 0.19, 0.252, x + 0.062 + n * 0.057, 0.63, 0.259, mix(t.wood, 0, 0.18)); k.glass.box(x + (i % 2 ? 0.05 : 0.51), 0.36, 0.252, x + (i % 2 ? 0.066 : 0.526), 0.48, 0.268, t.metal); }
  },
  bed_suite: (k, t) => {
    const s = k.solid;
    pad(s, -0.76, 0.12, -0.94, 0.76, 0.3, 1.0, t.wood, 0.03); legs(s, 1.4, 1.8, 0.14, mix(t.wood, 0, 0.3), 0.03, 0);
    pad(s, -0.8, 0.1, -1.02, 0.8, 1.22, -0.92, t.fabric, 0.05); for (let i = 0; i < 5; i++) pad(s, -0.78 + i * 0.314, 0.5, -0.94, -0.474 + i * 0.314, 1.19, -0.88, mix(t.fabric, 0xffffff, i % 2 ? 0.08 : 0.02), 0.035);
    pad(s, -0.72, 0.29, -0.9, 0.72, 0.5, 0.96, WHITE, 0.08); pad(s, -0.745, 0.33, -0.28, 0.745, 0.53, 0.985, mix(t.second, 0xffffff, 0.45), 0.08); pad(s, -0.755, 0.34, 0.42, 0.755, 0.545, 0.93, t.accent, 0.08);
    for (const x of [-0.36, 0.36]) { within(k, pose(x, 0.5, -0.66, 0, -0.5), () => pad(s, -0.29, 0, -0.07, 0.29, 0.36, 0.07, 0xffffff, 0.07)); within(k, pose(x * 0.75, 0.5, -0.46, x * 0.4, -0.5), () => pad(s, -0.19, 0, -0.05, 0.19, 0.27, 0.05, t.fabric, 0.05)); }
  },
  display_shelves: (k, t) => {
    const s = k.solid;
    for (const x of [-0.5, 0.5]) for (const z of [-0.15, 0.15]) k.glass.box(x - 0.014, 0, z - 0.014, x + 0.014, 1.86, z + 0.014, t.metal);
    [0.12, 0.54, 0.96, 1.38, 1.8].forEach((y, i) => {
      pad(s, -0.52, y, -0.175, 0.52, y + 0.035, 0.175, t.wood, 0.01);
      if (i === 0) { s.box(-0.42, y + 0.035, -0.12, -0.04, y + 0.27, 0.13, t.second); s.box(0.06, y + 0.035, -0.12, 0.44, y + 0.27, 0.13, t.fabric); }
      if (i === 1) books(s, -0.45, 0.1, y + 0.035, 0, 0.27, 2);
      if (i === 1) { s.round(0.3, y + 0.035, 0, 0.07, 0.1, 0.12, t.accent, 14); s.round(0.3, y + 0.155, 0, 0.1, 0.04, 0.1, t.accent, 14); }
      if (i === 2) { s.round(-0.28, y + 0.035, 0, 0.07, 0.09, 0.11, t.stone, 14); fronds(k, -0.28, y + 0.13, 0, 0.16, 0.14, 7, 0.03, 1); books(s, 0.0, 0.42, y + 0.035, 0, 0.24, 9); }
      if (i === 3) { books(s, -0.44, -0.12, y + 0.035, 0, 0.26, 5); s.ball(0.2, y + 0.145, 0, 0.11, 0.11, 0.11, t.second, 12); }
      if (i === 4) { s.round(-0.24, y + 0.035, 0, 0.05, 0.09, 0.2, t.fabric, 14); s.round(0.26, y + 0.035, 0, 0.1, 0.13, 0.08, t.accent, 14); }
    });
  },
  metal_shelves: (k, t) => {
    const s = k.solid, BOX = [0xd9a066, 0xc68b52, 0xe3b27c], BIN = [t.accent, t.fabric, t.second];
    for (const x of [-1.13, 1.13]) for (const z of [-0.3, 0.3]) s.box(x - 0.025, 0, z - 0.025, x + 0.025, 2.2, z + 0.025, DARK);
    [0.12, 0.66, 1.2, 1.74].forEach((y, i) => {
      s.box(-1.15, y, -0.33, 1.15, y + 0.04, 0.33, 0xb9c2c8);
      let x = -1.05, n = i * 3;
      while (x < 0.8) { const w = 0.26 + ((n * 7) % 4) * 0.07, h = 0.2 + ((n * 5) % 4) * 0.06, bin = n % 3 === 1; pad(s, x, y + 0.04, -0.24, x + w, y + 0.04 + h, 0.24, bin ? BIN[n % 3] : BOX[n % 3], 0.012); if (!bin) { s.box(x + w * 0.42, y + 0.041 + h * 0.98, -0.24, x + w * 0.58, y + 0.045 + h, 0.242, 0xf0dcb4); s.box(x + w * 0.62, y + 0.1, 0.24, x + w * 0.92, y + 0.18, 0.243, WHITE); } else s.box(x + 0.05, y + h - 0.02, 0.24, x + w - 0.05, y + h + 0.01, 0.246, INK); x += w + 0.05; n++; }
    });
    for (const e of [-1, 1]) { s.rod([-1.13 * e, 0.15, -0.31], [0.1 * e, 2.15, -0.31], 0.01, DARK, 5); }
  },
  chandelier: (k, t) => {
    k.glass.round(0, -0.03, 0, 0.07, 0.07, 0.03, t.metal, 16); k.glass.round(0, -0.42, 0, 0.012, 0.012, 0.4, t.metal, 8);
    [[0.36, -0.42, 18], [0.24, -0.6, 12], [0.12, -0.74, 6]].forEach(([r, y, n]) => {
      for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832, b = ((i + 1) / 24) * 6.2832; k.glass.rod([Math.sin(a) * r, y, Math.cos(a) * r], [Math.sin(b) * r, y, Math.cos(b) * r], 0.01, t.metal, 5); }
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832; k.glow.box(Math.sin(a) * r - 0.014, y - 0.17, Math.cos(a) * r - 0.014, Math.sin(a) * r + 0.014, y - 0.01, Math.cos(a) * r + 0.014, 0xffe2b0); }
      for (let i = 0; i < 3; i++) { const a = i * 2.094; k.glass.rod([0, -0.36, 0], [Math.sin(a) * r, y, Math.cos(a) * r], 0.004, t.metal, 4); }
    });
  },
  pendant_lamp: (k, t) => {
    k.solid.round(0, -0.025, 0, 0.06, 0.06, 0.025, t.metal, 14); k.solid.round(0, -0.7, 0, 0.005, 0.005, 0.68, INK, 5);
    k.solid.round(0, -0.93, 0, 0.21, 0.2, 0.04, t.accent, 22); k.solid.round(0, -0.89, 0, 0.2, 0.05, 0.15, t.accent, 22); k.glass.round(0, -0.74, 0, 0.05, 0.02, 0.06, t.metal, 12);
    k.glow.ball(0, -0.91, 0, 0.09, 0.055, 0.09, 0xffe4b4, 12); k.leaf.round(0, -0.93, 0, 0.205, 0.04, 0.17, 0xfff1d6, 18);
  },
  stage_lights: (k) => {
    k.solid.rod([-2.1, 1.55, 0], [2.1, 1.55, 0], 0.03, DARK, 8); k.solid.rod([-2.1, 1.35, 0], [2.1, 1.35, 0], 0.03, DARK, 8);
    for (let i = 0; i < 12; i++) k.solid.rod([-2.1 + i * 0.35, i % 2 ? 1.55 : 1.35, 0], [-1.75 + i * 0.35, i % 2 ? 1.35 : 1.55, 0], 0.012, DARK, 5);
    for (const x of [-1.95, 1.95]) { k.solid.round(x, 0, 0, 0.05, 0.04, 1.6, DARK, 10); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4; k.solid.rod([x, 0.5, 0], [x + Math.sin(a) * 0.5, 0.02, Math.cos(a) * 0.5], 0.018, DARK, 6); } }
    [0xff4fa3, 0x36e0ff, 0xffc247, 0x8f6bff, 0x4dffb0].forEach((c, i) => within(k, pose(-1.5 + i * 0.75, 1.3, 0.08, 0, 0.7), () => { k.solid.rod([0, 0, -0.16], [0, 0, 0.14], 0.11, INK, 14, 0.14); k.glow.rod([0, 0, 0.141], [0, 0, 0.145], 0.115, c, 14); }));
  },
  potted_plant_1: (k, t) => plant(k, t.stone, 0),
  potted_plant_2: (k, t) => plant(k, t.accent, 1),
  chalkboard: (k, t) => {
    for (const e of [-1, 1]) within(k, pose(0, 0, e * 0.24, e > 0 ? 0 : Math.PI, -0.2), () => { pad(k.solid, -0.42, 0.08, -0.02, 0.42, 1.24, 0.02, t.wood, 0.012); k.solid.box(-0.37, 0.24, 0.02, 0.37, 1.19, 0.025, 0x2c3a38); for (const x of [-0.39, 0.39]) k.solid.box(x - 0.025, 0, -0.018, x + 0.025, 0.1, 0.018, t.wood);
      [[0.3, 0xffd86b, 0.09], [0.22, WHITE, 0.03], [0.27, WHITE, 0.03], [0.17, WHITE, 0.03], [0.25, 0xff9d8a, 0.03]].forEach(([w, c, h], i) => k.solid.box(-w, 1.04 - i * 0.16, 0.025, w, 1.04 - i * 0.16 + h, 0.028, c)); });
  },
  wine_bottles: (k) => { [0x2c5a34, 0x7a1f35, 0xe6c26a, 0x2c5a34, 0x33485e, 0xd98a9c].forEach((c, i) => { bottle(k.glass, -0.29 + i * 0.116, 0, (i % 2) * 0.012, 0.31, c); k.solid.round(-0.29 + i * 0.116, 0.07, (i % 2) * 0.012, 0.045, 0.045, 0.07, WHITE, 8); }); },
  cake_display: (k, t) => { k.solid.round(0, 0, 0, 0.12, 0.115, 0.012, WHITE, 18); k.solid.round(0, 0.012, 0, 0.09, 0.09, 0.05, t.second, 18); k.solid.round(0, 0.062, 0, 0.092, 0.088, 0.012, WHITE, 18); for (let i = 0; i < 6; i++) k.solid.ball(Math.sin(i * 1.047) * 0.065, 0.08, Math.cos(i * 1.047) * 0.065, 0.012, 0.012, 0.012, 0xe8344e, 6); },
  boombox: (k, t) => {
    pad(k.solid, -0.34, 0, -0.08, 0.34, 0.34, 0.08, t.accent, 0.04); for (const x of [-0.2, 0.2]) { k.solid.rod([x, 0.14, 0.08], [x, 0.14, 0.09], 0.11, INK, 18); k.glass.rod([x, 0.14, 0.09], [x, 0.14, 0.1], 0.05, CHROME, 14); }
    k.solid.box(-0.07, 0.07, 0.08, 0.07, 0.2, 0.088, WHITE); k.glow.box(-0.28, 0.27, 0.08, 0.28, 0.31, 0.086, 0x5fe8d0); for (const x of [-0.24, 0.24]) k.glass.rod([x, 0.32, 0], [x, 0.43, 0], 0.012, CHROME, 6); k.glass.rod([-0.25, 0.43, 0], [0.25, 0.43, 0], 0.016, CHROME, 8);
  },
  marble_bust: (k) => {
    k.solid.box(-0.1, 0, -0.1, 0.1, 0.05, 0.1, INK); k.solid.round(0, 0.05, 0, 0.06, 0.045, 0.06, WHITE, 14); k.solid.ball(0, 0.18, -0.005, 0.15, 0.09, 0.085, WHITE, 14); k.solid.round(0, 0.2, 0, 0.055, 0.042, 0.13, WHITE, 12);
    k.solid.ball(0, 0.4, 0.008, 0.07, 0.095, 0.085, WHITE, 16); k.solid.ball(0, 0.43, -0.022, 0.08, 0.08, 0.085, 0xece7dc, 10); k.solid.rod([0, 0.42, 0.085], [0, 0.385, 0.108], 0.009, WHITE, 6, 0.014); for (const x of [-0.028, 0.028]) k.solid.ball(x, 0.415, 0.083, 0.014, 0.008, 0.008, 0xded8ca, 6); k.solid.ball(0, 0.358, 0.083, 0.02, 0.007, 0.008, 0xded8ca, 6);
  },
  bronze_shark: (k) => {
    const c = 0xc98a4b; k.solid.box(-0.14, 0, -0.22, 0.14, 0.05, 0.22, INK); k.glass.rod([0, 0.05, 0], [0, 0.2, 0], 0.014, c, 8);
    k.glass.ball(0, 0.25, 0.02, 0.075, 0.075, 0.3, c, 16); k.glass.rod([0, 0.25, -0.2], [0, 0.27, -0.36], 0.05, c, 10, 0.014);
    for (const [a, b, d] of [[[0, 0.31, 0.06], [0, 0.42, -0.06], [0, 0.31, -0.06]], [[0, 0.27, -0.33], [0, 0.41, -0.42], [0, 0.28, -0.4]], [[0, 0.27, -0.33], [0, 0.17, -0.4], [0, 0.26, -0.38]], [[0.05, 0.23, 0.1], [0.2, 0.18, -0.02], [0.06, 0.23, -0.01]], [[-0.05, 0.23, 0.1], [-0.2, 0.18, -0.02], [-0.06, 0.23, -0.01]]] as [number, number, number][][]) { k.glass.quad(a, b, d, d, c); k.glass.quad(d, b, a, a, c); }
  },
  grandfather_clock: (k, t) => {
    const s = k.solid; s.box(-0.3, 0, -0.2, 0.3, 0.3, 0.2, t.wood); s.box(-0.23, 0.3, -0.16, 0.23, 1.55, 0.16, t.wood); s.box(-0.3, 1.55, -0.2, 0.3, 2.08, 0.2, t.wood); s.box(-0.33, 2.08, -0.22, 0.33, 2.14, 0.22, mix(t.wood, 0, 0.25)); s.box(-0.33, 0.28, -0.22, 0.33, 0.32, 0.22, mix(t.wood, 0, 0.25)); s.box(-0.33, 1.53, -0.22, 0.33, 1.57, 0.22, mix(t.wood, 0, 0.25));
    s.box(-0.15, 0.42, 0.16, 0.15, 1.44, 0.165, INK); k.glass.rod([0, 1.4, 0.175], [0, 0.72, 0.175], 0.006, t.metal, 5); k.glass.rod([0, 0.66, 0.17], [0, 0.66, 0.185], 0.075, t.metal, 18); for (const x of [-0.09, 0.09]) k.glass.round(x, 0.9, 0.175, 0.018, 0.018, 0.2, t.metal, 8);
    s.rod([0, 1.82, 0.2], [0, 1.82, 0.21], 0.2, WHITE, 28); k.glass.rod([0, 1.82, 0.195], [0, 1.82, 0.206], 0.22, t.metal, 28); s.rod([0, 1.82, 0.215], [0.07, 1.89, 0.215], 0.007, INK, 4); s.rod([0, 1.82, 0.215], [-0.04, 1.97, 0.215], 0.005, INK, 4);
  },
  spray_paint: (k, t) => { [[-0.065, t.accent], [0, 0x2fb7d6], [0.065, 0xffd23f]].forEach(([x, c]) => { k.solid.round(x, 0, 0, 0.03, 0.03, 0.15, c, 12); k.glass.round(x, 0.15, 0, 0.03, 0.014, 0.02, CHROME, 12); k.solid.round(x, 0.17, 0, 0.012, 0.012, 0.03, WHITE, 8); }); },
  ornate_mirror: (k, t) => {
    const oval = (r: number, h: number, z: number, m: typeof k.glass, c: number) => { const p = Array.from({ length: 26 }, (_, i) => { const a = (i / 26) * 6.2832; return [Math.cos(a) * r, 0.37 + Math.sin(a) * h, z] as const; }); m.poly(p, c); };
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.2832, b = ((i + 1) / 26) * 6.2832; k.glass.rod([Math.cos(a) * 0.22, 0.37 + Math.sin(a) * 0.35, 0], [Math.cos(b) * 0.22, 0.37 + Math.sin(b) * 0.35, 0], 0.016, t.metal, 6); }
    oval(0.215, 0.345, 0.004, k.glass, 0xc4dbe2);
  },
  artist_easel: (k, t) => {
    const s = k.solid; for (const x of [-0.42, 0.42]) s.rod([x, 0, 0.36], [x * 0.2, 1.95, -0.06], 0.02, t.wood, 6); s.rod([0, 0, -0.5], [0, 1.8, -0.06], 0.02, t.wood, 6); s.box(-0.42, 0.72, 0.17, 0.42, 0.76, 0.3, t.wood);
    within(k, pose(0, 0.76, 0.21, 0, -0.21), () => { s.box(-0.5, 0, -0.015, 0.5, 1.0, 0.02, WHITE); s.box(-0.46, 0.04, 0.02, 0.46, 0.4, 0.024, 0x2a8fa8); s.box(-0.46, 0.4, 0.02, 0.46, 0.96, 0.024, 0xffc98f); s.rod([0.15, 0.55, 0.02], [0.15, 0.55, 0.027], 0.16, 0xff6f61, 22); s.box(-0.46, 0.4, 0.024, 0.1, 0.5, 0.03, 0x35596b); s.box(-0.3, 0.12, 0.024, 0.3, 0.16, 0.028, 0xfff1d6); });
    s.box(0.26, 0.76, 0.2, 0.4, 0.8, 0.3, t.accent);
  },
  grand_piano: (k, t) => {
    const lid = (w: number): [number, number][] => { const o: [number, number][] = [[-w, 0.62], [w, 0.62], [w, -0.1]]; for (let i = 0; i <= 10; i++) { const a = i / 10; o.push([w - a * (w * 1.05) - Math.sin(a * 3.1) * 0.05, -0.1 - Math.sin(a * 1.57) * 1.05 - (1 - Math.cos(a * 1.57)) * 0.1]); } o.push([-w, -1.05]); return o; };
    k.glass.prism(lid(0.75), 0.66, 0.98, INK); k.solid.prism(lid(0.71), 0.981, 0.985, 0xd9a24e); for (let i = 0; i < 12; i++) k.glass.rod([-0.62 + i * 0.1, 0.99, 0.4], [-0.62 + i * 0.045, 0.99, -0.85 + i * 0.05], 0.003, t.metal, 4);
    within(k, pose(-0.75, 0.99, 0, 0, 0, 0.62), () => k.glass.prism(lid(0.75).map(([x, z]) => [x + 0.75, z] as const), 0, 0.03, INK)); k.glass.rod([0.5, 0.98, -0.1], [0.36, 1.68, -0.1], 0.01, t.metal, 6);
    k.glass.box(-0.75, 0.66, 0.6, 0.75, 0.76, 0.86, INK); k.solid.box(-0.66, 0.76, 0.66, 0.66, 0.79, 0.85, WHITE); for (let i = 0; i < 36; i++) if ([0, 1, 3, 4, 5].includes(i % 7)) k.solid.box(-0.645 + i * 0.0367, 0.79, 0.66, -0.627 + i * 0.0367, 0.805, 0.77, INK); k.glass.box(-0.75, 0.76, 0.6, 0.75, 0.94, 0.64, INK); k.solid.box(-0.3, 0.94, 0.52, 0.3, 1.2, 0.54, INK); k.solid.box(-0.2, 0.97, 0.541, 0.2, 1.19, 0.546, WHITE);
    for (const [x, z] of [[-0.62, 0.45], [0.62, 0.45], [-0.3, -0.85]]) { k.glass.round(x, 0.06, z, 0.045, 0.07, 0.6, INK, 12); k.glass.round(x, 0, z, 0.03, 0.03, 0.06, t.metal, 10); }
    pad(k.solid, -0.38, 0.46, 1.02, 0.38, 0.56, 1.38, t.accent, 0.04); legs(k.glass, 0.72, 0.36, 0.47, INK, 0.022, 0);
  },
  coffee_cart: (k, t) => {
    const s = k.solid; pad(s, -0.95, 0.3, -0.42, 0.95, 0.98, 0.42, t.accent, 0.03); pad(s, -1.0, 0.98, -0.47, 1.0, 1.03, 0.47, t.wood, 0.015); s.box(-0.85, 0.42, 0.42, 0.85, 0.86, 0.43, WHITE); for (let i = 0; i < 9; i++) s.box(-0.83 + i * 0.19, 0.42, 0.43, -0.76 + i * 0.19, 0.86, 0.436, t.second);
    for (const x of [-0.6, 0.6]) for (const z of [-0.4, 0.4]) { s.rod([x, 0.2, z - 0.02], [x, 0.2, z + 0.02], 0.2, RUBBER, 18); k.glass.rod([x, 0.2, z - 0.026], [x, 0.2, z + 0.026], 0.12, t.metal, 14); }
    for (const x of [-0.92, 0.92]) k.glass.rod([x, 1.03, -0.4], [x, 1.62, -0.4], 0.016, t.metal, 8);
    for (let i = 0; i < 10; i++) k.leaf.quad([-1.05 + i * 0.21, 1.5, 0.45], [-0.84 + i * 0.21, 1.5, 0.45], [-0.84 + i * 0.21, 1.74, -0.45], [-1.05 + i * 0.21, 1.74, -0.45], i % 2 ? WHITE : t.accent); for (const x of [-0.92, 0.92]) k.glass.rod([x, 1.03, 0.38], [x, 1.52, 0.38], 0.016, t.metal, 8);
    pad(k.glass, -0.55, 1.03, -0.28, -0.05, 1.4, 0.12, CHROME, 0.03); s.round(0.3, 1.03, 0, 0.05, 0.05, 0.12, WHITE, 12); s.round(0.45, 1.03, 0.05, 0.05, 0.05, 0.12, WHITE, 12); s.round(0.7, 1.03, -0.1, 0.09, 0.07, 0.24, INK, 14); s.round(0.1, 1.03, 0.2, 0.1, 0.12, 0.02, WHITE, 16); for (const x of [0.06, 0.13]) s.ball(x, 1.07, 0.2, 0.04, 0.03, 0.035, 0xd99a4e, 8);
  },
  neon_sculpture_arch: (k, t) => {
    k.solid.round(0, 0, 0, 1.0, 1.0, 0.16, INK, 32); k.glass.round(0, 0.16, 0, 0.94, 0.9, 0.06, 0x4a5560, 32);
    [[1.0, 3.1, 0x36e0ff, 0], [0.76, 2.5, 0xff4fa3, 0.55], [0.5, 1.9, 0xffc247, 1.1]].forEach(([r, h, c, yaw]) => within(k, pose(0, 0.2, 0, yaw), () => { let p: [number, number, number] | null = null; for (let i = 0; i <= 30; i++) { const a = (i / 30) * Math.PI, q: [number, number, number] = [Math.cos(a) * r, Math.sin(a) ** 0.62 * h, 0]; if (p) k.glow.rod(p, q, 0.028, c, 7); p = q; } }));
    k.glass.ball(0, 0.62, 0, 0.32, 0.32, 0.32, t.metal, 20);
  },
  neon_palm_sign: (k) => {
    k.clear.box(-0.92, 0, -0.02, 0.92, 1.36, 0, 0xbfe6f0); const g = k.glow, bend = (pts: [number, number][], c: number, r = 0.017) => { for (let i = 1; i < pts.length; i++) g.rod([pts[i - 1][0], pts[i - 1][1], 0.035], [pts[i][0], pts[i][1], 0.035], r, c, 6); };
    bend([[-0.1, 0.16], [-0.06, 0.4], [0.0, 0.62], [0.09, 0.84]], 0xffc247); for (const [x, y, d] of [[0.62, 0.78, 0.2], [0.55, 1.16, 0.12], [0.16, 1.3, 0.08], [-0.28, 1.16, 0.14], [-0.4, 0.8, 0.22]]) bend([[0.09, 0.84], [(0.09 + x) / 2, (0.84 + y) / 2 + d], [x, y]], 0x44ffb0);
    bend([[-0.7, 0.14], [0.7, 0.14]], 0x36e0ff); const sun: [number, number][] = []; for (let i = 0; i <= 20; i++) sun.push([-0.45 + Math.cos((i / 20) * Math.PI) * 0.26, 0.18 + Math.sin((i / 20) * Math.PI) * 0.26]); bend(sun, 0xff4fa3);
  },
} satisfies Record<string, Draw>;
