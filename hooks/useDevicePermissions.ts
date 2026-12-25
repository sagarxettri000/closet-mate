import { useState } from 'react';
import { readPreferences, writePreferences } from '../utils/preferences';

export type PermissionStatus = 'allowed' | 'skipped' | 'not-set';
type PermissionName = 'camera' | 'location' | 'notifications';
type PermissionState = Record<PermissionName, PermissionStatus>;

const STORAGE_KEY = 'closet_mate_permission_status';
const DEFAULT_STATE: PermissionState = {
  camera: 'not-set',
  location: 'not-set',
  notifications: 'not-set',
};

function readState(): PermissionState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) {
      return { ...DEFAULT_STATE };
    }
    const record = value as Record<string, unknown>;
    const status = (key: PermissionName): PermissionStatus =>
      record[key] === 'allowed' || record[key] === 'skipped'
        ? record[key]
        : 'not-set';
    return {
      camera: status('camera'),
      location: status('location'),
      notifications: status('notifications'),
    };
  } catch (error) {
    console.warn(
      'Permission status could not be read from local storage.',
      error,
    );
    return { ...DEFAULT_STATE };
  }
}

export function useDevicePermissions() {
  const [permissions, setPermissions] = useState(readState);
  const [message, setMessage] = useState<string | null>(null);

  function setPermission(name: PermissionName, status: PermissionStatus) {
    const next = { ...permissions, [name]: status };
    setPermissions(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Permission preference could not be saved: ${error.message}`
          : 'Permission preference could not be saved.',
      );
    }
  }

  function allowCamera() {
    setPermission('camera', 'allowed');
    setMessage(
      'Photo import is ready. Your browser asks for camera access only when you choose to take a photo.',
    );
  }

  function skip(name: PermissionName) {
    setPermission(name, 'skipped');
    setMessage(
      name === 'location'
        ? 'Location skipped. Set a city manually to use local weather.'
        : 'Skipped. You can change this later in your device or app settings.',
    );
  }

  function allowLocation(): Promise<GeolocationPosition | null> {
    if (!navigator.geolocation) {
      setPermission('location', 'skipped');
      setMessage(
        'Location is unavailable in this browser. Enter a city manually instead.',
      );
      return Promise.resolve(null);
    }

    setMessage(null);
    return new Promise((resolve) => {
      try {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            try {
              const preferences = readPreferences();
              writePreferences({
                ...preferences,
                homeLocation: `Current location (${position.coords.latitude.toFixed(2)}, ${position.coords.longitude.toFixed(2)})`,
                homeLatitude: position.coords.latitude,
                homeLongitude: position.coords.longitude,
              });
              setPermission('location', 'allowed');
              resolve(position);
            } catch (error) {
              setPermission('location', 'skipped');
              setMessage(
                error instanceof Error
                  ? error.message
                  : 'Location could not be stored on this device.',
              );
              resolve(null);
            }
          },
          (error) => {
            setPermission('location', 'skipped');
            setMessage(
              error.code === error.PERMISSION_DENIED
                ? 'Location permission was denied. Enter a city manually instead.'
                : 'Your location is unavailable. Enter a city manually instead.',
            );
            resolve(null);
          },
          { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 },
        );
      } catch (error) {
        setPermission('location', 'skipped');
        setMessage(
          error instanceof Error
            ? `Location is unavailable: ${error.message}. Enter a city manually instead.`
            : 'Location is unavailable. Enter a city manually instead.',
        );
        resolve(null);
      }
    });
  }

  async function allowNotifications(): Promise<boolean> {
    if (typeof Notification === 'undefined') {
      setPermission('notifications', 'skipped');
      setMessage('Notifications are not supported in this browser.');
      return false;
    }
    try {
      const result = await Notification.requestPermission();
      const allowed = result === 'granted';
      setPermission('notifications', allowed ? 'allowed' : 'skipped');
      setMessage(
        allowed
          ? 'Notifications are allowed. A reminder is shown when Closet Mate is open at the selected time.'
          : 'Notifications were not allowed. Daily reminders remain off.',
      );
      return allowed;
    } catch (error) {
      setPermission('notifications', 'skipped');
      setMessage(
        error instanceof Error
          ? `Notifications could not be enabled: ${error.message}`
          : 'Notifications could not be enabled in this browser.',
      );
      return false;
    }
  }

  return {
    permissions,
    message,
    allowCamera,
    allowLocation,
    allowNotifications,
    skip,
  };
}
