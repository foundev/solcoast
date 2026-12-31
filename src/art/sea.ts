import * as THREE from 'three';
import { isDeepWater } from '../world/cityData';
import { SKY_COLOR, skyUniforms } from '../world/sky';

export const SEA_LEVEL = -0.16;
const STEP = 10, X0 = -1500, Z0 = -1800, NX = 280, NZ = 270;

/** Open water: shallow and turquoise by the shore, deep blue further out, reflecting the sky. */
export function createSea(): THREE.Mesh {
  // Distance to the nearest land in steps, spread outward cell by cell.
  const w = NX + 1, shore = new Float32Array(w * (NZ + 1)).fill(99);
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) if (!isDeepWater(X0 + i * STEP, Z0 + j * STEP) && i * STEP + X0 < 226) shore[j * w + i] = 0;
  const pass = (i: number, j: number, di: number, dj: number, c: number) => { const p = i + di, q = j + dj; if (p >= 0 && p <= NX && q >= 0 && q <= NZ) shore[j * w + i] = Math.min(shore[j * w + i], shore[q * w + p] + c); };
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { pass(i, j, -1, 0, 1); pass(i, j, 0, -1, 1); pass(i, j, -1, -1, 1.41); pass(i, j, 1, -1, 1.41); }
  for (let j = NZ; j >= 0; j--) for (let i = NX; i >= 0; i--) { pass(i, j, 1, 0, 1); pass(i, j, 0, 1, 1); pass(i, j, 1, 1, 1.41); pass(i, j, -1, 1, 1.41); }

  const g = new THREE.PlaneGeometry(NX * STEP, NZ * STEP, NX, NZ).rotateX(-Math.PI / 2).translate(X0 + (NX * STEP) / 2, SEA_LEVEL, Z0 + (NZ * STEP) / 2);
  g.setAttribute('shore', new THREE.BufferAttribute(shore.map((s) => s * STEP), 1));
  g.deleteAttribute('uv');
  const material = new THREE.ShaderMaterial({
    uniforms: { ...skyUniforms, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    fog: true,
    vertexShader: `attribute float shore; varying vec3 vPos; varying float vShore; varying float vFogDepth;
void main(){ vPos=position; vShore=shore; vec4 v=viewMatrix*vec4(position,1.); vFogDepth=-v.z; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `varying vec3 vPos; varying float vShore; varying float vFogDepth;
uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
${SKY_COLOR}
float wave(vec2 p){ return n(p*.22+vec2(uTime*.35,uTime*.1))*.55+n(p*.6-vec2(uTime*.4,uTime*.25))*.3+n(p*1.5+uTime*.6)*.15; }
void main(){
  vec2 p=vPos.xz; vec3 v=normalize(cameraPosition-vPos); float far=1.-smoothstep(60.,420.,vFogDepth);
  float a=wave(p); vec2 g=(vec2(wave(p+vec2(.35,0.)),wave(p+vec2(0.,.35)))-a)*(.25+far*.75);
  vec3 nn=normalize(vec3(-g.x*1.5,1.,-g.y*1.5));
  float s=vShore+(n(p*.12)-.5)*9.;
  vec3 deep=mix(vec3(.018,.20,.34),vec3(.05,.12,.24),uDusk), shallow=mix(vec3(.10,.60,.62),vec3(.30,.38,.42),uDusk);
  vec3 c=mix(shallow,deep,smoothstep(4.,85.,s))*mix(1.,.10,uNight);
  c*=.88+a*.3;
  vec3 r=reflect(-v,nn); r.y=abs(r.y);
  float f=.03+.97*pow(1.-max(dot(v,nn),0.),5.);
  c=mix(c,air(r),clamp(f,0.,.75));
  c+=mix(vec3(1.,.9,.7),vec3(1.,.55,.3),uDusk)*pow(max(dot(r,uSun),0.),220.)*2.2*(1.-uNight);
  float foam=smoothstep(.0,1.,1.-abs(s-5.-sin(uTime*.5+n(p*.05)*6.)*2.2)/1.5)*smoothstep(.42,.62,n(p*.9+uTime*.2));
  c=mix(c,vec3(.92,.96,.96)*mix(1.,.18,uNight),foam*.7*far);
  c=mix(c,fogColor,smoothstep(fogNear,fogFar,vFogDepth));
  gl_FragColor=vec4(c*.9,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const sea = new THREE.Mesh(g, material);
  sea.name = 'sea';
  return sea;
}
