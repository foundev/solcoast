import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Crisp HDR bloom parameters: high threshold keeps daylight buildings, stucco, sand, and sky
 * completely sharp (zero fuzzy veil), allowing only true bright specular/emissive hotspots to glint.
 */
export const BLOOM_CONFIG = {
  threshold: 1.32,
  radius: 0.2,
  dayStrength: 0.03,
  nightStrength: 0.1,
} as const;

export function computeBloomStrength(nightFactor: number): number {
  const n = Math.max(0, Math.min(1, nightFactor));
  return BLOOM_CONFIG.dayStrength + n * (BLOOM_CONFIG.nightStrength - BLOOM_CONFIG.dayStrength);
}

export function computeExposure(nightFactor: number): number {
  const n = Math.max(0, Math.min(1, nightFactor));
  return 1.12 - n * 0.07;
}

/**
 * Sol Coast crisp tropical daylight & clear night photographic color grade:
 * luma micro-clarity sharpening, natural sunlit vibrance, lifted shadow legibility (zero noir crush),
 * and barely-perceptible optical lens falloff.
 */
const CINEMATIC_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uNightFactor: { value: 0.0 },
    uSpeedNorm: { value: 0.0 },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uNightFactor;
    uniform float uSpeedNorm;
    uniform vec2 uTexelSize;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Very subtle radial edge CA only at high speeds (skip 2 extra texture fetches when stationary/cruising!)
      vec3 col;
      if (uSpeedNorm > 0.04) {
        float ca = uSpeedNorm * 0.0006 * r2;
        float r = texture2D(tDiffuse, vUv + centered * ca).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, vUv - centered * ca).b;
        col = vec3(r, g, b);
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Gentle 4-tap luma-only micro-clarity sharpening to keep architecture & road markings crisp
      vec3 nN = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
      vec3 nS = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
      vec3 nE = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
      vec3 nW = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
      vec3 blur = (nN + nS + nE + nW) * 0.25;
      float lumaCenter = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float lumaBlur = dot(blur, vec3(0.2126, 0.7152, 0.0722));
      float sharpDelta = clamp((lumaCenter - lumaBlur) * 0.14, -0.04, 0.04);
      col += vec3(sharpDelta);

      // Natural vibrant Miami daylight & balanced clear night saturation (no dull grey day or radioactive night)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float sat = mix(1.06, 1.01, uNightFactor);
      col = mix(vec3(luma), col, sat);

      // Clean architectural dynamic range: very subtle S-curve with open, legible shadows (no noir toe crush!)
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, 0.08);
      // Lift deep shadow floor slightly at night so architecture & streets stay readable without fake glow
      float shadowLift = mix(0.006, 0.016, uNightFactor) * (1.0 - smoothstep(0.0, 0.35, luma));
      col += vec3(shadowLift);

      // Clean neutral-warm coastal balance (no heavy blue-black noir tint)
      vec3 warmHigh = mix(vec3(1.01, 1.00, 0.98), vec3(1.00, 0.99, 1.01), uNightFactor);
      vec3 coolLow = mix(vec3(0.98, 0.99, 1.01), vec3(0.96, 0.98, 1.02), uNightFactor);
      col *= mix(coolLow, warmHigh, smoothstep(0.18, 0.78, luma));

      // Barely perceptible natural lens falloff (6% vs old 26% noir border)
      float vig = 1.0 - smoothstep(0.42, 1.05, r2 * 1.25) * 0.06;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export function createCinematicGradePass(): ShaderPass {
  return new ShaderPass(CINEMATIC_GRADE_SHADER);
}

/**
 * Tight, realistic optical inverse-square glow sprite texture for subtle luminaire/headlight pinpoint glints
 * (avoids giant foggy blobs!).
 */
export function createLightGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 0, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.12, 'rgba(255, 255, 255, 0.42)');
  grad.addColorStop(0.30, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
