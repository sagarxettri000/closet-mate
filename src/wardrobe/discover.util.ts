export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface StyleIdeaSource {
  id: number;
  name?: string | null;
  category: string;
  color?: string | null;
  archived?: boolean;
  photo?: { fileName?: string | null } | null;
}

export interface StyleIdeaWeather {
  minimumCelsius: number;
  maximumCelsius: number;
  precipitationProbability: number;
}

export interface StyleIdeaItem {
  id: number;
  name: string;
  category: string;
  photo: string | null;
}

export interface StyleIdea {
  items: StyleIdeaItem[];
  garmentIds: string;
}

const OUTFIT_CATEGORY_GROUPS: Record<string, string> = {
  tops: 'tops',
  't-shirts': 'tops',
  shirts: 'tops',
  sweaters: 'tops',
  sweatshirts: 'tops',
  hoodies: 'tops',
  'tracksuits-activewear': 'tops',
  bottoms: 'bottoms',
  jeans: 'bottoms',
  'pants-trousers': 'bottoms',
  'joggers-sweatpants': 'bottoms',
  shorts: 'bottoms',
  outerwear: 'outerwear',
  jackets: 'outerwear',
  coats: 'outerwear',
  'blazers-suits': 'outerwear',
  dresses: 'dresses',
  footwear: 'footwear',
  accessories: 'accessories',
  bags: 'bags',
  socks: 'accessories',
  cap: 'accessories',
};

export function getSeason(date: Date): Season {
  const month = date.getMonth() + 1;
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

/**
 * Build deterministic style ideas from the user's own garments.
 * Rules match colors, add layers for cold or rainy weather, and avoid
 * combinations already planned for the day. Ideas rotate by day and seed.
 */
export function buildStyleIdeas(
  garments: StyleIdeaSource[],
  date: Date,
  seed = 0,
  count = 4,
  weather?: StyleIdeaWeather,
  excludedOutfitKeys?: ReadonlySet<string>,
): StyleIdea[] {
  const season = getSeason(date);
  const available = new Map<string, StyleIdeaSource[]>();
  for (const garment of garments) {
    if (garment.archived || !garment.category) continue;
    const category = garment.category.toLowerCase().trim();
    const key = OUTFIT_CATEGORY_GROUPS[category] ?? category;
    const list = available.get(key) ?? [];
    list.push(garment);
    available.set(key, list);
  }

  const total = [...available.values()].reduce(
    (sum, list) => sum + list.length,
    0,
  );
  if (total < 2) return [];

  const coldSeason = season === 'autumn' || season === 'winter';
  const needsLayer = weather
    ? weather.minimumCelsius <= 14 ||
      (weather.precipitationProbability >= 50 && weather.maximumCelsius <= 24)
    : coldSeason;
  const tooWarmForLayer =
    weather != null &&
    weather.minimumCelsius >= 19 &&
    weather.maximumCelsius >= 25;
  const dayNumber = Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) /
      86400000,
  );
  const start = (dayNumber + seed * 3) % 997;

  const pick = (category: string, offset: number): StyleIdeaSource | null => {
    const list = available.get(category);
    if (!list?.length) return null;
    return list[(start + offset) % list.length];
  };

  const pickColorMatch = (
    category: string,
    offset: number,
    anchor: StyleIdeaSource | null,
  ): StyleIdeaSource | null => {
    const list = available.get(category);
    if (!list?.length || !anchor?.color) return pick(category, offset);

    const firstIndex = (start + offset) % list.length;
    const ranked: { garment: StyleIdeaSource; score: number; order: number }[] =
      [];
    for (let i = 0; i < list.length; i += 1) {
      const garment = list[(firstIndex + i) % list.length];
      ranked.push({
        garment,
        score: colorHarmonyScore(anchor.color, garment.color),
        order: i,
      });
    }
    ranked.sort((a, b) => b.score - a.score || a.order - b.order);
    return ranked[offset % ranked.length].garment;
  };

  const ideas: StyleIdea[] = [];
  const seen = new Set<string>();

  for (let i = 0; ideas.length < count && i < count * 6; i += 1) {
    const chosen: StyleIdeaSource[] = [];
    const used = new Set<number>();
    const add = (garment: StyleIdeaSource | null) => {
      if (!garment || used.has(garment.id)) return;
      used.add(garment.id);
      chosen.push(garment);
    };

    const hasTopBottom = available.has('tops') && available.has('bottoms');
    const hasDresses = available.has('dresses');
    const useDress = hasDresses && (!hasTopBottom || i % 2 === 0);

    if (useDress) {
      add(pick('dresses', Math.floor(i / 2)));
    } else if (hasTopBottom) {
      const top = pick('tops', i);
      add(top);
      add(pickColorMatch('bottoms', i, top));
    }

    const springLayer = !weather && season === 'spring' && i % 2 === 0;
    if ((needsLayer || springLayer) && !tooWarmForLayer) {
      add(pick('outerwear', i));
    }
    add(pick('footwear', i));
    add(pick('accessories', i));
    if (i % 2 === 0) add(pick('bags', i));

    if (chosen.length < 2) {
      for (const [category, list] of available) {
        if (chosen.length >= 2) break;
        const garment = list[(start + i + category.length) % list.length];
        add(garment);
      }
    }
    if (chosen.length < 2) continue;

    const key = chosen
      .map((garment) => garment.id)
      .sort((a, b) => a - b)
      .join(',');
    if (seen.has(key) || excludedOutfitKeys?.has(key)) continue;
    seen.add(key);

    ideas.push({
      garmentIds: chosen.map((garment) => garment.id).join(','),
      items: chosen.map((garment) => ({
        id: garment.id,
        name: garment.name ?? garment.category,
        category: garment.category,
        photo: garment.photo?.fileName
          ? `/file/nobg/${garment.photo.fileName}`
          : null,
      })),
    });
  }

  return ideas;
}

const NEUTRAL_COLORS = new Set(['black', 'white', 'grey', 'beige', 'brown']);
const COMPLEMENTARY_COLORS: Record<string, string> = {
  red: 'green',
  orange: 'blue',
  yellow: 'purple',
  green: 'red',
  blue: 'orange',
  purple: 'yellow',
};

function colorHarmonyScore(first: string, second?: string | null): number {
  if (!second) return -1;
  const left = first.split(',')[0].trim().toLowerCase();
  const right = second.split(',')[0].trim().toLowerCase();
  if (!left || !right || left === 'other' || right === 'other') return -1;
  if (left === right) return 3;
  const leftNeutral = NEUTRAL_COLORS.has(left);
  const rightNeutral = NEUTRAL_COLORS.has(right);
  if (leftNeutral && rightNeutral) return 2;
  if (leftNeutral || rightNeutral) return 1;
  return COMPLEMENTARY_COLORS[left] === right ? 2 : 0;
}
