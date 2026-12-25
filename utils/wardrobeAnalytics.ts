import type {
  BackupOutfit,
  CalendarEntry,
  ProfileGarment,
  WardrobeColorBucket,
  WardrobeStats,
} from '../types/preferences';
import {
  parseBackupPayload,
  validateBackupPayload,
} from '../src/wardrobe/profile-backup.validation';

export { parseBackupPayload, validateBackupPayload };

const COLOR_BUCKETS = [
  { name: 'Charcoal & Black', color: '#1F2937' },
  { name: 'Navy & Blues', color: '#2563EB' },
  { name: 'White & Cream', color: '#E5E7EB' },
  { name: 'Earth & Accents', color: '#D97706' },
] as const;

function colorBucketIndex(color: string | null): number {
  const normalized = color?.split(',')[0].trim().toLowerCase() ?? '';
  if (['black', 'charcoal', 'grey', 'gray'].includes(normalized)) return 0;
  if (
    ['navy', 'blue', 'light blue', 'denim blue', 'indigo'].includes(normalized)
  ) {
    return 1;
  }
  if (['white', 'cream', 'ivory'].includes(normalized)) return 2;
  return 3;
}

function dateValue(value: string | null | undefined): number | null {
  if (!value) return null;
  const date = Date.parse(value);
  return Number.isFinite(date) ? date : null;
}

export function aggregateColorBuckets(
  garments: readonly ProfileGarment[],
): WardrobeColorBucket[] {
  const counts = COLOR_BUCKETS.map(() => 0);
  for (const garment of garments) {
    counts[colorBucketIndex(garment.color)] += 1;
  }
  const total = garments.length;
  return COLOR_BUCKETS.map((bucket, index) => ({
    ...bucket,
    count: counts[index],
    percentage: total ? Math.round((counts[index] / total) * 100) : 0,
  }));
}

export function calculateWardrobeStats(
  garments: readonly ProfileGarment[],
  savedOutfits: readonly BackupOutfit[],
  calendarEntries: readonly CalendarEntry[],
  now = Date.now(),
): WardrobeStats {
  const currentDate = new Date(now);
  const addedThisMonth = garments.filter((garment) => {
    const acquiredAt = dateValue(garment.dateAquired);
    if (acquiredAt == null) return false;
    const acquired = new Date(acquiredAt);
    return (
      acquired.getFullYear() === currentDate.getFullYear() &&
      acquired.getMonth() === currentDate.getMonth()
    );
  }).length;

  const mostWornPiece = garments.reduce<ProfileGarment | null>(
    (mostWorn, garment) => {
      const count = Math.max(0, Number(garment.wearCount ?? 0) || 0);
      const mostWornCount = Math.max(0, Number(mostWorn?.wearCount ?? 0) || 0);
      return count > mostWornCount ? garment : mostWorn;
    },
    null,
  );

  const unwornGems = garments.filter((garment) => {
    const count = Math.max(0, Number(garment.wearCount ?? 0) || 0);
    if (count === 0) return true;
    const lastWorn = dateValue(garment.lastWornDate);
    return lastWorn != null && now - lastWorn >= 30 * 86_400_000;
  }).length;

  return {
    totalGarments: garments.length,
    addedThisMonth,
    savedOutfits: savedOutfits.length,
    scheduledOutfits: calendarEntries.length,
    mostWornPiece,
    mostWornCount: Math.max(0, Number(mostWornPiece?.wearCount ?? 0) || 0),
    unwornGems,
    colorBuckets: aggregateColorBuckets(garments),
  };
}
