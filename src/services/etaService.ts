import { env } from '../config/env';
import { EtaEstimate, LocationCoords } from '../types/commerce.types';
import { Restaurant } from '../types/dataset.types';

const EARTH_RADIUS_KM = 6371;
// Conservative urban delivery assumptions when coordinates are provided:
const ROAD_DISTANCE_FACTOR = 1.3;
const AVERAGE_CITY_SPEED_KMH = 20;
const MIN_TRAVEL_MINUTES = 5;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function haversineDistanceKm(a: LocationCoords, b: LocationCoords): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function estimateTravelMinutes(
  restaurant: Restaurant,
  userLocation?: LocationCoords
): { travel_minutes: number; travel_time_source: 'coordinates' | 'default' } {
  // Without user coordinates, use the documented configurable default estimate.
  if (!userLocation) {
    return {
      travel_minutes: env.defaultTravelMinutes,
      travel_time_source: 'default',
    };
  }

  const straightLineKm = haversineDistanceKm(
    { lat: restaurant.lat, lng: restaurant.lng },
    userLocation
  );
  const estimatedRoadKm = straightLineKm * ROAD_DISTANCE_FACTOR;
  const rawMinutes = (estimatedRoadKm / AVERAGE_CITY_SPEED_KMH) * 60;

  return {
    travel_minutes: Math.max(MIN_TRAVEL_MINUTES, Math.ceil(rawMinutes)),
    travel_time_source: 'coordinates',
  };
}

export function calculateEta(
  restaurant: Restaurant,
  prepMinutes: number,
  userLocation?: LocationCoords
): EtaEstimate {
  const travel = estimateTravelMinutes(restaurant, userLocation);
  const safePrep = Math.max(0, Math.round(prepMinutes));

  return {
    prep_minutes: safePrep,
    travel_minutes: travel.travel_minutes,
    total_minutes: safePrep + travel.travel_minutes,
    travel_time_source: travel.travel_time_source,
  };
}
