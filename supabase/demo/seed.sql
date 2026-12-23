-- Sample companies and products for the site before launch. Everything is made up and marked Demo.
-- Run supabase/demo/remove.sql before real sellers join. Safe to run again.
begin;

insert into public.companies (type, legal_name, slug, cities, verification_level) values
  ('distributor', 'Demo Solar Supply', 'demo-solar-supply', array['Manila', 'Quezon City', 'Makati'], 'verified'),
  ('distributor', 'Demo Sun Trading', 'demo-sun-trading', array['Cabuyao', 'Calamba', 'Santa Rosa'], 'verified'),
  ('distributor', 'Demo Power Parts', 'demo-power-parts', array['Cebu City', 'Mandaue', 'Lapu-Lapu'], 'verified'),
  ('distributor', 'Demo Island Energy', 'demo-island-energy', array['Davao City', 'Tagum'], 'verified'),
  ('installer', 'Demo Rooftop Solar', 'demo-rooftop-solar', array['Cabuyao', 'Biñan', 'San Pedro'], 'verified'),
  ('installer', 'Demo Bright Homes Solar', 'demo-bright-homes', array['Quezon City', 'Marikina', 'Pasig'], 'verified'),
  ('epc', 'Demo Visayas Solar EPC', 'demo-visayas-solar', array['Cebu City', 'Iloilo City', 'Bacolod'], 'verified')
on conflict (slug) do nothing;

-- Sample papers, so the nightly document check keeps their level (without them all 7 left the list overnight).
insert into public.verifications (company_id, doc_type, file_path, status, reason)
select c.id, d, 'demo/no-file', 'approved', 'Sample data: no real document'
from public.companies c cross join unnest(array['owner_id', 'dti_sec', 'business_permit', 'prc_licence']) d
where c.slug like 'demo-%' and not exists (select 1 from public.verifications v where v.company_id = c.id and v.doc_type = d);
update public.companies set verification_level = 'verified' where slug like 'demo-%' and verification_level = 'unverified';

-- Never matched to a homeowner's request.
insert into public.company_marketplace (company_id, accepting)
select id, false from public.companies where slug like 'demo-%' on conflict (company_id) do update set accepting = false;

insert into public.products (category, brand, model, specs) values
  ('panel', 'Demo', 'Panel 450 Mono', '{"watts": 450, "width_m": 1.134, "height_m": 1.762, "voc_v": 39.4, "isc_a": 14.3, "vmp_v": 33.0, "imp_a": 13.64, "temp_coeff_pmax_pct": -0.3, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 25, "efficiency_pct": 22.5, "product_warranty_years": 12, "performance_warranty_years": 25}'),
  ('panel', 'Demo', 'Panel 550 Mono', '{"watts": 550, "width_m": 1.134, "height_m": 2.278, "voc_v": 49.8, "isc_a": 14.0, "vmp_v": 41.9, "imp_a": 13.13, "temp_coeff_pmax_pct": -0.3, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 25, "efficiency_pct": 21.3, "product_warranty_years": 12, "performance_warranty_years": 25}'),
  ('panel', 'Demo', 'Panel 585 N-type', '{"watts": 585, "width_m": 1.134, "height_m": 2.278, "voc_v": 51.5, "isc_a": 14.36, "vmp_v": 43.2, "imp_a": 13.55, "temp_coeff_pmax_pct": -0.3, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 25, "efficiency_pct": 22.6, "product_warranty_years": 12, "performance_warranty_years": 25}'),
  ('panel', 'Demo', 'Panel 620 Bifacial', '{"watts": 620, "width_m": 1.134, "height_m": 2.382, "voc_v": 49.0, "isc_a": 16.0, "vmp_v": 41.2, "imp_a": 15.05, "temp_coeff_pmax_pct": -0.3, "temp_coeff_voc_pct": -0.25, "max_system_voltage_v": 1500, "max_series_fuse_a": 30, "efficiency_pct": 23.0, "product_warranty_years": 12, "performance_warranty_years": 25}'),
  ('inverter', 'Demo', 'Grid-tied 3 kW', '{"type": "grid_tied", "ac_kw": 3, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 600, "mppt_count": 1, "mppt_low_v": 90, "mppt_high_v": 550, "max_isc_per_mppt_a": 20, "strings_per_mppt": 1}'),
  ('inverter', 'Demo', 'Grid-tied 5 kW', '{"type": "grid_tied", "ac_kw": 5, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 600, "mppt_count": 2, "mppt_low_v": 90, "mppt_high_v": 550, "max_isc_per_mppt_a": 20, "strings_per_mppt": 1}'),
  ('inverter', 'Demo', 'Hybrid 5 kW', '{"type": "hybrid", "ac_kw": 5, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 500, "mppt_count": 2, "mppt_low_v": 90, "mppt_high_v": 430, "max_isc_per_mppt_a": 22, "strings_per_mppt": 1}'),
  ('inverter', 'Demo', 'Hybrid 8 kW', '{"type": "hybrid", "ac_kw": 8, "phases": 1, "ac_voltage_v": 230, "max_dc_v": 500, "mppt_count": 2, "mppt_low_v": 90, "mppt_high_v": 430, "max_isc_per_mppt_a": 32, "strings_per_mppt": 1}'),
  ('inverter', 'Demo', 'Hybrid 12 kW 3-phase', '{"type": "hybrid", "ac_kw": 12, "phases": 3, "ac_voltage_v": 400, "max_dc_v": 1000, "mppt_count": 2, "mppt_low_v": 180, "mppt_high_v": 800, "max_isc_per_mppt_a": 32, "strings_per_mppt": 2}'),
  ('battery', 'Demo', 'LFP battery 5 kWh', '{"usable_kwh": 4.6, "nominal_v": 51.2, "max_discharge_kw": 2.5, "chemistry": "lfp", "nominal_kwh": 5.12, "cycles": 6000}'),
  ('battery', 'Demo', 'LFP battery 10 kWh', '{"usable_kwh": 9.2, "nominal_v": 51.2, "max_discharge_kw": 5, "chemistry": "lfp", "nominal_kwh": 10.24, "cycles": 6000}'),
  ('battery', 'Demo', 'LFP battery 16 kWh', '{"usable_kwh": 14.4, "nominal_v": 51.2, "max_discharge_kw": 8, "chemistry": "lfp", "nominal_kwh": 16.0, "cycles": 6000}'),
  ('mounting', 'Demo', 'Aluminium rail 4.2 m', '{"roof_type": "metal", "material": "Aluminium 6005-T5", "length_m": 4.2}'),
  ('mounting', 'Demo', 'L-foot set for metal roof', '{"roof_type": "metal", "material": "Aluminium and EPDM rubber"}'),
  ('mounting', 'Demo', 'Tile roof hook', '{"roof_type": "tile", "material": "Stainless steel 304"}'),
  ('cable', 'Demo', 'PV cable 4 mm², 100 m', '{"type": "pv_dc", "size_mm2": 4, "length_m": 100}'),
  ('cable', 'Demo', 'PV cable 6 mm², 100 m', '{"type": "pv_dc", "size_mm2": 6, "length_m": 100}'),
  ('protection', 'Demo', 'DC breaker 25 A', '{"type": "dc_breaker", "rating_a": 25, "voltage_v": 1000}'),
  ('protection', 'Demo', 'DC surge protector', '{"type": "spd", "rating_a": 40, "voltage_v": 1000}'),
  ('protection', 'Demo', 'AC breaker 40 A', '{"type": "ac_breaker", "rating_a": 40, "voltage_v": 400}'),
  ('kit', 'Demo', '3 kWp grid-tied kit', '{"kwp": 3.3, "contents": "6 panels of 550 W, 3 kW grid-tied inverter, rails and clamps for a metal roof, PV cable, DC and AC protection."}'),
  ('kit', 'Demo', '5 kWp hybrid kit with battery', '{"kwp": 5.5, "contents": "10 panels of 550 W, 5 kW hybrid inverter, 5 kWh LFP battery, rails and clamps for a metal roof, PV cable, DC and AC protection."}'),
  ('accessory', 'Demo', 'MC4 connector pair', '{"description": "Male and female connector for 4 to 6 mm² PV cable."}'),
  ('accessory', 'Demo', 'Smart energy meter', '{"description": "Single-phase meter with current clamp for export limiting."}')
on conflict do nothing;

insert into public.listings (company_id, product_id, price_centavos, b2b_tiers, stock, lead_time_days, warranty_years, ships_from, delivery_fee_centavos, pickup_ok, returns_policy)
select c.id, p.id, v.price, v.tiers::jsonb, v.stock, v.days, v.years::numeric, v.city, v.fee, v.pickup, 'Demo policy: returns within 7 days if unopened and undamaged.'
from (values
  ('demo-solar-supply', 'Panel 450 Mono', 540000, '[{"min_qty": 10, "price_centavos": 520000}, {"min_qty": 50, "price_centavos": 500000}]', 180, 2, 12, 'Quezon City', 25000, true),
  ('demo-sun-trading', 'Panel 450 Mono', 555000, '[]', 60, 1, 12, 'Cabuyao, Laguna', 30000, true),
  ('demo-solar-supply', 'Panel 550 Mono', 660000, '[{"min_qty": 10, "price_centavos": 635000}, {"min_qty": 50, "price_centavos": 610000}]', 240, 2, 12, 'Quezon City', 25000, true),
  ('demo-power-parts', 'Panel 550 Mono', 675000, '[{"min_qty": 20, "price_centavos": 640000}]', 90, 3, 12, 'Cebu City', 20000, false),
  ('demo-sun-trading', 'Panel 585 N-type', 730000, '[{"min_qty": 10, "price_centavos": 700000}]', 120, 2, 15, 'Cabuyao, Laguna', 30000, true),
  ('demo-island-energy', 'Panel 585 N-type', 745000, '[]', 40, 4, 15, 'Davao City', 45000, false),
  ('demo-solar-supply', 'Panel 620 Bifacial', 806000, '[{"min_qty": 30, "price_centavos": 770000}]', 75, 3, 15, 'Quezon City', 25000, true),
  ('demo-power-parts', 'Panel 620 Bifacial', 799000, '[]', 0, 10, 15, 'Cebu City', 20000, false),
  ('demo-solar-supply', 'Grid-tied 3 kW', 2150000, '[]', 25, 2, 5, 'Quezon City', 25000, true),
  ('demo-island-energy', 'Grid-tied 3 kW', 2290000, '[]', 8, 4, 5, 'Davao City', 45000, false),
  ('demo-sun-trading', 'Grid-tied 5 kW', 2980000, '[{"min_qty": 5, "price_centavos": 2850000}]', 18, 2, 5, 'Cabuyao, Laguna', 30000, true),
  ('demo-solar-supply', 'Hybrid 5 kW', 4850000, '[{"min_qty": 5, "price_centavos": 4690000}]', 14, 2, 5, 'Quezon City', 25000, true),
  ('demo-sun-trading', 'Hybrid 5 kW', 4990000, '[]', 20, 1, 5, 'Cabuyao, Laguna', 30000, true),
  ('demo-power-parts', 'Hybrid 8 kW', 7950000, '[]', 9, 3, 5, 'Cebu City', 20000, false),
  ('demo-solar-supply', 'Hybrid 12 kW 3-phase', 11800000, '[]', 4, 7, 5, 'Quezon City', 25000, true),
  ('demo-solar-supply', 'LFP battery 5 kWh', 5600000, '[{"min_qty": 4, "price_centavos": 5400000}]', 22, 2, 10, 'Quezon City', 25000, true),
  ('demo-sun-trading', 'LFP battery 5 kWh', 5750000, '[]', 12, 1, 10, 'Cabuyao, Laguna', 30000, true),
  ('demo-power-parts', 'LFP battery 10 kWh', 9900000, '[]', 10, 3, 10, 'Cebu City', 20000, false),
  ('demo-island-energy', 'LFP battery 10 kWh', 10300000, '[]', 5, 5, 10, 'Davao City', 45000, false),
  ('demo-solar-supply', 'LFP battery 16 kWh', 13900000, '[]', 6, 5, 10, 'Quezon City', 25000, true),
  ('demo-sun-trading', 'Aluminium rail 4.2 m', 115000, '[{"min_qty": 50, "price_centavos": 105000}]', 400, 1, 10, 'Cabuyao, Laguna', 30000, true),
  ('demo-sun-trading', 'L-foot set for metal roof', 18500, '[{"min_qty": 100, "price_centavos": 16000}]', 900, 1, 10, 'Cabuyao, Laguna', 30000, true),
  ('demo-power-parts', 'L-foot set for metal roof', 19500, '[]', 500, 3, 10, 'Cebu City', 20000, false),
  ('demo-solar-supply', 'Tile roof hook', 39000, '[]', 260, 2, 10, 'Quezon City', 25000, true),
  ('demo-power-parts', 'PV cable 4 mm², 100 m', 460000, '[{"min_qty": 5, "price_centavos": 440000}]', 55, 2, null, 'Cebu City', 20000, false),
  ('demo-sun-trading', 'PV cable 4 mm², 100 m', 475000, '[]', 30, 1, null, 'Cabuyao, Laguna', 30000, true),
  ('demo-power-parts', 'PV cable 6 mm², 100 m', 650000, '[]', 40, 2, null, 'Cebu City', 20000, false),
  ('demo-power-parts', 'DC breaker 25 A', 98000, '[{"min_qty": 20, "price_centavos": 90000}]', 120, 2, 1, 'Cebu City', 20000, false),
  ('demo-power-parts', 'DC surge protector', 135000, '[]', 85, 2, 1, 'Cebu City', 20000, false),
  ('demo-solar-supply', 'DC surge protector', 142000, '[]', 40, 2, 1, 'Quezon City', 25000, true),
  ('demo-power-parts', 'AC breaker 40 A', 65000, '[]', 150, 2, 1, 'Cebu City', 20000, false),
  ('demo-solar-supply', '3 kWp grid-tied kit', 9800000, '[]', 8, 5, 5, 'Quezon City', 25000, true),
  ('demo-solar-supply', '5 kWp hybrid kit with battery', 22900000, '[]', 5, 7, 5, 'Quezon City', 25000, true),
  ('demo-island-energy', '5 kWp hybrid kit with battery', 23800000, '[]', 3, 10, 5, 'Davao City', 45000, false),
  ('demo-power-parts', 'MC4 connector pair', 8500, '[{"min_qty": 50, "price_centavos": 7000}]', 2000, 1, null, 'Cebu City', 20000, false),
  ('demo-sun-trading', 'MC4 connector pair', 9500, '[]', 800, 1, null, 'Cabuyao, Laguna', 30000, true),
  ('demo-sun-trading', 'Smart energy meter', 520000, '[]', 24, 2, 2, 'Cabuyao, Laguna', 30000, true)
) v(slug, model, price, tiers, stock, days, years, city, fee, pickup)
join public.companies c on c.slug = v.slug
join public.products p on p.model = v.model and p.brand = 'Demo' and p.company_id is null
on conflict (company_id, product_id) do nothing;
commit;
