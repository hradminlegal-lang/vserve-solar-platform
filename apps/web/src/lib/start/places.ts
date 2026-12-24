/**
 * Middle of each city or town, to about 2 km. Good enough for a 20 km work area; "Use where I am
 * now" gives the exact spot. Towns not listed here can still be typed, with the exact spot added.
 */
export const PLACES: Record<string, [lat: number, lng: number]> = {
  'Alaminos, Laguna': [14.064, 121.246],
  'Bay, Laguna': [14.183, 121.283],
  'Biñan, Laguna': [14.333, 121.083],
  'Cabuyao, Laguna': [14.273, 121.126],
  'Calamba, Laguna': [14.212, 121.165],
  'Los Baños, Laguna': [14.178, 121.224],
  'San Pablo, Laguna': [14.07, 121.325],
  'San Pedro, Laguna': [14.358, 121.058],
  'Santa Cruz, Laguna': [14.281, 121.416],
  'Santa Rosa, Laguna': [14.312, 121.111],
  Caloocan: [14.657, 120.984],
  'Las Piñas': [14.449, 120.983],
  Makati: [14.557, 121.023],
  Malabon: [14.668, 120.966],
  Mandaluyong: [14.578, 121.034],
  Manila: [14.591, 120.98],
  Marikina: [14.633, 121.099],
  Muntinlupa: [14.408, 121.042],
  Navotas: [14.667, 120.943],
  Parañaque: [14.479, 121.02],
  Pasay: [14.538, 121.001],
  Pasig: [14.561, 121.077],
  'Quezon City': [14.649, 121.051],
  'San Juan': [14.599, 121.037],
  Taguig: [14.524, 121.079],
  Valenzuela: [14.701, 120.983],
  'Bacoor, Cavite': [14.462, 120.965],
  'Dasmariñas, Cavite': [14.327, 120.937],
  'General Trias, Cavite': [14.387, 120.882],
  'Imus, Cavite': [14.43, 120.937],
  'Silang, Cavite': [14.231, 120.975],
  'Tagaytay, Cavite': [14.115, 120.962],
  'Batangas City, Batangas': [13.757, 121.058],
  'Lipa, Batangas': [13.941, 121.162],
  'Santo Tomas, Batangas': [14.108, 121.141],
  'Tanauan, Batangas': [14.084, 121.15],
  'Antipolo, Rizal': [14.586, 121.175],
  'Cainta, Rizal': [14.579, 121.122],
  'Taytay, Rizal': [14.569, 121.133],
  'Malolos, Bulacan': [14.844, 120.81],
  'Meycauayan, Bulacan': [14.737, 120.961],
  'San Jose del Monte, Bulacan': [14.814, 121.045],
  'Angeles, Pampanga': [15.145, 120.589],
  'San Fernando, Pampanga': [15.029, 120.694],
  'Baguio, Benguet': [16.402, 120.596],
  'Cebu City, Cebu': [10.316, 123.885],
  'Iloilo City, Iloilo': [10.72, 122.562],
  'Bacolod, Negros Occidental': [10.677, 122.95],
  'Cagayan de Oro, Misamis Oriental': [8.454, 124.632],
  'Davao City, Davao del Sur': [7.073, 125.613],
};
export const PLACE_NAMES = Object.keys(PLACES);

const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bcity\b/g, '')
    .replace(/\bsta\b\.?/g, 'santa')
    .replace(/\bsto\b\.?/g, 'santo')
    .replace(/[^a-z, ]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ?, ?/g, ',')
    .trim();
const BY_NAME = new Map<string, [number, number]>();
for (const [name, point] of Object.entries(PLACES)) {
  BY_NAME.set(plain(name), point);
  const town = plain(name.split(',')[0]!);
  if (!BY_NAME.has(town)) BY_NAME.set(town, point);
}

/** The point for a typed city ("Sta. Rosa", "binan", "Santa Rosa, Laguna"), or null. */
export function placePoint(city: string): { lat: number; lng: number } | null {
  const p = BY_NAME.get(plain(city));
  return p ? { lat: p[0], lng: p[1] } : null;
}
