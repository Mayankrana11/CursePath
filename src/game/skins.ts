export type SkinId = 'default' | 'wraith' | 'crimson-ronin' | 'eclipse-sovereign';

export interface SkinDefinition {
  id: SkinId;
  name: string;
  tier: string;
  price: number;
  description: string;
  modelUrl: string;
  auraHex: number;
  accentCss: string;
  tone: 'violet' | 'cyan' | 'crimson' | 'gold';
}

export const SKIN_CATALOG: readonly SkinDefinition[] = [
  {
    id: 'default',
    name: 'Shadow Runner',
    tier: 'Starter',
    price: 0,
    description: 'Hooded alley fugitive cloaked in violet curse runes.',
    modelUrl: '/assets/models/runner.glb',
    auraHex: 0x9b4dff,
    accentCss: '#b97aff',
    tone: 'violet',
  },
  {
    id: 'wraith',
    name: 'Wraith Runner',
    tier: 'Rare',
    price: 1000,
    description: 'Tattered tactical hood, dark leather straps, and cyan seams.',
    modelUrl: '/assets/models/skin-1-wraith.glb',
    auraHex: 0x22f2ff,
    accentCss: '#38f2ff',
    tone: 'cyan',
  },
  {
    id: 'crimson-ronin',
    name: 'Crimson Ronin',
    tier: 'Epic',
    price: 5000,
    description: 'Layered samurai haori, horned oni mask, back katana, and crimson trim.',
    modelUrl: '/assets/models/skin-2-crimson-ronin.glb',
    auraHex: 0xff1c46,
    accentCss: '#ff3864',
    tone: 'crimson',
  },
  {
    id: 'eclipse-sovereign',
    name: 'Eclipse Sovereign',
    tier: 'Mythic',
    price: 10000,
    description: 'Royal cloak with floating shoulder sigils and fractured violet-gold core.',
    modelUrl: '/assets/models/skin-3-eclipse-sovereign.glb',
    auraHex: 0xffbe38,
    accentCss: '#ffc84a',
    tone: 'gold',
  },
] as const;

export function getSkinById(id: SkinId): SkinDefinition {
  return SKIN_CATALOG.find((s) => s.id === id) ?? SKIN_CATALOG[0];
}

export function isValidSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && SKIN_CATALOG.some((s) => s.id === value);
}
