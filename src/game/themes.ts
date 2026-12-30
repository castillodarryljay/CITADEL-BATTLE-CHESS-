import {
  ADVENTURERS_BASE_URL,
  MODEL_CONFIG,
  SKELETONS_BASE_URL,
  type PieceModelSpec,
} from './modelConfig';
import type {
  ArenaThemeId,
  ArmyPresetId,
  BoardThemeId,
  CustomizationSettings,
  PieceColor,
  PieceType,
  RingPaletteId,
} from './types';

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  swatchLight: string;
  swatchDark: string;
  lightTint: number;
  darkTint: number;
  lightRoughness: number;
  darkRoughness: number;
  borderColor: number;
  trimGoldColor: number;
  groundTint: number;
  hillColor: number;
}

export interface ArenaTheme {
  id: ArenaThemeId;
  name: string;
  swatchTop: string;
  swatchHorizon: string;
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  skyCloud: [number, number, number];
  skySun: [number, number, number];
  fogColor: number;
  fogDensity: number;
  background: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
  wallTint: number;
  roofColor: number;
  torchColor: number;
  torchIntensityScale: number;
}

export interface RingPalette {
  id: RingPaletteId;
  name: string;
  w: {
    ringHex: number;
    ringEmissive: number;
    accentHex: number;
    spellHex: number;
    plinthHex: number;
    badgeBg: string;
    badgeBorder: string;
    badgeText: string;
    bannerHex: number;
  };
  b: {
    ringHex: number;
    ringEmissive: number;
    accentHex: number;
    spellHex: number;
    plinthHex: number;
    badgeBg: string;
    badgeBorder: string;
    badgeText: string;
    bannerHex: number;
  };
}

export interface ArmyPreset {
  id: ArmyPresetId;
  name: string;
  description: string;
  whiteLabel: string;
  blackLabel: string;
  swatchW: string;
  swatchB: string;
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'stone',
    name: 'Citadel Stone',
    swatchLight: '#c7baa8',
    swatchDark: '#5b5452',
    lightTint: 0xd9cdbd,
    darkTint: 0x99928f,
    lightRoughness: 0.88,
    darkRoughness: 0.84,
    borderColor: 0x403832,
    trimGoldColor: 0xb68a3e,
    groundTint: 0x6f5e55,
    hillColor: 0x332829,
  },
  {
    id: 'marble',
    name: 'Royal Marble',
    swatchLight: '#d8dee4',
    swatchDark: '#3f4f61',
    lightTint: 0xd9e0e6,
    darkTint: 0x5c7288,
    lightRoughness: 0.62,
    darkRoughness: 0.58,
    borderColor: 0x2c3440,
    trimGoldColor: 0xc9a959,
    groundTint: 0x5b616b,
    hillColor: 0x232933,
  },
  {
    id: 'emerald',
    name: 'Jade Courtyard',
    swatchLight: '#cbd3c2',
    swatchDark: '#2e5948',
    lightTint: 0xd2d8c7,
    darkTint: 0x4d7e67,
    lightRoughness: 0.82,
    darkRoughness: 0.74,
    borderColor: 0x2e3b31,
    trimGoldColor: 0xb89648,
    groundTint: 0x4e5c4a,
    hillColor: 0x1f2b22,
  },
  {
    id: 'obsidian',
    name: 'Obsidian Keep',
    swatchLight: '#9f9893',
    swatchDark: '#2b2829',
    lightTint: 0xa69f99,
    darkTint: 0x484244,
    lightRoughness: 0.76,
    darkRoughness: 0.64,
    borderColor: 0x1f1c1d,
    trimGoldColor: 0xc28a38,
    groundTint: 0x443b39,
    hillColor: 0x1b1718,
  },
  {
    id: 'narra',
    name: 'Narra & Bamboo',
    swatchLight: '#d2b48c',
    swatchDark: '#6b3e26',
    lightTint: 0xdec29c,
    darkTint: 0x8f5b3a,
    lightRoughness: 0.78,
    darkRoughness: 0.72,
    borderColor: 0x3b2214,
    trimGoldColor: 0xc59a4a,
    groundTint: 0x614b3c,
    hillColor: 0x2a1f18,
  },
];

export const ARENA_THEMES: ArenaTheme[] = [
  {
    id: 'sunset',
    name: 'Sunset Citadel',
    swatchTop: '#181c36',
    swatchHorizon: '#e68449',
    skyTop: 0x181c36,
    skyMid: 0x6d3b4c,
    skyHorizon: 0xe68449,
    skyCloud: [0.86, 0.58, 0.40],
    skySun: [0.95, 0.62, 0.30],
    fogColor: 0x462c2d,
    fogDensity: 0.019,
    background: 0x2d1f26,
    hemiSky: 0xdc9d78,
    hemiGround: 0x221d36,
    hemiIntensity: 0.54,
    keyColor: 0xffb884,
    keyIntensity: 1.48,
    rimColor: 0x6c9ae8,
    rimIntensity: 0.42,
    wallTint: 0x6f5d54,
    roofColor: 0x261d24,
    torchColor: 0xff8a32,
    torchIntensityScale: 1.0,
  },
  {
    id: 'moonlit',
    name: 'Moonlit Fortress',
    swatchTop: '#0b1426',
    swatchHorizon: '#3c587c',
    skyTop: 0x0b1426,
    skyMid: 0x1f314d,
    skyHorizon: 0x4b6a8e,
    skyCloud: [0.35, 0.45, 0.62],
    skySun: [0.65, 0.78, 0.95],
    fogColor: 0x1b2638,
    fogDensity: 0.02,
    background: 0x121a28,
    hemiSky: 0x8fb2de,
    hemiGround: 0x161b2a,
    hemiIntensity: 0.56,
    keyColor: 0xc2d8f5,
    keyIntensity: 1.38,
    rimColor: 0x6d89c8,
    rimIntensity: 0.46,
    wallTint: 0x4e5968,
    roofColor: 0x1a2230,
    torchColor: 0xff9b48,
    torchIntensityScale: 1.12,
  },
  {
    id: 'emerald',
    name: 'Emerald Valley',
    swatchTop: '#162f33',
    swatchHorizon: '#7db08c',
    skyTop: 0x1b3a3f,
    skyMid: 0x3b6e68,
    skyHorizon: 0x8cb898,
    skyCloud: [0.72, 0.84, 0.74],
    skySun: [0.92, 0.9, 0.68],
    fogColor: 0x2d433b,
    fogDensity: 0.017,
    background: 0x1f312b,
    hemiSky: 0x9dc9ad,
    hemiGround: 0x243025,
    hemiIntensity: 0.6,
    keyColor: 0xffe4b8,
    keyIntensity: 1.44,
    rimColor: 0x67b89c,
    rimIntensity: 0.38,
    wallTint: 0x606b5c,
    roofColor: 0x1d2e26,
    torchColor: 0xffa042,
    torchIntensityScale: 0.86,
  },
  {
    id: 'volcanic',
    name: 'Volcanic Keep',
    swatchTop: '#1a0c0e',
    swatchHorizon: '#9e361c',
    skyTop: 0x170b0d,
    skyMid: 0x4d1d1c,
    skyHorizon: 0xa84222,
    skyCloud: [0.68, 0.28, 0.18],
    skySun: [0.95, 0.45, 0.2],
    fogColor: 0x2e1513,
    fogDensity: 0.022,
    background: 0x1c0d0c,
    hemiSky: 0xc97658,
    hemiGround: 0x1c0f10,
    hemiIntensity: 0.5,
    keyColor: 0xff9a66,
    keyIntensity: 1.45,
    rimColor: 0xc24838,
    rimIntensity: 0.42,
    wallTint: 0x4a3b38,
    roofColor: 0x1e1415,
    torchColor: 0xff6224,
    torchIntensityScale: 1.15,
  },
  {
    id: 'celestial',
    name: 'Celestial Dusk',
    swatchTop: '#1d1638',
    swatchHorizon: '#b876a8',
    skyTop: 0x1c1438,
    skyMid: 0x4e356d,
    skyHorizon: 0xb678a3,
    skyCloud: [0.78, 0.58, 0.78],
    skySun: [0.95, 0.75, 0.9],
    fogColor: 0x352542,
    fogDensity: 0.018,
    background: 0x22172c,
    hemiSky: 0xb99fd4,
    hemiGround: 0x1f1930,
    hemiIntensity: 0.56,
    keyColor: 0xffcbe2,
    keyIntensity: 1.42,
    rimColor: 0x7b98f0,
    rimIntensity: 0.45,
    wallTint: 0x5c5368,
    roofColor: 0x231b30,
    torchColor: 0xd98cff,
    torchIntensityScale: 0.96,
  },
];

export const RING_PALETTES: RingPalette[] = [
  {
    id: 'cobalt_crimson',
    name: 'Cobalt vs Crimson',
    w: {
      ringHex: 0x3b82f6,
      ringEmissive: 0x1d4ed8,
      accentHex: 0x93c5fd,
      spellHex: 0x60a5fa,
      plinthHex: 0x24344c,
      badgeBg: '#1e3a5f',
      badgeBorder: '#93c5fd',
      badgeText: '#f8fafc',
      bannerHex: 0x2563eb,
    },
    b: {
      ringHex: 0xd9462f,
      ringEmissive: 0x991b1b,
      accentHex: 0xfca5a5,
      spellHex: 0xc084fc,
      plinthHex: 0x2d1619,
      badgeBg: '#3b1518',
      badgeBorder: '#f87171',
      badgeText: '#fef2f2',
      bannerHex: 0xb91c1c,
    },
  },
  {
    id: 'gold_violet',
    name: 'Gold vs Amethyst',
    w: {
      ringHex: 0xd9a13b,
      ringEmissive: 0x854d0e,
      accentHex: 0xfde68a,
      spellHex: 0xfbbf24,
      plinthHex: 0x3b2e16,
      badgeBg: '#3f2e12',
      badgeBorder: '#fcd34d',
      badgeText: '#fef9c3',
      bannerHex: 0xb47b1e,
    },
    b: {
      ringHex: 0x9333ea,
      ringEmissive: 0x581c87,
      accentHex: 0xd8b4fe,
      spellHex: 0xc084fc,
      plinthHex: 0x261736,
      badgeBg: '#2e1640',
      badgeBorder: '#c084fc',
      badgeText: '#f3e8ff',
      bannerHex: 0x7e22ce,
    },
  },
  {
    id: 'jade_amber',
    name: 'Jade vs Ember',
    w: {
      ringHex: 0x10b981,
      ringEmissive: 0x065f46,
      accentHex: 0x6ee7b7,
      spellHex: 0x34d399,
      plinthHex: 0x163329,
      badgeBg: '#12362a',
      badgeBorder: '#6ee7b7',
      badgeText: '#ecfdf5',
      bannerHex: 0x059669,
    },
    b: {
      ringHex: 0xea580c,
      ringEmissive: 0x9a3412,
      accentHex: 0xfdba74,
      spellHex: 0xfb923c,
      plinthHex: 0x381e12,
      badgeBg: '#3b1c0f',
      badgeBorder: '#fb923c',
      badgeText: '#fff7ed',
      bannerHex: 0xc2410c,
    },
  },
  {
    id: 'cyan_rose',
    name: 'Frost vs Rose',
    w: {
      ringHex: 0x06b6d4,
      ringEmissive: 0x155e75,
      accentHex: 0x67e8f9,
      spellHex: 0x22d3ee,
      plinthHex: 0x16313a,
      badgeBg: '#113038',
      badgeBorder: '#67e8f9',
      badgeText: '#ecfeff',
      bannerHex: 0x0891b2,
    },
    b: {
      ringHex: 0xe11d48,
      ringEmissive: 0x881337,
      accentHex: 0xfda4af,
      spellHex: 0xf43f5e,
      plinthHex: 0x361420,
      badgeBg: '#3b1220',
      badgeBorder: '#fb7185',
      badgeText: '#fff1f2',
      bannerHex: 0xbe123c,
    },
  },
  {
    id: 'ivory_ebony',
    name: 'Ivory vs Shadow',
    w: {
      ringHex: 0xd6d3d1,
      ringEmissive: 0x57534e,
      accentHex: 0xf5f5f4,
      spellHex: 0xe7e5e4,
      plinthHex: 0x363331,
      badgeBg: '#2e2b29',
      badgeBorder: '#e7e5e4',
      badgeText: '#fafaf9',
      bannerHex: 0x78716c,
    },
    b: {
      ringHex: 0xb91c1c,
      ringEmissive: 0x7f1d1d,
      accentHex: 0xf87171,
      spellHex: 0xef4444,
      plinthHex: 0x1c1415,
      badgeBg: '#1f1415',
      badgeBorder: '#ef4444',
      badgeText: '#fee2e2',
      bannerHex: 0x7f1d1d,
    },
  },
];

export const ARMY_PRESETS: ArmyPreset[] = [
  {
    id: 'classic',
    name: 'Classic Citadel',
    description: 'Adventurers vs Skeletons',
    whiteLabel: 'Adventurers',
    blackLabel: 'Skeletons',
    swatchW: '#3b82f6',
    swatchB: '#d9462f',
  },
  {
    id: 'swapped',
    name: 'Reversed Factions',
    description: 'Skeletons vs Adventurers',
    whiteLabel: 'Skeletons',
    blackLabel: 'Adventurers',
    swatchW: '#d9462f',
    swatchB: '#3b82f6',
  },
  {
    id: 'knights',
    name: 'Order of Knights',
    description: 'Heavy armored vanguard',
    whiteLabel: 'Royal Order',
    blackLabel: 'Dread Legion',
    swatchW: '#d9a13b',
    swatchB: '#52525b',
  },
  {
    id: 'arcane',
    name: 'Arcane Guild',
    description: 'Spellcasters lead the line',
    whiteLabel: 'Archmages',
    blackLabel: 'Lich Coven',
    swatchW: '#06b6d4',
    swatchB: '#9333ea',
  },
  {
    id: 'raiders',
    name: 'Warband Clash',
    description: 'Barbarians & Rogues',
    whiteLabel: 'Warband',
    blackLabel: 'Bone Raiders',
    swatchW: '#10b981',
    swatchB: '#ea580c',
  },
];

export const DEFAULT_CUSTOMIZATION: CustomizationSettings = {
  boardThemeId: 'stone',
  arenaThemeId: 'sunset',
  armyPresetId: 'classic',
  ringPaletteId: 'cobalt_crimson',
  knightMountStyle: 'auto',
  damaPieceStyle: 'characters',
};

export function getBoardTheme(id: BoardThemeId): BoardTheme {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}

export function getArenaTheme(id: ArenaThemeId): ArenaTheme {
  return ARENA_THEMES.find((t) => t.id === id) ?? ARENA_THEMES[0];
}

export function getRingPalette(id: RingPaletteId): RingPalette {
  return RING_PALETTES.find((p) => p.id === id) ?? RING_PALETTES[0];
}

export function getArmyPreset(id: ArmyPresetId): ArmyPreset {
  return ARMY_PRESETS.find((a) => a.id === id) ?? ARMY_PRESETS[0];
}

/**
 * Resolves the 3D piece model spec for a given color, type, and army preset.
 * Uses only the 9 pre-cached KayKit GLBs so customization works 100% offline.
 */
export function resolvePieceSpec(
  color: PieceColor,
  type: PieceType,
  presetId: ArmyPresetId,
): PieceModelSpec {
  const baseSide: PieceColor = presetId === 'swapped' ? (color === 'w' ? 'b' : 'w') : color;
  const spec = { ...MODEL_CONFIG[baseSide][type] };

  if (presetId === 'knights') {
    if (color === 'w' && (type === 'p' || type === 'r')) {
      spec.url = `${ADVENTURERS_BASE_URL}Knight.glb`;
      spec.showWeaponMeshes = type === 'p' ? ['1H_Sword'] : ['1H_Sword', 'Badge_Shield'];
      spec.scale = type === 'p' ? 0.37 : 0.45;
    } else if (color === 'b' && (type === 'p' || type === 'r')) {
      spec.url = `${SKELETONS_BASE_URL}Skeleton_Warrior.glb`;
      spec.proceduralWeapon = type === 'p' ? 'bone_dagger' : 'dark_greatsword';
      spec.proceduralShield = type === 'r';
    }
  } else if (presetId === 'arcane') {
    if (color === 'w' && (type === 'p' || type === 'b' || type === 'q')) {
      spec.url = `${ADVENTURERS_BASE_URL}Mage.glb`;
      spec.showWeaponMeshes = type === 'p' ? ['1H_Wand'] : type === 'b' ? ['1H_Wand', 'Spellbook_open'] : ['2H_Staff'];
      spec.attackStyle = 'spell';
    } else if (color === 'b' && (type === 'p' || type === 'b' || type === 'q')) {
      spec.url = `${SKELETONS_BASE_URL}Skeleton_Mage.glb`;
      spec.proceduralWeapon = 'necrotic_staff';
      spec.attackStyle = 'spell';
    }
  } else if (presetId === 'raiders') {
    if (color === 'w' && type === 'p') {
      spec.url = `${ADVENTURERS_BASE_URL}Barbarian.glb`;
      spec.showWeaponMeshes = ['1H_Axe'];
      spec.scale = 0.37;
    } else if (color === 'w' && type === 'r') {
      spec.url = `${ADVENTURERS_BASE_URL}Barbarian.glb`;
      spec.showWeaponMeshes = ['2H_Axe'];
      spec.scale = 0.46;
    } else if (color === 'b' && type === 'p') {
      spec.url = `${SKELETONS_BASE_URL}Skeleton_Rogue.glb`;
      spec.proceduralWeapon = 'bone_dagger';
    } else if (color === 'b' && type === 'r') {
      spec.url = `${SKELETONS_BASE_URL}Skeleton_Warrior.glb`;
      spec.proceduralWeapon = 'obsidian_axe';
    }
  }

  return spec;
}
