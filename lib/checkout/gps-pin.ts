// F-1045: optional GPS pin for a rural delivery address, stored as "lat,lng" (decimal degrees, 5 decimals ~1 m) inside the order's address JSON.
export const GPS_PIN_PATTERN = /^-?\d{1,2}(\.\d{1,8})?,\s?-?\d{1,3}(\.\d{1,8})?$/;

export function isValidGpsPin(v: string): boolean {
  if (!GPS_PIN_PATTERN.test(v)) return false;
  const [lat, lng] = v.split(",").map((x) => Number(x.trim()));
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function formatGpsPin(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

/** OpenStreetMap link a courier can open from the packing slip or the dashboard (no third-party script, no key). */
export function gpsPinUrl(v: string): string | null {
  if (!isValidGpsPin(v)) return null;
  const [lat, lng] = v.split(",").map((x) => x.trim());
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
}
