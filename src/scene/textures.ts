import * as THREE from 'three';

function hash2d(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export interface ProceduralTextureSet {
  lightTileMap: THREE.CanvasTexture;
  darkTileMap: THREE.CanvasTexture;
  tileBumpMap: THREE.CanvasTexture;
  tileRoughnessMap: THREE.CanvasTexture;
  cobbleMap: THREE.CanvasTexture;
  cobbleBumpMap: THREE.CanvasTexture;
  wallMap: THREE.CanvasTexture;
  wallBumpMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  glowSpriteMap: THREE.CanvasTexture;
  dispose: () => void;
}

function configureColor(tex: THREE.CanvasTexture, anisotropy: number, repeat = 1): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureData(tex: THREE.CanvasTexture, anisotropy: number, repeat = 1): THREE.CanvasTexture {
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function paintStoneTile(
  size: number,
  baseRgb: [number, number, number],
  veinRgb: [number, number, number],
  edgeRgb: [number, number, number],
  seed: number,
): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = `rgb(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]})`;
  ctx.fillRect(0, 0, size, size);

  // Broad mineral mottling
  for (let i = 0; i < 65; i++) {
    const x = hash2d(i, 1, seed) * size;
    const y = hash2d(i, 2, seed) * size;
    const r = 14 + hash2d(i, 3, seed) * 52;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    const bright = hash2d(i, 4, seed) > 0.45 ? 18 : -16;
    const cr = Math.max(0, Math.min(255, baseRgb[0] + bright));
    const cg = Math.max(0, Math.min(255, baseRgb[1] + bright));
    const cb = Math.max(0, Math.min(255, baseRgb[2] + bright));
    grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, 0.22)`);
    grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Subtle carved veins / fractures
  ctx.strokeStyle = `rgba(${veinRgb[0]}, ${veinRgb[1]}, ${veinRgb[2]}, 0.26)`;
  for (let v = 0; v < 7; v++) {
    let x = hash2d(v, 10, seed) * size;
    let y = hash2d(v, 11, seed) * size;
    ctx.lineWidth = 0.8 + hash2d(v, 12, seed) * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 7; s++) {
      x += (hash2d(v, 20 + s, seed) - 0.5) * 38;
      y += (hash2d(v, 30 + s, seed) - 0.5) * 38;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Fine mineral grain speckles
  for (let i = 0; i < 420; i++) {
    const x = hash2d(i, 50, seed) * size;
    const y = hash2d(i, 51, seed) * size;
    const d = hash2d(i, 52, seed) > 0.5 ? 24 : -24;
    const cr = Math.max(0, Math.min(255, baseRgb[0] + d));
    const cg = Math.max(0, Math.min(255, baseRgb[1] + d));
    const cb = Math.max(0, Math.min(255, baseRgb[2] + d));
    ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, 0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Chiseled chamfer border
  ctx.strokeStyle = `rgba(${edgeRgb[0]}, ${edgeRgb[1]}, ${edgeRgb[2]}, 0.55)`;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  return canvas;
}

function paintTileBump(size: number, seed: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = hash2d(i, 1, seed) * size;
    const y = hash2d(i, 2, seed) * size;
    const r = 4 + hash2d(i, 3, seed) * 20;
    const v = 135 + Math.floor(hash2d(i, 4, seed) * 55);
    ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Recessed tile seam bevel
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);
  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = 3;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  // Micro cracks
  ctx.strokeStyle = 'rgba(50,50,50,0.45)';
  for (let v = 0; v < 5; v++) {
    let x = hash2d(v, 70, seed) * size;
    let y = hash2d(v, 71, seed) * size;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (hash2d(v, 80 + s, seed) - 0.5) * 34;
      y += (hash2d(v, 90 + s, seed) - 0.5) * 34;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return canvas;
}

function paintTileRoughness(size: number, seed: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 120; i++) {
    const x = hash2d(i, 12, seed) * size;
    const y = hash2d(i, 13, seed) * size;
    const r = 10 + hash2d(i, 14, seed) * 36;
    const v = 175 + Math.floor(hash2d(i, 15, seed) * 60);
    ctx.fillStyle = `rgba(${v},${v},${v},0.3)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#ececec';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, size - 12, size - 12);
  return canvas;
}

function paintCobble(size: number, isBump: boolean): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = isBump ? '#2e2e2e' : '#3b332d';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 6;
    const colW = size / cols;
    const offset = r % 2 === 0 ? 0 : colW * 0.5;
    for (let c = -1; c <= cols; c++) {
      const seed = r * 31 + c * 17 + 7;
      const x = c * colW + offset + 3;
      const y = r * rowH + 3;
      const w = colW - 6;
      const h = rowH - 6;
      if (isBump) {
        const v = 155 + Math.floor(hash2d(c + 5, r + 5, seed) * 70);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
      } else {
        const tone = 82 + Math.floor(hash2d(c + 5, r + 5, seed) * 44);
        const warm = Math.floor(hash2d(c + 2, r + 9, seed) * 14);
        const moss = hash2d(c + 11, r + 3, seed) > 0.85 ? 14 : 0;
        ctx.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.6) + moss}, ${tone - 4})`;
      }
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();

      if (!isBump) {
        ctx.strokeStyle = 'rgba(255,240,220,0.08)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }
  return canvas;
}

function paintWallAshlar(size: number, isBump: boolean): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = isBump ? '#323232' : '#4a4038';
  ctx.fillRect(0, 0, size, size);
  const rows = 6;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = size / cols;
    const offset = r % 2 === 0 ? 0 : colW * 0.5;
    for (let c = -1; c <= cols; c++) {
      const seed = r * 41 + c * 19 + 101;
      const x = c * colW + offset + 3;
      const y = r * rowH + 3;
      const w = colW - 6;
      const h = rowH - 6;
      if (isBump) {
        const v = 165 + Math.floor(hash2d(c + 3, r + 7, seed) * 60);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
      } else {
        const t = 104 + Math.floor(hash2d(c + 3, r + 7, seed) * 34);
        const wrm = Math.floor(hash2d(c + 8, r + 1, seed) * 14);
        ctx.fillStyle = `rgb(${t + wrm}, ${t + Math.floor(wrm * 0.55)}, ${t - 5})`;
      }
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.fill();
    }
  }
  return canvas;
}

function paintContactShadow(size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function paintGlowSprite(size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,235,190,0.85)');
  g.addColorStop(0.65, 'rgba(255,170,80,0.28)');
  g.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  const lightTileMap = configureColor(
    new THREE.CanvasTexture(paintStoneTile(256, [178, 160, 136], [126, 110, 90], [112, 96, 78], 11)),
    anisotropy,
  );
  const darkTileMap = configureColor(
    new THREE.CanvasTexture(paintStoneTile(256, [66, 61, 60], [42, 38, 36], [34, 31, 30], 29)),
    anisotropy,
  );
  const tileBumpMap = configureData(new THREE.CanvasTexture(paintTileBump(256, 47)), anisotropy);
  const tileRoughnessMap = configureData(new THREE.CanvasTexture(paintTileRoughness(256, 61)), anisotropy);

  const cobbleMap = configureColor(new THREE.CanvasTexture(paintCobble(512, false)), anisotropy, 6);
  const cobbleBumpMap = configureData(new THREE.CanvasTexture(paintCobble(512, true)), anisotropy, 6);

  const wallMap = configureColor(new THREE.CanvasTexture(paintWallAshlar(512, false)), anisotropy, 3);
  const wallBumpMap = configureData(new THREE.CanvasTexture(paintWallAshlar(512, true)), anisotropy, 3);

  const contactShadowMap = configureColor(new THREE.CanvasTexture(paintContactShadow(128)), anisotropy);
  const glowSpriteMap = configureColor(new THREE.CanvasTexture(paintGlowSprite(128)), anisotropy);

  return {
    lightTileMap,
    darkTileMap,
    tileBumpMap,
    tileRoughnessMap,
    cobbleMap,
    cobbleBumpMap,
    wallMap,
    wallBumpMap,
    contactShadowMap,
    glowSpriteMap,
    dispose: () => {
      lightTileMap.dispose();
      darkTileMap.dispose();
      tileBumpMap.dispose();
      tileRoughnessMap.dispose();
      cobbleMap.dispose();
      cobbleBumpMap.dispose();
      wallMap.dispose();
      wallBumpMap.dispose();
      contactShadowMap.dispose();
      glowSpriteMap.dispose();
    },
  };
}
