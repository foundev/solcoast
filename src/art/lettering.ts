import type { MeshKit, P3 } from './meshKit';

/** Letters as strokes on a 2-wide, 4-tall grid, bent from tube like real neon. */
const STROKES: Record<string, string> = {
  A: '0002 0214 1422 2220 0121', B: '0004 0414 1423 2312 0212 1221 2110 1000', C: '2404 0400 0020', D: '0004 0414 1422 2210 1000', E: '2404 0400 0020 0212', F: '2404 0400 0212',
  G: '2404 0400 0020 2022 2212', H: '0004 2024 0222', I: '1014', J: '2420 2010 1001', K: '0004 0224 0220', L: '0400 0020', M: '0004 0412 1224 2420', N: '0004 0420 2024',
  O: '0004 0424 2420 2000', P: '0004 0424 2422 2202', R: '0004 0424 2422 2202 1220', S: '2404 0402 0222 2220 2000', T: '0424 1410', U: '0400 0020 2024', V: '0410 1024',
  W: '0400 0012 1220 2024', X: '0024 0420', Y: '0412 1224 1210', Z: '0424 2400 0020', Q: '0004 0424 2420 2000 1120',
  0: '0004 0424 2420 2000', 1: '0314 1410', 2: '0424 2422 2202 0200 0020', 3: '0424 2420 2000 0222', 4: '0402 0222 2420', 5: '2404 0402 0222 2220 2000', 6: '2404 0400 0020 2022 2202', 7: '0424 2410', 8: '0004 0424 2420 2000 0222', 9: '2202 0204 0424 2420 2000', '&': '2004 0414 1401 0010 1022', '-': '0222', '+': '0222 1311',
};

type At = (u: number, y: number, out: number) => P3;

function tube(k: MeshKit, at: At, u0: number, y0: number, u1: number, y1: number, t: number, o: number, color: number): void {
  const l = Math.hypot(u1 - u0, y1 - y0) || 1, ex = ((u1 - u0) / l) * t, ey = ((y1 - y0) / l) * t;
  const a = [u0 - ex + ey, y0 - ey - ex] as const, b = [u1 + ex + ey, y1 + ey - ex] as const, c = [u1 + ex - ey, y1 + ey + ex] as const, d = [u0 - ex - ey, y0 - ey + ex] as const;
  k.quad(at(a[0], a[1], o), at(b[0], b[1], o), at(c[0], c[1], o), at(d[0], d[1], o), color);
  for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]] as const) k.quad(at(p[0], p[1], o - t * 1.6), at(q[0], q[1], o - t * 1.6), at(q[0], q[1], o), at(p[0], p[1], o), color);
}

/** Writes `text` centred on u, starting at height y, either along the wall or stacked downward. */
export function neonText(k: MeshKit, at: At, text: string, u: number, y: number, size: number, out: number, color: number, stacked = false): void {
  const w = size * 0.5, step = stacked ? size * 1.32 : w + size * 0.3, total = text.length * step - (stacked ? size * 0.32 : size * 0.3);
  [...text].forEach((ch, i) => {
    const x = stacked ? u - w / 2 : u - total / 2 + i * step, b = stacked ? y + total - size - i * step : y;
    for (const s of (STROKES[ch] ?? '').split(' ')) if (s) tube(k, at, x + (+s[0] * w) / 2, b + (+s[1] * size) / 4, x + (+s[2] * w) / 2, b + (+s[3] * size) / 4, size * 0.05, out, color);
  });
}
