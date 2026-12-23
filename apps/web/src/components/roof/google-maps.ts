/** The few parts of the Google Maps JavaScript API the roof check uses, loaded only on its page. */
export interface GLatLng {
  lat(): number;
  lng(): number;
}
export interface GMap {
  getCenter(): GLatLng;
  setCenter(p: { lat: number; lng: number }): void;
  setZoom(z: number): void;
  addListener(e: string, f: () => void): void;
}
export interface GPrediction {
  text: { toString(): string };
  placeId: string;
  toPlace(): {
    location?: GLatLng;
    fetchFields(o: { fields: string[] }): Promise<unknown>;
  };
}
export interface GMaps {
  Map: new (el: HTMLElement, o: Record<string, unknown>) => GMap;
  Polygon: new (o: Record<string, unknown>) => { setMap(m: GMap | null): void };
  places: {
    AutocompleteSessionToken: new () => object;
    AutocompleteSuggestion: {
      fetchAutocompleteSuggestions(o: {
        input: string;
        sessionToken: object;
        includedRegionCodes: string[];
      }): Promise<{ suggestions: { placePrediction: GPrediction | null }[] }>;
    };
  };
}
type W = Window & {
  google?: { maps?: GMaps };
  __vsMapsReady?: () => void;
  gm_authFailure?: () => void;
};

let loading: Promise<GMaps> | null = null;

/** Rejects when the script is blocked; `onAuthFail` runs when Google refuses the key. */
export function loadMaps(key: string, onAuthFail: () => void): Promise<GMaps> {
  const w = window as W;
  w.gm_authFailure = onAuthFail;
  if (w.google?.maps?.Map) return Promise.resolve(w.google.maps);
  loading ??= new Promise<GMaps>((resolve, reject) => {
    const fail = () => {
      loading = null;
      reject(new Error('maps'));
    };
    const timer = setTimeout(fail, 20_000);
    w.__vsMapsReady = () => {
      clearTimeout(timer);
      if (w.google?.maps) resolve(w.google.maps);
      else fail();
    };
    const s = document.createElement('script');
    const q = new URLSearchParams({
      key,
      v: 'weekly',
      libraries: 'places',
      region: 'PH',
      language: 'en',
      loading: 'async',
      callback: '__vsMapsReady',
    });
    s.src = `https://maps.googleapis.com/maps/api/js?${q}`;
    s.async = true;
    s.onerror = fail;
    document.head.append(s);
  });
  return loading;
}
