import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { generateOutfitRecommendations } from '../utils/outfitRuleEngine';
import {
  normalizePreferences,
  PREFERENCES_KEY,
  readPreferences,
} from '../utils/preferences';
import type {
  Garment,
  GarmentId,
  Season,
  WeatherContext,
} from '../types/wardrobe';
import type { UserPreferences } from '../types/preferences';

interface StudioBootstrap {
  garments: Garment[];
}

interface CreateOutfitResponse {
  outfitId: number;
  calendarEntryId: number | null;
}

interface StoredUsage {
  wearCount?: number;
  lastWornDate?: string | null;
  cooldownUntil?: number | null;
}

const SEASON_KEY = 'closetmate:garment-seasons:v1';
const USAGE_KEY = 'closetmate:discover-usage:v1';
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBootstrap(): StudioBootstrap {
  const mount = document.getElementById('outfit-studio');
  const raw = mount?.dataset.outfitConfig;
  if (!raw) throw new Error('Outfit Generator wardrobe data is missing.');
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.garments)) {
    throw new Error('Outfit Generator wardrobe data is invalid.');
  }
  const garments = parsed.garments.filter(
    (item): item is Garment =>
      isRecord(item) &&
      (typeof item.id === 'number' || typeof item.id === 'string') &&
      typeof item.name === 'string' &&
      typeof item.category === 'string',
  );
  return { garments };
}

function todayDateValue(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function fromCelsius(temperature: number, unit: 'C' | 'F'): number {
  return unit === 'F' ? (temperature * 9) / 5 + 32 : temperature;
}

function toCelsius(temperature: number, unit: 'C' | 'F'): number {
  return unit === 'F' ? ((temperature - 32) * 5) / 9 : temperature;
}

function seasonFromDate(value: string): Season {
  const month = new Date(`${value}T12:00:00`).getMonth();
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

function readSeasonMetadata(): {
  values: Record<string, string>;
  warning: string | null;
} {
  try {
    const raw = localStorage.getItem(SEASON_KEY);
    if (!raw) return { values: {}, warning: null };
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value))
      throw new Error('Season tags have an invalid format.');
    const values: Record<string, string> = {};
    for (const [id, season] of Object.entries(value)) {
      if (
        season === 'All-Season' ||
        season === 'Winter' ||
        season === 'Summer' ||
        season === 'Spring/Autumn'
      ) {
        values[id] = season;
      }
    }
    return {
      values,
      warning: null,
    };
  } catch (error) {
    return {
      values: {},
      warning:
        error instanceof Error
          ? `Some local season tags could not be read: ${error.message}`
          : 'Some local season tags could not be read.',
    };
  }
}

function readUsage(): Record<string, StoredUsage> {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!isRecord(parsed))
      throw new Error('Wear history has an invalid format.');
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([id, value]) => {
        if (!isRecord(value)) return [];
        const count = Number(value.wearCount);
        const cooldown = Number(value.cooldownUntil);
        return [
          [
            id,
            {
              wearCount:
                Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0,
              lastWornDate:
                typeof value.lastWornDate === 'string'
                  ? value.lastWornDate
                  : null,
              cooldownUntil:
                Number.isFinite(cooldown) && cooldown > 0 ? cooldown : null,
            },
          ],
        ];
      }),
    );
  } catch (error) {
    console.warn('Local wear history could not be read.', error);
    return {};
  }
}

function displayName(category: string): string {
  return category
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function OutfitGeneratorStudio({
  initialGarments,
}: {
  initialGarments: Garment[];
}) {
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    readPreferences(),
  );
  const [seasonMetadata] = useState(readSeasonMetadata);
  const [selectedDate, setSelectedDate] = useState(todayDateValue);
  const [temperatureC, setTemperatureC] = useState('');
  const [weatherNote, setWeatherNote] = useState<string | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [lockedIds, setLockedIds] = useState<GarmentId[]>([]);
  const [seed, setSeed] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [outfitName, setOutfitName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const usage = useMemo(readUsage, []);
  const season = seasonFromDate(selectedDate);
  const day = new Date(`${selectedDate}T12:00:00`).getDay();
  const dayContext = day === 0 || day === 6 ? 'weekend' : 'weekday';
  const weatherC = temperatureC.trim() === '' ? null : Number(temperatureC);
  const effectiveTemperature =
    weatherC == null || !Number.isFinite(weatherC)
      ? null
      : weatherC +
        (preferences.thermalSensitivity === 'runs-cold'
          ? -3
          : preferences.thermalSensitivity === 'runs-warm'
            ? 3
            : 0);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== PREFERENCES_KEY || !event.newValue) return;
      try {
        setPreferences(normalizePreferences(JSON.parse(event.newValue)));
      } catch {
        setStatus('Updated local preferences could not be read.');
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    const { homeLatitude: latitude, homeLongitude: longitude } = preferences;
    if (latitude == null || longitude == null) return;
    let cancelled = false;
    setWeatherLoading(true);
    setWeatherNote(null);
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('current', 'temperature_2m');
    url.searchParams.set('temperature_unit', 'celsius');
    url.searchParams.set('timezone', 'auto');
    void fetch(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(`Weather lookup failed (${response.status}).`);
        const payload: unknown = await response.json();
        if (
          !isRecord(payload) ||
          !isRecord(payload.current) ||
          !Number.isFinite(Number(payload.current.temperature_2m))
        ) {
          throw new Error('Weather service returned an invalid temperature.');
        }
        if (!cancelled) {
          setTemperatureC(String(payload.current.temperature_2m));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setWeatherNote(
            error instanceof Error
              ? `${error.message} Enter a temperature manually or use seasonal rules.`
              : 'Weather is unavailable. Enter a temperature manually or use seasonal rules.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [preferences.homeLatitude, preferences.homeLongitude]);

  const availableGarments = useMemo(() => {
    const now = Date.now();
    return initialGarments
      .filter((garment) => {
        const taggedSeason = seasonMetadata.values[String(garment.id)];
        if (
          taggedSeason &&
          taggedSeason !== 'All-Season' &&
          !(
            taggedSeason === 'Spring/Autumn' &&
            (season === 'spring' || season === 'autumn')
          ) &&
          taggedSeason.toLowerCase() !== season
        ) {
          return false;
        }
        const localUsage = usage[String(garment.id)];
        const cooldownUntil =
          preferences.laundryCooldownHours === 0
            ? 0
            : localUsage?.lastWornDate
              ? Date.parse(localUsage.lastWornDate) +
                preferences.laundryCooldownHours * 60 * 60 * 1000
              : (localUsage?.cooldownUntil ?? 0);
        return !cooldownUntil || cooldownUntil <= now;
      })
      .map((garment) => ({
        ...garment,
        wearCount:
          usage[String(garment.id)]?.wearCount ?? garment.wearCount ?? 0,
        lastWornDate:
          usage[String(garment.id)]?.lastWornDate ??
          garment.lastWornDate ??
          null,
      }));
  }, [
    initialGarments,
    preferences.laundryCooldownHours,
    season,
    seasonMetadata.values,
    usage,
  ]);

  const context: WeatherContext = {
    tempC: effectiveTemperature,
    season,
    dayContext,
    now: Date.now(),
    seed,
    lockedGarmentIds: lockedIds,
  };
  const recommendations = useMemo(
    () => generateOutfitRecommendations(availableGarments, context),
    // The lock key is joined because toggling a selected piece creates a new array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      availableGarments,
      dayContext,
      effectiveTemperature,
      lockedIds.join('|'),
      season,
      seed,
    ],
  );
  const selectedRecommendation =
    recommendations[selectedIndex] ?? recommendations[0] ?? null;

  function toggleLock(id: GarmentId) {
    setLockedIds((previous) =>
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id],
    );
    setSelectedIndex(0);
  }

  async function saveOutfit() {
    if (!selectedRecommendation) return;
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch('/outfits', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: outfitName.trim() || selectedRecommendation.name,
          notes: selectedRecommendation.reasons.join(' · '),
          category: selectedRecommendation.garments.map(
            (garment) => garment.category,
          ),
          garmentId: selectedRecommendation.garments.map((garment) =>
            String(garment.id),
          ),
          ...(selectedDate ? { scheduleDate: selectedDate } : {}),
        }),
      });
      if (!response.ok)
        throw new Error(`Outfit could not be saved (${response.status}).`);
      const result: unknown = await response.json();
      if (
        !isRecord(result) ||
        !Number.isSafeInteger(Number(result.outfitId)) ||
        Number(result.outfitId) < 1
      ) {
        throw new Error('Closet Mate returned an invalid saved-outfit result.');
      }
      const saved: CreateOutfitResponse = {
        outfitId: Number(result.outfitId),
        calendarEntryId:
          result.calendarEntryId == null
            ? null
            : Number(result.calendarEntryId),
      };
      setStatus(
        saved.calendarEntryId
          ? 'Outfit saved and added to your calendar.'
          : 'Outfit saved to your closet.',
      );
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : 'Outfit could not be saved.',
      );
    } finally {
      setBusy(false);
    }
  }

  const hasTop = availableGarments.some((garment) =>
    ['t-shirts', 'shirts'].includes(garment.category.toLowerCase()),
  );
  const hasBottom = availableGarments.some((garment) =>
    ['jeans', 'pants-trousers', 'joggers-sweatpants', 'shorts'].includes(
      garment.category.toLowerCase(),
    ),
  );

  return (
    <div className="mx-auto w-full max-w-6xl pb-24 text-[#111827] dark:text-[#F5F5F5] md:pb-10">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-700 dark:text-indigo-300">
            Closet Mate Studio
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">
            Outfit Generator
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#6B7280] dark:text-[#9CA3AF]">
            Build weather-aware looks from your own pieces. Styling rules run
            locally; no photos are sent for AI processing.
          </p>
        </div>
        <a
          href="/calendar"
          className="rounded-lg border border-base-300 px-4 py-2 text-sm font-medium hover:bg-base-200"
        >
          Open calendar planner →
        </a>
      </header>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.8fr)]">
        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm dark:border-[#262626] dark:bg-[#080808] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Today’s styling brief</h2>
              <p className="mt-1 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                {preferences.homeLocation ||
                  'Set a location in Profile for live weather'}
                {weatherLoading ? ' · Checking weather…' : ''}
              </p>
            </div>
            <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
              {season.charAt(0).toUpperCase() + season.slice(1)} · {dayContext}
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Plan for
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => {
                  setSelectedDate(event.target.value || todayDateValue());
                  setSelectedIndex(0);
                }}
                className="input input-bordered mt-1 min-h-11 w-full text-base"
              />
            </label>
            <label className="text-sm font-medium">
              Temperature °{preferences.tempUnit}
              <input
                type="number"
                step="any"
                value={
                  temperatureC === ''
                    ? ''
                    : String(
                        Math.round(
                          fromCelsius(
                            Number(temperatureC),
                            preferences.tempUnit,
                          ) * 10,
                        ) / 10,
                      )
                }
                onChange={(event) => {
                  const value = event.target.value;
                  setTemperatureC(
                    value === ''
                      ? ''
                      : String(toCelsius(Number(value), preferences.tempUnit)),
                  );
                }}
                placeholder="Seasonal rules"
                className="input input-bordered mt-1 min-h-11 w-full text-base"
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
            Comfort setting: {preferences.thermalSensitivity.replace('-', ' ')}{' '}
            · Laundry cooldown: {preferences.laundryCooldownHours || 'Off'}h
          </p>
          {weatherNote && (
            <p
              role="status"
              className="mt-2 text-xs text-amber-700 dark:text-amber-300"
            >
              {weatherNote}
            </p>
          )}
          {seasonMetadata.warning && (
            <p
              role="status"
              className="mt-2 text-xs text-amber-700 dark:text-amber-300"
            >
              {seasonMetadata.warning}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Lock pieces into the look</h2>
            <button
              type="button"
              onClick={() => {
                setSeed((current) => current + 1);
                setSelectedIndex(0);
              }}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950"
            >
              ↻ Generate new looks
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {availableGarments.map((garment) => (
              <button
                key={String(garment.id)}
                type="button"
                aria-pressed={lockedIds.includes(garment.id)}
                onClick={() => toggleLock(garment.id)}
                className={`flex min-h-12 min-w-0 items-center gap-2 rounded-xl border p-2 text-left text-xs transition ${
                  lockedIds.includes(garment.id)
                    ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950'
                    : 'border-base-300 hover:bg-base-200'
                }`}
              >
                {garment.imageUrl ? (
                  <img
                    src={garment.imageUrl}
                    alt=""
                    className="size-9 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-base-200 text-base-content/45">
                    ◇
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {garment.name}
                  </span>
                  <span className="block truncate text-base-content/55">
                    {displayName(garment.category)}
                  </span>
                </span>
                {lockedIds.includes(garment.id) && (
                  <span className="ml-auto text-indigo-700">●</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <aside className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm dark:border-[#262626] dark:bg-[#080808] sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Generated looks</h2>
              <p className="mt-1 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                {recommendations.length} local rule-based options
              </p>
            </div>
            {selectedRecommendation && (
              <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                {selectedRecommendation.score}% match
              </span>
            )}
          </div>
          {selectedRecommendation ? (
            <>
              <label className="mt-4 block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                Outfit name
                <input
                  value={outfitName || selectedRecommendation.name}
                  onChange={(event) => setOutfitName(event.target.value)}
                  maxLength={120}
                  className="input input-bordered mt-1 min-h-11 w-full text-base"
                />
              </label>
              <div className="mt-4 space-y-2">
                {selectedRecommendation.garments.map((garment) => (
                  <div
                    key={String(garment.id)}
                    className="flex items-center gap-3 rounded-xl border border-base-300 p-2"
                  >
                    {garment.imageUrl ? (
                      <img
                        src={garment.imageUrl}
                        alt=""
                        className="size-14 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="flex size-14 items-center justify-center rounded-lg bg-base-200 text-2xl text-base-content/45">
                        ◇
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {garment.name}
                      </p>
                      <p className="text-xs text-base-content/55">
                        {displayName(garment.category)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {selectedRecommendation.reasons.map((reason) => (
                  <li
                    key={reason}
                    className="rounded-full bg-base-200 px-2.5 py-1 text-[11px] text-base-content/70"
                  >
                    {reason}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => void saveOutfit()}
                disabled={busy}
                className="mt-4 min-h-12 w-full rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Saving…' : `Save & schedule for ${selectedDate}`}
              </button>
            </>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-base-300 p-5 text-center">
              <p className="font-semibold">
                Add a top and a bottom to get started
              </p>
              <p className="mt-1 text-sm text-base-content/60">
                {hasTop
                  ? 'Add trousers, jeans, joggers, or shorts.'
                  : hasBottom
                    ? 'Add a shirt or T-shirt.'
                    : 'Your closet needs at least one shirt and one bottom.'}
              </p>
              <a
                href="/wardrobe/new"
                className="mt-3 inline-flex rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white"
              >
                Add a garment
              </a>
            </div>
          )}
          {recommendations.length > 1 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-base-content/45">
                More looks
              </p>
              <div className="flex flex-wrap gap-2">
                {recommendations.slice(0, 6).map((recommendation, index) => (
                  <button
                    key={recommendation.key}
                    type="button"
                    aria-pressed={index === selectedIndex}
                    onClick={() => {
                      setSelectedIndex(index);
                      setOutfitName('');
                    }}
                    className={`min-h-10 rounded-full border px-3 text-xs font-medium ${
                      index === selectedIndex
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-base-300 hover:bg-base-200'
                    }`}
                  >
                    {recommendation.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {status && (
            <p
              role="status"
              className="mt-3 rounded-lg bg-base-200 px-3 py-2 text-sm"
            >
              {status}
              {status.includes('calendar') ? (
                <a
                  href="/calendar"
                  className="ml-2 font-semibold text-indigo-700 underline dark:text-indigo-300"
                >
                  View Calendar →
                </a>
              ) : status.includes('saved') ? (
                <a
                  href="/outfits"
                  className="ml-2 font-semibold text-indigo-700 underline dark:text-indigo-300"
                >
                  View Saved Outfits →
                </a>
              ) : null}
            </p>
          )}
        </aside>
      </section>
    </div>
  );
}

const mount = document.getElementById('outfit-studio');
if (mount) {
  try {
    const bootstrap = readBootstrap();
    createRoot(mount).render(
      <OutfitGeneratorStudio initialGarments={bootstrap.garments} />,
    );
  } catch (error) {
    console.error('Outfit Generator initialization failed:', error);
    mount.textContent =
      error instanceof Error
        ? error.message
        : 'The Outfit Generator could not be loaded.';
  }
}
