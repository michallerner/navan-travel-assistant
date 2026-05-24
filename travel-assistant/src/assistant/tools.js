'use strict';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const RESTCOUNTRIES_URL = 'https://restcountries.com/v3.1/name';

const WMO_CODES = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Foggy', 48: 'Icy fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
  61: 'Slight rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Slight snow', 73: 'Snow', 75: 'Heavy snow',
  80: 'Showers', 81: 'Rain showers', 82: 'Violent showers', 95: 'Thunderstorm', 99: 'Thunderstorm with hail'
};

async function geocodeCity(city) {
  const url = `${NOMINATIM_URL}?q=${encodeURIComponent(city)}&format=json&limit=1`;
  const res = await fetch(url, { headers: { 'User-Agent': 'TravelAssistant/1.0 (home-assignment)' } });
  const data = await res.json();
  if (!data.length) throw new Error(`City not found: "${city}"`);
  return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon), displayName: data[0].display_name };
}

async function getWeather(city) {
  const { lat, lon, displayName } = await geocodeCity(city);

  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode',
    timezone: 'auto',
    forecast_days: '7'
  });

  const res = await fetch(`${OPEN_METEO_URL}?${params}`);
  if (!res.ok) throw new Error('Weather service unavailable');
  const data = await res.json();

  const forecast = data.daily.time.map((date, i) => ({
    date,
    condition: WMO_CODES[data.daily.weathercode[i]] || 'Unknown',
    maxTemp: `${Math.round(data.daily.temperature_2m_max[i])}°C`,
    minTemp: `${Math.round(data.daily.temperature_2m_min[i])}°C`,
    rainChance: `${data.daily.precipitation_probability_max[i]}%`
  }));

  return { city: displayName.split(',')[0], timezone: data.timezone, forecast };
}

async function getCountryInfo(name) {
  const res = await fetch(`${RESTCOUNTRIES_URL}/${encodeURIComponent(name)}?fullText=false`);
  if (!res.ok) throw new Error(`Country not found: "${name}"`);
  const data = await res.json();
  const c = data[0];

  return {
    name: c.name.common,
    officialName: c.name.official,
    capital: c.capital?.[0] ?? 'N/A',
    region: c.region,
    subregion: c.subregion,
    population: c.population.toLocaleString(),
    languages: Object.values(c.languages ?? {}),
    currencies: Object.values(c.currencies ?? {}).map(cur => `${cur.name} (${cur.symbol ?? '?'})`),
    timezones: c.timezones,
    drivingSide: c.car?.side ?? 'unknown',
    flag: c.flag
  };
}

async function callTool(toolName, args) {
  if (toolName === 'weather') return await getWeather(args.city);
  if (toolName === 'country') return await getCountryInfo(args.name);
  throw new Error(`Unknown tool: ${toolName}`);
}

module.exports = { callTool };
