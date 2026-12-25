import type {
  Garment,
  GarmentId,
  RecommendationResult,
  Season,
  WeatherContext,
} from '../types/wardrobe';

const MAX_TOPS = 10;
const MAX_BOTTOMS = 10;
const MAX_LAYERS = 6;
const MAX_RECOMMENDATIONS = 12;

const TOP_CATEGORIES = new Set(['t-shirts', 'shirts']);
const LONG_BOTTOM_CATEGORIES = new Set([
  'jeans',
  'pants-trousers',
  'joggers-sweatpants',
]);
const BOTTOM_CATEGORIES = new Set([...LONG_BOTTOM_CATEGORIES, 'shorts']);
const LIGHT_LAYER_CATEGORIES = new Set(['sweatshirts', 'jackets']);
const LAYER_CATEGORIES = new Set([
  'sweaters',
  'sweatshirts',
  'hoodies',
  'jackets',
  'coats',
  'blazers-suits',
]);
const NEUTRAL_COLORS = new Set([
  'black',
  'white',
  'grey',
  'gray',
  'navy',
  'beige',
  'khaki',
  'brown',
  'denim blue',
  'denim-blue',
]);
const COMPLEMENTARY_COLORS: Record<string, string> = {
  red: 'green',
  orange: 'blue',
  yellow: 'purple',
  green: 'red',
  blue: 'orange',
  purple: 'yellow',
};
const COLOR_WHEEL = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const WEIGHTS = {
  weather: 0.35,
  color: 0.3,
  freshness: 0.2,
  occasion: 0.15,
};

type OutfitGroup = 'top' | 'bottom' | 'layer';

function normalizeCategory(category: string): string {
  const normalized = category
    .trim()
    .toLowerCase()
    .replace(/[_\s/]+/g, '-');
  const aliases: Record<string, string> = {
    't-shirt': 't-shirts',
    tshirt: 't-shirts',
    'tee-shirt': 't-shirts',
    hoodie: 'hoodies',
    sweater: 'sweaters',
    sweatshirt: 'sweatshirts',
    jacket: 'jackets',
    coat: 'coats',
    jeans: 'jeans',
    trouser: 'pants-trousers',
    trousers: 'pants-trousers',
    pants: 'pants-trousers',
    joggers: 'joggers-sweatpants',
    sweatpants: 'joggers-sweatpants',
    shorts: 'shorts',
    blazer: 'blazers-suits',
    'blazers-&-suits': 'blazers-suits',
  };
  return aliases[normalized] ?? normalized;
}

function groupFor(garment: Garment): OutfitGroup | null {
  const category = normalizeCategory(garment.category);
  if (TOP_CATEGORIES.has(category)) return 'top';
  if (BOTTOM_CATEGORIES.has(category)) return 'bottom';
  if (LAYER_CATEGORIES.has(category)) return 'layer';
  return null;
}

function timestamp(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function daysSinceLastWorn(garment: Garment, now: number): number | null {
  const lastWorn = timestamp(garment.lastWornDate);
  return lastWorn == null
    ? null
    : Math.max(0, Math.floor((now - lastWorn) / 86_400_000));
}

function isAvailable(garment: Garment, now: number): boolean {
  if (garment.archived) return false;
  const cooldown = Math.max(
    timestamp(garment.cooldownUntil) ?? 0,
    timestamp(garment.laundryUntil) ?? 0,
  );
  return cooldown <= now;
}

function freshnessItemScore(garment: Garment, now: number): number {
  const rawWearCount = Number(garment.wearCount ?? 0);
  const wearCount = Number.isFinite(rawWearCount)
    ? Math.max(0, rawWearCount)
    : 0;
  const countScore = Math.max(25, 100 - wearCount * 12);
  const days = daysSinceLastWorn(garment, now);
  const rotationScore =
    days == null ? 100 : days >= 8 ? 100 : days >= 3 ? 72 : days >= 1 ? 45 : 20;
  return (countScore + rotationScore) / 2;
}

function selectCandidates(
  garments: Garment[],
  group: OutfitGroup,
  now: number,
  lockedIds: ReadonlySet<GarmentId>,
  limit: number,
  predicate?: (garment: Garment) => boolean,
): Garment[] {
  const matchingGroup = garments.filter(
    (garment) => groupFor(garment) === group && isAvailable(garment, now),
  );
  const locked = matchingGroup.find((garment) => lockedIds.has(garment.id));
  if (locked) return !predicate || predicate(locked) ? [locked] : [];
  const candidates = matchingGroup
    .filter((garment) => !predicate || predicate(garment))
    .map((garment) => ({
      garment,
      freshness: freshnessItemScore(garment, now),
    }));
  candidates.sort(
    (a, b) =>
      b.freshness - a.freshness ||
      String(a.garment.id).localeCompare(String(b.garment.id)),
  );
  return candidates.slice(0, limit).map(({ garment }) => garment);
}

function normalizeColor(color: string | null | undefined): string | null {
  if (!color?.trim()) return null;
  return color.split(',')[0].trim().toLowerCase() || null;
}

function pairColorScore(first: string | null, second: string | null): number {
  if (!first || !second || first === 'other' || second === 'other') return 60;
  if (first === 'pattern' && second === 'pattern') return 22;
  if (first === 'pattern' || second === 'pattern') return 70;
  if (first === second) return 92;
  const firstNeutral = NEUTRAL_COLORS.has(first);
  const secondNeutral = NEUTRAL_COLORS.has(second);
  if (firstNeutral && secondNeutral) return 94;
  if (firstNeutral || secondNeutral) return 88;
  if (COMPLEMENTARY_COLORS[first] === second) return 90;

  const firstIndex = COLOR_WHEEL.indexOf(first);
  const secondIndex = COLOR_WHEEL.indexOf(second);
  if (firstIndex >= 0 && secondIndex >= 0) {
    const distance = Math.abs(firstIndex - secondIndex);
    if (distance === 1 || distance === COLOR_WHEEL.length - 1) return 76;
    return 35;
  }
  return 60;
}

function colorHarmonyScore(garments: Garment[]): number {
  let total = 0;
  let pairs = 0;
  for (let left = 0; left < garments.length; left += 1) {
    for (let right = left + 1; right < garments.length; right += 1) {
      total += pairColorScore(
        normalizeColor(garments[left].color),
        normalizeColor(garments[right].color),
      );
      pairs += 1;
    }
  }
  return pairs === 0 ? 60 : total / pairs;
}

function weatherScore(
  top: Garment,
  bottom: Garment,
  layer: Garment | null,
  tempC: number | null,
  season: Season,
): number {
  const topCategory = normalizeCategory(top.category);
  const bottomCategory = normalizeCategory(bottom.category);
  const layerCategory = layer ? normalizeCategory(layer.category) : null;
  const isCold = tempC != null ? tempC < 15 : season === 'winter';
  const needsLayer = tempC != null ? tempC < 18 : season === 'winter';

  if (isCold) {
    const topScore = topCategory === 'shirts' ? 100 : 86;
    const bottomScore = LONG_BOTTOM_CATEGORIES.has(bottomCategory) ? 100 : 0;
    const layerScore = layerCategory
      ? LAYER_CATEGORIES.has(layerCategory)
        ? 100
        : 0
      : 0;
    return (topScore + bottomScore + layerScore) / 3;
  }

  if (tempC != null && tempC <= 22) {
    const topScore = topCategory === 'shirts' ? 100 : 94;
    const bottomScore = LONG_BOTTOM_CATEGORIES.has(bottomCategory) ? 100 : 62;
    const layerScore = !layer
      ? needsLayer
        ? 0
        : 82
      : LIGHT_LAYER_CATEGORIES.has(layerCategory ?? '')
        ? 100
        : 58;
    if (needsLayer && !layer) return 0;
    return (topScore + bottomScore + layerScore) / 3;
  }

  if (tempC != null && tempC > 22) {
    const topScore = topCategory === 't-shirts' ? 100 : 92;
    const bottomScore = bottomCategory === 'shorts' ? 100 : 84;
    const layerScore = !layer
      ? 100
      : layerCategory === 'coats' || layerCategory === 'sweaters'
        ? 12
        : 40;
    return (topScore + bottomScore + layerScore) / 3;
  }

  const seasonalLayerScore = layer
    ? season === 'summer'
      ? 30
      : 85
    : season === 'winter'
      ? 0
      : 82;
  if (needsLayer && !layer) return 0;
  return (
    (86 + (bottomCategory === 'shorts' ? 65 : 90) + seasonalLayerScore) / 3
  );
}

function occasionScore(
  garments: Garment[],
  dayContext: WeatherContext['dayContext'],
): number {
  const preferredWeekday = new Set([
    'shirts',
    'pants-trousers',
    'blazers-suits',
  ]);
  const preferredWeekend = new Set([
    't-shirts',
    'hoodies',
    'sweatshirts',
    'jeans',
    'joggers-sweatpants',
    'shorts',
  ]);
  const preferred =
    dayContext === 'weekday' ? preferredWeekday : preferredWeekend;
  const scores = garments.map((garment) =>
    preferred.has(normalizeCategory(garment.category)) ? 100 : 68,
  );
  return scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

function seededHash(value: string, seed: number): number {
  let hash = 2166136261 ^ seed;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function outfitName(
  garments: Garment[],
  context: WeatherContext,
  colorScore: number,
  freshnessScore: number,
): string {
  const categories = new Set(
    garments.map((item) => normalizeCategory(item.category)),
  );
  if (
    context.tempC != null &&
    context.tempC < 18 &&
    categories.has('hoodies')
  ) {
    return 'Casual Campus Layer';
  }
  if (
    context.dayContext === 'weekday' &&
    categories.has('shirts') &&
    categories.has('pants-trousers')
  ) {
    return 'Smart Weekday Shirt';
  }
  if (colorScore >= 85) return 'Minimalist Neutral';
  if (freshnessScore >= 78) return 'Fresh Rotation';
  return context.dayContext === 'weekend'
    ? 'Relaxed Weekend Look'
    : 'Everyday Classic';
}

function explanationTags(
  garments: Garment[],
  context: WeatherContext,
  colorScore: number,
): string[] {
  const tags: string[] = [];
  if (context.tempC != null && context.tempC < 18 && garments.length > 2) {
    tags.push(`🌡️ Layered for ${Math.round(context.tempC)}°C`);
  }
  if (colorScore >= 85) {
    tags.push('🎨 Classic Neutral Match');
  } else if (colorScore >= 76) {
    tags.push('🎨 Colors work well together');
  }
  const wornDays = garments
    .map((garment) => daysSinceLastWorn(garment, context.now ?? Date.now()))
    .filter((days): days is number => days != null);
  const leastRecentlyWorn = wornDays.length ? Math.min(...wornDays) : null;
  if (leastRecentlyWorn != null && leastRecentlyWorn > 7) {
    tags.push(`✨ Unworn for ${leastRecentlyWorn} days`);
  } else if (context.dayContext === 'weekday') {
    tags.push('🗓️ Ready for your weekday');
  } else {
    tags.push('🗓️ Weekend-ready');
  }
  return tags.slice(0, 3);
}

function makeResult(
  garments: Garment[],
  context: WeatherContext,
): RecommendationResult {
  const now = context.now ?? Date.now();
  const color = colorHarmonyScore(garments);
  const freshness =
    garments.reduce(
      (sum, garment) => sum + freshnessItemScore(garment, now),
      0,
    ) / garments.length;
  const [top, bottom, ...rest] = garments;
  const layer = rest[0] ?? null;
  const weather = weatherScore(
    top,
    bottom,
    layer,
    Number.isFinite(context.tempC) ? context.tempC : null,
    context.season,
  );
  const occasion = occasionScore(garments, context.dayContext);
  const score = Math.round(
    weather * WEIGHTS.weather +
      color * WEIGHTS.color +
      freshness * WEIGHTS.freshness +
      occasion * WEIGHTS.occasion,
  );
  const key = garments
    .map((garment) => String(garment.id))
    .sort()
    .join('|');

  return {
    key,
    name: outfitName(garments, context, color, freshness),
    garments,
    score: Math.max(0, Math.min(100, score)),
    reasons: explanationTags(garments, context, color),
    weatherScore: weather,
    colorScore: color,
    freshnessScore: freshness,
    occasionScore: occasion,
  };
}

export function generateOutfitRecommendations(
  garments: readonly Garment[],
  context: WeatherContext,
): RecommendationResult[] {
  const now = context.now ?? Date.now();
  const lockedIds = new Set(context.lockedGarmentIds ?? []);
  const available = garments.filter(
    (garment) => garment.category && isAvailable(garment, now),
  );
  const tops = selectCandidates(available, 'top', now, lockedIds, MAX_TOPS);
  const needsLongBottoms =
    context.tempC != null ? context.tempC < 15 : context.season === 'winter';
  const allBottoms = selectCandidates(
    available,
    'bottom',
    now,
    lockedIds,
    MAX_BOTTOMS,
    needsLongBottoms
      ? (garment) =>
          LONG_BOTTOM_CATEGORIES.has(normalizeCategory(garment.category))
      : undefined,
  );
  const bottoms = allBottoms;

  if (!tops.length || !bottoms.length) return [];

  const needsLayer =
    context.tempC != null ? context.tempC < 18 : context.season === 'winter';
  const layers = selectCandidates(
    available,
    'layer',
    now,
    lockedIds,
    MAX_LAYERS,
  );
  if (needsLayer && !layers.length) return [];

  const lockedLayer = layers.find((garment) => lockedIds.has(garment.id));
  const canUseOptionalLightLayer =
    context.tempC != null && context.tempC >= 18 && context.tempC <= 22;
  const layerChoices: Array<Garment | null> = needsLayer
    ? layers
    : lockedLayer
      ? [lockedLayer]
      : canUseOptionalLightLayer
        ? [
            null,
            ...layers.filter(
              (garment) =>
                LIGHT_LAYER_CATEGORIES.has(
                  normalizeCategory(garment.category),
                ) || lockedIds.has(garment.id),
            ),
          ]
        : [null];

  const unique = new Map<string, RecommendationResult>();
  for (const top of tops) {
    for (const bottom of bottoms) {
      for (const layer of layerChoices) {
        if (
          top.id === bottom.id ||
          top.id === layer?.id ||
          bottom.id === layer?.id
        ) {
          continue;
        }
        const combination = layer ? [top, bottom, layer] : [top, bottom];
        const result = makeResult(combination, context);
        if (result.weatherScore <= 0) continue;
        unique.set(result.key, result);
      }
    }
  }

  const seed = Number.isFinite(context.seed) ? (context.seed ?? 0) : 0;
  return [...unique.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        seededHash(a.key, seed) - seededHash(b.key, seed) ||
        a.key.localeCompare(b.key),
    )
    .slice(0, MAX_RECOMMENDATIONS);
}
