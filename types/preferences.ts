export type TemperatureUnit = 'C' | 'F';
export type ThermalSensitivity = 'runs-cold' | 'normal' | 'runs-warm';
export type ThemePreference = 'light' | 'dark' | 'system';
export type LaundryCooldownHours = 0 | 24 | 48 | 72;

export interface UserPreferences {
  homeLocation: string;
  homeLatitude: number | null;
  homeLongitude: number | null;
  tempUnit: TemperatureUnit;
  thermalSensitivity: ThermalSensitivity;
  laundryCooldownHours: LaundryCooldownHours;
  theme: ThemePreference;
}

export interface ProfileGarment {
  id: number | string;
  name: string;
  category: string;
  color: string | null;
  photoUrl: string | null;
  dateAquired: string | null;
  wearCount?: number;
  lastWornDate?: string | null;
}

export interface BackupGarment {
  id: number | string;
  name: string;
  category: string;
  color: string | null;
  dateAquired: string | null;
  wearCount: number;
  lastWornDate: string | null;
}

export interface BackupOutfitSlot {
  category: string;
  garmentId: number | string | null;
}

export interface BackupOutfit {
  id: number | string;
  name: string;
  notes: string | null;
  favorite: boolean;
  slots: BackupOutfitSlot[];
}

export interface CalendarEntry {
  id: number | string;
  date: string;
  outfitId: number | string;
  notes: string | null;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  garments: BackupGarment[];
  savedOutfits: BackupOutfit[];
  calendarEntries: CalendarEntry[];
  preferences: UserPreferences;
}

export interface WardrobeColorBucket {
  name: string;
  color: string;
  count: number;
  percentage: number;
}

export interface WardrobeStats {
  totalGarments: number;
  addedThisMonth: number;
  savedOutfits: number;
  scheduledOutfits: number;
  mostWornPiece: ProfileGarment | null;
  mostWornCount: number;
  unwornGems: number;
  colorBuckets: WardrobeColorBucket[];
}

export interface ProfileBootstrapData {
  garments: ProfileGarment[];
  savedOutfits: BackupOutfit[];
  calendarEntries: CalendarEntry[];
}
