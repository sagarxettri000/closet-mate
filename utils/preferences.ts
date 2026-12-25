import type {
  LaundryCooldownHours,
  TemperatureUnit,
  ThermalSensitivity,
  ThemePreference,
  UserPreferences,
} from '../types/preferences';

export const PREFERENCES_KEY = 'closet_mate_preferences';
export const DISCOVER_WEATHER_LOCATION_KEY =
  'closetmate:discover-weather-location:v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  homeLocation: '',
  homeLatitude: null,
  homeLongitude: null,
  tempUnit: 'C',
  thermalSensitivity: 'normal',
  laundryCooldownHours: 48,
  theme: 'system',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTemperatureUnit(value: unknown): value is TemperatureUnit {
  return value === 'C' || value === 'F';
}

function isThermalSensitivity(value: unknown): value is ThermalSensitivity {
  return value === 'runs-cold' || value === 'normal' || value === 'runs-warm';
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function isLaundryCooldownHours(value: unknown): value is LaundryCooldownHours {
  return value === 0 || value === 24 || value === 48 || value === 72;
}

export function normalizePreferences(value: unknown): UserPreferences {
  if (!isRecord(value)) return { ...DEFAULT_PREFERENCES };
  const latitude =
    typeof value.homeLatitude === 'number' &&
    Number.isFinite(value.homeLatitude) &&
    value.homeLatitude >= -90 &&
    value.homeLatitude <= 90
      ? value.homeLatitude
      : null;
  const longitude =
    typeof value.homeLongitude === 'number' &&
    Number.isFinite(value.homeLongitude) &&
    value.homeLongitude >= -180 &&
    value.homeLongitude <= 180
      ? value.homeLongitude
      : null;

  return {
    homeLocation:
      typeof value.homeLocation === 'string'
        ? value.homeLocation.slice(0, 120)
        : '',
    homeLatitude: latitude,
    homeLongitude: longitude,
    tempUnit: isTemperatureUnit(value.tempUnit)
      ? value.tempUnit
      : DEFAULT_PREFERENCES.tempUnit,
    thermalSensitivity: isThermalSensitivity(value.thermalSensitivity)
      ? value.thermalSensitivity
      : DEFAULT_PREFERENCES.thermalSensitivity,
    laundryCooldownHours: isLaundryCooldownHours(value.laundryCooldownHours)
      ? value.laundryCooldownHours
      : DEFAULT_PREFERENCES.laundryCooldownHours,
    theme: isThemePreference(value.theme)
      ? value.theme
      : DEFAULT_PREFERENCES.theme,
  };
}

export function readPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    return raw
      ? normalizePreferences(JSON.parse(raw))
      : { ...DEFAULT_PREFERENCES };
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `Unable to read local preferences: ${error.message}`
        : 'Unable to read local preferences.',
    );
  }
}

function applyTheme(theme: ThemePreference): void {
  const isDark =
    theme === 'dark' ||
    (theme === 'system' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  const themeName = isDark ? 'closetmate-dark' : 'closetmate';
  const root = document.documentElement;
  root.dataset.theme = themeName;
  root.classList.toggle('dark', isDark);
  localStorage.setItem('theme', themeName);
}

export function writePreferences(preferences: UserPreferences): void {
  const normalized = normalizePreferences(preferences);
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(normalized));
    applyTheme(normalized.theme);
    if (
      normalized.homeLocation &&
      normalized.homeLatitude != null &&
      normalized.homeLongitude != null
    ) {
      localStorage.setItem(
        DISCOVER_WEATHER_LOCATION_KEY,
        JSON.stringify({
          latitude: normalized.homeLatitude,
          longitude: normalized.homeLongitude,
          label: normalized.homeLocation,
        }),
      );
    } else {
      localStorage.removeItem(DISCOVER_WEATHER_LOCATION_KEY);
    }
    window.dispatchEvent(
      new CustomEvent('closet-mate-preferences-changed', {
        detail: normalized,
      }),
    );
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `Unable to save local preferences: ${error.message}`
        : 'Unable to save local preferences.',
    );
  }
}
