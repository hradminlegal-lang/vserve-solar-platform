# Roof check: Google Solar API coverage (2026-12-24)

20 streets and barangays, looked up with the live key (`roof-check` Edge Function, `x-cron-key` and `{ "addresses": [...] }`). Nothing is stored.

**Google had roof data near 19 of the 20 places.** The address search only gives the middle of a street or barangay, usually a road, so just 4 of the points landed on a building. Customers put the pin on their own roof, so their result depends on that house. Still to do: 20 pins placed on real roofs.

| Quality | Places | Photo dates | Where |
| --- | --- | --- | --- |
| High | 4 | Apr 2015 | Banilad and Talamban (Cebu City), Matina Crossing and Buhangin (Davao City) |
| Medium | 11 | Mar 2016, Mar 2018 | Parañaque, Quezon City (2), Makati, Manila, Bacoor, Imus, Dasmariñas, Cabuyao (Banlic), Santa Rosa, San Pedro |
| Base | 4 | Jan to Aug 2025 | Quezon City (Scout Tobias), Cabuyao (Mamatid), Calamba, Lapu-Lapu |
| None | 1 | | Aguinaldo Highway, Silang |

**The better the quality, the older the photo.** Google returns the best quality it has, not the newest, so many places show 2015 to 2018. Houses built or re-roofed since then will be missing or wrong. The result screen warns when the photo is over 2 years old and offers the typed-in size.

Yearly output on the 4 roofs: 1,431 to 1,605 kWh DC per kWp, or about 1,230 to 1,380 after 14% losses. The platform's quick-estimate default is 1,460 (4.0 a day), so it is a little higher than Google's.
