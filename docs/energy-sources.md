# Energy sources for the Philippines: PVWatts v8 vs PVGIS

Prompt 11, step 1. Same system everywhere: 1 kWp, 15° tilt, facing south, 14% system losses,
standard crystalline modules. Taken 2026-12-17. Script: `scripts/compare-energy-sources.mjs`.

| Place | PVWatts v8 (kWh/kWp/yr) | PVGIS 5.3 (kWh/kWp/yr) | PVGIS vs PVWatts |
| --- | ---: | ---: | ---: |
| Manila (14.60, 120.98) | 1,286 | 1,341 | +4.2% |
| Cavite (14.48, 120.90) | 1,400 | 1,403 | +0.2% |
| Cebu City (10.32, 123.89) | 1,388 | 1,416 | +2.0% |
| Davao City (7.19, 125.46) | 1,372 | 1,329 | −3.1% |
| Baguio (16.40, 120.60) | 1,331 | 1,386 | +4.1% |
| Average | 1,355 | 1,375 | +1.5% |

## What each one used
- **PVWatts v8** (API version 8.5.0, SSC 280, `array_type=1` fixed roof mount): weather data
  **NSRDB PSM V3 Himawari, TMY 2020** (satellite), from a grid point 1.2–2.3 km from each place.
  Hourly output is available. Needs a free API key. The API moved from `developer.nrel.gov`
  to `developer.nlr.gov` (the old domain was retired on 29 May 2026).
- **PVGIS 5.3**: radiation **PVGIS-ERA5** (reanalysis), weather ERA5, years 2005–2023, horizon from
  terrain (DEM). No key. Its default mounting is "free-standing"; its "building" option models
  building-integrated panels with little cooling (Manila drops to 1,295), which is too pessimistic
  for panels on rails above a roof.

## Monthly shape (Manila, kWh per month)
| | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| PVWatts | 102 | 118 | 137 | 130 | 125 | 107 | 96 | 95 | 106 | 106 | 88 | 76 |
| PVGIS | 112 | 113 | 136 | 134 | 122 | 104 | 98 | 102 | 100 | 109 | 109 | 102 |

The yearly totals agree within ±4%, but the months differ more (Manila November–December:
PVWatts 164 kWh, PVGIS 211 kWh). Monthly bills are compared month by month, so this matters for
the "production vs usage" chart.

## Recommendation
**Primary: PVWatts v8. Fallback and cross-check: PVGIS.**
- PVWatts uses satellite data on a fine grid (the nearest point was 1–2 km away) and models a
  roof-mounted array; PVGIS here uses ERA5 reanalysis, which is much coarser.
- PVWatts gives an hourly profile, which the self-consumption estimate can use later.
- PVGIS needs no key and adds a terrain horizon, so it stays as the fallback when PVWatts fails
  or runs out of quota, and as a cross-check shown to the engineer.

Still to do before trusting either: compare with 2–3 real Philippine systems' measured production
(docs/design-studio.md asks for this). Needed from the owner: an NLR (NREL) API key, and monthly
production records from 2–3 installed systems with their size, tilt and direction.
