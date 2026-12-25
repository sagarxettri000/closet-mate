import type {
  BackupGarment,
  BackupOutfit,
  BackupPayload,
  CalendarEntry,
  UserPreferences,
} from '../../types/preferences';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is number | string {
  return (
    (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ||
    (typeof value === 'string' && value.length > 0 && value.length <= 128)
  );
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isBackupGarment(value: unknown): value is BackupGarment {
  return (
    isRecord(value) &&
    isId(value.id) &&
    typeof value.name === 'string' &&
    value.name.length <= 200 &&
    typeof value.category === 'string' &&
    value.category.length > 0 &&
    value.category.length <= 100 &&
    isNullableString(value.color) &&
    isNullableString(value.dateAquired) &&
    (value.dateAquired === null || validDate(value.dateAquired)) &&
    typeof value.wearCount === 'number' &&
    Number.isFinite(value.wearCount) &&
    value.wearCount >= 0 &&
    isNullableString(value.lastWornDate) &&
    (value.lastWornDate === null || validDate(value.lastWornDate))
  );
}

function isBackupOutfit(value: unknown): value is BackupOutfit {
  if (
    !isRecord(value) ||
    !isId(value.id) ||
    typeof value.name !== 'string' ||
    value.name.length > 200 ||
    !isNullableString(value.notes) ||
    typeof value.favorite !== 'boolean' ||
    !Array.isArray(value.slots) ||
    value.slots.length > 24
  ) {
    return false;
  }
  return value.slots.every(
    (slot) =>
      isRecord(slot) &&
      typeof slot.category === 'string' &&
      slot.category.length > 0 &&
      slot.category.length <= 100 &&
      (slot.garmentId === null || isId(slot.garmentId)),
  );
}

function isCalendarEntry(value: unknown): value is CalendarEntry {
  return (
    isRecord(value) &&
    isId(value.id) &&
    validDate(value.date) &&
    isId(value.outfitId) &&
    isNullableString(value.notes)
  );
}

function isUserPreferences(value: unknown): value is UserPreferences {
  if (!isRecord(value)) return false;
  const latitudeValid =
    value.homeLatitude === null ||
    (typeof value.homeLatitude === 'number' &&
      Number.isFinite(value.homeLatitude) &&
      value.homeLatitude >= -90 &&
      value.homeLatitude <= 90);
  const longitudeValid =
    value.homeLongitude === null ||
    (typeof value.homeLongitude === 'number' &&
      Number.isFinite(value.homeLongitude) &&
      value.homeLongitude >= -180 &&
      value.homeLongitude <= 180);

  return (
    typeof value.homeLocation === 'string' &&
    value.homeLocation.length <= 120 &&
    latitudeValid &&
    longitudeValid &&
    (value.tempUnit === 'C' || value.tempUnit === 'F') &&
    (value.thermalSensitivity === 'runs-cold' ||
      value.thermalSensitivity === 'normal' ||
      value.thermalSensitivity === 'runs-warm') &&
    (value.laundryCooldownHours === 0 ||
      value.laundryCooldownHours === 24 ||
      value.laundryCooldownHours === 48 ||
      value.laundryCooldownHours === 72) &&
    (value.theme === 'light' ||
      value.theme === 'dark' ||
      value.theme === 'system')
  );
}

export function validateBackupPayload(value: unknown): value is BackupPayload {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !validDate(value.exportedAt) ||
    !Array.isArray(value.garments) ||
    value.garments.length > 5000 ||
    !value.garments.every(isBackupGarment) ||
    !Array.isArray(value.savedOutfits) ||
    value.savedOutfits.length > 5000 ||
    !value.savedOutfits.every(isBackupOutfit) ||
    !Array.isArray(value.calendarEntries) ||
    value.calendarEntries.length > 10000 ||
    !value.calendarEntries.every(isCalendarEntry) ||
    !isUserPreferences(value.preferences)
  ) {
    return false;
  }

  const garmentIds = new Set(
    value.garments.map((garment) => String(garment.id)),
  );
  const outfitIds = new Set(
    value.savedOutfits.map((outfit) => String(outfit.id)),
  );
  if (
    garmentIds.size !== value.garments.length ||
    outfitIds.size !== value.savedOutfits.length
  ) {
    return false;
  }
  return (
    value.savedOutfits.every((outfit) =>
      outfit.slots.every(
        (slot) =>
          slot.garmentId === null || garmentIds.has(String(slot.garmentId)),
      ),
    ) &&
    value.calendarEntries.every((entry) =>
      outfitIds.has(String(entry.outfitId)),
    )
  );
}

export function parseBackupPayload(text: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!validateBackupPayload(parsed)) {
    throw new Error('This file is not a supported Closet Mate backup.');
  }
  return parsed;
}
