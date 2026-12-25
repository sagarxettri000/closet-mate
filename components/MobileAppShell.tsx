import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BulkUploadSheet } from './BulkUploadSheet';
import { FirstLaunchOnboarding } from './FirstLaunchOnboarding';
import { getLocalPhoto } from '../utils/imageProcessor';

function appIsCloset(): boolean {
  return (
    window.location.pathname === '/wardrobe' &&
    !new URLSearchParams(window.location.search).has('ownerId')
  );
}

function updateMobileWeather(): void {
  const pill = document.getElementById('mobile-weather-pill');
  if (!pill) return;
  try {
    const cacheRaw = localStorage.getItem(
      'closetmate:discover-weather-cache:v1',
    );
    const preferenceRaw = localStorage.getItem('closet_mate_preferences');
    if (!cacheRaw) {
      pill.classList.add('hidden');
      return;
    }
    const cache: unknown = JSON.parse(cacheRaw);
    const preferences: unknown = preferenceRaw
      ? JSON.parse(preferenceRaw)
      : null;
    if (
      typeof cache !== 'object' ||
      cache === null ||
      !('reading' in cache) ||
      typeof cache.reading !== 'object' ||
      cache.reading === null ||
      !('temperatureC' in cache.reading)
    ) {
      throw new Error('Saved weather cache has an invalid format.');
    }
    const value = Number(cache.reading.temperatureC);
    if (!Number.isFinite(value))
      throw new Error('Saved weather temperature is invalid.');
    const unit =
      typeof preferences === 'object' &&
      preferences !== null &&
      'tempUnit' in preferences &&
      preferences.tempUnit === 'F'
        ? 'F'
        : 'C';
    const displayValue = unit === 'F' ? (value * 9) / 5 + 32 : value;
    pill.textContent = `${Math.round(displayValue)}°${unit}`;
    pill.classList.remove('hidden');
  } catch (error) {
    console.error('Mobile weather badge could not be updated.', error);
    pill.classList.add('hidden');
  }
}

function hydrateLocalPhotos(): () => void {
  const imageUrls = new Map<HTMLImageElement, string>();
  const attempted = new Set<string>();

  async function hydrate(image: HTMLImageElement) {
    const id = image.dataset.localGarmentImage;
    if (!id || attempted.has(id)) return;
    attempted.add(id);
    try {
      const blob = await getLocalPhoto(id);
      if (!blob || !image.isConnected) return;
      const url = URL.createObjectURL(blob);
      imageUrls.set(image, url);
      image.src = url;
      image.classList.remove('hidden');
      image.parentElement
        ?.querySelector('[data-local-garment-placeholder]')
        ?.classList.add('hidden');
    } catch (error) {
      console.error(
        `Local photo for garment ${id} could not be loaded.`,
        error,
      );
    }
  }

  function scan() {
    document
      .querySelectorAll<HTMLImageElement>('img[data-local-garment-image]')
      .forEach((image) => void hydrate(image));
    for (const [image, url] of imageUrls) {
      if (!image.isConnected) {
        URL.revokeObjectURL(url);
        imageUrls.delete(image);
      }
    }
  }

  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    for (const url of imageUrls.values()) URL.revokeObjectURL(url);
    imageUrls.clear();
  };
}

function MobileAppShell() {
  const [activeTab, setActiveTab] = useState(
    () =>
      document.getElementById('closet-mate-shell')?.dataset.activeTab ??
      (window.location.pathname.startsWith('/wardrobe') ? 'closet' : ''),
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(
    () => new URLSearchParams(window.location.search).get('openBulk') === '1',
  );
  const menuTouchStart = useRef<number | null>(null);
  const showClosetFab = appIsCloset();

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('[data-open-garment-menu]')) {
        event.preventDefault();
        setMenuOpen(true);
      }
      if (target.closest('[data-open-bulk-upload]')) {
        event.preventDefault();
        setBulkOpen(true);
        setMenuOpen(false);
      }
    };
    const afterNavigation = () => {
      setActiveTab(
        document.getElementById('closet-mate-shell')?.dataset.activeTab ??
          (window.location.pathname.startsWith('/wardrobe') ? 'closet' : ''),
      );
      updateMobileWeather();
    };
    const openMenu = () => setMenuOpen(true);
    document.addEventListener('click', onClick);
    document.addEventListener('htmx:afterSettle', afterNavigation);
    document.addEventListener('closet-mate:open-garment-menu', openMenu);
    updateMobileWeather();
    const cleanupPhotos = hydrateLocalPhotos();
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('htmx:afterSettle', afterNavigation);
      document.removeEventListener('closet-mate:open-garment-menu', openMenu);
      cleanupPhotos();
    };
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('openBulk') !== '1')
      return;
    const url = new URL(window.location.href);
    url.searchParams.delete('openBulk');
    window.history.replaceState({}, '', url);
  }, []);

  return (
    <>
      {showClosetFab && (
        <button
          type="button"
          data-open-garment-menu
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex min-h-14 items-center gap-2 rounded-full bg-indigo-700 px-5 text-sm font-semibold text-white shadow-xl transition active:scale-95 md:hidden"
        >
          <span aria-hidden="true" className="text-xl">
            +
          </span>
          New Garment
        </button>
      )}

      {menuOpen && (
        <div
          className="fixed inset-0 z-[1250] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm md:items-center md:p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMenuOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-garment-menu-title"
            className="w-full max-w-md rounded-t-3xl border border-base-300 bg-base-100 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-base-content shadow-2xl md:rounded-2xl md:p-6"
          >
            <div
              aria-hidden="true"
              className="mb-4 flex min-h-11 w-full items-center justify-center md:hidden"
              onTouchStart={(event) => {
                menuTouchStart.current = event.touches[0].clientY;
              }}
              onTouchEnd={(event) => {
                const start = menuTouchStart.current;
                menuTouchStart.current = null;
                if (
                  start != null &&
                  event.changedTouches[0].clientY - start > 80
                ) {
                  setMenuOpen(false);
                }
              }}
            >
              <span className="h-1 w-10 rounded-full bg-base-300" />
            </div>
            <h2 id="new-garment-menu-title" className="text-lg font-bold">
              + New Garment
            </h2>
            <p className="mt-1 text-sm text-base-content/60">
              Add one item or tag a photo batch at once.
            </p>
            <div className="mt-5 grid gap-2">
              <a
                href="/wardrobe/new"
                className="flex min-h-12 items-center justify-center rounded-xl border border-base-300 px-4 text-sm font-semibold hover:bg-base-200"
              >
                Add One Garment
              </a>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setBulkOpen(true);
                }}
                className="min-h-12 rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white"
              >
                Bulk Upload Photos
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="min-h-11 rounded-xl px-4 text-sm text-base-content/60"
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}

      <BulkUploadSheet open={bulkOpen} onClose={() => setBulkOpen(false)} />
      <FirstLaunchOnboarding />
      <span className="sr-only" aria-live="polite">
        {activeTab ? `Current section: ${activeTab}` : ''}
      </span>
    </>
  );
}

let shellRoot: Root | null = null;
let shellElement: HTMLElement | null = null;

function mountShell() {
  const mount = document.getElementById('closet-mate-shell');
  if (!mount || mount === shellElement) return;
  shellRoot?.unmount();
  shellElement = mount;
  shellRoot = createRoot(mount);
  shellRoot.render(<MobileAppShell />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountShell, { once: true });
} else {
  mountShell();
}
document.addEventListener('htmx:afterSettle', mountShell);
