// Animated fire effect (noise-shaded flame cards + embers).
import * as THREE from 'three';

const fireUniforms = { time: { value: 0 } };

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
  // embers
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

export function tickEffects(t: number) {
  fireUniforms.time.value = t;
}
