import * as THREE from 'three';
import { KOTH_CENTER_SQUARES } from '../game/chessVariants';
import type { ArenaTheme, BoardTheme, RingPalette } from '../game/themes';
import type { ProceduralTextureSet } from './textures';

export const SQUARE_SIZE = 1.15;
export const BOARD_SIZE = SQUARE_SIZE * 8;
export const BOARD_TOP_Y = 0.24;

export interface TorchRig {
  flame: THREE.Mesh;
  innerFlame: THREE.Mesh;
  halo: THREE.Sprite;
  light: THREE.PointLight;
  baseIntensity: number;
  intensityScale: number;
  phase: number;
}

export interface CourtyardResult {
  group: THREE.Group;
  squareMeshes: THREE.Mesh[];
  squareMap: Map<string, THREE.Mesh>;
  highlightOverlays: Map<string, THREE.Mesh>;
  kothMarkers: THREE.Mesh[];
  torches: TorchRig[];
  banners: THREE.Mesh[];
  applyTheme: (board: BoardTheme, arena: ArenaTheme, ring: RingPalette) => void;
  setKothMarkersVisible: (visible: boolean) => void;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

export function squareToWorld(square: string): THREE.Vector3 {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const x = (file - 3.5) * SQUARE_SIZE;
  const z = (3.5 - rank) * SQUARE_SIZE;
  return new THREE.Vector3(x, BOARD_TOP_Y, z);
}

function createSunsetSkyDome(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const skyGeo = new THREE.SphereGeometry(85, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(0x181c36) },
      uMidColor: { value: new THREE.Color(0x6d3b4c) },
      uHorizonColor: { value: new THREE.Color(0xe68449) },
      uSunColor: { value: new THREE.Vector3(0.95, 0.62, 0.30) },
      uCloudColor: { value: new THREE.Vector3(0.86, 0.58, 0.40) },
      uSunDir: { value: new THREE.Vector3(-0.48, 0.18, -0.86).normalize() },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uCloudColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y * 1.15, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uTopColor, smoothstep(0.24, 0.85, h));
        float sunAmt = max(dot(d, uSunDir), 0.0);
        col += uSunColor * pow(sunAmt, 14.0) * 0.36;
        col += vec3(0.98, 0.88, 0.72) * smoothstep(0.9965, 0.999, sunAmt) * 0.62;
        float band = sin(d.x * 11.0 + d.z * 7.0) * cos(d.z * 9.0 - d.x * 5.0);
        float cloudMask = smoothstep(0.04, 0.26, d.y) * (1.0 - smoothstep(0.28, 0.58, d.y));
        col = mix(col, uCloudColor, max(band, 0.0) * cloudMask * 0.18);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.name = 'SunsetSkyDome';
  return { mesh, mat: skyMat };
}

function makeCoordinateStripTexture(labels: string[], horizontal: boolean): THREE.CanvasTexture {
  const w = horizontal ? 1024 : 128;
  const h = horizontal ? 128 : 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#332b26';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(218, 178, 108, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = '#e6c585';
  ctx.font = '700 54px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < 8; i++) {
    if (horizontal) {
      ctx.fillText(labels[i], (i + 0.5) * (w / 8), h / 2 + 2);
    } else {
      ctx.fillText(labels[i], w / 2, (i + 0.5) * (h / 8) + 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildCompositeTorch(
  x: number,
  z: number,
  phase: number,
  isLowQuality: boolean,
  glowTex: THREE.Texture,
): { group: THREE.Group; rig: TorchRig } {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3b332d, roughness: 0.9, metalness: 0.05 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.38, metalness: 0.88 });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.32, 0.92), stoneMat);
  plinth.position.y = 0.16;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  const plinthCap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.76), stoneMat);
  plinthCap.position.y = 0.43;
  plinthCap.castShadow = true;
  plinthCap.receiveShadow = true;

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.35, 8), ironMat);
  post.position.y = 1.2;
  post.castShadow = true;

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.04, 6, 12), ironMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.72;

  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.2, 0.34, 10), ironMat);
  bowl.position.y = 1.9;
  bowl.castShadow = true;

  const coals = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.22, 0.1, 8),
    new THREE.MeshStandardMaterial({
      color: 0x3b1503,
      emissive: 0xd94f08,
      emissiveIntensity: 0.75,
      roughness: 0.92,
    }),
  );
  coals.position.y = 2.02;

  const prongGeo = new THREE.BoxGeometry(0.055, 0.36, 0.055);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const prong = new THREE.Mesh(prongGeo, ironMat);
    prong.position.set(Math.cos(a) * 0.37, 2.08, Math.sin(a) * 0.37);
    prong.rotation.z = -Math.cos(a) * 0.22;
    prong.rotation.x = Math.sin(a) * 0.22;
    group.add(prong);
  }

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.76, 8),
    new THREE.MeshBasicMaterial({ color: 0xf96518, transparent: true, opacity: 0.88 }),
  );
  flame.position.y = 2.4;

  const innerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.48, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd27a }),
  );
  innerFlame.position.y = 2.28;

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xf08c32,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  halo.position.y = 2.4;
  halo.scale.set(1.7, 1.7, 1);
  group.add(halo);

  const baseIntensity = isLowQuality ? 2.4 : 3.2;
  const light = new THREE.PointLight(0xff8a32, baseIntensity, 11, 2.0);
  light.position.y = 2.7;

  group.add(plinth, plinthCap, post, collar, bowl, coals, flame, innerFlame, light);
  return {
    group,
    rig: { flame, innerFlame, halo, light, baseIntensity, intensityScale: 1.0, phase },
  };
}

function buildTower(
  x: number,
  z: number,
  height: number,
  radius: number,
  wallMat: THREE.Material,
  stoneTrim: THREE.Material,
  roofMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.07, height, 14), wallMat);
  shaft.position.y = height / 2;
  shaft.receiveShadow = true;
  shaft.castShadow = true;
  g.add(shaft);

  const parapet = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.14, radius * 1.08, 1.1, 14), stoneTrim);
  parapet.position.y = height + 0.55;
  parapet.castShadow = true;
  g.add(parapet);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(radius * 1.24, radius * 1.6, 14), roofMat);
  roof.position.y = height + 1.1 + radius * 0.8;
  roof.castShadow = true;
  g.add(roof);

  const merlonGeo = new THREE.BoxGeometry(0.85, 0.75, 0.55);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const m = new THREE.Mesh(merlonGeo, stoneTrim);
    m.position.set(Math.cos(a) * radius * 1.12, height + 1.28, Math.sin(a) * radius * 1.12);
    m.rotation.y = -a + Math.PI / 2;
    g.add(m);
  }

  const winMat = new THREE.MeshBasicMaterial({ color: 0xd99b52 });
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.05, 0.14), winMat);
  win.position.set(0, height * 0.68, radius * 1.01);
  win.lookAt(0, height * 0.68, 0);
  g.add(win);

  return g;
}

export function createCourtyard(
  textures: ProceduralTextureSet,
  isLowQuality: boolean,
): CourtyardResult {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const { mesh: sky, mat: skyMat } = createSunsetSkyDome();
  group.add(sky);

  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x6f5e55,
    map: textures.cobbleMap,
    bumpMap: textures.cobbleBumpMap,
    bumpScale: 0.08,
    roughness: 0.95,
    metalness: 0.02,
    envMapIntensity: 0.16,
  });
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(48, 48, 0.4, 48), groundMat);
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(ground.geometry, groundMat);

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x403832,
    roughness: 0.84,
    metalness: 0.08,
    envMapIntensity: 0.2,
  });
  const lowerStepMat = new THREE.MeshStandardMaterial({
    color: 0x3b342e,
    roughness: 0.86,
    metalness: 0.06,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xb68a3e,
    roughness: 0.42,
    metalness: 0.78,
    envMapIntensity: 0.35,
  });

  const outerPad = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_SIZE + 1.55, 0.24, BOARD_SIZE + 1.55),
    trimMat,
  );
  outerPad.position.y = 0.06;
  outerPad.receiveShadow = true;
  outerPad.castShadow = true;
  group.add(outerPad);

  const lowerStep = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_SIZE + 2.45, 0.12, BOARD_SIZE + 2.45),
    lowerStepMat,
  );
  lowerStep.position.y = 0.02;
  lowerStep.receiveShadow = true;
  group.add(lowerStep);

  const inlayBarNS = new THREE.BoxGeometry(BOARD_SIZE + 0.16, 0.04, 0.08);
  const inlayBarEW = new THREE.BoxGeometry(0.08, 0.04, BOARD_SIZE + 0.16);
  const nBar = new THREE.Mesh(inlayBarNS, goldTrimMat);
  nBar.position.set(0, BOARD_TOP_Y + 0.005, -(BOARD_SIZE / 2 + 0.04));
  const sBar = nBar.clone();
  sBar.position.z = BOARD_SIZE / 2 + 0.04;
  const wBar = new THREE.Mesh(inlayBarEW, goldTrimMat);
  wBar.position.set(-(BOARD_SIZE / 2 + 0.04), BOARD_TOP_Y + 0.005, 0);
  const eBar = wBar.clone();
  eBar.position.x = BOARD_SIZE / 2 + 0.04;
  group.add(nBar, sBar, wBar, eBar);

  const filesTex = makeCoordinateStripTexture(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], true);
  const ranksTex = makeCoordinateStripTexture(['8', '7', '6', '5', '4', '3', '2', '1'], false);
  const stripMatF = new THREE.MeshStandardMaterial({ map: filesTex, roughness: 0.78, metalness: 0.1 });
  const stripMatR = new THREE.MeshStandardMaterial({ map: ranksTex, roughness: 0.78, metalness: 0.1 });
  const stripNS = new THREE.PlaneGeometry(BOARD_SIZE, 0.56);
  const stripEW = new THREE.PlaneGeometry(0.56, BOARD_SIZE);
  const stripS = new THREE.Mesh(stripNS, stripMatF);
  stripS.rotation.x = -Math.PI / 2;
  stripS.position.set(0, 0.184, BOARD_SIZE / 2 + 0.4);
  const stripN = stripS.clone();
  stripN.position.z = -(BOARD_SIZE / 2 + 0.4);
  const stripW = new THREE.Mesh(stripEW, stripMatR);
  stripW.rotation.x = -Math.PI / 2;
  stripW.position.set(-(BOARD_SIZE / 2 + 0.4), 0.184, 0);
  const stripE = stripW.clone();
  stripE.position.x = BOARD_SIZE / 2 + 0.4;
  group.add(stripS, stripN, stripW, stripE);
  disposables.push(filesTex, ranksTex, stripMatF, stripMatR, stripNS, stripEW, lowerStepMat);

  const tileGeo = new THREE.BoxGeometry(SQUARE_SIZE * 0.992, 0.12, SQUARE_SIZE * 0.992);
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xd9cdbd,
    map: textures.lightTileMap,
    bumpMap: textures.tileBumpMap,
    bumpScale: 0.04,
    roughnessMap: textures.tileRoughnessMap,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.16,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x99928f,
    map: textures.darkTileMap,
    bumpMap: textures.tileBumpMap,
    bumpScale: 0.045,
    roughnessMap: textures.tileRoughnessMap,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.2,
  });
  const overlayGeo = new THREE.PlaneGeometry(SQUARE_SIZE * 0.94, SQUARE_SIZE * 0.94);

  const squareMeshes: THREE.Mesh[] = [];
  const squareMap = new Map<string, THREE.Mesh>();
  const highlightOverlays = new Map<string, THREE.Mesh>();

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const square = `${String.fromCharCode(97 + c)}${r + 1}`;
      const isLight = (r + c) % 2 === 1;
      const tile = new THREE.Mesh(tileGeo, isLight ? lightMat : darkMat);
      const pos = squareToWorld(square);
      tile.position.set(pos.x, BOARD_TOP_Y - 0.06, pos.z);
      tile.receiveShadow = true;
      tile.castShadow = false;
      tile.userData = { square };
      tile.layers.enable(1);
      group.add(tile);
      squareMeshes.push(tile);
      squareMap.set(square, tile);

      const overlayMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const overlay = new THREE.Mesh(overlayGeo, overlayMat);
      overlay.rotation.x = -Math.PI / 2;
      overlay.position.set(pos.x, BOARD_TOP_Y + 0.012, pos.z);
      overlay.visible = false;
      group.add(overlay);
      highlightOverlays.set(square, overlay);
      disposables.push(overlayMat);
    }
  }
  disposables.push(tileGeo, lightMat, darkMat, overlayGeo);

  // Subtle gold frame markers for King of the Hill center squares (d4, d5, e4, e5)
  const kothMarkers: THREE.Mesh[] = [];
  const kothRingGeo = new THREE.RingGeometry(SQUARE_SIZE * 0.36, SQUARE_SIZE * 0.44, 4);
  const kothMat = new THREE.MeshBasicMaterial({
    color: 0xdca93c,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  for (const sq of KOTH_CENTER_SQUARES) {
    const pos = squareToWorld(sq);
    const marker = new THREE.Mesh(kothRingGeo, kothMat);
    marker.rotation.x = -Math.PI / 2;
    marker.rotation.z = Math.PI / 4;
    marker.position.set(pos.x, BOARD_TOP_Y + 0.009, pos.z);
    marker.visible = false;
    group.add(marker);
    kothMarkers.push(marker);
  }
  disposables.push(kothRingGeo, kothMat);

  const torches: TorchRig[] = [];
  const torchDist = BOARD_SIZE / 2 + 1.95;
  const torchCoords: Array<[number, number, number]> = [
    [-torchDist, -torchDist, 0.2],
    [torchDist, -torchDist, 1.8],
    [-torchDist, torchDist, 3.4],
    [torchDist, torchDist, 5.0],
  ];
  torchCoords.forEach(([x, z, phase]) => {
    const { group: tGroup, rig } = buildCompositeTorch(
      x,
      z,
      phase,
      isLowQuality,
      textures.glowSpriteMap,
    );
    group.add(tGroup);
    torches.push(rig);
  });

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x6f5d54,
    map: textures.wallMap,
    bumpMap: textures.wallBumpMap,
    bumpScale: 0.09,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.14,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x261d24,
    roughness: 0.78,
    metalness: 0.1,
    envMapIntensity: 0.18,
  });

  const wallRadius = 22.0;
  const segCount = 12;
  const wallSegLen = 12.2;
  const wallSegGeo = new THREE.BoxGeometry(wallSegLen, 4.6, 1.6);
  const merlonGeo = new THREE.BoxGeometry(1.1, 0.82, 1.3);
  for (let i = 0; i < segCount; i++) {
    const a = (i / segCount) * Math.PI * 2;
    const wallGroup = new THREE.Group();
    const wx = Math.sin(a) * wallRadius;
    const wz = Math.cos(a) * wallRadius;
    wallGroup.position.set(wx, 0, wz);
    wallGroup.rotation.y = a;

    const body = new THREE.Mesh(wallSegGeo, wallMat);
    body.position.y = 2.3;
    body.receiveShadow = true;
    body.castShadow = true;
    wallGroup.add(body);

    for (let m = -4; m <= 4; m += 2) {
      const merlon = new THREE.Mesh(merlonGeo, trimMat);
      merlon.position.set(m * 1.35, 5.0, 0);
      merlon.castShadow = true;
      wallGroup.add(merlon);
    }
    group.add(wallGroup);
  }

  group.add(buildTower(-17.2, -17.2, 12.2, 2.75, wallMat, trimMat, roofMat));
  group.add(buildTower(17.2, -17.2, 12.2, 2.75, wallMat, trimMat, roofMat));
  group.add(buildTower(-19.8, 6.2, 9.5, 2.2, wallMat, trimMat, roofMat));
  group.add(buildTower(19.8, 6.2, 9.5, 2.2, wallMat, trimMat, roofMat));

  const banners: THREE.Mesh[] = [];
  const bannerMatsW: THREE.MeshStandardMaterial[] = [];
  const bannerMatsB: THREE.MeshStandardMaterial[] = [];
  const bannerGeo = new THREE.PlaneGeometry(1.15, 3.2, 1, 6);
  const bannerSpecs: Array<[number, number, 'w' | 'b', number]> = [
    [-5.2, -21.05, 'w', 0],
    [5.2, -21.05, 'b', 0],
    [-18.0, -10.4, 'w', Math.PI / 3],
    [18.0, -10.4, 'b', -Math.PI / 3],
  ];
  bannerSpecs.forEach(([x, z, side, rotY]) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(x, 0, z);
    bGroup.rotation.y = rotY;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.48, 8), goldTrimMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 4.15, 0.14);
    const bMat = new THREE.MeshStandardMaterial({
      color: side === 'w' ? 0x2563eb : 0xb91c1c,
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    if (side === 'w') bannerMatsW.push(bMat);
    else bannerMatsB.push(bMat);
    const cloth = new THREE.Mesh(bannerGeo, bMat);
    cloth.position.set(0, 2.55, 0.16);
    cloth.castShadow = true;
    bGroup.add(bar, cloth);
    group.add(bGroup);
    banners.push(cloth);
    disposables.push(bMat);
  });

  const hillGeo = new THREE.RingGeometry(22.5, 56, 36);
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x332829, roughness: 0.96, metalness: 0 });
  const hills = new THREE.Mesh(hillGeo, hillMat);
  hills.rotation.x = -Math.PI / 2;
  hills.position.y = -0.02;
  group.add(hills);

  const pillarGeo = new THREE.CylinderGeometry(0.32, 0.42, 1.6, 8);
  const capGeo = new THREE.BoxGeometry(0.84, 0.2, 0.84);
  for (let i = 0; i < 4; i++) {
    const sx = i % 2 === 0 ? -1 : 1;
    const sz = i < 2 ? -1 : 1;
    const p = new THREE.Mesh(pillarGeo, trimMat);
    p.position.set(sx * 9.2, 0.8, sz * 6.2);
    p.castShadow = true;
    p.receiveShadow = true;
    const c = new THREE.Mesh(capGeo, trimMat);
    c.position.set(sx * 9.2, 1.65, sz * 6.2);
    group.add(p, c);
  }

  // --- Rich Courtyard Props (low draw calls, non-glare balanced materials) ---
  const propWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3d26, roughness: 0.88, metalness: 0.04 });
  const propIronMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.42, metalness: 0.86 });
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xffd28a,
    emissive: 0xd98026,
    emissiveIntensity: 0.62,
    roughness: 0.35,
  });
  const shieldMatsW: THREE.MeshStandardMaterial[] = [];
  const shieldMatsB: THREE.MeshStandardMaterial[] = [];
  const pennantMeshes: THREE.Mesh[] = [];

  // 1) Two Stone Archway Portals with iron portcullis gates behind Black & White walls
  const archPillarGeo = new THREE.BoxGeometry(1.15, 5.4, 1.9);
  const archLintelGeo = new THREE.BoxGeometry(6.6, 1.25, 2.15);
  const archBarGeo = new THREE.CylinderGeometry(0.06, 0.06, 4.4, 6);
  const archCrossBarGeo = new THREE.BoxGeometry(4.2, 0.14, 0.14);
  const sconceGlowGeo = new THREE.SphereGeometry(0.16, 8, 8);
  const archConfigs: Array<[number, number, 'w' | 'b', number]> = [
    [0, -21.25, 'b', 0],
    [0, 21.25, 'w', Math.PI],
  ];
  archConfigs.forEach(([ax, az, side, rotY]) => {
    const ag = new THREE.Group();
    ag.position.set(ax, 0, az);
    ag.rotation.y = rotY;
    const pL = new THREE.Mesh(archPillarGeo, trimMat);
    pL.position.set(-2.55, 2.7, 0);
    pL.castShadow = true;
    pL.receiveShadow = true;
    const pR = new THREE.Mesh(archPillarGeo, trimMat);
    pR.position.set(2.55, 2.7, 0);
    pR.castShadow = true;
    pR.receiveShadow = true;
    const lintel = new THREE.Mesh(archLintelGeo, trimMat);
    lintel.position.set(0, 5.4, 0);
    lintel.castShadow = true;
    const recess = new THREE.Mesh(
      new THREE.PlaneGeometry(4.0, 4.8),
      new THREE.MeshBasicMaterial({ color: 0x110c0b }),
    );
    recess.position.set(0, 2.4, 0.25);
    disposables.push(recess.geometry, recess.material as THREE.Material);
    ag.add(pL, pR, lintel, recess);

    // Portcullis iron bars
    for (let bx = -1.6; bx <= 1.61; bx += 0.64) {
      const bar = new THREE.Mesh(archBarGeo, propIronMat);
      bar.position.set(bx, 2.55, 0.55);
      ag.add(bar);
    }
    for (const cy of [1.4, 2.8, 4.0]) {
      const cbar = new THREE.Mesh(archCrossBarGeo, propIronMat);
      cbar.position.set(0, cy, 0.55);
      ag.add(cbar);
    }
    // Flanking warm wall sconces on archway pillars
    for (const sx of [-2.55, 2.55]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.34), propIronMat);
      bracket.position.set(sx, 3.1, 1.04);
      const glow = new THREE.Mesh(sconceGlowGeo, lanternGlassMat);
      glow.position.set(sx, 3.4, 1.12);
      ag.add(bracket, glow);
      disposables.push(bracket.geometry);
    }
    // Heraldic crest plate above gate
    const crestMat = new THREE.MeshStandardMaterial({
      color: side === 'w' ? 0x2563eb : 0xb91c1c,
      roughness: 0.5,
      metalness: 0.3,
    });
    if (side === 'w') shieldMatsW.push(crestMat);
    else shieldMatsB.push(crestMat);
    const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 0.14, 6), crestMat);
    crest.rotation.x = Math.PI / 2;
    crest.position.set(0, 5.4, 1.12);
    ag.add(crest);
    disposables.push(crest.geometry, crestMat);
    group.add(ag);
  });

  // 2) Two Weapon Racks with crossed spears & heraldic shields on left/right flanks
  const rackPostGeo = new THREE.BoxGeometry(0.16, 1.55, 0.16);
  const rackBeamGeo = new THREE.BoxGeometry(2.1, 0.14, 0.18);
  const spearShaftGeo = new THREE.CylinderGeometry(0.032, 0.035, 2.35, 6);
  const spearTipGeo = new THREE.ConeGeometry(0.085, 0.32, 6);
  const shieldFaceGeo = new THREE.BoxGeometry(0.62, 0.78, 0.1);
  const rackConfigs: Array<[number, number, number, 'w' | 'b']> = [
    [-11.2, 0, Math.PI / 2, 'w'],
    [11.2, 0, -Math.PI / 2, 'b'],
  ];
  rackConfigs.forEach(([rx, rz, rotY, side]) => {
    const rg = new THREE.Group();
    rg.position.set(rx, 0, rz);
    rg.rotation.y = rotY;
    const pL = new THREE.Mesh(rackPostGeo, propWoodMat);
    pL.position.set(-0.92, 0.78, 0);
    pL.castShadow = true;
    const pR = new THREE.Mesh(rackPostGeo, propWoodMat);
    pR.position.set(0.92, 0.78, 0);
    pR.castShadow = true;
    const beamTop = new THREE.Mesh(rackBeamGeo, propWoodMat);
    beamTop.position.set(0, 1.38, 0);
    const beamLow = new THREE.Mesh(rackBeamGeo, propWoodMat);
    beamLow.position.set(0, 0.44, 0);
    rg.add(pL, pR, beamTop, beamLow);

    for (let i = -1; i <= 1; i++) {
      const spear = new THREE.Group();
      spear.position.set(i * 0.56, 1.24, 0.1);
      spear.rotation.z = i * 0.14;
      spear.rotation.x = -0.14;
      const shaft = new THREE.Mesh(spearShaftGeo, propWoodMat);
      const tip = new THREE.Mesh(spearTipGeo, propIronMat);
      tip.position.y = 1.28;
      spear.add(shaft, tip);
      rg.add(spear);
    }

    const sMat = new THREE.MeshStandardMaterial({
      color: side === 'w' ? 0x2563eb : 0xb91c1c,
      roughness: 0.45,
      metalness: 0.35,
    });
    if (side === 'w') shieldMatsW.push(sMat);
    else shieldMatsB.push(sMat);
    const shield = new THREE.Mesh(shieldFaceGeo, sMat);
    shield.position.set(0, 0.84, 0.24);
    shield.rotation.x = -0.18;
    shield.castShadow = true;
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), goldTrimMat);
    boss.position.set(0, 0.84, 0.31);
    rg.add(shield, boss);
    disposables.push(sMat, boss.geometry);
    group.add(rg);
  });

  // 3) Wooden Barrels & Supply Crates nestled beside courtyard pillars
  const barrelGeo = new THREE.CylinderGeometry(0.32, 0.3, 0.82, 10);
  const hoopGeo = new THREE.TorusGeometry(0.318, 0.024, 6, 12);
  const crateGeo = new THREE.BoxGeometry(0.76, 0.68, 0.76);
  const clusters: Array<{ x: number; z: number; rot: number }> = [
    { x: -10.4, z: -7.1, rot: 0.4 },
    { x: 10.4, z: -7.1, rot: -0.5 },
    { x: -10.4, z: 7.1, rot: 0.8 },
    { x: 10.4, z: 7.1, rot: -0.9 },
  ];
  clusters.forEach(({ x, z, rot }) => {
    const cg = new THREE.Group();
    cg.position.set(x, 0, z);
    cg.rotation.y = rot;
    const barrel = new THREE.Mesh(barrelGeo, propWoodMat);
    barrel.position.set(-0.42, 0.41, 0.28);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    const h1 = new THREE.Mesh(hoopGeo, propIronMat);
    h1.rotation.x = Math.PI / 2;
    h1.position.set(-0.42, 0.22, 0.28);
    const h2 = h1.clone();
    h2.position.y = 0.62;
    const crate = new THREE.Mesh(crateGeo, propWoodMat);
    crate.position.set(0.38, 0.34, -0.2);
    crate.rotation.y = 0.22;
    crate.castShadow = true;
    crate.receiveShadow = true;
    cg.add(barrel, h1, h2, crate);
    group.add(cg);
  });

  // 4) Four Standing Courtyard Pennant Poles with waving swallowtail banners
  const poleGeo = new THREE.CylinderGeometry(0.055, 0.07, 4.9, 8);
  const finialGeo = new THREE.ConeGeometry(0.11, 0.34, 6);
  const pennantGeo = new THREE.PlaneGeometry(1.38, 0.72, 6, 1);
  const pennantSpecs: Array<[number, number, 'w' | 'b', number]> = [
    [-8.6, -9.8, 'b', 0.35],
    [8.6, -9.8, 'b', -0.35],
    [-8.6, 9.8, 'w', -0.35],
    [8.6, 9.8, 'w', 0.35],
  ];
  pennantSpecs.forEach(([px, pz, side, rotY]) => {
    const pg = new THREE.Group();
    pg.position.set(px, 0, pz);
    pg.rotation.y = rotY;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.38, 8), trimMat);
    plinth.position.y = 0.19;
    plinth.castShadow = true;
    const pole = new THREE.Mesh(poleGeo, propIronMat);
    pole.position.y = 2.6;
    pole.castShadow = true;
    const finial = new THREE.Mesh(finialGeo, goldTrimMat);
    finial.position.y = 5.2;
    const pMat = new THREE.MeshStandardMaterial({
      color: side === 'w' ? 0x2563eb : 0xb91c1c,
      roughness: 0.78,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    if (side === 'w') bannerMatsW.push(pMat);
    else bannerMatsB.push(pMat);
    const cloth = new THREE.Mesh(pennantGeo, pMat);
    cloth.position.set(0.7, 4.45, 0);
    cloth.castShadow = true;
    pg.add(plinth, pole, finial, cloth);
    group.add(pg);
    pennantMeshes.push(cloth);
    disposables.push(plinth.geometry, pMat);
  });

  // 5) Four Low-Profile Stone Corner Lantern Bollards on outer board dais
  const bollardGeo = new THREE.BoxGeometry(0.46, 0.56, 0.46);
  const lanternBodyGeo = new THREE.BoxGeometry(0.28, 0.34, 0.28);
  const lanternCapGeo = new THREE.ConeGeometry(0.28, 0.2, 4);
  const bDist = BOARD_SIZE / 2 + 1.04;
  for (const [bx, bz] of [
    [-bDist, -bDist],
    [bDist, -bDist],
    [-bDist, bDist],
    [bDist, bDist],
  ]) {
    const bg = new THREE.Group();
    bg.position.set(bx, 0, bz);
    const base = new THREE.Mesh(bollardGeo, trimMat);
    base.position.y = 0.28;
    base.castShadow = true;
    const glass = new THREE.Mesh(lanternBodyGeo, lanternGlassMat);
    glass.position.y = 0.72;
    const roof = new THREE.Mesh(lanternCapGeo, propIronMat);
    roof.position.y = 0.99;
    roof.rotation.y = Math.PI / 4;
    bg.add(base, glass, roof);
    group.add(bg);
  }

  // 6) Ambient drifting golden atmospheric dust/firefly motes
  const moteCount = isLowQuality ? 28 : 68;
  const motePositions = new Float32Array(moteCount * 3);
  const motePhases = new Float32Array(moteCount);
  const moteBaseY = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 5.2 + Math.random() * 14.5;
    motePositions[i * 3] = Math.cos(angle) * radius;
    const by = 0.6 + Math.random() * 5.2;
    moteBaseY[i] = by;
    motePositions[i * 3 + 1] = by;
    motePositions[i * 3 + 2] = Math.sin(angle) * radius;
    motePhases[i] = Math.random() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    map: textures.glowSpriteMap,
    color: 0xffcf7a,
    size: isLowQuality ? 0.22 : 0.28,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'AmbientMotes';
  group.add(motes);

  disposables.push(
    wallMat,
    roofMat,
    wallSegGeo,
    merlonGeo,
    bannerGeo,
    hillGeo,
    hillMat,
    pillarGeo,
    capGeo,
    propWoodMat,
    propIronMat,
    lanternGlassMat,
    archPillarGeo,
    archLintelGeo,
    archBarGeo,
    archCrossBarGeo,
    sconceGlowGeo,
    rackPostGeo,
    rackBeamGeo,
    spearShaftGeo,
    spearTipGeo,
    shieldFaceGeo,
    barrelGeo,
    hoopGeo,
    crateGeo,
    poleGeo,
    finialGeo,
    pennantGeo,
    bollardGeo,
    lanternBodyGeo,
    lanternCapGeo,
    moteGeo,
    moteMat,
  );

  const applyTheme = (board: BoardTheme, arena: ArenaTheme, ring: RingPalette) => {
    // Board materials
    lightMat.color.setHex(board.lightTint);
    lightMat.roughness = board.lightRoughness;
    darkMat.color.setHex(board.darkTint);
    darkMat.roughness = board.darkRoughness;
    trimMat.color.setHex(board.borderColor);
    lowerStepMat.color.setHex(board.borderColor);
    goldTrimMat.color.setHex(board.trimGoldColor);
    groundMat.color.setHex(board.groundTint);
    hillMat.color.setHex(board.hillColor);

    // Arena sky & walls
    skyMat.uniforms.uTopColor.value.setHex(arena.skyTop);
    skyMat.uniforms.uMidColor.value.setHex(arena.skyMid);
    skyMat.uniforms.uHorizonColor.value.setHex(arena.skyHorizon);
    skyMat.uniforms.uCloudColor.value.set(arena.skyCloud[0], arena.skyCloud[1], arena.skyCloud[2]);
    skyMat.uniforms.uSunColor.value.set(arena.skySun[0], arena.skySun[1], arena.skySun[2]);
    wallMat.color.setHex(arena.wallTint);
    roofMat.color.setHex(arena.roofColor);

    // Torches & lanterns
    for (const t of torches) {
      t.light.color.setHex(arena.torchColor);
      t.intensityScale = arena.torchIntensityScale;
      (t.halo.material as THREE.SpriteMaterial).color.setHex(arena.torchColor);
    }
    lanternGlassMat.emissive.setHex(arena.torchColor);
    moteMat.color.setHex(arena.torchColor);

    // Heraldic banners & shields match custom team palette
    for (const m of bannerMatsW) m.color.setHex(ring.w.bannerHex);
    for (const m of bannerMatsB) m.color.setHex(ring.b.bannerHex);
    for (const m of shieldMatsW) m.color.setHex(ring.w.bannerHex);
    for (const m of shieldMatsB) m.color.setHex(ring.b.bannerHex);
  };

  const setKothMarkersVisible = (visible: boolean) => {
    for (const m of kothMarkers) m.visible = visible;
  };

  const update = (elapsed: number, _dt: number) => {
    for (const t of torches) {
      const flick =
        Math.sin(elapsed * 9.2 + t.phase) * 0.14 +
        Math.sin(elapsed * 21.7 + t.phase * 1.7) * 0.08;
      t.light.intensity = t.baseIntensity * t.intensityScale * (1 + flick);
      const sy = 0.94 + Math.sin(elapsed * 13.5 + t.phase) * 0.18;
      const sx = 0.92 + Math.cos(elapsed * 11.3 + t.phase) * 0.1;
      t.flame.scale.set(sx, sy, sx);
      t.flame.rotation.z = Math.sin(elapsed * 8.1 + t.phase) * 0.12;
      t.innerFlame.scale.set(0.95, 0.92 + Math.sin(elapsed * 16.4 + t.phase) * 0.14, 0.95);
    }
    for (let i = 0; i < banners.length; i++) {
      banners[i].rotation.x = 0.05 + Math.sin(elapsed * 2.1 + i * 1.3) * 0.06;
      banners[i].rotation.z = Math.cos(elapsed * 1.6 + i * 0.9) * 0.03;
    }
    for (let i = 0; i < pennantMeshes.length; i++) {
      pennantMeshes[i].rotation.y = Math.sin(elapsed * 2.8 + i * 1.7) * 0.14;
      pennantMeshes[i].rotation.z = Math.sin(elapsed * 2.1 + i * 0.9) * 0.035;
    }
    const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < moteCount; i++) {
      const ph = motePhases[i];
      arr[i * 3 + 1] = moteBaseY[i] + Math.sin(elapsed * 0.6 + ph) * 0.52;
      arr[i * 3] += Math.sin(elapsed * 0.25 + ph) * 0.002;
    }
    posAttr.needsUpdate = true;
  };

  return {
    group,
    squareMeshes,
    squareMap,
    highlightOverlays,
    kothMarkers,
    torches,
    banners,
    applyTheme,
    setKothMarkersVisible,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
