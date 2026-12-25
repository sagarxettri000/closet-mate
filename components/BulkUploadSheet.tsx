import { useEffect, useRef, useState } from 'react';
import type { SmartColor } from '../utils/imageProcessor';
import { processImage, saveLocalPhoto } from '../utils/imageProcessor';

const CATEGORY_OPTIONS = [
  { value: 't-shirts', label: 'T-shirts' },
  { value: 'shirts', label: 'Shirts' },
  { value: 'sweaters', label: 'Sweaters' },
  { value: 'sweatshirts', label: 'Sweatshirts' },
  { value: 'hoodies', label: 'Hoodies' },
  { value: 'jackets', label: 'Jackets' },
  { value: 'coats', label: 'Coats' },
  { value: 'blazers-suits', label: 'Blazers & suits' },
  { value: 'jeans', label: 'Jeans' },
  { value: 'pants-trousers', label: 'Pants / trousers' },
  { value: 'joggers-sweatpants', label: 'Joggers & sweatpants' },
  { value: 'shorts', label: 'Shorts' },
  { value: 'tracksuits-activewear', label: 'Tracksuits & activewear' },
  { value: 'traditional-ethnic-wear', label: 'Traditional / ethnic wear' },
  { value: 'sleepwear-pajamas', label: 'Sleepwear / pajamas' },
  { value: 'innerwear-underwear', label: 'Innerwear / underwear' },
  { value: 'socks', label: 'Socks' },
  { value: 'accessories', label: 'Accessories' },
] as const;

const COLOR_OPTIONS: Array<{ label: SmartColor; hex: string }> = [
  { label: 'Black', hex: '#111827' },
  { label: 'Charcoal', hex: '#4B5563' },
  { label: 'White', hex: '#FFFFFF' },
  { label: 'Grey', hex: '#9CA3AF' },
  { label: 'Navy', hex: '#1E3A8A' },
  { label: 'Blue', hex: '#2563EB' },
  { label: 'Beige', hex: '#D6C7A1' },
  { label: 'Olive', hex: '#65733B' },
  { label: 'Red', hex: '#DC2626' },
  { label: 'Brown', hex: '#854D0E' },
];

const SEASON_OPTIONS = [
  'All-Season',
  'Winter',
  'Summer',
  'Spring/Autumn',
] as const;
type SeasonChoice = (typeof SEASON_OPTIONS)[number];

interface BatchItem {
  key: string;
  fileName: string;
  name: string;
  category: string;
  color: SmartColor;
  season: SeasonChoice;
  blob: Blob;
  previewUrl: string;
  savedGarmentId?: number;
}

interface BulkUploadSheetProps {
  open: boolean;
  onClose: () => void;
}

function titleFromFilename(fileName: string, index: number): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  const cleaned = base
    .replace(/^(img|dsc|pxl|screenshot)[-_ ]*\d*[-_ ]*/i, '')
    .replace(/\b20\d{2}[-_]?\d{0,4}\b/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^\d+$/.test(cleaned)) return `Garment #${index + 1}`;
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
    .slice(0, 80);
}

function inferCategory(fileName: string): string {
  const text = fileName.toLowerCase().replace(/[_-]+/g, ' ');
  const matchers: Array<[RegExp, string]> = [
    [/\b(t ?shirts?|tees?)\b/, 't-shirts'],
    [/\bshirts?\b/, 'shirts'],
    [/\bsweaters?\b/, 'sweaters'],
    [/\bsweatshirts?\b/, 'sweatshirts'],
    [/\bhoodies?\b/, 'hoodies'],
    [/\bjackets?\b/, 'jackets'],
    [/\bcoats?\b/, 'coats'],
    [/\b(blazers?|suits?)\b/, 'blazers-suits'],
    [/\bjeans?\b/, 'jeans'],
    [/\b(pants?|trousers?)\b/, 'pants-trousers'],
    [/\b(joggers?|sweatpants?)\b/, 'joggers-sweatpants'],
    [/\bshorts?\b/, 'shorts'],
    [/\b(tracksuits?|activewear)\b/, 'tracksuits-activewear'],
    [/\b(traditional|ethnic|saree|kurta)\b/, 'traditional-ethnic-wear'],
    [/\b(sleepwear|pajamas?)\b/, 'sleepwear-pajamas'],
    [/\b(innerwear|underwear)\b/, 'innerwear-underwear'],
    [/\bsocks?\b/, 'socks'],
  ];
  return matchers.find(([pattern]) => pattern.test(text))?.[1] ?? '';
}

function storedColor(color: SmartColor): string {
  if (color === 'Charcoal') return 'grey';
  if (color === 'Navy') return 'blue';
  if (color === 'Olive') return 'green';
  return color.toLowerCase();
}

function writeSeason(garmentId: number, season: SeasonChoice): void {
  const key = 'closetmate:garment-seasons:v1';
  const raw = localStorage.getItem(key);
  let records: Record<string, string> = {};
  if (raw) {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new Error(
        'Saved garment seasons are corrupted; no season data was changed.',
      );
    }
    records = parsed as Record<string, string>;
  }
  records[String(garmentId)] = season;
  localStorage.setItem(key, JSON.stringify(records));
}

function validateCreatedId(value: unknown): number {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('id' in value) ||
    !Number.isSafeInteger(Number(value.id)) ||
    Number(value.id) < 1
  ) {
    throw new Error('Closet Mate returned an invalid garment ID.');
  }
  return Number(value.id);
}

export function BulkUploadSheet({ open, onClose }: BulkUploadSheetProps) {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [batchCategory, setBatchCategory] = useState('');
  const [batchSeason, setBatchSeason] = useState<SeasonChoice>('All-Season');
  const [cameraLoop, setCameraLoop] = useState(false);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const sheetTouchStart = useRef<number | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) URL.revokeObjectURL(item.previewUrl);
    };
  }, []);

  async function processFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const files = Array.from(fileList);
    const remaining = 50 - items.length;
    if (files.length > remaining) {
      setStatus(
        `You can add up to 50 photos at once. Select ${remaining} or fewer.`,
      );
      return;
    }
    setProcessing(true);
    setStatus(null);
    setProgress({ completed: 0, total: files.length });
    const added: BatchItem[] = [];
    const failed: string[] = [];
    for (const [index, file] of files.entries()) {
      try {
        const processed = await processImage(file);
        added.push({
          key: `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
          fileName: file.name,
          name: titleFromFilename(file.name, items.length + index),
          category: inferCategory(file.name),
          color: processed.color,
          season: 'All-Season',
          blob: processed.blob,
          previewUrl: URL.createObjectURL(processed.blob),
        });
      } catch (error) {
        failed.push(
          error instanceof Error ? `${file.name}: ${error.message}` : file.name,
        );
      }
      setProgress({ completed: index + 1, total: files.length });
    }
    setItems((current) => [...current, ...added]);
    setStatus(
      failed.length
        ? `Processed ${added.length} photos. ${failed.length} could not be read: ${failed.slice(0, 2).join('; ')}`
        : null,
    );
    setProcessing(false);
    if (galleryInput.current) galleryInput.current.value = '';
    if (cameraInput.current) cameraInput.current.value = '';
  }

  function removeItem(key: string) {
    const item = items.find((candidate) => candidate.key === key);
    if (item) URL.revokeObjectURL(item.previewUrl);
    setItems((current) => current.filter((candidate) => candidate.key !== key));
    setSelectedKeys((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    cardRefs.current.delete(key);
  }

  function toggleAll() {
    setSelectedKeys(
      selectedKeys.size === items.length
        ? new Set()
        : new Set(items.map((item) => item.key)),
    );
  }

  function applyBatch(field: 'category' | 'season') {
    const count = selectedKeys.size;
    if (!count) return;
    setItems((current) =>
      current.map((item) =>
        selectedKeys.has(item.key)
          ? {
              ...item,
              [field]: field === 'category' ? batchCategory : batchSeason,
            }
          : item,
      ),
    );
  }

  async function saveAll() {
    const incomplete = items.find((item) => !item.category);
    if (incomplete) {
      setStatus('Choose a category for every garment before saving.');
      const card = cardRefs.current.get(incomplete.key);
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card?.querySelector<HTMLSelectElement>('select[data-category]')?.focus();
      return;
    }
    if (!items.length) return;

    const estimateStorage = navigator.storage?.estimate;
    let storageWarning: string | null = null;
    if (estimateStorage) {
      try {
        const estimate = await estimateStorage.call(navigator.storage);
        const available = Math.max(
          0,
          (estimate.quota ?? 0) - (estimate.usage ?? 0),
        );
        const required = items
          .filter((item) => !item.savedGarmentId)
          .reduce((sum, item) => sum + item.blob.size, 0);
        if (available < required * 1.2) {
          const proceed = window.confirm(
            'Device storage is nearly full. Save the garment details anyway? Photos stay on this device.',
          );
          if (!proceed) return;
          storageWarning =
            'Device storage is nearly full; some photos may not be stored.';
        }
      } catch (error) {
        storageWarning =
          error instanceof Error
            ? `Storage could not be estimated: ${error.message}`
            : 'Storage could not be estimated; check available device space.';
      }
    }

    setBusy(true);
    setStatus(storageWarning);
    let savedCount = 0;
    try {
      for (const item of items) {
        let garmentId = item.savedGarmentId;
        if (!garmentId) {
          const response = await fetch('/wardrobe', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: item.name,
              category: item.category,
              color: storedColor(item.color),
            }),
          });
          if (!response.ok) {
            throw new Error(
              `Could not save “${item.name}” (${response.status}).`,
            );
          }
          garmentId = validateCreatedId(await response.json());
          setItems((current) =>
            current.map((candidate) =>
              candidate.key === item.key
                ? { ...candidate, savedGarmentId: garmentId }
                : candidate,
            ),
          );
        }
        await saveLocalPhoto(garmentId, item.blob);
        writeSeason(garmentId, item.season);
        savedCount += 1;
      }
      setStatus(
        `Added ${savedCount} garments to your Closet. Your photos remain in this browser.${storageWarning ? ` ${storageWarning}` : ''}`,
      );
    } catch (error) {
      setStatus(
        error instanceof Error
          ? `${error.message} Completed items are marked so retrying won't create duplicates.`
          : 'The batch could not be saved. Completed items will not be duplicated on retry.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  const unsavedCount = items.filter((item) => !item.savedGarmentId).length;

  return (
    <div
      className="fixed inset-0 z-[1300] flex items-end justify-center bg-slate-950/55 backdrop-blur-sm md:items-center md:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-upload-title"
        className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl border border-base-300 bg-base-100 text-base-content shadow-2xl md:rounded-2xl"
      >
        <div
          aria-hidden="true"
          className="mt-1 flex min-h-11 w-full shrink-0 items-center justify-center md:hidden"
          onTouchStart={(event) => {
            sheetTouchStart.current = event.touches[0].clientY;
          }}
          onTouchEnd={(event) => {
            const start = sheetTouchStart.current;
            sheetTouchStart.current = null;
            if (
              start != null &&
              event.changedTouches[0].clientY - start > 80 &&
              !busy
            ) {
              onClose();
            }
          }}
        >
          <span className="h-1 w-10 rounded-full bg-base-300" />
        </div>
        <header className="sticky top-0 z-10 border-b border-base-300 bg-base-100 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6 sm:pt-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="bulk-upload-title"
                className="text-lg font-bold sm:text-xl"
              >
                Bulk Add Garments ({items.length} selected)
              </h2>
              <p className="mt-1 text-xs text-base-content/60">
                Photos are compressed and stored on this device; no photos are
                sent to a server.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Close bulk upload"
              className="btn btn-ghost btn-sm btn-circle"
            >
              ×
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                checked={items.length > 0 && selectedKeys.size === items.length}
                onChange={toggleAll}
                aria-label="Select all garments"
              />
              Select All
            </label>
            <button
              type="button"
              disabled={
                busy || processing || !items.length || unsavedCount === 0
              }
              onClick={() => void saveAll()}
              className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Saving…' : `Save All (${unsavedCount}) to Closet`}
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div className="mb-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={processing || items.length >= 50}
              onClick={() => galleryInput.current?.click()}
              className="btn btn-outline min-h-11"
            >
              Choose from Gallery
            </button>
            <button
              type="button"
              disabled={processing || items.length >= 50}
              onClick={() => cameraInput.current?.click()}
              className="btn btn-outline min-h-11"
            >
              {cameraLoop ? 'Take Next Photo' : 'Take Multiple Photos'}
            </button>
            {cameraLoop && (
              <button
                type="button"
                onClick={() => setCameraLoop(false)}
                className="btn btn-ghost min-h-11"
              >
                Done
              </button>
            )}
            <input
              ref={galleryInput}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(event) => void processFiles(event.target.files)}
              aria-label="Choose multiple garment photos"
            />
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => {
                setCameraLoop(true);
                void processFiles(event.target.files);
              }}
              aria-label="Take a garment photo"
            />
          </div>

          {processing && (
            <div className="mb-4 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">
              Processing {progress.completed} of {progress.total} photos…
              <progress
                className="progress progress-primary mt-2 w-full"
                value={progress.completed}
                max={progress.total}
              />
            </div>
          )}

          {selectedKeys.size > 0 && (
            <div className="sticky top-0 z-[1] mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-base-300 bg-base-200 p-3">
              <span className="mr-auto text-xs font-semibold">
                Apply to {selectedKeys.size} selected
              </span>
              <select
                aria-label="Batch category"
                value={batchCategory}
                onChange={(event) => setBatchCategory(event.target.value)}
                className="select select-bordered select-sm min-h-11 max-w-44 text-base"
              >
                <option value="">Category…</option>
                {CATEGORY_OPTIONS.map((category) => (
                  <option key={category.value} value={category.value}>
                    {category.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!batchCategory}
                onClick={() => applyBatch('category')}
                className="btn btn-sm min-h-11"
              >
                Apply Category to {selectedKeys.size} items
              </button>
              <select
                aria-label="Batch season"
                value={batchSeason}
                onChange={(event) =>
                  setBatchSeason(event.target.value as SeasonChoice)
                }
                className="select select-bordered select-sm min-h-11 text-base"
              >
                {SEASON_OPTIONS.map((season) => (
                  <option key={season} value={season}>
                    {season}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => applyBatch('season')}
                className="btn btn-sm min-h-11"
              >
                Apply Season to {selectedKeys.size} items
              </button>
            </div>
          )}

          {items.length === 0 && !processing ? (
            <div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-base-300 text-center">
              <p className="font-semibold">Add your wardrobe photos</p>
              <p className="mt-1 max-w-sm px-4 text-sm text-base-content/60">
                Select multiple images from your gallery, or take photos one at
                a time.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {items.map((item) => (
                <div
                  key={item.key}
                  ref={(element) => {
                    if (element) cardRefs.current.set(item.key, element);
                    else cardRefs.current.delete(item.key);
                  }}
                  className="min-w-0 rounded-xl border border-base-300 bg-base-100 p-2 shadow-sm sm:p-3"
                >
                  <div className="mb-2 flex items-start gap-2">
                    <label className="flex min-h-10 min-w-10 items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedKeys.has(item.key)}
                        onChange={() =>
                          setSelectedKeys((current) => {
                            const next = new Set(current);
                            if (next.has(item.key)) next.delete(item.key);
                            else next.add(item.key);
                            return next;
                          })
                        }
                        aria-label={`Select ${item.name}`}
                        className="checkbox checkbox-sm"
                      />
                    </label>
                    <img
                      src={item.previewUrl}
                      alt={`Preview of ${item.name}`}
                      className="h-24 w-20 rounded-lg bg-base-200 object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => removeItem(item.key)}
                        disabled={busy}
                        aria-label={`Remove ${item.name}`}
                        className="float-right flex size-9 items-center justify-center rounded-full text-lg text-error hover:bg-error/10"
                      >
                        ×
                      </button>
                      <span
                        className="mt-1 inline-flex size-5 rounded-full border border-base-300"
                        style={{
                          backgroundColor: COLOR_OPTIONS.find(
                            (color) => color.label === item.color,
                          )?.hex,
                        }}
                        title={`Detected ${item.color}`}
                        aria-label={`Detected color: ${item.color}`}
                      />
                      <p
                        className="mt-1 truncate text-xs text-base-content/55"
                        title={item.fileName}
                      >
                        {item.fileName}
                      </p>
                      {item.savedGarmentId && (
                        <span className="mt-1 inline-block text-[11px] font-medium text-emerald-700">
                          Saved
                        </span>
                      )}
                    </div>
                  </div>
                  <label className="block">
                    <span className="sr-only">Garment name</span>
                    <input
                      value={item.name}
                      onChange={(event) =>
                        setItems((current) =>
                          current.map((candidate) =>
                            candidate.key === item.key
                              ? { ...candidate, name: event.target.value }
                              : candidate,
                          ),
                        )
                      }
                      maxLength={80}
                      className="input input-bordered input-sm min-h-11 w-full text-base"
                    />
                  </label>
                  <label className="mt-2 block">
                    <span className="sr-only">Garment category</span>
                    <select
                      data-category
                      value={item.category}
                      onChange={(event) =>
                        setItems((current) =>
                          current.map((candidate) =>
                            candidate.key === item.key
                              ? { ...candidate, category: event.target.value }
                              : candidate,
                          ),
                        )
                      }
                      className={`select select-bordered select-sm min-h-11 w-full text-base ${
                        item.category
                          ? ''
                          : 'border-amber-500 bg-amber-50 dark:bg-amber-950'
                      }`}
                    >
                      <option value="">Choose category…</option>
                      {CATEGORY_OPTIONS.map((category) => (
                        <option key={category.value} value={category.value}>
                          {category.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div
                    className="mt-2 flex flex-wrap gap-1.5"
                    aria-label={`Color selection for ${item.name}`}
                  >
                    {COLOR_OPTIONS.map((color) => (
                      <button
                        key={color.label}
                        type="button"
                        title={color.label}
                        aria-label={`${color.label} color`}
                        aria-pressed={item.color === color.label}
                        onClick={() =>
                          setItems((current) =>
                            current.map((candidate) =>
                              candidate.key === item.key
                                ? { ...candidate, color: color.label }
                                : candidate,
                            ),
                          )
                        }
                        className={`size-5 rounded-full border ${
                          item.color === color.label
                            ? 'ring-2 ring-indigo-600 ring-offset-1'
                            : 'border-base-300'
                        }`}
                        style={{ backgroundColor: color.hex }}
                      />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {SEASON_OPTIONS.map((season) => (
                      <button
                        key={season}
                        type="button"
                        aria-pressed={item.season === season}
                        onClick={() =>
                          setItems((current) =>
                            current.map((candidate) =>
                              candidate.key === item.key
                                ? { ...candidate, season }
                                : candidate,
                            ),
                          )
                        }
                        className={`rounded-full px-2 py-1 text-[10px] font-medium ${
                          item.season === season
                            ? 'bg-indigo-700 text-white'
                            : 'bg-base-200 text-base-content/65'
                        }`}
                      >
                        {season === 'All-Season' ? 'All' : season}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {status && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-base-300 bg-base-200 p-3 text-sm"
            >
              {status}
              {status.startsWith('Added ') && (
                <a
                  href="/discover"
                  className="ml-2 font-semibold text-indigo-700 underline dark:text-indigo-300"
                >
                  View Outfit Ideas →
                </a>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
