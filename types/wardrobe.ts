export type GarmentId = number | string;
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type DayContext = 'weekday' | 'weekend';

export interface Garment {
  id: GarmentId;
  name: string;
  category: string;
  color?: string | null;
  imageUrl?: string | null;
  archived?: boolean;
  wearCount?: number;
  lastWornDate?: string | null;
  cooldownUntil?: number | string | null;
  laundryUntil?: number | string | null;
}

export interface WeatherContext {
  tempC: number | null;
  season: Season;
  dayContext: DayContext;
  now?: number;
  seed?: number;
  lockedGarmentIds?: readonly GarmentId[];
}

export interface Outfit {
  id?: number | string;
  name: string;
  garments: Garment[];
  score: number;
  reasons: string[];
}

export interface RecommendationResult extends Outfit {
  key: string;
  weatherScore: number;
  colorScore: number;
  freshnessScore: number;
  occasionScore: number;
}
