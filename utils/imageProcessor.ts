export type SmartColor =
  | 'Black'
  | 'Charcoal'
  | 'White'
  | 'Grey'
  | 'Navy'
  | 'Blue'
  | 'Beige'
  | 'Olive'
  | 'Red'
  | 'Brown';

export interface ProcessedImage {
  blob: Blob;
  color: SmartColor;
  width: number;
  height: number;
}

const MAX_IMAGE_EDGE = 800;
const JPEG_QUALITY = 0.82;
const PHOTO_DATABASE = 'closet-mate-local-photos';
const PHOTO_STORE = 'garments';

function openPhotoDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in globalThis)) {
    return Promise.reject(
      new Error('This browser does not support local photo storage.'),
    );
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PHOTO_DATABASE, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PHOTO_STORE)) {
        database.createObjectStore(PHOTO_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open local photo storage.'));
  });
}

function imageDimensions(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).then((bitmap) => ({
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close(),
    }));
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        release: () => URL.revokeObjectURL(url),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not read ${file.name || 'this image'}.`));
    };
    image.src = url;
  });
}

function colorForPixel(red: number, green: number, blue: number): SmartColor {
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  const saturation = maximum === 0 ? 0 : delta / maximum;
  const value = maximum / 255;

  if (maximum < 45) return 'Black';
  if (maximum < 105 && saturation < 0.22) return 'Charcoal';
  if (saturation < 0.12) {
    if (minimum > 218) return 'White';
    return 'Grey';
  }

  let hue = 0;
  if (delta !== 0) {
    if (maximum === red) hue = ((green - blue) / delta) % 6;
    else if (maximum === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue = (hue * 60 + 360) % 360;
  }

  if (hue < 12 || hue >= 345) return 'Red';
  if (hue < 38) return value < 0.55 ? 'Brown' : 'Beige';
  if (hue < 82) return value < 0.72 ? 'Olive' : 'Beige';
  if (hue < 175) return value < 0.38 ? 'Charcoal' : 'Olive';
  if (hue < 205) return value < 0.42 ? 'Navy' : 'Blue';
  if (hue < 260) return value < 0.42 ? 'Navy' : 'Blue';
  if (hue < 300) return 'Brown';
  return 'Red';
}

export function detectDominantColor(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): SmartColor {
  const left = Math.floor(width * 0.3);
  const top = Math.floor(height * 0.3);
  const sampleWidth = Math.max(1, Math.floor(width * 0.4));
  const sampleHeight = Math.max(1, Math.floor(height * 0.4));
  const pixels = context.getImageData(
    left,
    top,
    Math.min(sampleWidth, width - left),
    Math.min(sampleHeight, height - top),
  ).data;
  const counts = new Map<SmartColor, number>();

  for (let index = 0; index < pixels.length; index += 16) {
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    if (maximum > 218 && maximum - minimum < 22) continue;
    const color = colorForPixel(red, green, blue);
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }

  if (counts.size === 0) return 'White';
  return [...counts.entries()].sort((leftEntry, rightEntry) => {
    return rightEntry[1] - leftEntry[1];
  })[0][0];
}

export async function processImage(file: File): Promise<ProcessedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`${file.name || 'Selected file'} is not an image.`);
  }
  const image = await imageDimensions(file);
  try {
    const scale = Math.min(
      1,
      MAX_IMAGE_EDGE / Math.max(image.width, image.height),
    );
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('This browser cannot process images.');

    context.drawImage(image.source, 0, 0, width, height);
    const color = detectDominantColor(context, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result
            ? resolve(result)
            : reject(new Error(`Could not compress ${file.name}.`)),
        'image/jpeg',
        JPEG_QUALITY,
      );
    });
    return { blob, color, width, height };
  } finally {
    image.release();
  }
}

export async function saveLocalPhoto(
  garmentId: number | string,
  blob: Blob,
): Promise<void> {
  const database = await openPhotoDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(PHOTO_STORE, 'readwrite');
      transaction.objectStore(PHOTO_STORE).put(blob, String(garmentId));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(
          transaction.error ?? new Error('Could not save the local photo.'),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ?? new Error('Local photo save was cancelled.'),
        );
    });
  } finally {
    database.close();
  }
}

export async function getLocalPhoto(
  garmentId: number | string,
): Promise<Blob | null> {
  const database = await openPhotoDatabase();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const request = database
        .transaction(PHOTO_STORE, 'readonly')
        .objectStore(PHOTO_STORE)
        .get(String(garmentId));
      request.onsuccess = () =>
        resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () =>
        reject(request.error ?? new Error('Could not read the local photo.'));
    });
  } finally {
    database.close();
  }
}
