import {
  calculateWardrobeStats,
  parseBackupPayload,
} from '../../utils/wardrobeAnalytics';
import type { BackupPayload, ProfileGarment } from '../../types/preferences';

describe('wardrobe analytics and backup validation', () => {
  const now = Date.parse('2026-12-25T12:00:00.000Z');

  it('calculates empty metrics without dividing by zero', () => {
    const stats = calculateWardrobeStats([], [], [], now);

    expect(stats.totalGarments).toBe(0);
    expect(stats.unwornGems).toBe(0);
    expect(stats.colorBuckets.every((bucket) => bucket.percentage === 0)).toBe(
      true,
    );
  });

  it('counts recently added, most-worn, unworn, and color groups', () => {
    const garments: ProfileGarment[] = [
      {
        id: 1,
        name: 'White tee',
        category: 't-shirts',
        color: 'white',
        photoUrl: null,
        dateAquired: '2026-12-10T00:00:00.000Z',
        wearCount: 8,
        lastWornDate: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 2,
        name: 'Blue jeans',
        category: 'jeans',
        color: 'blue',
        photoUrl: null,
        dateAquired: null,
        wearCount: 1,
        lastWornDate: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 3,
        name: 'Olive jacket',
        category: 'jackets',
        color: 'olive',
        photoUrl: null,
        dateAquired: null,
        wearCount: 0,
        lastWornDate: null,
      },
    ];
    const stats = calculateWardrobeStats(garments, [], [], now);

    expect(stats.addedThisMonth).toBe(1);
    expect(stats.mostWornPiece?.name).toBe('White tee');
    expect(stats.mostWornCount).toBe(8);
    expect(stats.unwornGems).toBe(2);
    expect(stats.colorBuckets.map((bucket) => bucket.count)).toEqual([
      0, 1, 1, 1,
    ]);
  });

  it('accepts a valid backup and rejects broken outfit references', () => {
    const payload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-25T12:00:00.000Z',
      garments: [
        {
          id: 5,
          name: 'White tee',
          category: 't-shirts',
          color: 'white',
          dateAquired: null,
          wearCount: 2,
          lastWornDate: null,
        },
      ],
      savedOutfits: [
        {
          id: 7,
          name: 'Everyday',
          notes: null,
          favorite: false,
          slots: [{ category: 't-shirts', garmentId: 5 }],
        },
      ],
      calendarEntries: [
        {
          id: 9,
          date: '2026-12-26T00:00:00.000Z',
          outfitId: 7,
          notes: null,
        },
      ],
      preferences: {
        homeLocation: '',
        homeLatitude: null,
        homeLongitude: null,
        tempUnit: 'C',
        thermalSensitivity: 'normal',
        laundryCooldownHours: 48,
        theme: 'system',
      },
    };

    expect(parseBackupPayload(JSON.stringify(payload))).toEqual(payload);
    expect(() =>
      parseBackupPayload(
        JSON.stringify({
          ...payload,
          savedOutfits: [
            {
              ...payload.savedOutfits[0],
              slots: [{ category: 't-shirts', garmentId: 999 }],
            },
          ],
        }),
      ),
    ).toThrow('supported Closet Mate backup');
  });
});
