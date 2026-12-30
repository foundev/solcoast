import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Screen-space ambient occlusion tuned for street-level coastal scenes: darkens where walls meet
 * the ground, under awnings and benches, inside window recesses and around parked cars, so
 * objects stop looking like they float.
 *
 * Unlike three's SSAO/SAO/GTAO passes, this never re-renders the scene: it reads the depth buffer
 * the main RenderPass already wrote (the composer target must carry a DepthTexture) and rebuilds
 * normals from depth. AO is computed at half resolution, then upsampled with a depth-aware blur.
 */
export const AO_CONFIG = {
  /** World-space sampling radius in meters. */
  radius: 1.1,
  /** 0 = no darkening, 1 = full computed occlusion. */
  intensity: 0.6,
  /** AO fades out between 60% and 100% of this view distance (meters). */
  maxDistance: 140,
  samples: 12,
} as const;

const AO_COMPUTE_SHADER = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDepth;
    uniform vec2 uFullResolution;
    uniform mat4 uProj;
    uniform mat4 uProjInv;
    uniform float uRadius;
    uniform float uMaxDistance;
    varying vec2 vUv;

    vec3 viewPosAt(vec2 uv, float d) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      return v.xyz / v.w;
    }

    void main() {
      float d = texture2D(tDepth, vUv).x;
      if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }

      vec3 p = viewPosAt(vUv, d);
      float viewDist = -p.z;
      float fade = 1.0 - smoothstep(uMaxDistance * 0.6, uMaxDistance, viewDist);
      if (fade <= 0.0) { gl_FragColor = vec4(1.0); return; }

      // Normal from depth: per axis pick the neighbour closer in depth, so silhouettes don't smear
      vec2 tx = 1.0 / uFullResolution;
      vec3 pr = viewPosAt(vUv + vec2(tx.x, 0.0), texture2D(tDepth, vUv + vec2(tx.x, 0.0)).x);
      vec3 pl = viewPosAt(vUv - vec2(tx.x, 0.0), texture2D(tDepth, vUv - vec2(tx.x, 0.0)).x);
      vec3 pu = viewPosAt(vUv + vec2(0.0, tx.y), texture2D(tDepth, vUv + vec2(0.0, tx.y)).x);
      vec3 pd = viewPosAt(vUv - vec2(0.0, tx.y), texture2D(tDepth, vUv - vec2(0.0, tx.y)).x);
      vec3 dx = abs(pr.z - p.z) < abs(p.z - pl.z) ? pr - p : p - pl;
      vec3 dy = abs(pu.z - p.z) < abs(p.z - pd.z) ? pu - p : p - pd;
      vec3 n = normalize(cross(dx, dy));

      // Project the world radius to UV space; clamp so close-ups don't sample across the screen
      float uvRadius = clamp(uRadius * uProj[1][1] * 0.5 / viewDist, 3.0 * tx.y, 0.12);
      vec2 aspect = vec2(uFullResolution.y / uFullResolution.x, 1.0);

      // Interleaved gradient noise rotates the spiral per pixel; the blur pass smooths it out
      float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float occlusion = 0.0;
      float r2 = uRadius * uRadius;
      for (int i = 0; i < ${AO_CONFIG.samples}; i++) {
        float fi = float(i);
        float ang = fi * 2.39996 + noise * 6.28318;
        float rr = sqrt((fi + 0.5) / ${AO_CONFIG.samples}.0) * uvRadius;
        vec2 suv = vUv + vec2(cos(ang), sin(ang)) * rr * aspect;
        float sd = texture2D(tDepth, suv).x;
        vec3 v = viewPosAt(suv, sd) - p;
        float dist2 = dot(v, v);
        float falloff = clamp(1.0 - dist2 / (r2 * 2.25), 0.0, 1.0);
        occlusion += max(dot(n, v) * inversesqrt(dist2 + 1e-4) - 0.08, 0.0) * falloff;
      }
      occlusion /= ${AO_CONFIG.samples}.0;
      float ao = clamp(1.0 - occlusion * 3.2, 0.0, 1.0);
      gl_FragColor = vec4(mix(1.0, ao, fade), 1.0, 1.0, 1.0);
    }
  `,
};

const AO_COMPOSITE_SHADER = {
  vertexShader: AO_COMPUTE_SHADER.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tAo;
    uniform sampler2D tDepth;
    uniform vec2 uAoTexel;
    uniform mat4 uProjInv;
    uniform float uIntensity;
    varying vec2 vUv;

    float viewZ(vec2 uv) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
      return -v.z / v.w;
    }

    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      if (uIntensity <= 0.0) { gl_FragColor = col; return; }
      float zc = viewZ(vUv);
      float sum = 0.0;
      float wsum = 0.0;
      // 4x4 depth-aware blur over the half-res AO: removes the sampling noise without bleeding
      // darkening across depth edges (e.g. a car's outline onto the road far behind it)
      for (int y = -1; y <= 2; y++) {
        for (int x = -1; x <= 2; x++) {
          vec2 off = (vec2(float(x), float(y)) - 0.5) * uAoTexel;
          float zs = viewZ(vUv + off);
          float w = 1.0 / (0.002 + abs(zs - zc) / max(zc, 0.1));
          sum += texture2D(tAo, vUv + off).r * w;
          wsum += w;
        }
      }
      float ao = sum / wsum;
      col.rgb *= mix(1.0, ao, uIntensity);
      gl_FragColor = col;
    }
  `,
};

export class ScreenSpaceAoPass extends Pass {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly aoTarget: THREE.WebGLRenderTarget;
  private readonly computeMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;
  private readonly computeQuad: FullScreenQuad;
  private readonly compositeQuad: FullScreenQuad;

  constructor(camera: THREE.PerspectiveCamera, width: number, height: number) {
    super();
    this.camera = camera;
    this.aoTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.computeMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uFullResolution: { value: new THREE.Vector2(1, 1) },
        uProj: { value: new THREE.Matrix4() },
        uProjInv: { value: new THREE.Matrix4() },
        uRadius: { value: AO_CONFIG.radius },
        uMaxDistance: { value: AO_CONFIG.maxDistance },
      },
      vertexShader: AO_COMPUTE_SHADER.vertexShader,
      fragmentShader: AO_COMPUTE_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this.aoTarget.texture },
        tDepth: { value: null },
        uAoTexel: { value: new THREE.Vector2(1, 1) },
        uProjInv: { value: new THREE.Matrix4() },
        uIntensity: { value: AO_CONFIG.intensity },
      },
      vertexShader: AO_COMPOSITE_SHADER.vertexShader,
      fragmentShader: AO_COMPOSITE_SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.computeQuad = new FullScreenQuad(this.computeMat);
    this.compositeQuad = new FullScreenQuad(this.compositeMat);
    this.setSize(width, height);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width / 2));
    const h = Math.max(1, Math.floor(height / 2));
    this.aoTarget.setSize(w, h);
    this.computeMat.uniforms.uFullResolution.value.set(Math.max(1, width), Math.max(1, height));
    this.compositeMat.uniforms.uAoTexel.value.set(1 / w, 1 / h);
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const depth = readBuffer.depthTexture;
    const out = this.renderToScreen ? null : writeBuffer;
    this.compositeMat.uniforms.tDiffuse.value = readBuffer.texture;
    if (!depth) {
      // No depth available: pass colour straight through at full brightness
      this.compositeMat.uniforms.uIntensity.value = 0;
    } else {
      this.compositeMat.uniforms.uIntensity.value = AO_CONFIG.intensity;
      const cu = this.computeMat.uniforms;
      cu.tDepth.value = depth;
      cu.uProj.value.copy(this.camera.projectionMatrix);
      cu.uProjInv.value.copy(this.camera.projectionMatrixInverse);
      renderer.setRenderTarget(this.aoTarget);
      this.computeQuad.render(renderer);
    }
    this.compositeMat.uniforms.tDepth.value = depth;
    this.compositeMat.uniforms.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    renderer.setRenderTarget(out);
    if (this.clear && out) renderer.clear();
    this.compositeQuad.render(renderer);
  }

  dispose(): void {
    this.aoTarget.dispose();
    this.computeMat.dispose();
    this.compositeMat.dispose();
    this.computeQuad.dispose();
    this.compositeQuad.dispose();
  }
}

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

/** Wide, soft falloff of lamplight on the ground beneath a street light. */
export function createLampPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  // Light from a lamp 6.5 m up reaching the ground r metres away falls off as (1 + (r/h)^2)^-1.5
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = (t * 8.5) / 6.5;
    const edge = 1 - t * t;
    grad.addColorStop(t, `rgba(255, 255, 255, ${(Math.pow(1 + r * r * 1.6, -1.5) * edge).toFixed(3)})`);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
