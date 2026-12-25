import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import type {
  BackupPayload,
  ProfileBootstrapData,
  ProfileGarment,
  ThemePreference,
  UserPreferences,
} from '../types/preferences';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_KEY,
  normalizePreferences,
  readPreferences,
  writePreferences,
} from '../utils/preferences';
import {
  calculateWardrobeStats,
  parseBackupPayload,
} from '../utils/wardrobeAnalytics';

const USAGE_KEY = 'closetmate:discover-usage:v1';

interface UsageEntry {
  wearCount?: number;
  lastWornDate?: string | null;
}

interface ProfilePageProps {
  data: ProfileBootstrapData;
}

interface CityResult {
  latitude: number;
  longitude: number;
  label: string;
}

type ImportMode = 'merge' | 'replace';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBootstrap(value: string | undefined): ProfileBootstrapData {
  if (!value) throw new Error('Profile data was not provided by the server.');
  const parsed: unknown = JSON.parse(value);
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.garments) ||
    !Array.isArray(parsed.savedOutfits) ||
    !Array.isArray(parsed.calendarEntries)
  ) {
    throw new Error('Profile data could not be loaded.');
  }
  return parsed as unknown as ProfileBootstrapData;
}

function readUsage(): Record<string, UsageEntry> {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!isRecord(value)) return {};
    return Object.fromEntries(
      Object.entries(value).flatMap(([id, entry]) => {
        if (!isRecord(entry)) return [];
        const wearCount =
          typeof entry.wearCount === 'number' &&
          Number.isFinite(entry.wearCount)
            ? Math.max(0, entry.wearCount)
            : undefined;
        const lastWornDate =
          typeof entry.lastWornDate === 'string' || entry.lastWornDate === null
            ? entry.lastWornDate
            : undefined;
        return [[id, { wearCount, lastWornDate }]];
      }),
    );
  } catch {
    return {};
  }
}

function profileGarments(data: ProfileBootstrapData): ProfileGarment[] {
  const usage = readUsage();
  return data.garments.map((garment) => {
    const local = usage[String(garment.id)];
    return {
      ...garment,
      wearCount: local?.wearCount ?? garment.wearCount ?? 0,
      lastWornDate: local?.lastWornDate ?? garment.lastWornDate ?? null,
    };
  });
}

function jsonResponse(response: Response): Promise<unknown> {
  if (!response.ok) {
    return response
      .json()
      .catch(() => null)
      .then((body: unknown) => {
        const message =
          isRecord(body) && typeof body.message === 'string'
            ? body.message
            : `Request failed (${response.status}).`;
        throw new Error(message);
      });
  }
  return response.json();
}

function labelForCoordinates(latitude: number, longitude: number): string {
  return `Current location (${latitude.toFixed(2)}, ${longitude.toFixed(2)})`;
}

function categoryIconFor(category: string): string {
  const normalized = category.toLowerCase();
  if (/(jacket|coat|blazer|suit)/.test(normalized)) return '🧥';
  if (/(jean|pant|trouser|jogger|short)/.test(normalized)) return '👖';
  if (/traditional|ethnic/.test(normalized)) return '👘';
  if (/sleepwear|pajama/.test(normalized)) return '🛌';
  if (/innerwear|underwear/.test(normalized)) return '🩲';
  if (/sock/.test(normalized)) return '🧦';
  if (/accessor/.test(normalized)) return '🧢';
  if (/activewear|tracksuit/.test(normalized)) return '🏃';
  return '👕';
}

function ProfilePage({ data }: ProfilePageProps) {
  const [preferenceState, setPreferenceState] = useState(() => {
    try {
      return { preferences: readPreferences(), warning: null as string | null };
    } catch (error) {
      return {
        preferences: { ...DEFAULT_PREFERENCES },
        warning:
          error instanceof Error
            ? error.message
            : 'Local settings are unavailable.',
      };
    }
  });
  const preferences = preferenceState.preferences;
  const [locationQuery, setLocationQuery] = useState(preferences.homeLocation);
  const [status, setStatus] = useState(preferenceState.warning);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<BackupPayload | null>(
    null,
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const garments = useMemo(() => profileGarments(data), [data]);
  const stats = useMemo(
    () =>
      calculateWardrobeStats(garments, data.savedOutfits, data.calendarEntries),
    [data.calendarEntries, data.savedOutfits, garments],
  );

  useEffect(() => {
    const syncPreferences = (event: StorageEvent) => {
      if (event.key !== PREFERENCES_KEY || !event.newValue) return;
      try {
        const next = normalizePreferences(JSON.parse(event.newValue));
        setPreferenceState({ preferences: next, warning: null });
        setLocationQuery(next.homeLocation);
      } catch {
        setStatus('A preferences update from another tab could not be read.');
      }
    };
    window.addEventListener('storage', syncPreferences);
    return () => window.removeEventListener('storage', syncPreferences);
  }, []);

  function savePreferences(next: UserPreferences) {
    try {
      writePreferences(next);
      setPreferenceState({ preferences: next, warning: null });
      setStatus('Preferences saved on this device.');
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : 'Preferences could not be saved on this device.',
      );
    }
  }

  function updatePreference<K extends keyof UserPreferences>(
    key: K,
    value: UserPreferences[K],
  ) {
    savePreferences({ ...preferences, [key]: value });
  }

  async function searchLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = locationQuery.trim();
    if (!query) {
      setStatus('Enter a city name to set your local weather location.');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
      url.searchParams.set('name', query);
      url.searchParams.set('count', '1');
      url.searchParams.set('language', 'en');
      url.searchParams.set('format', 'json');
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const result: unknown = await jsonResponse(response);
      const city =
        isRecord(result) && Array.isArray(result.results)
          ? result.results[0]
          : null;
      if (!isRecord(city)) {
        setStatus('No matching city found. Try a nearby city name.');
        return;
      }
      const latitude = Number(city.latitude);
      const longitude = Number(city.longitude);
      if (
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
      ) {
        throw new Error('The city search returned invalid coordinates.');
      }
      const name = typeof city.name === 'string' ? city.name : query;
      const region =
        typeof city.country_code === 'string' ? city.country_code : '';
      const label = region ? `${name}, ${region}` : name;
      setLocationQuery(label);
      savePreferences({
        ...preferences,
        homeLocation: label,
        homeLatitude: latitude,
        homeLongitude: longitude,
      });
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : 'City lookup failed. You can still use a manually selected season.',
      );
    } finally {
      setBusy(false);
    }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setStatus(
        'This browser does not support location. Enter a city instead.',
      );
      return;
    }
    setBusy(true);
    setStatus(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const label = labelForCoordinates(latitude, longitude);
        setLocationQuery(label);
        savePreferences({
          ...preferences,
          homeLocation: label,
          homeLatitude: latitude,
          homeLongitude: longitude,
        });
        setBusy(false);
      },
      (error) => {
        setStatus(
          error.code === error.PERMISSION_DENIED
            ? 'Location permission was denied. Enter a city instead.'
            : 'Your location is unavailable. Enter a city instead.',
        );
        setBusy(false);
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 },
    );
  }

  function exportBackup() {
    try {
      const payload: BackupPayload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        garments: garments.map((garment) => ({
          id: garment.id,
          name: garment.name,
          category: garment.category,
          color: garment.color,
          dateAquired: garment.dateAquired,
          wearCount: garment.wearCount ?? 0,
          lastWornDate: garment.lastWornDate ?? null,
        })),
        savedOutfits: data.savedOutfits,
        calendarEntries: data.calendarEntries,
        preferences,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `closet-mate-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setStatus('Backup downloaded. Keep it somewhere safe on this device.');
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : 'Backup export failed.',
      );
    }
  }

  async function readImportFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setStatus('Backup files must be smaller than 10 MB.');
      return;
    }
    try {
      setPendingImport(parseBackupPayload(await file.text()));
      setStatus(null);
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : 'This backup file could not be read.',
      );
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function importBackup(mode: ImportMode) {
    if (!pendingImport) return;
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch('/profile/backup/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ mode, payload: pendingImport }),
      });
      const result: unknown = await jsonResponse(response);
      if (!isRecord(result) || !isRecord(result.garmentIdMap)) {
        throw new Error('The server returned an invalid restore response.');
      }
      const importedUsage: Record<string, UsageEntry> = {};
      for (const garment of pendingImport.garments) {
        const restoredId = result.garmentIdMap[String(garment.id)];
        if (typeof restoredId === 'number') {
          importedUsage[String(restoredId)] = {
            wearCount: garment.wearCount,
            lastWornDate: garment.lastWornDate,
          };
        }
      }
      localStorage.setItem(USAGE_KEY, JSON.stringify(importedUsage));
      writePreferences(pendingImport.preferences);
      setStatus(
        `${mode === 'replace' ? 'Replaced' : 'Merged'} backup data successfully.`,
      );
      setPendingImport(null);
      window.location.reload();
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : 'The backup could not be restored.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function resetAllData() {
    if (
      !window.confirm(
        'Reset all garments, outfits, calendar entries, and local preferences? This cannot be undone.',
      )
    ) {
      return;
    }
    const emptyBackup: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      garments: [],
      savedOutfits: [],
      calendarEntries: [],
      preferences: { ...DEFAULT_PREFERENCES },
    };
    setBusy(true);
    try {
      const response = await fetch('/profile/backup/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ mode: 'replace', payload: emptyBackup }),
      });
      await jsonResponse(response);
      localStorage.removeItem(USAGE_KEY);
      localStorage.removeItem('closetmate:discover-season:v1');
      localStorage.removeItem('closetmate:discover-weather-cache:v1');
      writePreferences({ ...DEFAULT_PREFERENCES });
      window.location.reload();
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : 'Reset could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadSampleWardrobe() {
    setBusy(true);
    try {
      await jsonResponse(
        await fetch('/wardrobe/sample', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        }),
      );
      window.location.reload();
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : 'Sample garments could not be loaded.',
      );
    } finally {
      setBusy(false);
    }
  }

  const firstUnworn = garments.find((garment) => {
    const count = garment.wearCount ?? 0;
    const lastWorn = garment.lastWornDate
      ? Date.parse(garment.lastWornDate)
      : null;
    return (
      count === 0 ||
      (lastWorn != null &&
        Number.isFinite(lastWorn) &&
        Date.now() - lastWorn >= 30 * 86_400_000)
    );
  });
  const themeChoices: Array<{ value: ThemePreference; label: string }> = [
    { value: 'light', label: '☀️ Light' },
    { value: 'dark', label: '🌙 Dark' },
    { value: 'system', label: '💻 System' },
  ];
  const colorSegments = stats.colorBuckets
    .map((bucket) => `${bucket.color} ${bucket.percentage}%`)
    .join(', ');

  return (
    <div className="mx-auto w-full max-w-6xl pb-24 text-[#111827] dark:text-[#F5F5F5] md:pb-10">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Wardrobe Hub &amp; Profile
          </h1>
          <p className="mt-1 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
            Your personal closet insights, styling preferences, and local-first
            data controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1.5 text-xs font-medium text-[#047857] dark:border-[#064E3B] dark:bg-[#052E24] dark:text-[#6EE7B7]">
            ● Local-First Storage Active • Zero Cloud
          </span>
          <a
            href="/wardrobe/new"
            className="rounded-lg bg-[#4338CA] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#3730A3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4338CA]"
          >
            + New Garment
          </a>
        </div>
      </header>

      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808] sm:p-5">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#6B7280] dark:text-[#9CA3AF]">
          Your Closet at a Glance
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Total Garments"
            value={String(stats.totalGarments)}
            detail={`+${stats.addedThisMonth} added this month`}
            detailClass="text-[#059669]"
          />
          <MetricCard
            label="Saved Outfits"
            value={String(stats.savedOutfits)}
            detail={`${stats.scheduledOutfits} scheduled`}
          />
          <MetricCard
            label="Most Worn Piece"
            value={stats.mostWornPiece?.name ?? '—'}
            detail={
              stats.mostWornCount > 0
                ? `${stats.mostWornCount} wears`
                : 'No wears logged yet'
            }
            detailClass="text-[#4338CA]"
            valueIcon={
              stats.mostWornPiece
                ? categoryIconFor(stats.mostWornPiece.category)
                : undefined
            }
          />
          <div className="rounded-xl border border-[#E5E7EB] p-4 dark:border-[#262626]">
            <p className="truncate text-2xl font-bold">
              {stats.unwornGems} Items
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-sm text-[#6B7280] dark:text-[#9CA3AF]">
                Unworn Gems (30d+)
              </span>
              {firstUnworn ? (
                <a
                  href={`/discover?lockedGarmentId=${encodeURIComponent(String(firstUnworn.id))}`}
                  className="shrink-0 text-xs font-semibold text-[#3730A3] hover:underline dark:text-[#C4B5FD]"
                >
                  Style Now →
                </a>
              ) : (
                <span className="text-xs text-[#9CA3AF]">All in rotation</span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 border-t border-[#E5E7EB] pt-4 dark:border-[#262626]">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280] dark:text-[#9CA3AF]">
            Wardrobe Color Palette
          </h3>
          {garments.length ? (
            <div
              aria-label={colorSegments}
              className="flex h-3 overflow-hidden rounded-full bg-[#F3F4F6] dark:bg-[#262626]"
            >
              {stats.colorBuckets.map((bucket) => (
                <div
                  key={bucket.name}
                  aria-label={`${bucket.name}: ${bucket.percentage}%`}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                  style={{
                    width: `${bucket.percentage}%`,
                    backgroundColor: bucket.color,
                  }}
                />
              ))}
            </div>
          ) : (
            <div
              aria-label="No garments in the color palette yet"
              className="h-3 rounded-full bg-[#E5E7EB] dark:bg-[#262626]"
            />
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {stats.colorBuckets.map((bucket) => (
              <span
                key={bucket.name}
                className="inline-flex items-center gap-1.5 text-xs text-[#4B5563] dark:text-[#D1D5DB]"
              >
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ backgroundColor: bucket.color }}
                />
                {bucket.name} ({bucket.percentage}%)
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808] sm:p-5">
          <h2 className="mb-5 text-base font-semibold">
            Stylist &amp; Weather Preferences
          </h2>
          <form onSubmit={(event) => void searchLocation(event)}>
            <label
              htmlFor="home-location"
              className="mb-1 block text-sm font-medium"
            >
              Home Location
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="home-location"
                value={locationQuery}
                onChange={(event) => setLocationQuery(event.target.value)}
                placeholder="Search for a city"
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#D1D5DB] bg-white px-3 text-base dark:border-[#404040] dark:bg-[#111] dark:text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-sm font-medium hover:bg-[#F9FAFB] disabled:opacity-50 dark:border-[#404040] dark:hover:bg-[#1A1A1A]"
              >
                Set City
              </button>
              <button
                type="button"
                onClick={useCurrentLocation}
                disabled={busy}
                className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-sm font-medium hover:bg-[#F9FAFB] disabled:opacity-50 dark:border-[#404040] dark:hover:bg-[#1A1A1A]"
              >
                Use Location
              </button>
            </div>
            <p className="mt-1 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
              Coordinates stay in this browser and are used only for Open-Meteo
              weather.
            </p>
          </form>

          <PreferenceGroup label="Temperature Unit">
            <SegmentedOption
              value={preferences.tempUnit}
              options={[
                { value: 'C', label: '°C' },
                { value: 'F', label: '°F' },
              ]}
              onChange={(value) =>
                updatePreference('tempUnit', value as 'C' | 'F')
              }
            />
          </PreferenceGroup>

          <PreferenceGroup
            label="Thermal Sensitivity"
            description="Adjusts layering advice based on your personal comfort."
          >
            <SegmentedOption
              value={preferences.thermalSensitivity}
              options={[
                { value: 'runs-cold', label: 'Runs Cold' },
                { value: 'normal', label: 'Normal' },
                { value: 'runs-warm', label: 'Runs Warm' },
              ]}
              onChange={(value) =>
                updatePreference(
                  'thermalSensitivity',
                  value as UserPreferences['thermalSensitivity'],
                )
              }
            />
          </PreferenceGroup>

          <PreferenceGroup
            label="Laundry Cooldown"
            description="Keeps recently worn items out of daily recommendations."
          >
            <SegmentedOption
              value={String(preferences.laundryCooldownHours)}
              options={[
                { value: '24', label: '24h' },
                { value: '48', label: '48h' },
                { value: '72', label: '72h' },
                { value: '0', label: 'Off' },
              ]}
              onChange={(value) =>
                updatePreference(
                  'laundryCooldownHours',
                  Number(value) as UserPreferences['laundryCooldownHours'],
                )
              }
            />
          </PreferenceGroup>
        </section>

        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808] sm:p-5">
          <h2 className="mb-4 text-base font-semibold">
            Local Data Vault &amp; Appearance
          </h2>
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 dark:border-[#262626] dark:bg-[#111]">
            <p className="text-sm text-[#4B5563] dark:text-[#D1D5DB]">
              Stored on this app&apos;s device. Your wardrobe, wear history, and
              calendar stay in its local database. Export anytime.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={exportBackup}
                className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-sm font-medium hover:bg-[#F9FAFB] dark:border-[#404040] dark:bg-[#080808] dark:hover:bg-[#1A1A1A]"
              >
                ⬇ Export Backup (.json)
              </button>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={busy}
                className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-sm font-medium hover:bg-[#F9FAFB] disabled:opacity-50 dark:border-[#404040] dark:bg-[#080808] dark:hover:bg-[#1A1A1A]"
              >
                ⬆ Import Backup
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(event) =>
                  void readImportFile(event.target.files?.[0])
                }
              />
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => void loadSampleWardrobe()}
                className="font-medium text-[#3730A3] hover:underline disabled:opacity-50 dark:text-[#C4B5FD]"
              >
                Load Sample Wardrobe
              </button>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new Event('closet-mate:rerun-onboarding'),
                  )
                }
                className="font-medium text-[#3730A3] hover:underline dark:text-[#C4B5FD]"
              >
                Re-run Setup Wizard
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void resetAllData()}
                className="font-medium text-[#B91C1C] hover:underline disabled:opacity-50 dark:text-[#FCA5A5]"
              >
                Reset All Data
              </button>
            </div>
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Appearance</span>
              <SegmentedOption
                value={preferences.theme}
                options={themeChoices}
                onChange={(value) =>
                  updatePreference('theme', value as ThemePreference)
                }
              />
            </div>
          </div>
        </section>
      </div>

      <nav
        aria-label="Profile links"
        className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 text-xs text-[#4B5563] dark:border-[#262626] dark:bg-[#080808] dark:text-[#D1D5DB]"
      >
        <a href="/about" className="hover:text-[#4338CA] hover:underline">
          About Closet Mate
        </a>
        <span aria-hidden="true">•</span>
        <a href="/privacy" className="hover:text-[#4338CA] hover:underline">
          Privacy Policy
        </a>
        <span aria-hidden="true">•</span>
        <a href="/terms" className="hover:text-[#4338CA] hover:underline">
          Terms of Service
        </a>
        <span aria-hidden="true">•</span>
        <a
          href="https://github.com/sagarxettri000/closet-mate"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[#4338CA] hover:underline"
        >
          GitHub Repository ↗
        </a>
      </nav>

      {(status || preferenceState.warning) && (
        <p
          role="status"
          className="mt-3 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#4B5563] dark:border-[#262626] dark:bg-[#080808] dark:text-[#D1D5DB]"
        >
          {status ?? preferenceState.warning}
        </p>
      )}

      {pendingImport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="backup-import-title"
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 text-[#111827] shadow-xl dark:border-[#262626] dark:bg-[#101010] dark:text-[#F5F5F5]">
            <h2 id="backup-import-title" className="text-lg font-semibold">
              Restore Closet Mate backup
            </h2>
            <p className="mt-2 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
              This backup contains {pendingImport.garments.length} garments,{' '}
              {pendingImport.savedOutfits.length} outfits, and{' '}
              {pendingImport.calendarEntries.length} calendar entries. Replacing
              removes your current wardrobe data.
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="rounded-lg border border-[#D1D5DB] px-4 py-2 text-sm dark:border-[#404040]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void importBackup('merge')}
                className="rounded-lg border border-[#D1D5DB] px-4 py-2 text-sm disabled:opacity-50 dark:border-[#404040]"
              >
                Merge
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void importBackup('replace')}
                className="rounded-lg bg-[#4338CA] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Replace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
  detailClass = '',
  valueIcon,
}: {
  label: string;
  value: string;
  detail: string;
  detailClass?: string;
  valueIcon?: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-[#E5E7EB] p-4 dark:border-[#262626]">
      <p className="flex min-w-0 items-center gap-2 text-2xl font-bold">
        {valueIcon && (
          <span className="shrink-0 text-xl" aria-hidden="true">
            {valueIcon}
          </span>
        )}
        <span className="truncate">{value}</span>
      </p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-sm text-[#4B5563] dark:text-[#D1D5DB]">
          {label}
        </span>
        <span
          className={`shrink-0 text-xs ${detailClass || 'text-[#6B7280] dark:text-[#9CA3AF]'}`}
        >
          {detail}
        </span>
      </div>
    </div>
  );
}

function PreferenceGroup({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="sm:max-w-[45%]">
        <p className="text-sm font-medium">{label}</p>
        {description && (
          <p className="mt-1 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

function SegmentedOption({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div
      role="group"
      className="inline-flex max-w-full flex-wrap rounded-lg border border-[#D1D5DB] p-1 dark:border-[#404040]"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
            value === option.value
              ? 'bg-[#4338CA] text-white'
              : 'text-[#4B5563] hover:bg-[#F3F4F6] dark:text-[#D1D5DB] dark:hover:bg-[#1A1A1A]'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const mount = document.getElementById('profile-app');
if (mount) {
  try {
    const data = parseBootstrap(mount.dataset.profileConfig);
    createRoot(mount).render(<ProfilePage data={data} />);
  } catch (error) {
    console.error('Profile page initialization failed:', error);
    mount.textContent =
      error instanceof Error
        ? error.message
        : 'The profile page could not be loaded.';
  }
}
