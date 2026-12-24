export const LANDS = ['plain', 'desert', 'jungle', 'ancient', 'space', 'water'] as const;

export type Land = (typeof LANDS)[number];

export const LAND_HELP: Record<Land, string> = {
  plain: 'open country, only the hills of the loops',
  desert: 'dunes and cactus',
  jungle: 'broken hills, a river and trees',
  ancient: 'stepped mounds and standing stones',
  space: 'craters and stars',
  water: 'islands and waves',
};

export const landOf = (raw: unknown): Land => LANDS.find((l) => l === raw) ?? 'plain';

export type Theme = 'place' | Land;

export const THEMES: { id: Theme; name: string }[] = [
  { id: 'place', name: 'by place' },
  { id: 'plain', name: 'black and white' },
  ...LANDS.filter((l) => l !== 'plain').map((id) => ({ id, name: id })),
];

export const themeOf = (raw: unknown): Theme => THEMES.find((t) => t.id === raw)?.id ?? 'place';
