import type { PieceType } from './types';

/**
 * Single source of truth for all 3D character model URLs, piece scales,
 * visible weapon allowlists, and combat styles.
 * Swap any URL below to use your own GLB models.
 */
export const ADVENTURERS_BASE_URL =
  'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/main/addons/kaykit_character_pack_adventures/Characters/gltf/';

export const SKELETONS_BASE_URL =
  'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0/main/addons/kaykit_character_pack_skeletons/Characters/gltf/';

export type AttackStyle = 'melee' | 'spin' | 'spell' | 'dual';

export type ProceduralWeaponType =
  | 'bone_dagger'
  | 'obsidian_axe'
  | 'twin_blades'
  | 'necrotic_staff'
  | 'dark_greatsword';

export interface PieceModelSpec {
  id: string;
  url: string;
  scale: number;
  attackStyle: AttackStyle;
  /** Exact mesh names to keep visible among optional weapon/shield meshes. */
  showWeaponMeshes: string[];
  /** Mesh name substrings that count as optional weapons/shields to filter. */
  weaponFilterKeywords: string[];
  /** If true, renders an ornate gold crown anchored above the unit's head. */
  hasCrown: boolean;
  /** Optional procedural weapon attachment for models without bundled weapons. */
  proceduralWeapon?: ProceduralWeaponType;
  /** Optional shield attachment for models without bundled shields. */
  proceduralShield?: boolean;
  /** Floating icon glyph shown above piece for instant board readability. */
  iconGlyph: string;
  label: string;
}

export const PIECE_TEAM_COLORS = {
  w: {
    ringHex: 0x3b82f6,
    ringEmissive: 0x1d4ed8,
    accentHex: 0x93c5fd,
    spellHex: 0x60a5fa,
    badgeBg: '#1e3a5f',
    badgeBorder: '#93c5fd',
    badgeText: '#f8fafc',
  },
  b: {
    ringHex: 0xd9462f,
    ringEmissive: 0x991b1b,
    accentHex: 0xfca5a5,
    spellHex: 0xc084fc,
    badgeBg: '#3b1518',
    badgeBorder: '#f87171',
    badgeText: '#fef2f2',
  },
} as const;

const ADVENTURE_WEAPON_KEYWORDS = [
  'knife',
  'crossbow',
  'throwable',
  'axe',
  'shield',
  'mug',
  'spellbook',
  'wand',
  'staff',
  'sword',
];

export const MODEL_CONFIG: Record<'w' | 'b', Record<PieceType, PieceModelSpec>> = {
  w: {
    p: {
      id: 'w_p',
      url: `${ADVENTURERS_BASE_URL}Rogue_Hooded.glb`,
      scale: 0.36,
      attackStyle: 'melee',
      showWeaponMeshes: ['Knife'],
      weaponFilterKeywords: ADVENTURE_WEAPON_KEYWORDS,
      hasCrown: false,
      iconGlyph: '♙',
      label: 'Scout',
    },
    r: {
      id: 'w_r',
      url: `${ADVENTURERS_BASE_URL}Barbarian.glb`,
      scale: 0.44,
      attackStyle: 'spin',
      showWeaponMeshes: ['2H_Axe'],
      weaponFilterKeywords: ADVENTURE_WEAPON_KEYWORDS,
      hasCrown: false,
      iconGlyph: '♖',
      label: 'Berserker',
    },
    n: {
      id: 'w_n',
      url: `${ADVENTURERS_BASE_URL}Rogue.glb`,
      scale: 0.42,
      attackStyle: 'dual',
      showWeaponMeshes: ['Knife', 'Knife_Offhand'],
      weaponFilterKeywords: ADVENTURE_WEAPON_KEYWORDS,
      hasCrown: false,
      iconGlyph: '♘',
      label: 'Duelist',
    },
    b: {
      id: 'w_b',
      url: `${ADVENTURERS_BASE_URL}Mage.glb`,
      scale: 0.44,
      attackStyle: 'spell',
      showWeaponMeshes: ['1H_Wand', 'Spellbook_open'],
      weaponFilterKeywords: ADVENTURE_WEAPON_KEYWORDS,
      hasCrown: false,
      iconGlyph: '♗',
      label: 'Arcanist',
    },
    q: {
      id: 'w_q',
      url: `${ADVENTURERS_BASE_URL}Mage.glb`,
      scale: 0.52,
      attackStyle: 'spell',
      showWeaponMeshes: ['2H_Staff'],
      weaponFilterKeywords: ADVENTURE_WEAPON_KEYWORDS,
      hasCrown: true,
      iconGlyph: '♕',
      label: 'Archmage',
    },
    k: {
      id: 'w_k',
      url: `${ADVENTURERS_BASE_URL}Knight.glb`,
      scale: 0.56,
      attackStyle: 'melee',
      showWeaponMeshes: ['1H_Sword', 'Badge_Shield'],
      weaponFilterKeywords: ADVENTURE_WEAPON_KEYWORDS,
      hasCrown: true,
      iconGlyph: '♔',
      label: 'Sovereign',
    },
  },
  b: {
    p: {
      id: 'b_p',
      url: `${SKELETONS_BASE_URL}Skeleton_Minion.glb`,
      scale: 0.36,
      attackStyle: 'melee',
      showWeaponMeshes: [],
      weaponFilterKeywords: [],
      hasCrown: false,
      proceduralWeapon: 'bone_dagger',
      iconGlyph: '♟',
      label: 'Thrall',
    },
    r: {
      id: 'b_r',
      url: `${SKELETONS_BASE_URL}Skeleton_Warrior.glb`,
      scale: 0.44,
      attackStyle: 'spin',
      showWeaponMeshes: [],
      weaponFilterKeywords: [],
      hasCrown: false,
      proceduralWeapon: 'obsidian_axe',
      iconGlyph: '♜',
      label: 'Ravager',
    },
    n: {
      id: 'b_n',
      url: `${SKELETONS_BASE_URL}Skeleton_Rogue.glb`,
      scale: 0.42,
      attackStyle: 'dual',
      showWeaponMeshes: [],
      weaponFilterKeywords: [],
      hasCrown: false,
      proceduralWeapon: 'twin_blades',
      iconGlyph: '♞',
      label: 'Shade',
    },
    b: {
      id: 'b_b',
      url: `${SKELETONS_BASE_URL}Skeleton_Mage.glb`,
      scale: 0.44,
      attackStyle: 'spell',
      showWeaponMeshes: [],
      weaponFilterKeywords: [],
      hasCrown: false,
      proceduralWeapon: 'necrotic_staff',
      iconGlyph: '♝',
      label: 'Warlock',
    },
    q: {
      id: 'b_q',
      url: `${SKELETONS_BASE_URL}Skeleton_Mage.glb`,
      scale: 0.52,
      attackStyle: 'spell',
      showWeaponMeshes: [],
      weaponFilterKeywords: [],
      hasCrown: true,
      proceduralWeapon: 'necrotic_staff',
      iconGlyph: '♛',
      label: 'Lich Queen',
    },
    k: {
      id: 'b_k',
      url: `${SKELETONS_BASE_URL}Skeleton_Warrior.glb`,
      scale: 0.56,
      attackStyle: 'melee',
      showWeaponMeshes: [],
      weaponFilterKeywords: [],
      hasCrown: true,
      proceduralWeapon: 'dark_greatsword',
      proceduralShield: true,
      iconGlyph: '♚',
      label: 'Dread King',
    },
  },
};

export const ANIMATION_CANDIDATES = {
  idle: ['Idle', 'Idle_Combat', 'Idle_B', 'Unarmed_Idle'],
  walk: ['Walking_A', 'Walking_B', 'Walking_D_Skeletons', 'Running_A'],
  melee: [
    '1H_Melee_Attack_Slice_Diagonal',
    '1H_Melee_Attack_Chop',
    '1H_Melee_Attack_Slice_Horizontal',
    '1H_Melee_Attack_Stab',
  ],
  spin: ['2H_Melee_Attack_Spin', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Chop'],
  dual: ['Dualwield_Melee_Attack_Chop', 'Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Stab'],
  spell: ['Spellcast_Shoot', 'Spellcast_Long', 'Spellcasting', 'Spellcast_Raise'],
  block: ['Block', 'Blocking', 'Block_Hit', 'Dodge_Backward'],
  hit: ['Hit_A', 'Hit_B'],
  death: ['Death_A', 'Death_B', 'Death_C_Skeletons'],
  cheer: ['Cheer', 'Taunt', 'Spellcast_Raise'],
} as const;

export type AnimationRole = keyof typeof ANIMATION_CANDIDATES;

export function getUniqueModelUrls(): string[] {
  const urls = new Set<string>();
  (['w', 'b'] as const).forEach((color) => {
    (['p', 'r', 'n', 'b', 'q', 'k'] as PieceType[]).forEach((piece) => {
      urls.add(MODEL_CONFIG[color][piece].url);
    });
  });
  return Array.from(urls);
}
