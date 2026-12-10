// Animated 3D visual effects: fire + embers, realistic animated water, pool caustics, spillover waterfalls, and shared wind/sun uniforms.
import * as THREE from 'three';

export const effectUniforms = {
  time: { value: 0 },
  sunDir: { value: new THREE.Vector3(0.4, 0.8, -0.4).normalize() },
  sunColor: { value: new THREE.Color('#fff5e6') },
  night: { value: 0 },
  dusk: { value: 0 },
};

const fireUniforms = { time: effectUniforms.time };

const flameMaterial = new THREE.ShaderMaterial({
  uniforms: { time: fireUniforms.time, seed: { value: 0 } },
  vertexShader: `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform float time; uniform float seed; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
    float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
    void main(){
      vec2 uv = vUv;
      float t = time * 1.6 + seed * 7.0;
      float n = fbm(vec2(uv.x * 3.5 + seed, uv.y * 2.2 - t));
      float n2 = fbm(vec2(uv.x * 7.0 - seed, uv.y * 4.0 - t * 1.7));
      float width = mix(0.48, 0.08, pow(uv.y, 0.8));
      float dx = abs(uv.x - 0.5 + (n2 - 0.5) * 0.25 * uv.y);
      float body = smoothstep(width, width * 0.35, dx);
      float heightFade = smoothstep(1.0, 0.25, uv.y + (n - 0.5) * 0.55);
      float f = body * heightFade * smoothstep(0.0, 0.08, uv.y);
      f = clamp(f * 1.6 - (1.0 - n) * 0.35, 0.0, 1.0);
      vec3 col = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.72, 0.25), smoothstep(0.15, 0.7, f));
      col = mix(col, vec3(1.0, 0.95, 0.75), smoothstep(0.75, 1.0, f) * (1.0 - uv.y));
      gl_FragColor = vec4(col * f * 1.6, f);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  fog: false,
});

const emberMaterial = new THREE.PointsMaterial({ color: '#ffab4d', size: 0.04, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });

export interface FireNode extends THREE.Group {
  userData: { fire: true; embers?: THREE.Points; base: Float32Array; radius: number; height: number };
}

export function createFire(radius: number, height: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'fire';
  const cards = 4;
  for (let i = 0; i < cards; i++) {
    const mat = flameMaterial.clone();
    mat.uniforms.time = fireUniforms.time;
    mat.uniforms.seed = { value: i * 1.37 + Math.random() };
    const w = radius * 2 * (i % 2 === 0 ? 1 : 0.75);
    const geo = new THREE.PlaneGeometry(w, height * (i % 2 === 0 ? 1 : 0.8));
    geo.translate(0, (height * (i % 2 === 0 ? 1 : 0.8)) / 2, 0);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.y = (i / cards) * Math.PI;
    m.renderOrder = 5;
    g.add(m);
  }
  const n = 40;
  const pos = new Float32Array(n * 3);
  const base = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    base[i * 4] = (Math.random() - 0.5) * radius * 1.4;
    base[i * 4 + 1] = (Math.random() - 0.5) * radius * 1.4;
    base[i * 4 + 2] = Math.random();
    base[i * 4 + 3] = 0.5 + Math.random();
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const embers = new THREE.Points(eg, emberMaterial);
  embers.frustumCulled = false;
  g.add(embers);
  g.userData = { fire: true, embers, base, radius, height };
  return g;
}

export function updateFire(g: THREE.Group, t: number) {
  const ud = g.userData as FireNode['userData'];
  const embers = ud.embers;
  if (!embers) return;
  const pos = embers.geometry.getAttribute('position') as THREE.BufferAttribute;
  const b = ud.base;
  for (let i = 0; i < pos.count; i++) {
    const life = (t * 0.35 * b[i * 4 + 3] + b[i * 4 + 2]) % 1;
    pos.setXYZ(i, b[i * 4] * (1 + life * 0.5) + Math.sin(t * 2 + i) * 0.05, life * ud.height * 2.2, b[i * 4 + 1] * (1 + life * 0.5));
  }
  pos.needsUpdate = true;
}

// ------------------------------------------------------------------ Realistic Water, Caustics & Waterfalls

let cachedWaterNormal: THREE.DataTexture | null = null;

/** Tileable multi-wave procedural normal map for animated ripples. */
function getWaterNormalMap(): THREE.DataTexture {
  if (cachedWaterNormal) return cachedWaterNormal;
  const N = 256;
  const h = new Float32Array(N * N);
  const waves: [number, number, number, number][] = [
    [2, 1, 0.32, 0.4],
    [-1, 3, 0.26, 1.7],
    [3, -2, 0.20, 2.5],
    [-4, -2, 0.14, 0.9],
    [5, 3, 0.10, 3.1],
    [-3, 6, 0.08, 4.2],
    [7, -5, 0.06, 1.1],
    [-6, -7, 0.05, 2.8],
  ];
  for (let y = 0; y < N; y++) {
    const v = (y / N) * Math.PI * 2;
    for (let x = 0; x < N; x++) {
      const u = (x / N) * Math.PI * 2;
      let sum = 0;
      for (const [kx, ky, amp, ph] of waves) {
        sum += Math.sin(kx * u + ky * v + ph) * amp;
      }
      h[y * N + x] = sum;
    }
  }
  const data = new Uint8Array(N * N * 4);
  const str = 1.6;
  for (let y = 0; y < N; y++) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const dx = (h[y * N + xp] - h[y * N + xm]) * str;
      const dy = (h[yp * N + x] - h[ym * N + x]) * str;
      const len = Math.hypot(dx, dy, 1);
      const k = (y * N + x) * 4;
      data[k] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[k + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[k + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  cachedWaterNormal = tex;
  return tex;
}

export function createWaterMaterial(colorHex: string, kind: 'pool' | 'spa' | 'pond' | 'stream'): THREE.MeshPhysicalMaterial {
  const nMap = getWaterNormalMap();
  const isNatural = kind === 'pond' || kind === 'stream';
  const speed = kind === 'stream' ? 0.55 : kind === 'spa' ? 0.38 : 0.16;
  const scale = kind === 'spa' ? 1.85 : kind === 'stream' ? 1.5 : 0.72;
  const nStrength = kind === 'spa' ? 0.42 : kind === 'stream' ? 0.36 : 0.24;

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colorHex),
    roughness: isNatural ? 0.07 : 0.035,
    metalness: 0.04,
    ior: 1.333,
    reflectivity: 0.94,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.9,
    transparent: true,
    opacity: isNatural ? 0.84 : 0.74,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = effectUniforms.time;
    shader.uniforms.uWaterSunDir = effectUniforms.sunDir;
    shader.uniforms.uWaterSunCol = effectUniforms.sunColor;
    shader.uniforms.uWaterNight = effectUniforms.night;
    shader.uniforms.uRippleMap = { value: nMap };
    shader.uniforms.uWaveSpeed = { value: speed };
    shader.uniforms.uWaveScale = { value: scale };
    shader.uniforms.uWaveStr = { value: nStrength };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wWp = modelMatrix * vec4(transformed, 1.0);
        vWaterWorld = wWp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWaterWorld;
        uniform float uWaterTime;
        uniform vec3 uWaterSunDir;
        uniform vec3 uWaterSunCol;
        uniform float uWaterNight;
        uniform sampler2D uRippleMap;
        uniform float uWaveSpeed;
        uniform float uWaveScale;
        uniform float uWaveStr;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 p = vWaterWorld.xz * uWaveScale;
          float t = uWaterTime * uWaveSpeed;
          vec3 n1 = texture2D(uRippleMap, p * 0.42 + vec2(t * 0.24, t * 0.16)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uRippleMap, p * 0.78 * mat2(0.8, -0.6, 0.6, 0.8) + vec2(-t * 0.19, t * 0.27)).xyz * 2.0 - 1.0;
          vec3 wn = normalize(vec3((n1.x + n2.x) * uWaveStr, 1.0, (n1.y + n2.y) * uWaveStr));
          vec3 vn = normalize((viewMatrix * vec4(wn, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
          normal = normalize(mix(normal, vn, 0.85));
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          vec3 V = normalize(vViewPosition);
          float fres = pow(1.0 - max(0.0, dot(normal, V)), 4.0);
          vec3 skyRefl = mix(vec3(0.55, 0.74, 0.94), vec3(0.07, 0.11, 0.20), uWaterNight);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.55 + skyRefl * 0.72, fres * 0.62);
          // Crisp sun specular sparkle on ripples
          vec3 L = normalize((viewMatrix * vec4(uWaterSunDir, 0.0)).xyz);
          vec3 H = normalize(L + V);
          float spec = pow(max(0.0, dot(normal, H)), 240.0) * (1.0 - uWaterNight);
          gl_FragColor.rgb += uWaterSunCol * spec * 1.45;
          gl_FragColor.a = clamp(mix(gl_FragColor.a, 0.96, fres * 0.65), 0.5, 0.98);
        }
        #include <dithering_fragment>`,
      );
  };
  return mat;
}

/** Shimmering animated underwater caustics overlay placed just above the pool/spa/pond floor. */
export function createCausticsMaterial(tintHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: effectUniforms.time,
      uNight: effectUniforms.night,
      uTint: { value: new THREE.Color(tintHex) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uTint;

      float causticLayer(vec2 uv, float t) {
        vec2 p = uv * 3.2;
        float c = 0.0;
        c += sin(p.x * 1.7 + t * 1.3 + sin(p.y * 1.9 - t * 0.9));
        c += sin(p.y * 2.1 - t * 1.1 + cos(p.x * 1.6 + t * 1.2));
        c += sin((p.x + p.y) * 1.4 + t * 0.8 + sin((p.x - p.y) * 1.8 - t));
        float ridge = 1.0 - abs(c / 3.0);
        return pow(clamp(ridge, 0.0, 1.0), 4.5);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime * 0.85;
        float c1 = causticLayer(p * 0.62, t);
        float c2 = causticLayer(p * 0.94 * mat2(0.7, -0.7, 0.7, 0.7) + vec2(3.1, 1.7), -t * 0.82);
        float c = clamp((c1 + c2) * 0.65, 0.0, 1.0);
        float strength = mix(0.42, 0.24, uNight);
        vec3 col = mix(vec3(0.78, 0.96, 1.0), uTint * 1.35, 0.45);
        gl_FragColor = vec4(col * c * strength, c * strength);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

/** Animated spillover waterfall sheet with flowing water streaks and foam crest. */
export function createWaterfallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: effectUniforms.time,
      uNight: effectUniforms.night,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uNight;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        float flow = uTime * 2.6;
        float s1 = noise(vec2(vUv.x * 16.0, vUv.y * 5.0 + flow));
        float s2 = noise(vec2(vUv.x * 32.0 + 3.1, vUv.y * 9.0 + flow * 1.45));
        float streaks = smoothstep(0.32, 0.86, s1 * 0.65 + s2 * 0.35);
        float crest = smoothstep(0.84, 1.0, vUv.y) * 0.85;
        float splash = smoothstep(0.22, 0.0, vUv.y) * 0.9;
        float foam = clamp(streaks * 0.72 + crest + splash, 0.0, 1.0);
        vec3 base = mix(vec3(0.48, 0.82, 0.96), vec3(0.95, 0.99, 1.0), foam);
        base *= mix(1.0, 0.45, uNight);
        float alpha = clamp(0.45 + foam * 0.48, 0.0, 0.92);
        gl_FragColor = vec4(base, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function tickEffects(t: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, night = 0, dusk = 0) {
  effectUniforms.time.value = t;
  if (sunDir) effectUniforms.sunDir.value.copy(sunDir).normalize();
  if (sunColor) effectUniforms.sunColor.value.copy(sunColor);
  effectUniforms.night.value = night;
  effectUniforms.dusk.value = dusk;
}
