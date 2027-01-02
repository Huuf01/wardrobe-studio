import type { Season } from '../../types/wardrobe';

export type WeatherCondition = 'rainy' | 'cold' | 'mild' | 'warm';

export interface SavedWeatherLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export interface TomorrowForecast {
  cityName: string;
  date: string; // YYYY-MM-DD
  tempMaxC: number;
  tempMinC: number;
  precipitationProb: number;
  weatherCode: number;
  condition: WeatherCondition;
  label: string;
  fetchedAt: number;
}

interface WeatherStore {
  location: SavedWeatherLocation | null;
  forecast: TomorrowForecast | null;
  todayForecast?: TomorrowForecast | null;
}

const WEATHER_KEY = 'wardrobe_studio_weather_v1';

export function classifyWeather(
  weatherCode: number,
  tempMaxC: number,
  precipitationProb: number,
): { condition: WeatherCondition; label: string } {
  // WMO rain / drizzle / thunderstorm / shower codes
  const isRainCode =
    (weatherCode >= 51 && weatherCode <= 67) ||
    (weatherCode >= 80 && weatherCode <= 82) ||
    weatherCode >= 95;
  const isSnowCode =
    (weatherCode >= 71 && weatherCode <= 77) || weatherCode === 85 || weatherCode === 86;

  if (isRainCode || precipitationProb >= 50) {
    return { condition: 'rainy', label: 'Rainy tomorrow' };
  }
  if (isSnowCode || tempMaxC < 10) {
    return { condition: 'cold', label: isSnowCode ? 'Snowy tomorrow' : 'Cold tomorrow' };
  }
  if (tempMaxC >= 22) {
    return { condition: 'warm', label: 'Warm & sunny tomorrow' };
  }
  return { condition: 'mild', label: 'Mild tomorrow' };
}

export function weatherToSeason(condition: WeatherCondition, tempMaxC: number): Season {
  if (condition === 'warm' || tempMaxC >= 22) return 'summer';
  if (condition === 'cold' || tempMaxC < 10) return 'winter';
  if (condition === 'rainy') return 'autumn';
  return tempMaxC >= 16 ? 'spring' : 'autumn';
}

export function loadWeatherStore(): WeatherStore {
  try {
    const raw = localStorage.getItem(WEATHER_KEY);
    if (!raw) return { location: null, forecast: null };
    return JSON.parse(raw) as WeatherStore;
  } catch {
    return { location: null, forecast: null };
  }
}

export function saveWeatherStore(store: WeatherStore): void {
  localStorage.setItem(WEATHER_KEY, JSON.stringify(store));
}

export async function geocodeCity(cityName: string): Promise<SavedWeatherLocation> {
  const q = cityName.trim();
  if (!q) throw new Error('Enter a city name first.');

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`City lookup failed (${res.status}).`);
  const json = (await res.json()) as {
    results?: { name: string; country?: string; latitude: number; longitude: number }[];
  };
  const first = json.results?.[0];
  if (!first) throw new Error(`Could not find "${q}". Try adding the country name.`);

  return {
    name: first.country ? `${first.name}, ${first.country}` : first.name,
    latitude: first.latitude,
    longitude: first.longitude,
  };
}

export async function fetchTomorrowWeather(
  location: SavedWeatherLocation,
): Promise<TomorrowForecast> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather lookup failed (${res.status}).`);
  const json = (await res.json()) as {
    daily?: {
      time?: string[];
      weathercode?: number[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
    };
  };

  const daily = json.daily;
  if (!daily?.time || daily.time.length < 2) {
    throw new Error('Forecast data unavailable for tomorrow.');
  }

  const idx = 1; // tomorrow
  const date = daily.time[idx];
  const weatherCode = daily.weathercode?.[idx] ?? 0;
  const tempMaxC = Math.round(daily.temperature_2m_max?.[idx] ?? 15);
  const tempMinC = Math.round(daily.temperature_2m_min?.[idx] ?? 10);
  const precipitationProb = Math.round(daily.precipitation_probability_max?.[idx] ?? 0);
  const { condition, label } = classifyWeather(weatherCode, tempMaxC, precipitationProb);

  const forecast: TomorrowForecast = {
    cityName: location.name,
    date,
    tempMaxC,
    tempMinC,
    precipitationProb,
    weatherCode,
    condition,
    label,
    fetchedAt: Date.now(),
  };

  // Also cache today's forecast from the exact same forecast_days=2 payload (0 extra calls)
  const todayCode = daily.weathercode?.[0] ?? 0;
  const todayMax = Math.round(daily.temperature_2m_max?.[0] ?? tempMaxC);
  const todayMin = Math.round(daily.temperature_2m_min?.[0] ?? tempMinC);
  const todayPrecip = Math.round(daily.precipitation_probability_max?.[0] ?? 0);
  const todayClass = classifyWeather(todayCode, todayMax, todayPrecip);
  const todayForecast: TomorrowForecast = {
    cityName: location.name,
    date: daily.time[0],
    tempMaxC: todayMax,
    tempMinC: todayMin,
    precipitationProb: todayPrecip,
    weatherCode: todayCode,
    condition: todayClass.condition,
    label: todayClass.label.replace('tomorrow', 'today'),
    fetchedAt: Date.now(),
  };

  saveWeatherStore({ location, forecast, todayForecast });
  return forecast;
}
