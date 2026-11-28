-- TenPlus products, packs and formulation (from mytenplus.com, 2026-11-27).
-- Run once in the Supabase SQL editor, after schema.sql. Safe to run again.
--
-- How the sachet fits the app's model: the app was built for 12 oz cans, so a
-- sachet is a SKU with can_ml = 7 and label_basis_g = 100, which makes
-- grams_per_100g the % of the 7 g sachet (575 mg sodium = 8.2143 g per 100 g).
-- Amounts the site doesn't publish (botanicals, vitamins, flavour) are 0 with
-- "amount to confirm" in the note: fill them in on Operations > R&D / Formulation.
-- Prices are in Indonesian rupiah (IDR); the app's labels still read $.

begin;

insert into public.skus (id, name, flavor, can_ml, label_basis_g, density_g_ml, stage, formula_note) values
  ('tropical-citrus-hydration', 'Tropical Citrus HYDRATION', 'Tropical Citrus', 7, 100, 1, 'production', '7 g sachet. Shop codes TC2411CD (3 sachets), TC2411CC (12 sachets).'),
  ('mango-peach-hydration', 'Mango Peach HYDRATION', 'Mango Peach', 7, 100, 1, 'production', '7 g sachet. Shop codes MP2411CD (3 sachets), MP2411CC (12 sachets).'),
  ('sea-salt-lemonade-hydration', 'Sea Salt Lemonade HYDRATION', 'Sea Salt Lemonade', 7, 100, 1, 'production', '7 g sachet. Shop codes SL2411CD (3 sachets), SL2411CC (12 sachets).'),
  ('orange-hydration', 'Orange HYDRATION', 'Orange', 7, 100, 1, 'production', '7 g sachet. Shop codes RG2411CD (3 sachets), RG2411CC (12 sachets).'),
  ('mixed-berry-hydration', 'Mixed Berry HYDRATION', 'Mixed Berry', 7, 100, 1, 'production', '7 g sachet. Shop codes MB2411CD (3 sachets), MB2411CC (12 sachets).')
on conflict (id) do update set name = excluded.name, flavor = excluded.flavor, can_ml = excluded.can_ml, label_basis_g = excluded.label_basis_g, density_g_ml = excluded.density_g_ml, formula_note = excluded.formula_note;

insert into public.bom_items (sku_id, cost_code, ingredient, grams_per_100g, step, note, sort_order) values
  ('tropical-citrus-hydration', 'NA', 'Sodium', 8.2143, 1, 'Electrolyte. 575 mg a sachet (label).', 0),
  ('tropical-citrus-hydration', 'CL', 'Chloride', 7.8571, 1, 'Electrolyte. About 550 mg a sachet (label says ~550 mg).', 1),
  ('tropical-citrus-hydration', 'K', 'Potassium', 2.2857, 1, 'Electrolyte. 160 mg a sachet (label).', 2),
  ('tropical-citrus-hydration', 'MG', 'Magnesium', 0.5714, 1, 'Electrolyte. 40 mg a sachet (label).', 3),
  ('tropical-citrus-hydration', 'GINSENG', 'Panax ginseng extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 4),
  ('tropical-citrus-hydration', 'TURMERIC', 'Turmeric extract (curcumin)', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 5),
  ('tropical-citrus-hydration', 'GREEN-COFFEE', 'Green coffee extract', 0, 1, 'Botanical: recovery, brain health. Amount to confirm.', 6),
  ('tropical-citrus-hydration', 'GREEN-TEA', 'Green tea extract', 0, 1, 'Botanical: performance, brain health. Amount to confirm.', 7),
  ('tropical-citrus-hydration', 'RED-GINGER', 'Red ginger extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 8),
  ('tropical-citrus-hydration', 'MORINGA', 'Moringa', 0, 1, 'Botanical, named in the product description. Amount to confirm.', 9),
  ('tropical-citrus-hydration', 'VIT-C', 'Vitamin C', 0, 1, 'Antioxidant; immune system and tissue repair. Amount to confirm.', 10),
  ('tropical-citrus-hydration', 'VIT-B1', 'Vitamin B1 (thiamine)', 0, 1, 'B complex: metabolism, red blood cells, nerves. Amount to confirm.', 11),
  ('tropical-citrus-hydration', 'VIT-B2', 'Vitamin B2 (riboflavin)', 0, 1, 'B complex. Amount to confirm.', 12),
  ('tropical-citrus-hydration', 'VIT-B3', 'Vitamin B3 (niacin)', 0, 1, 'B complex. Amount to confirm.', 13),
  ('tropical-citrus-hydration', 'VIT-B5', 'Vitamin B5 (pantothenic acid)', 0, 1, 'B complex. Amount to confirm.', 14),
  ('tropical-citrus-hydration', 'VIT-B6', 'Vitamin B6', 0, 1, 'B complex. Amount to confirm.', 15),
  ('tropical-citrus-hydration', 'FLAVOUR', 'Natural flavour (Tropical Citrus)', 0, 1, 'Per flavour. Amount to confirm.', 16),
  ('mango-peach-hydration', 'NA', 'Sodium', 8.2143, 1, 'Electrolyte. 575 mg a sachet (label).', 0),
  ('mango-peach-hydration', 'CL', 'Chloride', 7.8571, 1, 'Electrolyte. About 550 mg a sachet (label says ~550 mg).', 1),
  ('mango-peach-hydration', 'K', 'Potassium', 2.2857, 1, 'Electrolyte. 160 mg a sachet (label).', 2),
  ('mango-peach-hydration', 'MG', 'Magnesium', 0.5714, 1, 'Electrolyte. 40 mg a sachet (label).', 3),
  ('mango-peach-hydration', 'GINSENG', 'Panax ginseng extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 4),
  ('mango-peach-hydration', 'TURMERIC', 'Turmeric extract (curcumin)', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 5),
  ('mango-peach-hydration', 'GREEN-COFFEE', 'Green coffee extract', 0, 1, 'Botanical: recovery, brain health. Amount to confirm.', 6),
  ('mango-peach-hydration', 'GREEN-TEA', 'Green tea extract', 0, 1, 'Botanical: performance, brain health. Amount to confirm.', 7),
  ('mango-peach-hydration', 'RED-GINGER', 'Red ginger extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 8),
  ('mango-peach-hydration', 'MORINGA', 'Moringa', 0, 1, 'Botanical, named in the product description. Amount to confirm.', 9),
  ('mango-peach-hydration', 'VIT-C', 'Vitamin C', 0, 1, 'Antioxidant; immune system and tissue repair. Amount to confirm.', 10),
  ('mango-peach-hydration', 'VIT-B1', 'Vitamin B1 (thiamine)', 0, 1, 'B complex: metabolism, red blood cells, nerves. Amount to confirm.', 11),
  ('mango-peach-hydration', 'VIT-B2', 'Vitamin B2 (riboflavin)', 0, 1, 'B complex. Amount to confirm.', 12),
  ('mango-peach-hydration', 'VIT-B3', 'Vitamin B3 (niacin)', 0, 1, 'B complex. Amount to confirm.', 13),
  ('mango-peach-hydration', 'VIT-B5', 'Vitamin B5 (pantothenic acid)', 0, 1, 'B complex. Amount to confirm.', 14),
  ('mango-peach-hydration', 'VIT-B6', 'Vitamin B6', 0, 1, 'B complex. Amount to confirm.', 15),
  ('mango-peach-hydration', 'FLAVOUR', 'Natural flavour (Mango Peach)', 0, 1, 'Per flavour. Amount to confirm.', 16),
  ('sea-salt-lemonade-hydration', 'NA', 'Sodium', 8.2143, 1, 'Electrolyte. 575 mg a sachet (label).', 0),
  ('sea-salt-lemonade-hydration', 'CL', 'Chloride', 7.8571, 1, 'Electrolyte. About 550 mg a sachet (label says ~550 mg).', 1),
  ('sea-salt-lemonade-hydration', 'K', 'Potassium', 2.2857, 1, 'Electrolyte. 160 mg a sachet (label).', 2),
  ('sea-salt-lemonade-hydration', 'MG', 'Magnesium', 0.5714, 1, 'Electrolyte. 40 mg a sachet (label).', 3),
  ('sea-salt-lemonade-hydration', 'GINSENG', 'Panax ginseng extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 4),
  ('sea-salt-lemonade-hydration', 'TURMERIC', 'Turmeric extract (curcumin)', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 5),
  ('sea-salt-lemonade-hydration', 'GREEN-COFFEE', 'Green coffee extract', 0, 1, 'Botanical: recovery, brain health. Amount to confirm.', 6),
  ('sea-salt-lemonade-hydration', 'GREEN-TEA', 'Green tea extract', 0, 1, 'Botanical: performance, brain health. Amount to confirm.', 7),
  ('sea-salt-lemonade-hydration', 'RED-GINGER', 'Red ginger extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 8),
  ('sea-salt-lemonade-hydration', 'MORINGA', 'Moringa', 0, 1, 'Botanical, named in the product description. Amount to confirm.', 9),
  ('sea-salt-lemonade-hydration', 'VIT-C', 'Vitamin C', 0, 1, 'Antioxidant; immune system and tissue repair. Amount to confirm.', 10),
  ('sea-salt-lemonade-hydration', 'VIT-B1', 'Vitamin B1 (thiamine)', 0, 1, 'B complex: metabolism, red blood cells, nerves. Amount to confirm.', 11),
  ('sea-salt-lemonade-hydration', 'VIT-B2', 'Vitamin B2 (riboflavin)', 0, 1, 'B complex. Amount to confirm.', 12),
  ('sea-salt-lemonade-hydration', 'VIT-B3', 'Vitamin B3 (niacin)', 0, 1, 'B complex. Amount to confirm.', 13),
  ('sea-salt-lemonade-hydration', 'VIT-B5', 'Vitamin B5 (pantothenic acid)', 0, 1, 'B complex. Amount to confirm.', 14),
  ('sea-salt-lemonade-hydration', 'VIT-B6', 'Vitamin B6', 0, 1, 'B complex. Amount to confirm.', 15),
  ('sea-salt-lemonade-hydration', 'FLAVOUR', 'Natural flavour (Sea Salt Lemonade)', 0, 1, 'Per flavour. Amount to confirm.', 16),
  ('orange-hydration', 'NA', 'Sodium', 8.2143, 1, 'Electrolyte. 575 mg a sachet (label).', 0),
  ('orange-hydration', 'CL', 'Chloride', 7.8571, 1, 'Electrolyte. About 550 mg a sachet (label says ~550 mg).', 1),
  ('orange-hydration', 'K', 'Potassium', 2.2857, 1, 'Electrolyte. 160 mg a sachet (label).', 2),
  ('orange-hydration', 'MG', 'Magnesium', 0.5714, 1, 'Electrolyte. 40 mg a sachet (label).', 3),
  ('orange-hydration', 'GINSENG', 'Panax ginseng extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 4),
  ('orange-hydration', 'TURMERIC', 'Turmeric extract (curcumin)', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 5),
  ('orange-hydration', 'GREEN-COFFEE', 'Green coffee extract', 0, 1, 'Botanical: recovery, brain health. Amount to confirm.', 6),
  ('orange-hydration', 'GREEN-TEA', 'Green tea extract', 0, 1, 'Botanical: performance, brain health. Amount to confirm.', 7),
  ('orange-hydration', 'RED-GINGER', 'Red ginger extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 8),
  ('orange-hydration', 'MORINGA', 'Moringa', 0, 1, 'Botanical, named in the product description. Amount to confirm.', 9),
  ('orange-hydration', 'VIT-C', 'Vitamin C', 0, 1, 'Antioxidant; immune system and tissue repair. Amount to confirm.', 10),
  ('orange-hydration', 'VIT-B1', 'Vitamin B1 (thiamine)', 0, 1, 'B complex: metabolism, red blood cells, nerves. Amount to confirm.', 11),
  ('orange-hydration', 'VIT-B2', 'Vitamin B2 (riboflavin)', 0, 1, 'B complex. Amount to confirm.', 12),
  ('orange-hydration', 'VIT-B3', 'Vitamin B3 (niacin)', 0, 1, 'B complex. Amount to confirm.', 13),
  ('orange-hydration', 'VIT-B5', 'Vitamin B5 (pantothenic acid)', 0, 1, 'B complex. Amount to confirm.', 14),
  ('orange-hydration', 'VIT-B6', 'Vitamin B6', 0, 1, 'B complex. Amount to confirm.', 15),
  ('orange-hydration', 'FLAVOUR', 'Natural flavour (Orange)', 0, 1, 'Per flavour. Amount to confirm.', 16),
  ('mixed-berry-hydration', 'NA', 'Sodium', 8.2143, 1, 'Electrolyte. 575 mg a sachet (label).', 0),
  ('mixed-berry-hydration', 'CL', 'Chloride', 7.8571, 1, 'Electrolyte. About 550 mg a sachet (label says ~550 mg).', 1),
  ('mixed-berry-hydration', 'K', 'Potassium', 2.2857, 1, 'Electrolyte. 160 mg a sachet (label).', 2),
  ('mixed-berry-hydration', 'MG', 'Magnesium', 0.5714, 1, 'Electrolyte. 40 mg a sachet (label).', 3),
  ('mixed-berry-hydration', 'GINSENG', 'Panax ginseng extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 4),
  ('mixed-berry-hydration', 'TURMERIC', 'Turmeric extract (curcumin)', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 5),
  ('mixed-berry-hydration', 'GREEN-COFFEE', 'Green coffee extract', 0, 1, 'Botanical: recovery, brain health. Amount to confirm.', 6),
  ('mixed-berry-hydration', 'GREEN-TEA', 'Green tea extract', 0, 1, 'Botanical: performance, brain health. Amount to confirm.', 7),
  ('mixed-berry-hydration', 'RED-GINGER', 'Red ginger extract', 0, 1, 'Botanical: performance, recovery, brain health. Amount to confirm.', 8),
  ('mixed-berry-hydration', 'MORINGA', 'Moringa', 0, 1, 'Botanical, named in the product description. Amount to confirm.', 9),
  ('mixed-berry-hydration', 'VIT-C', 'Vitamin C', 0, 1, 'Antioxidant; immune system and tissue repair. Amount to confirm.', 10),
  ('mixed-berry-hydration', 'VIT-B1', 'Vitamin B1 (thiamine)', 0, 1, 'B complex: metabolism, red blood cells, nerves. Amount to confirm.', 11),
  ('mixed-berry-hydration', 'VIT-B2', 'Vitamin B2 (riboflavin)', 0, 1, 'B complex. Amount to confirm.', 12),
  ('mixed-berry-hydration', 'VIT-B3', 'Vitamin B3 (niacin)', 0, 1, 'B complex. Amount to confirm.', 13),
  ('mixed-berry-hydration', 'VIT-B5', 'Vitamin B5 (pantothenic acid)', 0, 1, 'B complex. Amount to confirm.', 14),
  ('mixed-berry-hydration', 'VIT-B6', 'Vitamin B6', 0, 1, 'B complex. Amount to confirm.', 15),
  ('mixed-berry-hydration', 'FLAVOUR', 'Natural flavour (Mixed Berry)', 0, 1, 'Per flavour. Amount to confirm.', 16)
on conflict (sku_id, cost_code) do nothing;

-- Packs. price_per_can = price per sachet; msrp = the pack's shop price (IDR).
-- Bulk Buy (Rp 915,600) is on the shop too; how many sachets it holds isn't listed, so add it here once known.
insert into public.pack_formats (id, cans, price_per_can, msrp, is_primary, sort_order, note) values
  ('3-sachet', 3, 19333.33, 58000, false, 1, 'Tenplus Hydration Drink Mix (3 sachets), Rp 58,000'),
  ('12-sachet', 12, 18166.67, 218000, true, 2, 'Tenplus Hydration Drink Mix (12 sachets), Rp 218,000')
on conflict (id) do update set cans = excluded.cans, price_per_can = excluded.price_per_can, msrp = excluded.msrp, note = excluded.note;

insert into public.finance_settings (key, num, txt) values
  ('msrp_per_can', 19333.33, null),
  ('pack_lineups', null, '{"sachets": {"label": "3 \u00b7 12 sachets", "packs": [{"id": "3-sachet", "cans": 3, "price": 58000, "share": 0.4}, {"id": "12-sachet", "cans": 12, "price": 218000, "share": 0.6}]}}'),
  ('pack_lineup_active', null, 'sachets'),
  ('sales_mix', null, '{"HYDRATION": 100}')
on conflict (key) do update set num = excluded.num, txt = excluded.txt;

-- Company profile: only blanks are filled; anything already typed in stays.
insert into public.company_profile (key, value) values
  ('company', 'TenPlus'),
  ('legal_name', 'PT. G Herbal Indonesia'),
  ('dba', 'TenPlus'),
  ('country', 'Indonesia'),
  ('website', 'mytenplus.com')
on conflict (key) do update set value = excluded.value where public.company_profile.value = '';

insert into public.formulation_specs (line, spec) values
  ('hydration', jsonb_build_object('regulatory', '{"as_of": "2026-11-27", "source": "mytenplus.com/en-id/pages/ingredients-benefits", "subject": "What''s inside a TenPlus sachet", "bottom_line": "Hydration drink mix in 7 g sachets: high-potency electrolytes, five botanical extracts and B and C vitamins. No added sugar or synthetic stimulants. 100% non-GMO, vegan and gluten-free.", "sections": [{"title": "Electrolytes (per sachet)", "items": ["Sodium 575 mg: fluid balance and cellular hydration; prevents dehydration, fatigue and cramps.", "Chloride ~550 mg: works with sodium to keep blood volume and cellular hydration up during hard effort.", "Potassium 160 mg: regulates fluid balance with sodium; keeps cells hydrated.", "Magnesium 40 mg: fluid balance, water and nutrient transport, muscle contraction and relaxation."]}, {"title": "Botanical extracts", "items": ["Panax ginseng: adaptogen; performance, recovery, brain health, immunity.", "Turmeric (curcumin): performance, muscle recovery, inflammation, memory and cognition.", "Green coffee: muscle recovery and pain relief after hard exercise; BDNF and focus.", "Green tea: exercise performance and fat metabolism, recovery, focus, cardiovascular and metabolic health.", "Red ginger: muscle pain, recovery, cognition, anti-inflammatory and immune support.", "Moringa (named in the product description)."]}, {"title": "Vitamins", "items": ["Vitamin C: antioxidant; immune system and tissue repair.", "Vitamins B1, B2, B3, B5, B6: metabolism, red blood cell production and nerve health."]}, {"title": "Flavours", "items": ["Tropical Citrus (TC)", "Mango Peach (MP)", "Sea Salt Lemonade (SL)", "Orange (RG)", "Mixed Berry (MB)"]}, {"title": "Label and listing", "items": ["BPOM RI MD 272882003300061", "Halal", "Non-GMO, vegan, gluten-free", "From Bali with love. Functionally delicious.", "A G Herbal brand: G HERBAL, the GH icon, tenplus and the 10+ icon are registered trademarks of PT. G Herbal Indonesia."]}], "questions": ["Amounts per sachet for each botanical, vitamin and flavour (only the electrolytes are published).", "How many sachets are in Bulk Buy (Rp 915,600)?"], "sources": ["https://mytenplus.com/en-id/pages/ingredients-benefits", "https://mytenplus.com/en-id/collections/all"]}'::jsonb))
on conflict (line) do update set spec = public.formulation_specs.spec || jsonb_build_object('regulatory', excluded.spec->'regulatory');

commit;
