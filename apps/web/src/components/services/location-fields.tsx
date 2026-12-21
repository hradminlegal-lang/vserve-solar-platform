'use client';

import { Button, Input } from '@vserve/ui';
import { useState } from 'react';

/** Latitude and longitude, filled from the phone's location or typed in. */
export function LocationFields({
  lat = '',
  lng = '',
  help,
}: {
  lat?: string;
  lng?: string;
  help: string;
}) {
  const [pos, setPos] = useState({ lat, lng });
  const [note, setNote] = useState<string | null>(null);
  function locate() {
    if (!('geolocation' in navigator))
      return setNote('This browser cannot share its location. Type it in.');
    setNote('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPos({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) });
        setNote('Location set.');
      },
      () => setNote('Could not get your location. Type it in, or allow location and try again.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-bold">Location</legend>
      <p className="text-xs text-muted">{help}</p>
      <Button variant="secondary" onClick={locate}>
        Use my location
      </Button>
      {note ? (
        <p role="status" className="text-sm">
          {note}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Input
          label="Latitude"
          name="lat"
          inputMode="decimal"
          value={pos.lat}
          onChange={(e) => setPos({ ...pos, lat: e.target.value })}
        />
        <Input
          label="Longitude"
          name="lng"
          inputMode="decimal"
          value={pos.lng}
          onChange={(e) => setPos({ ...pos, lng: e.target.value })}
        />
      </div>
    </fieldset>
  );
}
