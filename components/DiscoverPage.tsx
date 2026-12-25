import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createRoot } from 'react-dom/client';
import { generateOutfitRecommendations } from '../utils/outfitRuleEngine';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_KEY,
  readPreferences,
} from '../utils/preferences';
import type {
  DayContext,
  Garment,
  GarmentId,
  RecommendationResult,
  Season,
  WeatherContext,
} from '../types/wardrobe';
import type { UserPreferences } from '../types/preferences';

const USAGE_KEY = 'closetmate:discover-usage:v1';
const SEASON_KEY = 'closetmate:discover-season:v1';
const LOCATION_KEY = 'closetmate:discover-weather-location:v1';
const WEATHER_KEY = 'closetmate:discover-weather-cache:v1';
const WEATHER_TTL_MS = 60 * 60 * 1000;
const GARMENT_SEASONS_KEY = 'closetmate:garment-seasons:v1';

interface UsageRecord {
  wearCount: number;
  lastWornDate: string | null;
  cooldownUntil: number | null;
}

type UsageState = Record<string, UsageRecord>;

interface WeatherLocation {
  latitude: number;
  longitude: number;
  label: string;
}

interface WeatherReading {
  temperatureC: number;
  code: number;
  condition: string;
  emoji: string;
}

interface WeatherCache {
  location: WeatherLocation;
  reading: WeatherReading;
  cachedAt: number;
}

interface InitialSettings {
  usage: UsageState;
  season: Season;
  location: WeatherLocation | null;
  cache: WeatherCache | null;
  preferences: UserPreferences;
  warning: string | null;
}

interface DiscoverBootstrap {
  garments: Garment[];
}

interface CreatedOutfit {
  outfitId: number;
  calendarEntryId: number | null;
}

interface ToastState {
  text: string;
  tone: 'success' | 'error' | 'info';
  undoAvailable?: boolean;
}

interface UndoRecord {
  outfitId: number;
  calendarEntryId: number;
  previousUsage: UsageState;
}

interface DiscoverPageProps {
  initialGarments: Garment[];
}

const SEASONS: Array<{ value: Season; label: string; emoji: string }> = [
  { value: 'spring', label: 'Spring', emoji: '🌷' },
  { value: 'summer', label: 'Summer', emoji: '☀️' },
  { value: 'autumn', label: 'Autumn', emoji: '🍂' },
  { value: 'winter', label: 'Winter', emoji: '❄️' },
];

const CATEGORY_LABELS: Record<string, string> = {
  't-shirts': 'T-shirt',
  shirts: 'Shirt',
  sweaters: 'Sweater',
  sweatshirts: 'Sweatshirt',
  hoodies: 'Hoodie',
  jackets: 'Jacket',
  coats: 'Coat',
  'blazers-suits': 'Blazer',
  jeans: 'Jeans',
  'pants-trousers': 'Pants',
  'joggers-sweatpants': 'Joggers',
  shorts: 'Shorts',
};

const COLOR_SWATCHES: Record<string, string> = {
  red: '#dc2626',
  pink: '#ec4899',
  orange: '#f97316',
  yellow: '#eab308',
  green: '#16a34a',
  blue: '#2563eb',
  purple: '#7c3aed',
  black: '#111827',
  white: '#ffffff',
  grey: '#9ca3af',
  gray: '#9ca3af',
  beige: '#d6c7a1',
  brown: '#854d0e',
  gold: '#ca8a04',
  silver: '#cbd5e1',
  navy: '#1e3a8a',
  'denim blue': '#466b8c',
};

const DEMO_COLOR = '#d1d5db';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readGarmentSeasons(): {
  values: Record<string, string>;
  warning: string | null;
} {
  try {
    const raw = localStorage.getItem(GARMENT_SEASONS_KEY);
    if (!raw) return { values: {}, warning: null };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed))
      throw new Error('Season tags have an invalid format.');
    return {
      values: Object.fromEntries(
        Object.entries(parsed).filter(
          ([, season]) =>
            season === 'All-Season' ||
            season === 'Winter' ||
            season === 'Summer' ||
            season === 'Spring/Autumn',
        ),
      ) as Record<string, string>,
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

function parseGarment(value: unknown): Garment | null {
  if (!isRecord(value)) return null;
  const id = value.id;
  if (
    (typeof id !== 'number' && typeof id !== 'string') ||
    typeof value.category !== 'string'
  ) {
    return null;
  }
  return {
    id,
    name:
      typeof value.name === 'string' && value.name.trim()
        ? value.name
        : value.category,
    category: value.category,
    color: typeof value.color === 'string' ? value.color : null,
    imageUrl: typeof value.imageUrl === 'string' ? value.imageUrl : null,
    archived: value.archived === true,
  };
}

function parseBootstrap(element: HTMLElement): DiscoverBootstrap {
  const raw = element.dataset.discoverConfig;
  if (!raw) throw new Error('Discover wardrobe data is missing.');
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || !Array.isArray(value.garments)) {
    throw new Error('Discover wardrobe data has an invalid format.');
  }
  const garments = value.garments
    .map(parseGarment)
    .filter((garment): garment is Garment => garment !== null);
  return { garments };
}

function dateKey(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function seasonForDate(date: Date): Season {
  const month = date.getMonth() + 1;
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

function garmentMatchesSeason(
  tag: string | undefined,
  season: Season,
): boolean {
  if (!tag || tag === 'All-Season') return true;
  if (tag === 'Spring/Autumn')
    return season === 'spring' || season === 'autumn';
  return tag.toLowerCase() === season;
}

function dayContextForDate(date: Date): DayContext {
  return date.getDay() === 0 || date.getDay() === 6 ? 'weekend' : 'weekday';
}

function validSeason(value: unknown): value is Season {
  return SEASONS.some((season) => season.value === value);
}

function parseUsage(value: unknown): UsageState {
  if (!isRecord(value)) return {};
  const result: UsageState = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    const count = Number(raw.wearCount);
    const cooldown = Number(raw.cooldownUntil);
    result[id] = {
      wearCount: Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0,
      lastWornDate:
        typeof raw.lastWornDate === 'string' ? raw.lastWornDate : null,
      cooldownUntil:
        Number.isFinite(cooldown) && cooldown > 0 ? cooldown : null,
    };
  }
  return result;
}

function parseLocation(value: unknown): WeatherLocation | null {
  if (!isRecord(value)) return null;
  const latitude = Number(value.latitude);
  const longitude = Number(value.longitude);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return {
    latitude,
    longitude,
    label: typeof value.label === 'string' ? value.label : 'Local weather',
  };
}

function weatherDescription(
  code: number,
): Pick<WeatherReading, 'condition' | 'emoji'> {
  if (code === 0) return { condition: 'Clear', emoji: '☀️' };
  if (code === 1) return { condition: 'Mostly clear', emoji: '🌤️' };
  if (code === 2) return { condition: 'Partly cloudy', emoji: '⛅' };
  if (code === 3) return { condition: 'Overcast', emoji: '☁️' };
  if (code === 45 || code === 48) return { condition: 'Foggy', emoji: '🌫️' };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', emoji: '🌦️' };
  if (code >= 61 && code <= 67) return { condition: 'Rain', emoji: '🌧️' };
  if (code >= 71 && code <= 77) return { condition: 'Snow', emoji: '❄️' };
  if (code >= 80 && code <= 82) return { condition: 'Showers', emoji: '🌦️' };
  if (code === 85 || code === 86)
    return { condition: 'Snow showers', emoji: '🌨️' };
  if (code >= 95) return { condition: 'Thunderstorms', emoji: '⛈️' };
  return { condition: 'Current conditions', emoji: '🌡️' };
}

function parseWeatherCache(value: unknown): WeatherCache | null {
  if (!isRecord(value) || !isRecord(value.reading)) return null;
  const location = parseLocation(value.location);
  const temperatureC = Number(value.reading.temperatureC);
  const code = Number(value.reading.code);
  const cachedAt = Number(value.cachedAt);
  if (
    !location ||
    !Number.isFinite(temperatureC) ||
    !Number.isFinite(code) ||
    !Number.isFinite(cachedAt)
  ) {
    return null;
  }
  const description = weatherDescription(code);
  return {
    location,
    reading: {
      temperatureC,
      code,
      condition:
        typeof value.reading.condition === 'string'
          ? value.reading.condition
          : description.condition,
      emoji:
        typeof value.reading.emoji === 'string'
          ? value.reading.emoji
          : description.emoji,
    },
    cachedAt,
  };
}

function readInitialSettings(): InitialSettings {
  const empty: InitialSettings = {
    usage: {},
    season: seasonForDate(new Date()),
    location: null,
    cache: null,
    preferences: { ...DEFAULT_PREFERENCES },
    warning: null,
  };
  try {
    const usageRaw = localStorage.getItem(USAGE_KEY);
    const seasonRaw = localStorage.getItem(SEASON_KEY);
    const locationRaw = localStorage.getItem(LOCATION_KEY);
    const cacheRaw = localStorage.getItem(WEATHER_KEY);
    const preferences = readPreferences();
    return {
      usage: usageRaw ? parseUsage(JSON.parse(usageRaw)) : {},
      season: seasonRaw && validSeason(seasonRaw) ? seasonRaw : empty.season,
      location: locationRaw
        ? parseLocation(JSON.parse(locationRaw))
        : preferences.homeLatitude != null && preferences.homeLongitude != null
          ? {
              latitude: preferences.homeLatitude,
              longitude: preferences.homeLongitude,
              label: preferences.homeLocation,
            }
          : null,
      cache: cacheRaw ? parseWeatherCache(JSON.parse(cacheRaw)) : null,
      preferences,
      warning: null,
    };
  } catch {
    return {
      ...empty,
      warning:
        'Browser storage is unavailable. Local wear history may not persist.',
    };
  }
}

function writeLocalValue(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function sameLocation(
  first: WeatherLocation,
  second: WeatherLocation,
): boolean {
  return (
    Math.abs(first.latitude - second.latitude) < 0.01 &&
    Math.abs(first.longitude - second.longitude) < 0.01
  );
}

function categoryLabel(category: string): string {
  const normalized = category.trim().toLowerCase();
  return CATEGORY_LABELS[normalized] ?? category.replace(/-/g, ' ');
}

function colorSwatch(color?: string | null): string {
  const normalized = color?.split(',')[0].trim().toLowerCase();
  return normalized ? (COLOR_SWATCHES[normalized] ?? DEMO_COLOR) : DEMO_COLOR;
}

function colorIsLight(color?: string | null): boolean {
  const swatch = colorSwatch(color);
  return swatch === '#ffffff' || swatch === '#d1d5db' || swatch === '#cbd5e1';
}

function displayTemperature(temperatureC: number, unit: 'C' | 'F'): string {
  const temperature = unit === 'F' ? (temperatureC * 9) / 5 + 32 : temperatureC;
  return `${Math.round(temperature)}°${unit}`;
}

function displayedGarments(
  garments: Garment[],
  usage: UsageState,
  cooldownHours: number,
): Garment[] {
  return garments.map((garment) => {
    const record = usage[String(garment.id)];
    const lastWorn = record?.lastWornDate
      ? Date.parse(record.lastWornDate)
      : Number.NaN;
    const cooldownUntil =
      cooldownHours === 0
        ? null
        : Number.isFinite(lastWorn)
          ? lastWorn + cooldownHours * 60 * 60 * 1000
          : record?.cooldownUntil;
    return {
      ...garment,
      wearCount: record?.wearCount ?? garment.wearCount ?? 0,
      lastWornDate: record?.lastWornDate ?? garment.lastWornDate ?? null,
      cooldownUntil: cooldownUntil ?? garment.cooldownUntil ?? null,
    };
  });
}

async function readJsonResponse(response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new Error(
      `The request failed (${response.status}${response.statusText ? ` ${response.statusText}` : ''}).`,
    );
  }
  return response.json() as Promise<unknown>;
}

function parseCreatedOutfit(value: unknown): CreatedOutfit {
  if (!isRecord(value))
    throw new Error('The server returned an invalid outfit result.');
  const outfitId = Number(value.outfitId);
  const calendarEntryId =
    value.calendarEntryId == null ? null : Number(value.calendarEntryId);
  if (
    !Number.isInteger(outfitId) ||
    outfitId < 1 ||
    (calendarEntryId != null &&
      (!Number.isInteger(calendarEntryId) || calendarEntryId < 1))
  ) {
    throw new Error('The server returned an invalid outfit result.');
  }
  return { outfitId, calendarEntryId };
}

async function createOutfit(
  recommendation: RecommendationResult,
  scheduleDate?: string,
): Promise<CreatedOutfit> {
  const response = await fetch('/outfits', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: recommendation.name,
      notes: recommendation.reasons.join(' · '),
      category: recommendation.garments.map((garment) => garment.category),
      garmentId: recommendation.garments.map((garment) => String(garment.id)),
      ...(scheduleDate ? { scheduleDate } : {}),
    }),
  });
  return parseCreatedOutfit(await readJsonResponse(response));
}

function GarmentArtwork({
  garment,
  className = '',
}: {
  garment: Garment;
  className?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const category = garment.category.toLowerCase();
  const color = colorSwatch(garment.color);
  const bottom =
    category === 'jeans' ||
    category === 'shorts' ||
    category === 'pants-trousers' ||
    category === 'joggers-sweatpants';

  useEffect(() => {
    setImageFailed(false);
  }, [garment.imageUrl]);

  if (garment.imageUrl && !imageFailed) {
    return (
      <img
        src={garment.imageUrl}
        alt={garment.name}
        className={`h-full w-full object-cover ${className}`}
        loading="lazy"
        onError={() => setImageFailed(true)}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 100 120"
      className={`h-full w-full ${className}`}
      aria-hidden="true"
    >
      {bottom ? (
        <path
          d="M28 12h44l8 22-7 74H53l-3-42-3 42H27l-7-74z"
          fill={color}
          stroke="#64748b"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="m32 13 18 8 18-8 21 17-13 20-9-7v65H33V43l-9 7-13-20z"
          fill={color}
          stroke="#64748b"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      <path
        d={bottom ? 'M50 65v41' : 'M50 23v24'}
        stroke={colorIsLight(garment.color) ? '#64748b' : '#ffffff'}
        strokeOpacity=".45"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GarmentCard({
  garment,
  locked,
  onToggleLock,
  compact = false,
}: {
  garment: Garment;
  locked: boolean;
  onToggleLock: (id: GarmentId) => void;
  compact?: boolean;
}) {
  const wears = Math.max(0, Number(garment.wearCount ?? 0) || 0);
  const displayGarmentId = encodeURIComponent(String(garment.id));

  return (
    <article
      className={`relative flex min-w-0 items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white p-2.5 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808] ${
        compact ? 'gap-2 p-2' : ''
      }`}
    >
      <a
        href={`/wardrobe/${displayGarmentId}`}
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] dark:border-[#262626] dark:bg-[#101010] ${
          compact ? 'size-12' : 'size-20'
        }`}
        aria-label={`View ${garment.name}`}
      >
        <GarmentArtwork garment={garment} />
      </a>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1.5">
          <span
            className={`shrink-0 rounded-full border border-black/5 ${
              compact ? 'size-2.5' : 'size-3'
            }`}
            style={{ backgroundColor: colorSwatch(garment.color) }}
            aria-label={
              garment.color ? `${garment.color} garment` : 'Color not set'
            }
            title={garment.color ?? 'Color not set'}
          />
          <p
            className={`truncate font-semibold text-[#111827] dark:text-[#F5F5F5] ${
              compact ? 'text-xs' : 'text-sm'
            }`}
            title={garment.name}
          >
            {garment.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] text-[#4B5563] dark:bg-[#1B1B1B] dark:text-[#D1D5DB]">
            {categoryLabel(garment.category)}
          </span>
          {!compact && (
            <span className="text-xs text-[#6B7280] dark:text-[#9CA3AF]">
              {wears} {wears === 1 ? 'wear' : 'wears'}
            </span>
          )}
        </div>
      </div>
      {!compact && (
        <button
          type="button"
          className={`flex size-8 shrink-0 items-center justify-center rounded-lg transition hover:bg-[#F3F4F6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4338CA] dark:hover:bg-[#1B1B1B] ${
            locked
              ? 'bg-[#4338CA] text-white'
              : 'text-[#6B7280] dark:text-[#9CA3AF]'
          }`}
          aria-label={`${locked ? 'Unlock' : 'Lock'} ${garment.name}`}
          aria-pressed={locked}
          title={`${locked ? 'Unlock' : 'Lock'} this piece`}
          onClick={() => onToggleLock(garment.id)}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            aria-hidden="true"
          >
            <path
              d={
                locked
                  ? 'M7 10V7a5 5 0 0 1 10 0v3m-11 0h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z'
                  : 'M7 10V7a5 5 0 0 1 9.8-1M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z'
              }
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </article>
  );
}

function EmptyClosetIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-8" fill="none" aria-hidden="true">
      <path
        d="M24 8a4 4 0 0 0-4 4c0 1.7 1 2.9 2.3 3.7 1 .6 1.7 1.3 1.7 2.5v1.3m0-11.5 15 13.8a2 2 0 0 1-1.4 3.5H10.4A2 2 0 0 1 9 21.3L24 8Z"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m17 32-1.2 4 4-1.2 4 1.2-1.2-4 1.2-4-4 1.2-4-1.2 1.2 4Zm15-2-.7 2.3 2.2-.7 2.3.7-.7-2.3.7-2.2-2.3.7-2.2-.7.7 2.2Z"
        fill="currentColor"
      />
    </svg>
  );
}

function MiniCombination({
  recommendation,
}: {
  recommendation: RecommendationResult;
}) {
  return (
    <div className="flex gap-2" aria-label="Garments in this combination">
      {recommendation.garments.map((garment) => (
        <div
          key={String(garment.id)}
          className="flex size-[4.25rem] items-center justify-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] dark:border-[#262626] dark:bg-[#101010]"
        >
          <GarmentArtwork garment={garment} />
        </div>
      ))}
    </div>
  );
}

function getLocationLabel(result: Record<string, unknown>): string {
  const name = typeof result.name === 'string' ? result.name : 'Local weather';
  const region = typeof result.admin1 === 'string' ? result.admin1 : '';
  return region && region.toLowerCase() !== name.toLowerCase()
    ? `${name}, ${region}`
    : name;
}

function DiscoverPage({ initialGarments }: DiscoverPageProps) {
  const [initialSettings] = useState(readInitialSettings);
  const [garmentSeasons] = useState(readGarmentSeasons);
  const [garments, setGarments] = useState(initialGarments);
  const [usage, setUsage] = useState(initialSettings.usage);
  const [season, setSeason] = useState(initialSettings.season);
  const [dayContext, setDayContext] = useState<DayContext>(() =>
    dayContextForDate(new Date()),
  );
  const [weatherLocation, setWeatherLocation] = useState(
    initialSettings.location,
  );
  const [weather, setWeather] = useState(
    initialSettings.cache?.reading ?? null,
  );
  const [weatherMode, setWeatherMode] = useState<'live' | 'cached' | 'season'>(
    initialSettings.cache ? 'cached' : 'season',
  );
  const [preferences, setPreferences] = useState(initialSettings.preferences);
  const [weatherMessage, setWeatherMessage] = useState<string | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [city, setCity] = useState('');
  const [seasonWarning, setSeasonWarning] = useState<string | null>(
    initialSettings.warning ?? garmentSeasons.warning,
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lockedIds, setLockedIds] = useState<GarmentId[]>(() => {
    const requestedId = new URLSearchParams(window.location.search).get(
      'lockedGarmentId',
    );
    const requestedGarment = initialGarments.find(
      (garment) => String(garment.id) === requestedId,
    );
    return requestedGarment ? [requestedGarment.id] : [];
  });
  const [seed, setSeed] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const weatherDialog = useRef<HTMLDialogElement>(null);
  const toastTimer = useRef<number | null>(null);
  const undoRecord = useRef<UndoRecord | null>(null);

  const currentDayContext = dayContext;
  const effectiveTempC =
    weather == null
      ? null
      : weather.temperatureC +
        (preferences.thermalSensitivity === 'runs-cold'
          ? -3
          : preferences.thermalSensitivity === 'runs-warm'
            ? 3
            : 0);
  const activeGarments = useMemo(
    () =>
      displayedGarments(garments, usage, preferences.laundryCooldownHours)
        .filter((garment) => !garment.archived)
        .filter((garment) =>
          garmentMatchesSeason(
            garmentSeasons.values[String(garment.id)],
            season,
          ),
        ),
    [
      garments,
      garmentSeasons.values,
      preferences.laundryCooldownHours,
      season,
      usage,
    ],
  );
  const lockedKey = lockedIds.map(String).join('|');
  const recommendationContext: WeatherContext = {
    tempC: effectiveTempC,
    season,
    dayContext: currentDayContext,
    now: Date.now(),
    seed,
    lockedGarmentIds: lockedIds,
  };
  const recommendations = useMemo(
    () => generateOutfitRecommendations(activeGarments, recommendationContext),
    // The joined lock key prevents array identity from triggering needless rescoring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeGarments,
      currentDayContext,
      lockedKey,
      season,
      seed,
      weather?.temperatureC,
      preferences.thermalSensitivity,
    ],
  );
  const selectedRecommendation =
    recommendations[selectedIndex] ?? recommendations[0] ?? null;
  const alternatives = selectedRecommendation
    ? recommendations
        .filter((item) => item.key !== selectedRecommendation.key)
        .slice(0, 3)
    : [];
  const hasTop = activeGarments.some((garment) =>
    ['t-shirts', 'shirts'].includes(garment.category.toLowerCase()),
  );
  const hasBottom = activeGarments.some((garment) =>
    ['jeans', 'pants-trousers', 'joggers-sweatpants', 'shorts'].includes(
      garment.category.toLowerCase(),
    ),
  );
  const coreWardrobeReady =
    activeGarments.filter((garment) => !garment.archived).length >= 2 &&
    hasTop &&
    hasBottom;
  const selectedSeason = SEASONS.find((item) => item.value === season)!;

  const showToast = useCallback((next: ToastState, duration = 5000) => {
    if (toastTimer.current != null) {
      window.clearTimeout(toastTimer.current);
    }
    setToast(next);
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      undoRecord.current = null;
      toastTimer.current = null;
    }, duration);
  }, []);

  const refreshWeather = useCallback(
    async (
      location: WeatherLocation,
      staleFallback: WeatherReading | null,
    ): Promise<boolean> => {
      setWeatherLoading(true);
      setWeatherMessage(null);
      try {
        const url = new URL('https://api.open-meteo.com/v1/forecast');
        url.searchParams.set('latitude', String(location.latitude));
        url.searchParams.set('longitude', String(location.longitude));
        url.searchParams.set('current', 'temperature_2m,weather_code');
        url.searchParams.set('temperature_unit', 'celsius');
        url.searchParams.set('timezone', 'auto');
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const payload: unknown = await readJsonResponse(response);
        if (!isRecord(payload) || !isRecord(payload.current)) {
          throw new Error('Open-Meteo returned incomplete current conditions.');
        }
        const temperatureC = Number(payload.current.temperature_2m);
        const code = Number(payload.current.weather_code);
        if (!Number.isFinite(temperatureC) || !Number.isFinite(code)) {
          throw new Error('Open-Meteo returned invalid current conditions.');
        }
        const description = weatherDescription(code);
        const reading = { temperatureC, code, ...description };
        const cache: WeatherCache = {
          location,
          reading,
          cachedAt: Date.now(),
        };
        setWeather(reading);
        setWeatherMode('live');
        if (!writeLocalValue(WEATHER_KEY, cache)) {
          setWeatherMessage(
            'Live weather is available, but browser storage could not cache it.',
          );
        }
        return true;
      } catch {
        if (staleFallback) {
          setWeather(staleFallback);
          setWeatherMode('cached');
          setWeatherMessage(
            'Live weather is unavailable. Showing the last saved local forecast.',
          );
        } else {
          setWeather(null);
          setWeatherMode('season');
          setWeatherMessage(
            'Live weather is unavailable. Outfit matching is using your selected season.',
          );
        }
        return false;
      } finally {
        setWeatherLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const location = initialSettings.location;
    if (!location) return;
    const cached = initialSettings.cache;
    const cacheMatches = cached && sameLocation(cached.location, location);
    if (cacheMatches && Date.now() - cached.cachedAt < WEATHER_TTL_MS) {
      setWeather(cached.reading);
      setWeatherMode('cached');
      return;
    }
    void refreshWeather(location, cacheMatches ? cached.reading : null);
  }, [initialSettings, refreshWeather]);

  useEffect(
    () => () => {
      if (toastTimer.current != null) {
        window.clearTimeout(toastTimer.current);
      }
    },
    [],
  );

  function persistUsage(next: UsageState) {
    setUsage(next);
    if (!writeLocalValue(USAGE_KEY, next)) {
      setSeasonWarning(
        'Browser storage is unavailable. Wear history will reset when this page closes.',
      );
    }
  }

  function handleSeasonChange(value: Season) {
    setSeason(value);
    if (!writeLocalValue(SEASON_KEY, value)) {
      setSeasonWarning(
        'Your selected season could not be saved in browser storage.',
      );
    }
  }

  function toggleLock(id: GarmentId) {
    setLockedIds((previous) =>
      previous.includes(id)
        ? previous.filter((lockedId) => lockedId !== id)
        : [...previous, id],
    );
    setSelectedIndex(0);
  }

  function selectLocation(location: WeatherLocation) {
    setWeatherLocation(location);
    if (!writeLocalValue(LOCATION_KEY, location)) {
      setWeatherMessage(
        'The location could not be saved. Weather can still be fetched for this visit.',
      );
    }
    const cache = initialSettings.cache;
    const fallback =
      cache && sameLocation(cache.location, location) ? cache.reading : null;
    void refreshWeather(location, fallback).then((loaded) => {
      if (loaded) weatherDialog.current?.close();
    });
  }

  function requestCurrentLocation() {
    setWeatherMessage(null);
    if (!navigator.geolocation) {
      setWeatherMessage(
        'This browser does not provide location access. Search for a city or select a season instead.',
      );
      return;
    }
    setWeatherLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setWeatherLoading(false);
        selectLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          label: 'Current location',
        });
      },
      (error) => {
        setWeatherLoading(false);
        const message =
          error.code === error.PERMISSION_DENIED
            ? 'Location permission was denied. Search for a city or select a season instead.'
            : 'Your location is unavailable. Search for a city or select a season instead.';
        setWeatherMessage(message);
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 },
    );
  }

  async function searchCity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = city.trim();
    if (!query) return;
    setWeatherLoading(true);
    setWeatherMessage(null);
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
      const payload: unknown = await readJsonResponse(response);
      if (
        !isRecord(payload) ||
        !Array.isArray(payload.results) ||
        !isRecord(payload.results[0])
      ) {
        setWeatherLoading(false);
        setWeatherMessage(
          'No matching city was found. Try a nearby city or select a season.',
        );
        return;
      }
      const result = payload.results[0];
      const latitude = Number(result.latitude);
      const longitude = Number(result.longitude);
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        throw new Error('The city lookup returned invalid coordinates.');
      }
      setWeatherLoading(false);
      selectLocation({
        latitude,
        longitude,
        label: getLocationLabel(result),
      });
    } catch {
      setWeatherLoading(false);
      setWeatherMessage(
        'City weather is unavailable. Try again later or use your selected season.',
      );
    }
  }

  async function loadSampleWardrobe() {
    setBusyAction('samples');
    try {
      const response = await fetch('/wardrobe/sample', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const payload: unknown = await readJsonResponse(response);
      if (!isRecord(payload) || !Array.isArray(payload.garments)) {
        throw new Error('The sample wardrobe response was invalid.');
      }
      const samples = payload.garments
        .map(parseGarment)
        .filter((garment): garment is Garment => garment !== null);
      if (!samples.length) {
        throw new Error('No sample garments were returned.');
      }
      setGarments((current) => {
        const byId = new Map(
          current.map((garment) => [String(garment.id), garment]),
        );
        for (const sample of samples) byId.set(String(sample.id), sample);
        return [...byId.values()];
      });
      showToast({
        text: 'Sample garments were added to your local closet.',
        tone: 'success',
      });
    } catch (error) {
      showToast({
        text:
          error instanceof Error
            ? error.message
            : 'The sample wardrobe could not be loaded.',
        tone: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function saveOutfit(recommendation: RecommendationResult) {
    setBusyAction(`save:${recommendation.key}`);
    try {
      await createOutfit(recommendation);
      showToast({ text: 'Outfit saved to Outfit Generator.', tone: 'success' });
    } catch (error) {
      showToast({
        text:
          error instanceof Error
            ? error.message
            : 'The outfit could not be saved.',
        tone: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function wearToday(recommendation: RecommendationResult) {
    setBusyAction(`wear:${recommendation.key}`);
    try {
      const created = await createOutfit(recommendation, dateKey());
      if (created.calendarEntryId == null) {
        throw new Error(
          'The outfit was saved, but no calendar entry was returned.',
        );
      }
      const previousUsage = usage;
      const now = Date.now();
      const lastWornDate = dateKey(new Date(now));
      const nextUsage: UsageState = { ...usage };
      for (const garment of recommendation.garments) {
        const id = String(garment.id);
        const cooldownHours = preferences.laundryCooldownHours;
        nextUsage[id] = {
          wearCount: (usage[id]?.wearCount ?? garment.wearCount ?? 0) + 1,
          lastWornDate,
          cooldownUntil:
            cooldownHours > 0 ? now + cooldownHours * 60 * 60 * 1000 : null,
        };
      }
      persistUsage(nextUsage);
      undoRecord.current = {
        outfitId: created.outfitId,
        calendarEntryId: created.calendarEntryId,
        previousUsage,
      };
      showToast({
        text: 'Worn today and added to your calendar.',
        tone: 'success',
        undoAvailable: true,
      });
    } catch (error) {
      showToast({
        text:
          error instanceof Error
            ? error.message
            : 'The outfit could not be added to your calendar.',
        tone: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function undoWear() {
    const record = undoRecord.current;
    if (!record) return;
    setBusyAction('undo');
    try {
      const calendarResponse = await fetch(
        `/calendar/${record.calendarEntryId}/delete`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
      );
      if (!calendarResponse.ok) {
        throw new Error('The calendar entry could not be undone.');
      }
      persistUsage(record.previousUsage);
      const outfitResponse = await fetch(`/outfits/${record.outfitId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!outfitResponse.ok) {
        throw new Error(
          'The calendar entry and wear history were undone, but the generated outfit remains in Outfit Generator.',
        );
      }
      undoRecord.current = null;
      showToast({ text: 'Wear action undone.', tone: 'info' });
    } catch (error) {
      showToast({
        text:
          error instanceof Error
            ? error.message
            : 'The wear action could not be undone.',
        tone: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  }

  function nextSuggestion() {
    if (recommendations.length < 2) return;
    setSelectedIndex((current) => (current + 1) % recommendations.length);
  }

  function shuffleUnlocked() {
    setSeed((current) => current + 1);
    setSelectedIndex(0);
  }

  function renderRecommendationActions(
    recommendation: RecommendationResult,
    compact = false,
  ) {
    const saving = busyAction === `save:${recommendation.key}`;
    const wearing = busyAction === `wear:${recommendation.key}`;
    return (
      <div
        className={`flex flex-wrap items-center gap-2 ${compact ? '' : 'mt-1'}`}
      >
        <button
          type="button"
          className={`btn border-0 bg-[#4338CA] text-white hover:bg-[#3730A3] ${
            compact ? 'btn-sm flex-1' : ''
          }`}
          onClick={() => void wearToday(recommendation)}
          disabled={busyAction !== null}
        >
          {wearing ? 'Adding…' : compact ? 'Wear' : '✓ Wear Today'}
        </button>
        <button
          type="button"
          className={`btn border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F3F4F6] dark:border-[#333] dark:bg-[#080808] dark:text-[#F5F5F5] dark:hover:bg-[#1B1B1B] ${
            compact ? 'btn-sm flex-1' : ''
          }`}
          onClick={() => void saveOutfit(recommendation)}
          disabled={busyAction !== null}
        >
          {saving ? 'Saving…' : compact ? 'Save' : '☆ Save Outfit'}
        </button>
      </div>
    );
  }

  return (
    <section
      className="mx-auto max-w-4xl pb-24 text-[#111827] dark:text-[#F5F5F5] md:pb-10"
      onClick={(event) => {
        const openPopover =
          event.currentTarget.querySelector<HTMLDetailsElement>(
            'details[open]',
          );
        if (
          openPopover &&
          event.target instanceof Node &&
          !openPopover.contains(event.target)
        ) {
          openPopover.open = false;
        }
      }}
    >
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-bold tracking-tight">Discover</h1>
            <details className="relative">
              <summary
                aria-describedby="discover-how-it-works"
                className="cursor-pointer list-none rounded-full bg-[#EEF2FF] px-3 py-1 text-xs font-medium text-[#4338CA] outline-none hover:bg-[#E0E7FF] focus-visible:ring-2 focus-visible:ring-[#4338CA] dark:bg-[#1B1833] dark:text-[#C4B5FD] dark:hover:bg-[#282247]"
              >
                How it works ⓘ
              </summary>
              <div
                id="discover-how-it-works"
                role="tooltip"
                className="pointer-events-none absolute left-0 top-9 z-20 w-72 rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm leading-relaxed text-[#4B5563] shadow-lg dark:border-[#262626] dark:bg-[#111] dark:text-[#D1D5DB]"
              >
                Suggestions use deterministic wardrobe, color, weather, and
                rotation rules locally on your device. No AI or cloud service is
                used.
              </div>
            </details>
          </div>
          <p className="mt-1 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
            What to wear today, matched from your own wardrobe.
          </p>
        </div>
        <a
          href="/wardrobe/new"
          className="btn border-0 bg-[#4338CA] text-white hover:bg-[#3730A3]"
        >
          + New Garment
        </a>
      </header>

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-3 py-2 text-sm dark:border-[#262626] dark:bg-[#080808]">
          <span aria-hidden="true">{selectedSeason.emoji}</span>
          <span className="sr-only">Choose a season</span>
          <select
            value={season}
            onChange={(event) =>
              handleSeasonChange(event.target.value as Season)
            }
            aria-label="Season for outfit suggestions"
            className="max-w-24 cursor-pointer border-0 bg-transparent text-sm font-medium text-[#374151] outline-none dark:text-[#E5E7EB]"
          >
            {SEASONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#FDE7C3] bg-[#FFF7E8] px-3 py-2 text-sm text-[#854D0E] transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4338CA] dark:border-[#46351D] dark:bg-[#21180C] dark:text-[#FCD34D]"
          onClick={() => weatherDialog.current?.showModal()}
          aria-label="Set up or change local weather"
        >
          <span aria-hidden="true">{weather?.emoji ?? '☀️'}</span>
          {weather
            ? `${displayTemperature(weather.temperatureC, preferences.tempUnit)} • ${weather.condition}`
            : weatherLoading
              ? 'Loading local weather…'
              : 'Set up local weather'}
        </button>
        <div
          role="group"
          aria-label="Choose weekday or weekend outfit context"
          className="inline-flex rounded-full bg-[#E5E7EB] p-1 dark:bg-[#1B1B1B]"
        >
          {(['weekday', 'weekend'] as const).map((day) => (
            <button
              key={day}
              type="button"
              aria-pressed={currentDayContext === day}
              onClick={() => setDayContext(day)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4338CA] ${
                currentDayContext === day
                  ? 'bg-white text-[#3730A3] shadow-sm dark:bg-[#333] dark:text-[#E0E7FF]'
                  : 'text-[#4B5563] hover:text-[#111827] dark:text-[#9CA3AF] dark:hover:text-white'
              }`}
            >
              {day}
            </button>
          ))}
        </div>
      </div>

      {weather && weatherMode === 'cached' && (
        <p className="mb-4 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
          Using weather saved on this device.
        </p>
      )}

      {(seasonWarning || weatherMessage) && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#6B7280] dark:border-[#262626] dark:bg-[#080808] dark:text-[#9CA3AF]"
        >
          {seasonWarning ?? weatherMessage}
        </p>
      )}

      {!coreWardrobeReady ? (
        <section className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-12 text-center shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808]">
          <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-full bg-[#EEF2FF] text-[#4338CA] dark:bg-[#1B1833] dark:text-[#C4B5FD]">
            <EmptyClosetIcon />
          </div>
          <h2 className="text-xl font-semibold">
            Add a few pieces to get started
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[#6B7280] dark:text-[#9CA3AF]">
            Add at least one top and one bottom, and Closet Mate will build
            daily outfit combinations automatically.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <a
              href="/wardrobe/new"
              className="btn border-0 bg-[#4338CA] text-white hover:bg-[#3730A3]"
            >
              + Add your first garment
            </a>
            <button
              type="button"
              className="btn border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F3F4F6] dark:border-[#333] dark:bg-[#080808] dark:text-[#F5F5F5] dark:hover:bg-[#1B1B1B]"
              onClick={() => void loadSampleWardrobe()}
              disabled={busyAction !== null}
            >
              {busyAction === 'samples'
                ? 'Loading samples…'
                : 'Load Sample Wardrobe'}
            </button>
          </div>
          <p className="mt-3 text-xs text-[#9CA3AF] dark:text-[#737373]">
            Sample pieces are added to your local closet so you can save outfits
            and test the calendar.
          </p>
        </section>
      ) : !selectedRecommendation ? (
        <section className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-12 text-center shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808]">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-[#EEF2FF] text-[#4338CA] dark:bg-[#1B1833] dark:text-[#C4B5FD]">
            <EmptyClosetIcon />
          </div>
          <h2 className="text-lg font-semibold">
            {effectiveTempC != null && effectiveTempC < 18
              ? 'Add a warm layer for today'
              : 'Your available pieces are taking a break'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#6B7280] dark:text-[#9CA3AF]">
            {effectiveTempC != null && effectiveTempC < 18
              ? 'Cold-weather outfits need an outer layer and long bottoms. Add a hoodie, sweater, jacket, or coat to continue.'
              : preferences.laundryCooldownHours > 0
                ? `Items in laundry or their ${preferences.laundryCooldownHours}-hour wear cooldown are skipped. Add another top or bottom to see fresh combinations.`
                : 'Items marked in laundry are skipped. Add another top or bottom to see fresh combinations.'}
          </p>
          <a
            href="/wardrobe/new"
            className="btn mt-5 border-0 bg-[#4338CA] text-white hover:bg-[#3730A3]"
          >
            + New Garment
          </a>
        </section>
      ) : (
        <>
          <section
            className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] sm:p-5 dark:border-[#262626] dark:bg-[#080808]"
            aria-labelledby="best-match-heading"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2
                id="best-match-heading"
                className="text-xs font-semibold uppercase tracking-wider text-[#4338CA] dark:text-[#A5B4FC]"
              >
                Today&apos;s Best Match · {selectedRecommendation.score}% score
              </h2>
              <button
                type="button"
                className="btn btn-sm border border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6] dark:border-[#333] dark:bg-[#080808] dark:text-[#E5E7EB] dark:hover:bg-[#1B1B1B]"
                onClick={shuffleUnlocked}
                disabled={busyAction !== null}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-4"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                Shuffle Unlocked
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {[
                ...selectedRecommendation.garments.slice(2),
                ...selectedRecommendation.garments.slice(0, 2),
              ].map((garment) => (
                <GarmentCard
                  key={String(garment.id)}
                  garment={garment}
                  locked={lockedIds.includes(garment.id)}
                  onToggleLock={toggleLock}
                />
              ))}
            </div>

            <div className="mt-4">
              <p className="mb-2 text-xs font-medium text-[#4B5563] dark:text-[#D1D5DB]">
                Why it works
              </p>
              <div className="flex flex-wrap gap-2">
                {selectedRecommendation.reasons.map((reason) => (
                  <span
                    key={reason}
                    className="rounded-full bg-[#EFF6FF] px-3 py-1.5 text-xs text-[#1D4ED8] dark:bg-[#101C2D] dark:text-[#93C5FD]"
                  >
                    {reason}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {renderRecommendationActions(selectedRecommendation)}
              <button
                type="button"
                className="btn border border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6] dark:border-[#333] dark:bg-[#080808] dark:text-[#E5E7EB] dark:hover:bg-[#1B1B1B]"
                onClick={nextSuggestion}
                disabled={recommendations.length < 2 || busyAction !== null}
              >
                Next Suggestion
                <svg
                  viewBox="0 0 24 24"
                  className="size-4"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M5 12h14m-6-6 6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </section>

          {alternatives.length > 0 && (
            <section
              className="mt-6"
              aria-labelledby="more-combinations-heading"
            >
              <h2
                id="more-combinations-heading"
                className="mb-3 text-lg font-semibold"
              >
                More Combinations for Today
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {alternatives.map((recommendation) => (
                  <article
                    key={recommendation.key}
                    className="rounded-2xl border border-[#E5E7EB] bg-white p-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#262626] dark:bg-[#080808]"
                  >
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">
                          {recommendation.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                          {recommendation.score}% Match
                        </p>
                      </div>
                      <span className="rounded-full bg-[#EEF2FF] px-2 py-1 text-[11px] font-semibold text-[#4338CA] dark:bg-[#1B1833] dark:text-[#C4B5FD]">
                        {recommendation.score}%
                      </span>
                    </div>
                    <MiniCombination recommendation={recommendation} />
                    {renderRecommendationActions(recommendation, true)}
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <dialog
        ref={weatherDialog}
        className="modal"
        aria-labelledby="weather-dialog-title"
      >
        <div className="modal-box max-w-md border border-[#E5E7EB] bg-white text-[#111827] dark:border-[#262626] dark:bg-[#101010] dark:text-[#F5F5F5]">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 id="weather-dialog-title" className="text-lg font-semibold">
                Set up local weather
              </h2>
              <p className="mt-1 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
                Weather is fetched directly from Open-Meteo. Your location stays
                in this browser.
              </p>
            </div>
            <form method="dialog">
              <button
                type="submit"
                className="btn btn-ghost btn-sm btn-circle"
                aria-label="Close weather settings"
              >
                ×
              </button>
            </form>
          </div>
          <button
            type="button"
            className="btn mb-4 w-full border border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F3F4F6] dark:border-[#333] dark:bg-[#080808] dark:text-[#F5F5F5] dark:hover:bg-[#1B1B1B]"
            onClick={requestCurrentLocation}
            disabled={weatherLoading}
          >
            {weatherLoading ? 'Checking weather…' : 'Use my current location'}
          </button>
          <div className="mb-4 flex items-center gap-3 text-xs text-[#9CA3AF]">
            <span className="h-px flex-1 bg-[#E5E7EB] dark:bg-[#333]" />
            or choose a city
            <span className="h-px flex-1 bg-[#E5E7EB] dark:bg-[#333]" />
          </div>
          <form
            className="flex gap-2"
            onSubmit={(event) => void searchCity(event)}
          >
            <label className="sr-only" htmlFor="discover-city">
              City name
            </label>
            <input
              id="discover-city"
              type="search"
              value={city}
              onChange={(event) => setCity(event.target.value)}
              placeholder="Search city"
              className="input input-bordered min-w-0 flex-1 bg-white dark:bg-[#080808]"
              autoComplete="off"
            />
            <button
              type="submit"
              className="btn border-0 bg-[#4338CA] text-white hover:bg-[#3730A3]"
              disabled={weatherLoading || !city.trim()}
            >
              Search
            </button>
          </form>
          {weatherMessage && (
            <p
              role="status"
              className="mt-3 text-sm text-[#6B7280] dark:text-[#9CA3AF]"
            >
              {weatherMessage}
            </p>
          )}
          {weatherLocation && (
            <p className="mt-3 text-xs text-[#9CA3AF]">
              Current location: {weatherLocation.label}
            </p>
          )}
          <div className="modal-action">
            <form method="dialog">
              <button className="btn btn-ghost">Use season instead</button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button aria-label="Close weather settings">close</button>
        </form>
      </dialog>

      {toast && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`fixed bottom-24 left-1/2 z-[1100] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm shadow-lg md:bottom-6 ${
            toast.tone === 'error'
              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] dark:border-[#532222] dark:bg-[#211010] dark:text-[#FCA5A5]'
              : toast.tone === 'success'
                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] dark:border-[#1B4A2B] dark:bg-[#0E1B12] dark:text-[#86EFAC]'
                : 'border-[#E5E7EB] bg-white text-[#374151] dark:border-[#262626] dark:bg-[#111] dark:text-[#E5E7EB]'
          }`}
        >
          <span>{toast.text}</span>
          {toast.undoAvailable && (
            <button
              type="button"
              className="shrink-0 font-semibold underline underline-offset-2"
              onClick={() => void undoWear()}
              disabled={busyAction !== null}
            >
              {busyAction === 'undo' ? 'Undoing…' : 'Undo'}
            </button>
          )}
        </div>
      )}

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E5E7EB] bg-white/95 px-2 pt-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_12px_rgba(17,24,39,0.06)] backdrop-blur dark:border-[#262626] dark:bg-black/95 md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4">
          <a
            href="/wardrobe"
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-[#6B7280] dark:text-[#9CA3AF]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              className="size-5"
            >
              <path d="M12 4a2 2 0 1 0-2 2m2 0v2l-8 6.5A1.5 1.5 0 0 0 5 17h14a1.5 1.5 0 0 0 1-2.5L12 8" />
            </svg>
            <span className="text-[10px] font-medium">Closet</span>
          </a>
          <a
            href="/discover"
            aria-current="page"
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-[#4338CA] dark:text-[#C4B5FD]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              className="size-5"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="m15.5 8.5-2.3 4.7-4.7 2.3 2.3-4.7 4.7-2.3Z" />
            </svg>
            <span className="text-[10px] font-semibold">Discover</span>
          </a>
          <a
            href="/outfits"
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-[#6B7280] dark:text-[#9CA3AF]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              className="size-5"
            >
              <path d="m12 3 1.4 5.6L19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3Z" />
              <path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z" />
            </svg>
            <span className="text-[10px] font-medium">Outfit Generator</span>
          </a>
          <a
            href="/profile"
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-[#6B7280] dark:text-[#9CA3AF]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              className="size-5"
            >
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 21a7 7 0 0 1 14 0" />
            </svg>
            <span className="text-[10px] font-medium">Profile</span>
          </a>
        </div>
      </nav>
    </section>
  );
}

const mount = document.getElementById('discover-app');
if (mount) {
  try {
    const bootstrap = parseBootstrap(mount);
    createRoot(mount).render(
      <DiscoverPage initialGarments={bootstrap.garments} />,
    );
  } catch (error) {
    mount.textContent =
      error instanceof Error
        ? error.message
        : 'Discover could not load your wardrobe.';
    console.error('Discover page initialization failed:', error);
  }
}
