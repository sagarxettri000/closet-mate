import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { useDevicePermissions } from '../hooks/useDevicePermissions';
import { readPreferences, writePreferences } from '../utils/preferences';

export const ONBOARDING_KEY = 'closet_mate_onboarding_completed';

function readReminderTime(): string {
  try {
    return localStorage.getItem('closet_mate_reminder_time') ?? '08:00';
  } catch (error) {
    console.warn('Reminder time could not be read from local storage.', error);
    return '08:00';
  }
}

export function FirstLaunchOnboarding() {
  const [visible, setVisible] = useState(() => {
    try {
      return localStorage.getItem(ONBOARDING_KEY) !== 'true';
    } catch (error) {
      console.warn(
        'Onboarding state could not be read from local storage.',
        error,
      );
      return true;
    }
  });
  const [step, setStep] = useState(0);
  const [city, setCity] = useState('');
  const [cityBusy, setCityBusy] = useState(false);
  const [time, setTime] = useState(readReminderTime);
  const [notice, setNotice] = useState<string | null>(null);
  const touchStart = useRef<number | null>(null);
  const {
    permissions,
    message: permissionMessage,
    allowCamera,
    allowLocation,
    allowNotifications,
    skip,
  } = useDevicePermissions();

  useEffect(() => {
    const rerun = () => {
      setStep(0);
      setNotice(null);
      setVisible(true);
    };
    window.addEventListener('closet-mate:rerun-onboarding', rerun);
    return () =>
      window.removeEventListener('closet-mate:rerun-onboarding', rerun);
  }, []);

  function finish() {
    try {
      localStorage.setItem(ONBOARDING_KEY, 'true');
      setVisible(false);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Setup could not be saved: ${error.message}`
          : 'Setup could not be saved on this device.',
      );
    }
  }

  function openBulkUpload() {
    finish();
    window.location.assign('/wardrobe?openBulk=1');
  }

  async function loadSampleWardrobe() {
    setNotice(null);
    try {
      const response = await fetch('/wardrobe/sample', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(
          `Sample wardrobe could not be loaded (${response.status}).`,
        );
      }
      finish();
      window.location.assign('/discover');
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Sample wardrobe could not be loaded.',
      );
    }
  }

  async function setManualCity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = city.trim();
    if (!query) {
      setNotice('Enter a city name to set your local weather location.');
      return;
    }
    setCityBusy(true);
    setNotice(null);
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
      if (!response.ok)
        throw new Error(`City lookup failed (${response.status}).`);
      const payload: unknown = await response.json();
      if (
        typeof payload !== 'object' ||
        payload === null ||
        !('results' in payload) ||
        !Array.isArray(payload.results) ||
        typeof payload.results[0] !== 'object' ||
        payload.results[0] === null
      ) {
        setNotice('No matching city found. Try a nearby city name.');
        return;
      }
      const result = payload.results[0] as Record<string, unknown>;
      const latitude = Number(result.latitude);
      const longitude = Number(result.longitude);
      if (
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
      ) {
        throw new Error('The city lookup returned invalid coordinates.');
      }
      const name = typeof result.name === 'string' ? result.name : query;
      const country =
        typeof result.country_code === 'string' ? result.country_code : '';
      writePreferences({
        ...readPreferences(),
        homeLocation: country ? `${name}, ${country}` : name,
        homeLatitude: latitude,
        homeLongitude: longitude,
      });
      setNotice(
        `Weather location set to ${country ? `${name}, ${country}` : name}.`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'City lookup failed. Try again.',
      );
    } finally {
      setCityBusy(false);
    }
  }

  function saveReminderTime(value: string) {
    setTime(value);
    try {
      localStorage.setItem('closet_mate_reminder_time', value);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Reminder time could not be saved: ${error.message}`
          : 'Reminder time could not be saved.',
      );
    }
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (touchStart.current == null) return;
    const delta = event.changedTouches[0].clientX - touchStart.current;
    touchStart.current = null;
    if (Math.abs(delta) < 80) return;
    setStep((current) =>
      Math.min(2, Math.max(0, current + (delta < 0 ? 1 : -1))),
    );
  }

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onTouchStart={(event) => {
        touchStart.current = event.touches[0].clientX;
      }}
      onTouchEnd={handleTouchEnd}
    >
      <section
        aria-modal="true"
        aria-labelledby="first-launch-title"
        role="dialog"
        className="max-h-[94dvh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-3xl border border-base-300 bg-base-100 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 text-base-content shadow-2xl sm:rounded-3xl sm:p-7"
      >
        <header className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/assets/logo.svg" alt="" className="size-10" />
            <span className="text-sm font-bold tracking-tight">CM</span>
          </div>
          <span className="text-xs font-medium text-base-content/50">
            Step {step + 1} of 3
          </span>
        </header>

        {step === 0 && (
          <div>
            <h1
              id="first-launch-title"
              className="text-2xl font-bold tracking-tight sm:text-3xl"
            >
              Your smart wardrobe, 100% on your device.
            </h1>
            <div className="mt-5 space-y-3">
              <TrustPoint icon="🔒" title="Private by Design">
                Clothes, outfits, and calendar stay in your local Closet Mate
                storage. Bulk-upload photos remain in this browser.
              </TrustPoint>
              <TrustPoint icon="⚡" title="Works Offline">
                Access your wardrobe without a cloud account.
              </TrustPoint>
              <TrustPoint icon="🧠" title="Rule-Based Styling">
                Weather and color matching run without external AI. Location is
                sent only to Open-Meteo for weather.
              </TrustPoint>
            </div>
            <div className="mt-7 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="min-h-12 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-800 active:scale-[0.98]"
              >
                Set Up Permissions →
              </button>
              <button
                type="button"
                onClick={finish}
                className="min-h-11 rounded-xl px-4 py-2 text-sm font-medium text-base-content/65 hover:bg-base-200"
              >
                Skip Setup
              </button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div>
            <h1
              id="first-launch-title"
              className="text-2xl font-bold tracking-tight"
            >
              Choose what works for you
            </h1>
            <p className="mt-1 text-sm text-base-content/60">
              Nothing is requested until you tap Allow. Every feature has a
              manual fallback.
            </p>
            <div className="mt-5 space-y-3">
              <PermissionCard
                icon="📷"
                title="Camera & Photo Gallery"
                description="Take photos or choose existing gallery pictures. Photos stay on this device."
                status={permissions.camera}
                action="Allow"
                onAllow={allowCamera}
                onSkip={() => skip('camera')}
              />
              <PermissionCard
                icon="📍"
                title="Local Weather Location"
                description="Uses your location only to request local forecasts from Open-Meteo."
                status={permissions.location}
                action="Allow"
                onAllow={() => void allowLocation()}
                onSkip={() => skip('location')}
              />
              {(permissions.location === 'skipped' ||
                permissions.location === 'not-set') && (
                <form
                  onSubmit={(event) => void setManualCity(event)}
                  className="rounded-xl border border-base-300 bg-base-200/60 p-3"
                >
                  <label
                    htmlFor="onboarding-city"
                    className="text-sm font-medium"
                  >
                    Set weather city manually
                  </label>
                  <div className="mt-2 flex gap-2">
                    <input
                      id="onboarding-city"
                      value={city}
                      onChange={(event) => setCity(event.target.value)}
                      placeholder="Kathmandu, NP"
                      className="input input-bordered min-w-0 flex-1 text-base"
                    />
                    <button
                      type="submit"
                      disabled={cityBusy}
                      className="btn btn-outline min-h-11"
                    >
                      {cityBusy ? 'Searching…' : 'Set City'}
                    </button>
                  </div>
                </form>
              )}
              <PermissionCard
                icon="🔔"
                title="Daily Outfit Reminders"
                description="Optional reminder when the app is open. Background delivery depends on Android/browser support."
                status={permissions.notifications}
                action="Allow"
                onAllow={() => void allowNotifications()}
                onSkip={() => skip('notifications')}
              >
                {permissions.notifications === 'allowed' && (
                  <label className="mt-3 flex items-center justify-between gap-3 text-sm">
                    Reminder time
                    <input
                      type="time"
                      value={time}
                      onChange={(event) => saveReminderTime(event.target.value)}
                      className="input input-bordered input-sm min-h-11 text-base"
                    />
                  </label>
                )}
              </PermissionCard>
            </div>
            {(permissionMessage || notice) && (
              <p
                role="status"
                className="mt-3 rounded-lg bg-base-200 px-3 py-2 text-sm"
              >
                {notice ?? permissionMessage}
              </p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setStep(0)}
                className="min-h-12 flex-1 rounded-xl border border-base-300 px-4 py-3 text-sm font-medium"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-12 flex-[2] rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white"
              >
                Continue →
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <h1
              id="first-launch-title"
              className="text-2xl font-bold tracking-tight"
            >
              Quick-start your closet
            </h1>
            <p className="mt-1 text-sm text-base-content/60">
              Start with your own photos or explore with local sample garments.
            </p>
            <div className="mt-6 grid gap-3">
              <button
                type="button"
                onClick={openBulkUpload}
                className="min-h-14 rounded-xl bg-indigo-700 px-4 py-3 text-left text-sm font-semibold text-white transition hover:bg-indigo-800 active:scale-[0.99]"
              >
                + Add My First Garment
                <span className="mt-1 block text-xs font-normal text-indigo-100">
                  Opens your camera or gallery picker
                </span>
              </button>
              <button
                type="button"
                onClick={openBulkUpload}
                className="min-h-12 rounded-xl border border-indigo-700/40 px-4 py-3 text-sm font-semibold text-indigo-800 dark:text-indigo-200"
              >
                Bulk Add Clothes
              </button>
              <button
                type="button"
                onClick={() => void loadSampleWardrobe()}
                className="min-h-12 rounded-xl border border-base-300 px-4 py-3 text-sm font-medium"
              >
                ✨ Explore with Sample Wardrobe
              </button>
            </div>
            {(notice || permissionMessage) && (
              <p
                role="status"
                className="mt-3 rounded-lg bg-base-200 px-3 py-2 text-sm"
              >
                {notice ?? permissionMessage}
              </p>
            )}
          </div>
        )}

        <nav
          className="mt-6 flex justify-center gap-2"
          aria-label="Setup steps"
        >
          {[0, 1, 2].map((index) => (
            <button
              key={index}
              type="button"
              aria-label={`Go to setup step ${index + 1}`}
              aria-current={step === index ? 'step' : undefined}
              onClick={() => setStep(index)}
              className={`size-2.5 rounded-full ${step === index ? 'bg-indigo-700' : 'bg-base-300'}`}
            />
          ))}
        </nav>
      </section>
    </div>
  );
}

function TrustPoint({
  icon,
  title,
  children,
}: {
  icon: string;
  title: string;
  children: string;
}) {
  return (
    <div className="flex gap-3 rounded-xl border border-base-300 bg-base-200/50 p-3">
      <span aria-hidden="true" className="text-lg">
        {icon}
      </span>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-base-content/60">
          {children}
        </p>
      </div>
    </div>
  );
}

function PermissionCard({
  icon,
  title,
  description,
  status,
  action,
  onAllow,
  onSkip,
  children,
}: {
  icon: string;
  title: string;
  description: string;
  status: 'allowed' | 'skipped' | 'not-set';
  action: string;
  onAllow: () => void;
  onSkip: () => void;
  children?: ReactNode;
}) {
  const statusLabel =
    status === 'allowed'
      ? 'Allowed'
      : status === 'skipped'
        ? 'Skipped'
        : 'Not Set';
  return (
    <section className="rounded-xl border border-base-300 bg-base-100 p-3">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="text-xl">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{title}</h2>
            <span
              className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-medium ${
                status === 'allowed'
                  ? 'bg-emerald-100 text-emerald-800'
                  : status === 'skipped'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-base-200 text-base-content/60'
              }`}
            >
              {statusLabel}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-base-content/60">
            {description}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={onAllow}
              className="min-h-10 rounded-lg bg-indigo-700 px-3 text-xs font-semibold text-white"
            >
              {action}
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="min-h-10 rounded-lg px-3 text-xs font-medium text-base-content/60 hover:bg-base-200"
            >
              Skip
            </button>
          </div>
          {children}
        </div>
      </div>
    </section>
  );
}
