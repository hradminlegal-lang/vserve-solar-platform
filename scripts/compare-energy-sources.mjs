#!/usr/bin/env node
// Compares PVWatts v8 and PVGIS for 5 Philippine places (prompt 11). Run with network access:
//   NLR_API_KEY=... node scripts/compare-energy-sources.mjs
// The results recorded in docs/energy-sources.md were taken on 2026-12-17 (via a fetch tool,
// because this build machine cannot reach either API directly).
const PLACES = [
  ['Manila', 14.5995, 120.9842],
  ['Cavite', 14.4791, 120.897],
  ['Cebu City', 10.3157, 123.8854],
  ['Davao City', 7.1907, 125.4553],
  ['Baguio', 16.4023, 120.596],
];
const key = process.env.NLR_API_KEY ?? 'DEMO_KEY';
for (const [name, lat, lon] of PLACES) {
  const pvw = await (
    await fetch(
      `https://developer.nlr.gov/api/pvwatts/v8.json?api_key=${key}&lat=${lat}&lon=${lon}&system_capacity=1&azimuth=180&tilt=15&array_type=1&module_type=0&losses=14`,
    )
  ).json();
  const gis = await (
    await fetch(
      `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=${lat}&lon=${lon}&peakpower=1&loss=14&angle=15&aspect=0&outputformat=json`,
    )
  ).json();
  const a = pvw.outputs.ac_annual;
  const b = gis.outputs.totals.fixed.E_y;
  console.log(
    [
      name,
      a.toFixed(0),
      pvw.station_info.weather_data_source,
      b.toFixed(0),
      gis.inputs.meteo_data.radiation_db,
      `${(((b - a) / a) * 100).toFixed(1)}%`,
    ].join(' | '),
  );
}
