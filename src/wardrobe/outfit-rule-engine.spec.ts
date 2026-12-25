import { generateOutfitRecommendations } from '../../utils/outfitRuleEngine';
import type { Garment, WeatherContext } from '../../types/wardrobe';

describe('generateOutfitRecommendations', () => {
  const now = Date.parse('2026-12-25T12:00:00.000Z');
  const context: WeatherContext = {
    tempC: 14,
    season: 'winter',
    dayContext: 'weekday',
    now,
  };

  const garments: Garment[] = [
    {
      id: 1,
      name: 'White tee',
      category: 't-shirts',
      color: 'white',
      wearCount: 2,
      lastWornDate: '2026-12-01T12:00:00.000Z',
    },
    {
      id: 2,
      name: 'Blue shirt',
      category: 'shirts',
      color: 'blue',
      wearCount: 0,
    },
    { id: 3, name: 'Black jeans', category: 'jeans', color: 'black' },
    { id: 4, name: 'Tan trousers', category: 'pants-trousers', color: 'beige' },
    { id: 5, name: 'Navy hoodie', category: 'hoodies', color: 'navy' },
    { id: 6, name: 'Grey jacket', category: 'jackets', color: 'grey' },
    { id: 7, name: 'Shorts', category: 'shorts', color: 'red' },
  ];

  it('requires a warm layer and long bottoms below 15°C', () => {
    const recommendations = generateOutfitRecommendations(garments, context);

    expect(recommendations.length).toBeGreaterThan(0);
    expect(recommendations[0].garments).toHaveLength(3);
    const categories = recommendations[0].garments.map((item) => item.category);
    expect(
      categories.some((category) =>
        ['jeans', 'pants-trousers', 'joggers-sweatpants'].includes(category),
      ),
    ).toBe(true);
    expect(
      categories.some((category) => ['t-shirts', 'shirts'].includes(category)),
    ).toBe(true);
    expect(
      categories.some((category) => ['hoodies', 'jackets'].includes(category)),
    ).toBe(true);
    expect(categories).not.toContain('shorts');
    expect(recommendations[0].reasons).toContain('🌡️ Layered for 14°C');
  });

  it('returns no recommendation when a required layer is missing', () => {
    const withoutLayers = garments.filter(
      (item) => !['hoodies', 'jackets'].includes(item.category),
    );

    expect(generateOutfitRecommendations(withoutLayers, context)).toHaveLength(
      0,
    );
  });

  it('keeps missing color and rotation values finite', () => {
    const untagged: Garment[] = [
      { id: 10, name: 'Tee', category: 't-shirts' },
      { id: 11, name: 'Jeans', category: 'jeans' },
      { id: 12, name: 'Jacket', category: 'jackets' },
    ];

    const result = generateOutfitRecommendations(untagged, context)[0];

    expect(result).toBeDefined();
    expect(Number.isFinite(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('preserves locked pieces and excludes garments in cooldown', () => {
    const lockedContext: WeatherContext = {
      ...context,
      lockedGarmentIds: [2],
    };
    const cooldownGarments = garments.map((item) =>
      item.id === 1 ? { ...item, cooldownUntil: now + 60_000 } : item,
    );
    const recommendations = generateOutfitRecommendations(
      cooldownGarments,
      lockedContext,
    );

    expect(recommendations.length).toBeGreaterThan(0);
    expect(
      recommendations.every((outfit) =>
        outfit.garments.some((item) => item.id === 2),
      ),
    ).toBe(true);
    expect(
      recommendations.some((outfit) =>
        outfit.garments.some((item) => item.id === 1),
      ),
    ).toBe(false);
  });

  it('does not silently replace a locked piece that conflicts with the weather', () => {
    const lockedShortsContext: WeatherContext = {
      ...context,
      lockedGarmentIds: [7],
    };

    expect(
      generateOutfitRecommendations(garments, lockedShortsContext),
    ).toHaveLength(0);
  });

  it('keeps a locked optional layer in mild weather', () => {
    const mildContext: WeatherContext = {
      ...context,
      tempC: 20,
      lockedGarmentIds: [5],
    };
    const recommendations = generateOutfitRecommendations(
      garments,
      mildContext,
    );

    expect(recommendations.length).toBeGreaterThan(0);
    expect(
      recommendations.every((outfit) =>
        outfit.garments.some((item) => item.id === 5),
      ),
    ).toBe(true);
  });

  it('limits the search to a bounded result set for large wardrobes', () => {
    const largeWardrobe: Garment[] = Array.from({ length: 600 }, (_, index) => {
      const type = index % 3;
      return {
        id: index + 1,
        name: `Garment ${index}`,
        category: type === 0 ? 'shirts' : type === 1 ? 'jeans' : 'jackets',
        color: index % 2 === 0 ? 'navy' : 'beige',
      };
    });

    expect(
      generateOutfitRecommendations(largeWardrobe, context).length,
    ).toBeLessThanOrEqual(12);
  });
});
