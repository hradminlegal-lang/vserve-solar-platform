'use client';

import { Button, Input } from '@vserve/ui';
import { useEffect, useRef, useState } from 'react';
import { type GMap, type GMaps, type GPrediction, loadMaps } from './google-maps';

export interface Pin {
  lat: number;
  lng: number;
}
/** Manila, until the customer finds their address. */
const START = { lat: 14.5995, lng: 120.9842 };

/**
 * Address search and a satellite map with the pin fixed in the middle: people move the map under it,
 * which is easier with a thumb than dragging a small marker, and works with the arrow keys.
 */
export function RoofMap({
  apiKey,
  pin,
  outlines,
  onPin,
  onFail,
}: {
  apiKey: string;
  pin: Pin | null;
  outlines: [number, number][][];
  onPin: (p: Pin) => void;
  onFail: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GMap | null>(null);
  const token = useRef<object | null>(null);
  const shapes = useRef<{ setMap(m: GMap | null): void }[]>([]);
  const cb = useRef({ onPin, onFail });
  const first = useRef(pin);
  const [maps, setMaps] = useState<GMaps | null>(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState<GPrediction[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const typed = useRef(false);

  useEffect(() => {
    cb.current = { onPin, onFail };
  });

  useEffect(() => {
    let live = true;
    loadMaps(apiKey, () => cb.current.onFail()).then(
      (g) => {
        if (!live || !box.current) return;
        const m = new g.Map(box.current, {
          center: first.current ?? START,
          zoom: first.current ? 20 : 11,
          mapTypeId: 'satellite',
          tilt: 0,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'greedy',
        });
        const report = () => {
          const c = m.getCenter();
          cb.current.onPin({ lat: +c.lat().toFixed(6), lng: +c.lng().toFixed(6) });
        };
        m.addListener('dragend', report);
        m.addListener('idle', () => {
          // Zooming and arrow keys move the centre too, but only once a place was chosen.
          if (typed.current || first.current) report();
        });
        map.current = m;
        setMaps(g);
      },
      () => live && cb.current.onFail(),
    );
    return () => {
      live = false;
    };
  }, [apiKey]);

  // Google's panels on Google's map, as its terms require.
  useEffect(() => {
    if (!maps || !map.current) return;
    shapes.current.forEach((s) => s.setMap(null));
    shapes.current = outlines.map(
      (o) =>
        new maps.Polygon({
          map: map.current,
          paths: o.map(([lat, lng]) => ({ lat, lng })),
          fillColor: '#1b365d',
          fillOpacity: 0.85,
          strokeColor: '#ffffff',
          strokeWeight: 1,
          clickable: false,
        }),
    );
  }, [maps, outlines]);

  // Suggestions, 300 ms after the last key.
  useEffect(() => {
    if (!maps || text.trim().length < 4) {
      setFound([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      try {
        token.current ??= new maps.places.AutocompleteSessionToken();
        const r = await maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: text,
          sessionToken: token.current,
          includedRegionCodes: ['ph'],
        });
        if (!live) return;
        const list = r.suggestions.flatMap((s) => (s.placePrediction ? [s.placePrediction] : []));
        setFound(list);
        setNote(
          list.length ? null : 'No address found. Try the street or barangay, or move the map.',
        );
      } catch {
        if (live) setNote('Address search is not working. Move the map to your house instead.');
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [maps, text]);

  function go(p: Pin) {
    typed.current = true;
    map.current?.setCenter(p);
    map.current?.setZoom(20);
    onPin(p);
  }
  async function choose(p: GPrediction) {
    setFound([]);
    setText('');
    try {
      const place = p.toPlace();
      await place.fetchFields({ fields: ['location'] });
      token.current = null;
      if (!place.location) throw new Error('no location');
      go({ lat: +place.location.lat().toFixed(6), lng: +place.location.lng().toFixed(6) });
      setNote(`Showing ${p.text.toString()}. Move the map until the pin is on your roof.`);
    } catch {
      setNote('Could not open that address. Move the map to your house instead.');
    }
  }
  function locate() {
    if (!('geolocation' in navigator)) return setNote('This browser cannot share its location.');
    setNote('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        go({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) });
        setNote('Move the map until the pin is on your roof.');
      },
      () => setNote('Could not get your location. Search your address instead.'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Input
        label="Your address"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        placeholder="Street, barangay, city"
        disabled={!maps}
      />
      {found.length ? (
        <ul
          aria-label="Addresses found"
          className="flex flex-col rounded-[10px] border border-line bg-surface"
        >
          {found.map((p) => (
            <li key={p.placeId} className="border-b border-line last:border-0">
              <button
                type="button"
                onClick={() => choose(p)}
                className="min-h-12 w-full px-3 py-2 text-left"
              >
                {p.text.toString()}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Button variant="secondary" onClick={locate} disabled={!maps}>
        Use my location
      </Button>
      <p role="status" className="min-h-5 text-sm">
        {maps ? (note ?? 'Move the map until the pin is on your roof.') : 'Loading the map…'}
      </p>
      <div className="relative h-80 overflow-hidden rounded-xl bg-line">
        <div ref={box} className="h-full w-full" />
        {/* The tip of the pin is the exact centre of the map. */}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 32"
          className={`pointer-events-none absolute top-1/2 left-1/2 h-10 w-[30px] -translate-x-1/2 -translate-y-full ${outlines.length ? 'opacity-60' : ''}`}
        >
          <path
            d="M12 31C12 31 23 18.5 23 11.5A11 11 0 0 0 1 11.5C1 18.5 12 31 12 31Z"
            fill="#e8a317"
            stroke="#14212f"
            strokeWidth="2"
          />
          <circle cx="12" cy="11.5" r="4" fill="#14212f" />
        </svg>
      </div>
    </div>
  );
}
