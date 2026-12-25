import { buildStyleIdeas } from './discover.util';

describe('buildStyleIdeas', () => {
  const garments = [
    { id: 1, name: 'Blue shirt', category: 'tops', color: 'blue' },
    { id: 2, name: 'Red trousers', category: 'bottoms', color: 'red' },
    { id: 3, name: 'Orange trousers', category: 'bottoms', color: 'orange' },
    { id: 4, name: 'Coat', category: 'outerwear', color: 'black' },
    { id: 5, name: 'Shoes', category: 'footwear', color: 'white' },
  ];

  it('pairs complementary colors and adds a layer for cold local weather', () => {
    const ideas = buildStyleIdeas(
      garments,
      new Date('2026-07-15T12:00:00Z'),
      0,
      1,
      {
        minimumCelsius: 8,
        maximumCelsius: 15,
        precipitationProbability: 10,
      },
    );

    expect(ideas[0].items.map(({ id }) => id)).toEqual(
      expect.arrayContaining([1, 3, 4]),
    );
  });

  it('skips heavy layers on hot days even in winter', () => {
    const ideas = buildStyleIdeas(
      garments,
      new Date('2026-01-15T12:00:00Z'),
      0,
      1,
      {
        minimumCelsius: 26,
        maximumCelsius: 34,
        precipitationProbability: 0,
      },
    );

    expect(ideas[0].items.map(({ id }) => id)).not.toContain(4);
  });

  it('adds a layer when rain is likely and temperatures are mild', () => {
    const ideas = buildStyleIdeas(
      garments,
      new Date('2026-07-15T12:00:00Z'),
      0,
      1,
      {
        minimumCelsius: 15,
        maximumCelsius: 21,
        precipitationProbability: 70,
      },
    );

    expect(ideas[0].items.map(({ id }) => id)).toContain(4);
  });

  it('matches detailed garment categories into outfit groups', () => {
    const detailedGarments = [
      { id: 1, name: 'Blue T-shirt', category: 't-shirts', color: 'blue' },
      { id: 2, name: 'Orange jeans', category: 'jeans', color: 'orange' },
      { id: 3, name: 'Black jacket', category: 'jackets', color: 'black' },
    ];

    const ideas = buildStyleIdeas(
      detailedGarments,
      new Date('2026-07-15T12:00:00Z'),
      0,
      1,
      {
        minimumCelsius: 8,
        maximumCelsius: 15,
        precipitationProbability: 10,
      },
    );

    expect(ideas[0].items.map(({ id }) => id)).toEqual([1, 2, 3]);
  });

  it('does not recommend an outfit already on the calendar for today', () => {
    const date = new Date('2026-07-15T12:00:00Z');
    const weather = {
      minimumCelsius: 26,
      maximumCelsius: 34,
      precipitationProbability: 0,
    };
    const planned = buildStyleIdeas(garments, date, 0, 1, weather)[0];
    const plannedKey = planned.items
      .map(({ id }) => id)
      .sort((a, b) => a - b)
      .join(',');
    const alternatives = buildStyleIdeas(
      garments,
      date,
      0,
      4,
      weather,
      new Set([plannedKey]),
    );

    const alternativeKeys = alternatives.map((idea) =>
      idea.items
        .map(({ id }) => id)
        .sort((a, b) => a - b)
        .join(','),
    );
    expect(alternatives).toHaveLength(1);
    expect(alternativeKeys).not.toContain(plannedKey);
  });
});
