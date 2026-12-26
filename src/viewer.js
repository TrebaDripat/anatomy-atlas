// Просмотрщик: сцена, свет, подиум, постобработка, узлы структур, выбор, срез, разнесённый вид, анимации, перелёты камеры.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { G, makeMaterial, makeCapMaterial, setOpacity } from './materials.js';
import { IDS } from './ids.js';
import { clamp, smooth, mix, rng } from './kernel.js';

const bump = (t, a, b, c, d) => smooth(a, b, t) * (1 - smooth(c, d, t));
/** Физиологические волны 0..1 от времени (с). ЧСС 66/мин, дыхание 14/мин. */
export const WAVES = {
  _p: t => ((t / 0.91) % 1 + 1) % 1,
  atria: t => bump(WAVES._p(t), 0.0, 0.08, 0.1, 0.2), ventricle: t => bump(WAVES._p(t), 0.16, 0.3, 0.38, 0.56),
  av: t => bump(WAVES._p(t), 0.15, 0.19, 0.46, 0.54), semilunar: t => bump(WAVES._p(t), 0.21, 0.26, 0.42, 0.47),
  pulse: t => bump(WAVES._p(t), 0.2, 0.3, 0.34, 0.7), breath: t => { const p = ((t / 4.3) % 1 + 1) % 1; return p < 0.42 ? smooth(0, 0.42, p) : 1 - smooth(0.42, 0.9, p); },
  peristalsis: t => 0.5 + 0.5 * Math.sin(t * 0.9), slow: t => 0.5 + 0.5 * Math.sin(t * 0.7), conduct: t => bump(WAVES._p(t), 0.0, 0.03, 0.05, 0.3), conductV: t => bump(WAVES._p(t), 0.12, 0.16, 0.2, 0.4), one: () => 1,
};
export const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createViewer(host, { pixelRatio } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.localClippingEnabled = true; renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 2, 3000), controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.07; controls.rotateSpeed = 0.75; controls.zoomSpeed = 0.9; controls.panSpeed = 0.8; controls.screenSpacePanning = true; controls.maxPolarAngle = Math.PI * 0.97;
  const V = { renderer, scene, camera, controls, nodes: new Map(), quality: 2, time: 0, animate: true, tick: [] };

  // ── студийный свет: риг следует за азимутом камеры, чтобы объём читался с любой стороны
  const rig = new THREE.Group(); scene.add(rig);
  const key = new THREE.DirectionalLight('#FFF6EC', 2.9), rim = new THREE.DirectionalLight('#7DD3FC', 1.9), rim2 = new THREE.DirectionalLight('#7DD3FC', 0.9), fill = new THREE.DirectionalLight('#DCE8F5', 0.55), hemi = new THREE.HemisphereLight('#C6DCF2', '#2A1E1A', 0.62);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.12; key.shadow.radius = 3;
  rig.add(key, rim, rim2, fill, key.target, rim.target, rim2.target, fill.target); scene.add(hemi);
  { // лёгкая environment-карта: софтбоксы в тёмной студии
    const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), P = (c, k, w, h, p) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(40, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;void main(){float h=p.y*.5+.5;gl_FragColor=vec4(mix(vec3(.030,.034,.045),vec3(.17,.21,.27),h*h),1.);}' })));
    P('#FFF3E4', 7, 9, 13, [-14, 13, 14]); P('#BFE4FF', 4.5, 4, 18, [17, 4, -11]); P('#BFE4FF', 2.6, 4, 16, [-18, 2, -9]); P('#EAF3FF', 2.6, 16, 5, [0, 20, 2]); P('#FFE6D0', 1.1, 10, 6, [12, -4, 15]);
    scene.environment = pm.fromScene(s, 0.035).texture; scene.environmentIntensity = 0.55; pm.dispose(); s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  // ── подиум с измерительной сеткой
  const podium = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uR: { value: 95 }, uC: { value: new THREE.Color('#182436') }, uA: { value: new THREE.Color('#38BDF8') }, uStep: { value: 10 }, uK: { value: 1 } },
    vertexShader: 'varying vec2 p;uniform float uR;void main(){p=position.xy*uR;gl_Position=projectionMatrix*modelViewMatrix*vec4(position*uR,1.);}',
    fragmentShader: `varying vec2 p;uniform float uR,uStep,uK;uniform vec3 uC,uA;
      float ln(float v,float w){float f=fwidth(v);return 1.-smoothstep(w*f,(w+1.)*f,abs(fract(v-.5)-.5));}
      void main(){float r=length(p),e=smoothstep(uR,uR*.35,r);float a=max(ln(p.x/uStep,.35),ln(p.y/uStep,.35))*.55;a=max(a,max(ln(p.x/(uStep*5.),.6),ln(p.y/(uStep*5.),.6))*.95);
      float ring=0.;float fr=fwidth(r);for(int i=1;i<4;i++){ring=max(ring,1.-smoothstep(fr*.6,fr*1.8,abs(r-uR*.27*float(i))));}
      float ang=atan(p.y,p.x)/6.2831853*72.,tk=(1.-smoothstep(.04,.10,abs(fract(ang-.5)-.5)))*step(uR*.81,r)*step(r,uR*.84);
      vec3 c=uC*1.9;float A=max(a*e,ring*.75*smoothstep(uR*1.0,uR*.7,r)+tk*.6);c=mix(c,uA*.55,ring*.35+tk*.25);float sh=exp(-dot(p/vec2(.24,.17)/uR,p/vec2(.24,.17)/uR))*.55;
      gl_FragColor=vec4(c*A*(1.-sh),max(A*(1.-sh),sh))*uK;gl_FragColor.rgb/=max(gl_FragColor.a,1e-3);}`,
  }));
  podium.rotation.x = -Math.PI / 2; podium.renderOrder = -10; scene.add(podium);

  // ── постобработка: сцена (MSAA) → GTAO → bloom → финальный композит
  const rtO = { type: THREE.HalfFloatType, samples: 4 }, rtA = new THREE.WebGLRenderTarget(4, 4, { ...rtO, stencilBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat) }), rtB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  let gtao = null, bloom = null;
  const comp = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, toneMappingExposure: { value: 1.0 }, uC0: { value: new THREE.Color('#0E1520') }, uC1: { value: new THREE.Color('#06090F') }, uAsp: { value: 1 }, uCx: { value: 0.5 } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 u;uniform sampler2D t;uniform vec3 uC0,uC1;uniform float uAsp,uCx;
      #define saturate(a) clamp(a,0.,1.)
      #include <tonemapping_pars_fragment>
      vec3 s(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));}
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){vec4 c=texture2D(t,u);vec2 q=(u-vec2(uCx,.52))*vec2(min(uAsp,1.9)*.72,1.);vec3 bg=mix(uC0,uC1,smoothstep(0.,.72,length(q)));
      vec3 x=max(c.rgb,0.);x=mix(vec3(dot(x,vec3(.2126,.7152,.0722))),x,1.06);x=NeutralToneMapping(x);vec3 o=s(x+bg*(1.-saturate(c.a)));o+=(h(gl_FragCoord.xy)-.5)/255.;gl_FragColor=vec4(o,1.);}` }));

  let W = 2, H = 2, ins = { l: 0, r: 0, t: 0, b: 0 };
  V.setInsets = i => { ins = { ...ins, ...i }; applyInsets(); };
  function applyInsets() { camera.setViewOffset(W, H, -(ins.l - ins.r) / 2, -(ins.t - ins.b) / 2, W, H); comp.material.uniforms.uCx.value = 0.5 + (ins.l - ins.r) / 2 / W; }
  V.resize = (w = host.clientWidth, h = host.clientHeight) => {
    W = Math.max(2, w); H = Math.max(2, h); const pr = pixelRatio || Math.min(devicePixelRatio || 1, V.quality > 1 ? 2 : V.quality ? 1.25 : 1); renderer.setPixelRatio(pr); renderer.setSize(W, H);
    camera.aspect = W / H; applyInsets(); camera.updateProjectionMatrix(); const a = Math.round(W * pr), b = Math.round(H * pr); rtA.setSize(a, b); rtB.setSize(a, b);
    if (V.quality > 0) {
      if (!gtao) { gtao = new GTAOPass(scene, camera, a, b); gtao.blendIntensity = 0.9; }
      if (!bloom) bloom = new UnrealBloomPass(new THREE.Vector2(a / 2, b / 2), 0.09, 0.45, 1.35);
      gtao.setGBuffer(rtA.depthTexture); const g = pr > 1.4 ? 0.5 : 1; gtao.setSize(Math.round(a * g), Math.round(b * g)); bloom.setSize(a >> 1, b >> 1);
    }
    comp.material.uniforms.uAsp.value = W / H;
  };
  V.setQuality = q => { V.quality = q; key.castShadow = q > 0; rtA.samples = q > 0 ? 4 : 2; rtA.dispose(); V.resize(); };
  V.size = () => ({ W, H, ins });

  // ── модель: узлы структур
  let root = null; V.model = null;
  const keyOf = i => i.id + (i.side ? ':' + i.side : '') + (i.part ? '#' + i.part : '');
  V.keyOf = keyOf;
  V.setModel = model => {
    V.disposeModel(); capN = 0; capKey = ''; root = new THREE.Group(); scene.add(root); V.model = model; V.root = root; const box = new THREE.Box3();
    for (const it of model.items) {
      const k = keyOf(it); let n = V.nodes.get(k);
      if (!n) { n = { key: k, id: it.id, side: it.side, part: it.part, partLat: it.partLat, sys: IDS[it.id].sys, meshes: [], group: new THREE.Group(), box: new THREE.Box3(), hi: 0, hiT: 0, op: 1, opT: 1, vis: true, off: new THREE.Vector3(), explode: it.o.explode || null, pin: null }; n.group.userData.node = n; V.nodes.set(k, n); root.add(n.group); }
      const m = new THREE.Mesh(it.geometry, makeMaterial(it.o)); m.userData = { node: n, o: it.o, anim: it.o.anim ? [].concat(it.o.anim) : null }; m.receiveShadow = it.id !== 'skin' && (it.o.opacity ?? 1) > 0.7 && it.o.mat !== 'membrane' && it.o.mat !== 'fluid' && it.o.mat !== 'glass';
      m.userData.caster = m.receiveShadow && (!model.body || !/^(cardio|neuro|endolymph)$/.test(n.sys) || /^(heart|aorta|cerebrum|cerebellum|thymus)/.test(it.id)); m.castShadow = m.userData.caster; // тонкие сосуды и нервы тень не отбрасывают
      m.userData.solid = (it.o.opacity ?? 1) > 0.7 && !it.o.double && !['membrane', 'fluid', 'glass'].includes(it.o.mat); m.renderOrder = it.o.order ?? (it.id === 'skin' ? 50 : 0); it.geometry.computeBoundingBox(); it.geometry.computeBoundingSphere(); if (it.geometry.morphAttributes.position) { it.geometry.boundingSphere.radius *= 1.1; m.updateMorphTargets(); }
      n.box.union(it.geometry.boundingBox); n.meshes.push(m); n.group.add(m); if (it.o.pin) n.pin = new THREE.Vector3(...it.o.pin);
    }
    for (const n of V.nodes.values()) { n.center = n.box.getCenter(new THREE.Vector3()); n.radius = n.box.getSize(new THREE.Vector3()).length() / 2; n.pin ||= n.center.clone(); if (n.id !== 'skin') box.union(n.box); }
    V.box = box; V.center = box.getCenter(new THREE.Vector3()); V.radius = box.getSize(new THREE.Vector3()).length() / 2;
    const f = model.meta?.floor ?? box.min.y - (model.body ? 0 : V.radius * 0.12); podium.position.y = f; podium.material.uniforms.uR.value = model.body ? 95 : V.radius * 1.9; podium.material.uniforms.uStep.value = model.body ? 10 : V.radius > 14 ? 5 : V.radius > 6 ? 2 : 1;
    controls.minDistance = V.radius * 0.06; controls.maxDistance = V.radius * 9; camera.near = Math.max(0.05, V.radius * 0.012); camera.far = V.radius * 30; camera.updateProjectionMatrix();
    buildFlows(model.flows || []); fitLights(); applyClip(); V.touch();
  };
  V.disposeModel = () => {
    if (!root) return; scene.remove(root); root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (!o.userData.cap) o.material.dispose(); o.userData.pick?.dispose(); if (o.userData.caps) { o.userData.caps.vis.dispose(); o.userData.caps.pick.dispose(); } if (o.isInstancedMesh) o.dispose(); } }); V.nodes.clear(); flows = []; root = null; V.model = null; renderer.renderLists.dispose();
  };
  /** Карта теней охватывает только видимую область: вблизи тени остаются чёткими. */
  let shR = 0; const shC = new THREE.Vector3(1e9, 0, 0);
  function fitShadow() { const r = V.radius, d = camera.position.distanceTo(controls.target), s = clamp(d * 0.42, r * 0.08, r * (V.explode ? 2.6 : 1.05)); if (Math.abs(s - shR) < shR * 0.04 && shC.distanceTo(controls.target) < s * 0.05) return; shR = s; shC.copy(controls.target); const c = key.shadow.camera; c.left = c.bottom = -s; c.right = c.top = s; c.near = r * 0.2; c.far = r * 6; c.updateProjectionMatrix(); key.shadow.normalBias = s * 0.0016; stale = true; }
  function fitLights() { shR = 0; if (gtao) gtao.updateGtaoMaterial({ radius: V.model.body ? 3.4 : V.radius * 0.07, distanceExponent: 1.2, thickness: V.model.body ? 2.2 : V.radius * 0.06, scale: 1.25, samples: 16, distanceFallOff: 0.9, screenSpaceRadius: false }); }
  function aimLights() {
    const r = V.radius || 90, c = V.center || new THREE.Vector3(), az = controls.getAzimuthalAngle(), put = (l, a, e, d) => { const A = az + a * Math.PI / 180, E = e * Math.PI / 180; l.position.set(c.x + Math.sin(A) * Math.cos(E) * d, c.y + Math.sin(E) * d, c.z + Math.cos(A) * Math.cos(E) * d); l.target.position.copy(c); l.target.updateMatrixWorld(); };
    fitShadow(); put(key, -34, 38, r * 2.6); key.position.add(shC).sub(c); key.target.position.copy(shC); key.target.updateMatrixWorld(); put(rim, 152, 24, r * 2.6); put(rim2, -140, 10, r * 2.6); put(fill, 48, 4, r * 2.6);
  }

  // ── поток частиц (эритроциты, газы, фильтрат)
  let flows = []; const rbc = (() => { const p = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI, x = Math.sin(a); p.push(new THREE.Vector2(Math.max(1e-3, x), Math.cos(a) * (0.16 + 0.2 * x * x))); } return new THREE.LatheGeometry(p.reverse(), 12); })(), dotG = new THREE.IcosahedronGeometry(1, 1);
  function buildFlows(list) {
    flows = list.map((f, q) => { const c = new THREE.CatmullRomCurve3(f.pts.map(p => new THREE.Vector3(...p)), !!f.closed, 'centripetal'), L = c.getLength(), N = 160, P = c.getSpacedPoints(N), R = rng(q * 97 + 5), n = f.n || 40, mat = new THREE.MeshStandardMaterial({ color: f.color || '#E5484D', roughness: 0.35, emissive: f.color || '#E5484D', emissiveIntensity: f.glow ?? 0.35, transparent: (f.opacity ?? 1) < 1, opacity: f.opacity ?? 1 }), m = new THREE.InstancedMesh(f.shape === 'dot' ? dotG.clone() : rbc.clone(), mat, n); m.frustumCulled = false; m.userData.flow = true; root.add(m); return { f, P, L, N, n, m, seeds: Array.from({ length: n }, () => [R(), R() * 6.283, Math.sqrt(R()), R(), R() * 6.283]) }; });
  }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function runFlows() {
    const on = V.showFlow !== false && V.animate, cp = clipPlane && V.clip;
    for (const F of flows) {
      const nd = F.f.id && [...V.nodes.values()].find(n => n.id === F.f.id); F.m.visible = on && (!nd || nd.op > 0.02); if (!F.m.visible) continue;
      const w = F.f.wave ? integrate(F.f.wave, V.time) : V.time, off = nd ? nd.off : null;
      for (let i = 0; i < F.n; i++) {
        const [s, a, r, j, e] = F.seeds[i]; let t = (s + w * (F.f.speed || 6) / F.L * (0.85 + 0.3 * j)) % 1; if (t < 0) t += 1; const x = t * F.N, k = Math.min(F.N - 1, Math.floor(x)); v1.copy(F.P[k]).lerp(F.P[k + 1], x - k); v2.copy(F.P[k + 1]).sub(F.P[k]).normalize(); v3.crossVectors(v2, Math.abs(v2.y) < 0.9 ? UP : v3.set(1, 0, 0)).normalize();
        const sp = (F.f.spread ?? 0.3) * r, ca = Math.cos(a) * sp, sa = Math.sin(a) * sp; const bx = v2.y * v3.z - v2.z * v3.y, by = v2.z * v3.x - v2.x * v3.z, bz = v2.x * v3.y - v2.y * v3.x; v1.x += v3.x * ca + bx * sa; v1.y += v3.y * ca + by * sa; v1.z += v3.z * ca + bz * sa; if (off) v1.add(off);
        E.set(e + V.time * (0.6 + j), a, e * 2); Q.setFromEuler(E); let sc = (F.f.size || 0.12) * Math.min(1, t * 12, (1 - t) * 12); if (cp && V.clipPlane.distanceToPoint(v1) < 0) sc = 0; M4.compose(v1, Q, v2.set(sc, sc, sc)); F.m.setMatrixAt(i, M4);
      }
      F.m.instanceMatrix.needsUpdate = true;
    }
  }
  const integ = {}; function integrate(w, t) { const tb = integ[w] ||= (() => { const a = [0]; for (let i = 1; i <= 91; i++) a.push(a[i - 1] + (0.12 + 1.5 * WAVES[w]((i - 0.5) / 100)) / 100); return a; })(); const n = Math.floor(t / 0.91), r = (t - n * 0.91) * 100, i = Math.min(90, Math.floor(r)); return n * tb[91] + mix(tb[i], tb[i + 1], r - i); }

  // ── срез
  const clipPlane = V.clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0); V.clip = null;
  /** axis 'x'|'y'|'z' | null; pos 0..1 вдоль габаритов; flip — показать другую половину */
  V.setClip = (axis, pos = 0.5, flip = false) => { V.clip = axis ? { axis, pos, flip } : null; applyClip(); V.touch(); };
  const PL = [clipPlane], cnt = (side, op) => new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false, depthTest: false, clippingPlanes: PL, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: op, stencilZFail: op }), cntB = cnt(THREE.BackSide, THREE.IncrementStencilOp), cntF = cnt(THREE.FrontSide, THREE.DecrementStencilOp);
  // заливка для выбора: та же геометрия и глубина, вместо цвета — ID
  const capPick = () => new THREE.ShaderMaterial({ side: THREE.BackSide, clipping: true, clippingPlanes: PL, stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 0, stencilWriteMask: 0, uniforms: { c: { value: new THREE.Color() } },
    vertexShader: '#include <clipping_planes_pars_vertex>\nvarying vec3 q;void main(){vec4 mvPosition=modelViewMatrix*vec4(position,1.);q=mvPosition.xyz;gl_Position=projectionMatrix*mvPosition;\n#include <clipping_planes_vertex>\n}',
    fragmentShader: '#include <clipping_planes_pars_fragment>\nuniform vec3 c;varying vec3 q;uniform mat4 projectionMatrix;void main(){\n#include <clipping_planes_fragment>\n#if NUM_CLIPPING_PLANES > 0\nvec4 pl=clippingPlanes[0];float t=-pl.w/dot(q,pl.xyz);if(!(t>0.&&t<1.))discard;vec4 cl=projectionMatrix*vec4(q*t,1.);float d=cl.z/cl.w*.5+.5;gl_FragDepth=d+(gl_FragCoord.z-d)*.004;\n#endif\ngl_FragColor=vec4(c,1.);}' });
  let capN = 0, capKey = '';
  /** Характерная толщина тела: 20·объём/площадь (для трубки радиуса r — 10r). */
  function thickness(g) { const P = g.attributes.position.array, I = g.index?.array, n = I ? I.length : P.length / 3; let v = 0, s = 0; for (let t = 0; t < n; t += 3) { const [a, b, c] = [0, 1, 2].map(e => (I ? I[t + e] : t + e) * 3), ax = P[a], ay = P[a + 1], az = P[a + 2], ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az, wx = P[c] - ax, wy = P[c + 1] - ay, wz = P[c + 2] - az, nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; s += Math.hypot(nx, ny, nz) / 2; v += (ax * nx + ay * ny + az * nz) / 6; } return Math.max(0.5, 20 * Math.abs(v) / (s || 1)); }
  function capsFor(m) { // три служебных меша на пересечённое тело: задние грани +1, передние −1, заливка где сумма ≠ 0
    const g = m.geometry, mk = mat => { const x = new THREE.Mesh(g, mat); x.morphTargetInfluences = m.morphTargetInfluences; x.morphTargetDictionary = m.morphTargetDictionary; x.userData.cap = true; x.frustumCulled = false; m.add(x); return x; };
    const c = { b: mk(cntB), f: mk(cntF), cap: mk(makeCapMaterial(m.userData.o, m.material, PL)), pick: capPick() }; c.vis = c.cap.material; m.material.userData.u.uMaxIn.value = thickness(m.geometry); const i = 100 + 3 * capN++; c.b.renderOrder = i; c.f.renderOrder = i + 1; c.cap.renderOrder = i + 2; c.cap.onAfterRender = rr => rr.clearStencil(); return c;
  }
  function applyClip() {
    if (!root) return; const c = V.clip;
    if (c) { const b = V.model.body ? { min: { x: -24, y: 0, z: -14 }, max: { x: 24, y: 177, z: 13 } } : V.box, p = c.world = mix(b.min[c.axis], b.max[c.axis], c.pos), s = c.flip ? 1 : -1; clipPlane.normal.set(0, 0, 0); clipPlane.normal[c.axis] = s; clipPlane.constant = -s * p; }
    for (const n of V.nodes.values()) for (const m of n.meshes) { m.material.clippingPlanes = c ? PL : null; m.material.clipShadows = !!c; if (m.userData.pick) { m.userData.pick.clippingPlanes = c ? PL : null; m.userData.pick.needsUpdate = true; } } capKey = '';
  }
  /** Какие тела пересекает плоскость: только им нужна заливка. */
  function updateCaps() {
    const c = V.clip, k = c ? c.axis + c.world + V.explode : ''; if (k === capKey && !V.explode && c) { for (const n of V.nodes.values()) for (const m of n.meshes) if (m.userData.caps) { const on = m.userData.cut && n.op > 0.8; for (const x of [m.userData.caps.b, m.userData.caps.f, m.userData.caps.cap]) x.visible = on; } return; } if (!c && !capKey && !capN) return; capKey = k;
    for (const n of V.nodes.values()) for (const m of n.meshes) { const bb = m.geometry.boundingBox, o = c ? n.off[c.axis] : 0, cut = !!c && m.userData.solid && bb.min[c.axis] + o < c.world && bb.max[c.axis] + o > c.world; m.userData.cut = cut; if (cut && !m.userData.caps) m.userData.caps = capsFor(m); if (m.userData.caps) for (const x of [m.userData.caps.b, m.userData.caps.f, m.userData.caps.cap]) x.visible = cut && n.op > 0.8; }
  }

  // ── разнесённый вид. Направления: своё (o.explode) либо по системе/положению
  V.explode = 0; V.explodeT = 0;
  // общий организм: системы выстраиваются в ряд отдельными фигурами, внутренние органы дополнительно расходятся от центра
  const COL = { skin: 0, muscle: 1, bone: 2, cardio: 3, neuro: 4, resp: 5, digest: 5, urinary: 5, endolymph: 5 }, STEP = 68, colX = {}; let cols = [2];
  /** Список видимых систем задаёт число и порядок фигур в ряду. */
  V.setColumns = sys => { cols = [...new Set(sys.map(s => COL[s]))].sort((a, b) => a - b); }; V.rowHalf = () => ((cols.length - 1) / 2) * STEP;
  function explodeOffset(n) {
    if (!V.explode) return n.off.set(0, 0, 0); const k = V.explode, c = n.center; if (!V.model.body) return n.explode ? n.off.set(...n.explode).multiplyScalar(k) : n.off.copy(c).sub(V.center).multiplyScalar(0.85 * k);
    n.off.set((colX[n.sys] || 0) * k, 0, 0); if (COL[n.sys] === 5 && n.radius < 16 && Math.abs(c.x) < 16) { const q = 0.75 * k; n.off.x += c.x * q * 1.1; n.off.y += (c.y - 116) * q * 0.55; n.off.z += (c.z + 1) * q * 1.6; } return n.off;
  }

  // ── выбор GPU-пикингом: ID структуры рисуется в 1×1 пиксель, учитывает срез, видимость и порядок глубины
  const pickRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, stencilBuffer: true }), pickPx = new Uint8Array(4), pickCam = camera.clone();
  // glass: учитывать ткани, прозрачные от природы (плевра, роговица, ликвор); сначала ищем без них, чтобы они не заслоняли органы
  function drawIds(rt, px, w, h, at, minOp, glass) {
    const list = [], saved = [], caps = [], pod = podium.visible, env = scene.environment; podium.visible = false; scene.environment = null;
    root.traverse(o => { if (o.userData.flow || (o.userData.cap && !V.clip)) { saved.push([o, o.visible, null]); o.visible = false; } });
    for (const n of V.nodes.values()) for (const m of n.meshes) {
      saved.push([m, m.visible, m.material]); if (!(n.group.visible && m.visible && n.op > minOp && (glass || (m.material.userData.base ?? 1) > 0.45) && m.userData.o.pickable !== false)) { m.visible = false; continue; }
      list.push(n); const id = list.length; let p = m.userData.pick; if (!p) p = m.userData.pick = new THREE.MeshBasicMaterial({ side: THREE.FrontSide, clippingPlanes: V.clip ? PL : null }); p.color.setRGB((id & 255) / 255, ((id >> 8) & 255) / 255, 0); m.material = p; const cp = V.clip && m.userData.cut && m.userData.caps; if (cp) { cp.pick.uniforms.c.value.copy(p.color); cp.cap.material = cp.pick; caps.push(cp); }
    }
    let cam = camera; if (at) { cam = pickCam; cam.copy(camera, false); cam.setViewOffset(W, H, at[0] - (ins.l - ins.r) / 2, at[1] - (ins.t - ins.b) / 2, 1, 1); cam.updateMatrixWorld(); }
    const sh = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); renderer.setRenderTarget(null); renderer.shadowMap.needsUpdate = sh;
    for (const [m, v, mat] of saved) { m.visible = v; if (mat) m.material = mat; } for (const cp of caps) cp.cap.material = cp.vis; podium.visible = pod; scene.environment = env; return list;
  }
  V.pick = (x, y, minOp = 0.3) => { if (!root) return null; for (const glass of [false, true]) { const list = drawIds(pickRT, pickPx, 1, 1, [x, y], minOp, glass), n = list[pickPx[0] + pickPx[1] * 256 - 1]; if (n) return n; } return null; };

  // ── карта ID: один проход вместо сотен точечных выборок; пересчитывается только после изменений
  let idBuf = null, idRT = null, stale = true, idCam = ''; V.touch = () => { stale = true; idBuf = null; };
  const camKey = () => camera.matrixWorld.elements.map(x => x.toFixed(3)).join() + [W, H, ins.l | 0, ins.r | 0, V.explode.toFixed(3)];
  /** Узел под пикселем (x, y) по карте ID половинного разрешения; карта строится лениво, когда камера стоит. */
  V.lookup = (x, y) => {
    if (!root) return null; const k = camKey(); if (!idBuf || idCam !== k) { idCam = k; const w = W >> 1, h = H >> 1; if (!idRT) idRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, stencilBuffer: true }); idRT.setSize(w, h); idBuf = { w, h, maps: [] }; }
    const i = Math.min(idBuf.w - 1, Math.max(0, x >> 1)), j = Math.min(idBuf.h - 1, Math.max(0, idBuf.h - 1 - (y >> 1))), q = (j * idBuf.w + i) * 4;
    for (const g of [0, 1]) { let m = idBuf.maps[g]; if (!m) { const px = new Uint8Array(idBuf.w * idBuf.h * 4); m = idBuf.maps[g] = { px, list: drawIds(idRT, px, idBuf.w, idBuf.h, null, 0.3, !!g) }; } const n = m.list[m.px[q] + m.px[q + 1] * 256 - 1]; if (n) return n; } return null;
  };

  // ── камера
  let fly = null; const sph = new THREE.Spherical();
  V.view = () => { sph.setFromVector3(v1.copy(camera.position).sub(controls.target)); return { az: sph.theta * 180 / Math.PI, el: 90 - sph.phi * 180 / Math.PI, dist: sph.radius, target: controls.target.toArray() }; };
  const place = v => { sph.set(v.dist, (90 - v.el) * Math.PI / 180, v.az * Math.PI / 180); controls.target.set(...v.target); camera.position.setFromSpherical(sph).add(controls.target); camera.lookAt(controls.target); };
  /** Плавный перелёт: {target:[x,y,z], dist, az, el} (градусы), dur — секунды (0 — мгновенно). */
  V.fly = (to, dur = 1.1) => { const a = V.view(), b = { ...a, ...to }; let d = (b.az - a.az) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; b.az = a.az + d; if (!dur) { fly = null; place(b); controls.update(); return; } fly = { a, b, t: 0, dur }; };
  V.stopFly = () => { fly = null; };
  /** Дистанция, при которой сфера радиуса r помещается в свободную область экрана. */
  V.fitDist = r => { const f = camera.fov * Math.PI / 360, vh = (H - ins.t - ins.b) / H, vw = (W - ins.l - ins.r) / W * camera.aspect; return r / Math.sin(Math.atan(Math.tan(f) * Math.max(0.2, Math.min(vh, vw)))); };
  /** Точное вписывание всех структур в свободную область экрана при заданном ракурсе. pad — поля в пикселях под метки. */
  V.fitView = (az, el, padX = 0, padY = 0) => {
    const a = az * Math.PI / 180, e = el * Math.PI / 180, d = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], r = [Math.cos(a), 0, -Math.sin(a)], u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]], t = Math.tan(camera.fov * Math.PI / 360), tv = t * Math.max(0.3, (H - ins.t - ins.b - padY * 2) / H), th = t * camera.aspect * Math.max(0.2, (W - ins.l - ins.r - padX * 2) / W), m = [-1e9, -1e9, -1e9, -1e9];
    for (const n of V.nodes.values()) for (const g of n.meshes) { const P = g.geometry.attributes.position, st = Math.max(1, (P.count / 160) | 0); for (let i = 0; i < P.count; i += st) { const p = [P.getX(i), P.getY(i), P.getZ(i)], f = q => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], x = f(r), y = f(u), z = f(d); m[0] = Math.max(m[0], x / th + z); m[1] = Math.max(m[1], -x / th + z); m[2] = Math.max(m[2], y / tv + z); m[3] = Math.max(m[3], -y / tv + z); } }
    const x = (m[0] - m[1]) / 2 * th, y = (m[2] - m[3]) / 2 * tv, D = Math.max((m[0] + m[1]) / 2, (m[2] + m[3]) / 2), z0 = V.center.x * d[0] + V.center.y * d[1] + V.center.z * d[2]; return { az, el, dist: (D - z0) * 1.03, target: [0, 1, 2].map(i => r[i] * x + u[i] * y + d[i] * z0) };
  };
  /** Дистанция для прямоугольника с полуразмерами w × h (см). */
  V.fitRect = (w, h) => { const t = Math.tan(camera.fov * Math.PI / 360); return Math.max(h / (t * (H - ins.t - ins.b) / H), w / (t * camera.aspect * (W - ins.l - ins.r) / W)); };
  renderer.domElement.addEventListener('pointerdown', () => V.stopFly()); renderer.domElement.addEventListener('wheel', () => V.stopFly(), { passive: true });

  // ── анимация узлов
  const ax = new THREE.Vector3(), pv = new THREE.Vector3(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  function animNode(n) {
    for (const m of n.meshes) { const A = m.userData.anim; if (!A) continue; m.matrixAutoUpdate = false; m.matrix.identity(); let mi = 0;
      for (const a of A) { const w = V.animate ? WAVES[a.wave](V.time - (a.delay || 0)) * (a.amp ?? 1) : (a.rest ?? 0); if (a.morph) { if (m.morphTargetInfluences) m.morphTargetInfluences[mi++] = w; continue; } if (a.pivot) pv.set(...a.pivot); else pv.copy(n.center);
        if (a.scale) m2.makeScale(1 + (a.scale[0] - 1) * w, 1 + (a.scale[1] - 1) * w, 1 + (a.scale[2] - 1) * w); else if (a.rotate) m2.makeRotationAxis(ax.set(...a.axis).normalize(), a.rotate * w * Math.PI / 180); else if (a.move) { m.matrix.premultiply(m1.makeTranslation(a.move[0] * w, a.move[1] * w, a.move[2] * w)); continue; } else if (a.glow) { m.material.userData.u.uHi.value = Math.max(n.hi, w * a.glow); continue; } else continue;
        m.matrix.premultiply(m1.makeTranslation(-pv.x, -pv.y, -pv.z)).premultiply(m2).premultiply(m1.makeTranslation(pv.x, pv.y, pv.z)); }
      m.matrixWorldNeedsUpdate = true; }
  }
  V.update = dt => {
    if (V.animate) V.time += dt; G.uTime.value = V.time; G.uFlowOn.value += ((V.animate && V.showFlow !== false ? 1 : 0) - G.uFlowOn.value) * Math.min(1, dt * 6);
    V.explode += (V.explodeT - V.explode) * Math.min(1, dt * 7); if (Math.abs(V.explode - V.explodeT) < 1e-3) V.explode = V.explodeT;
    if (V.explode) for (const y in COL) { const i = cols.indexOf(COL[y]), t = ((i < 0 ? 0 : i) - (cols.length - 1) / 2) * STEP; colX[y] = colX[y] === undefined ? t : colX[y] + (t - colX[y]) * Math.min(1, dt * 8); }
    if (root) for (const n of V.nodes.values()) {
      const k = Math.min(1, dt * 9); n.hi += (n.hiT - n.hi) * k; if (Math.abs(n.hi - n.hiT) < 0.004) n.hi = n.hiT; const o0 = n.op; n.op += (n.opT - n.op) * k; if (Math.abs(n.op - n.opT) < 0.006) n.op = n.opT; n.group.visible = n.op > 0.012;
      if (!n.group.visible) continue; explodeOffset(n); n.group.position.copy(n.off); for (const m of n.meshes) { m.material.userData.u.uHi.value = n.hi; if (o0 !== n.op || m.userData.op !== n.op) { m.userData.op = n.op; setOpacity(m.material, n.op); m.castShadow = m.userData.caster && n.op > 0.75; stale = true; } } animNode(n);
    }
    updateCaps();
    if (fly) { fly.t = Math.min(1, fly.t + dt / fly.dur); const k = ease(fly.t), { a, b } = fly; place({ az: mix(a.az, b.az, k), el: mix(a.el, b.el, k), dist: Math.exp(mix(Math.log(a.dist), Math.log(b.dist), k)), target: a.target.map((q, i) => mix(q, b.target[i], k)) }); if (fly.t >= 1) fly = null; }
    controls.update(); aimLights(); runFlows(); for (const f of V.tick) f(dt);
  };
  let lastAz = 1e9, tickN = 0, lastEx = 0;
  V.render = () => {
    { const az = controls.getAzimuthalAngle(), moved = Math.abs(az - lastAz) > 0.006 || lastEx !== V.explode; if (V.quality > 0 && (moved || stale || (V.animate && ++tickN % 4 === 0))) { renderer.shadowMap.needsUpdate = true; lastAz = az; lastEx = V.explode; if (stale) { stale = false; idBuf = null; } } else if (stale) { stale = false; idBuf = null; } }
    renderer.info.reset(); renderer.setClearColor(0, 0); renderer.setRenderTarget(rtA); renderer.clear(); renderer.render(scene, camera); let out = rtA;
    if (V.quality > 0 && gtao) { gtao.gtaoMaterial.uniforms.cameraNear.value = camera.near; gtao.gtaoMaterial.uniforms.cameraFar.value = camera.far; gtao.pdMaterial.uniforms.cameraNear && (gtao.pdMaterial.uniforms.cameraNear.value = camera.near); gtao.render(renderer, rtB, rtA, 0, false); bloom.render(renderer, null, rtB, 0, false); out = rtB; }
    comp.material.uniforms.t.value = out.texture; renderer.setRenderTarget(null); comp.render(renderer);
  };
  /** Проекция точки мира в пиксели экрана: [x, y, перед камерой?] */
  V.screen = p => { v3.copy(p).project(camera); return [(v3.x * 0.5 + 0.5) * W, (-v3.y * 0.5 + 0.5) * H, v3.z < 1]; };
  V.shot = (w, h) => { V.render(); return renderer.domElement.toDataURL('image/png'); };
  V.lights = { key, rim, rim2, fill, hemi }; V.podium = podium; V.comp = comp; V.passes = () => ({ gtao, bloom });
  V.resize(); return V;
}
