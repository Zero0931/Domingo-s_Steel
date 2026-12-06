-- 0004_seed.sql — SAMPLE data for the demo. Products flagged is_sample = true.
-- Replace with the owner's real item list (Settings → Products → Import CSV).

insert into public.branches (code, name, address) values
  ('MAIN', 'Main Branch', null),
  ('BR2',  'Branch 2',    null);

insert into public.locations (branch_id, code, name, type)
select b.id, v.code, v.name, v.type::public.location_type
from (values
  ('MAIN', 'MAIN-STORE', 'Main Store',  'store'),
  ('MAIN', 'MAIN-WH-A',  'Warehouse A', 'warehouse'),
  ('MAIN', 'MAIN-WH-B',  'Warehouse B', 'warehouse'),
  ('MAIN', 'MAIN-YARD',  'Roll-forming Yard', 'yard'),
  ('BR2',  'BR2-STORE',  'Branch 2 Store', 'store')
) as v(branch_code, code, name, type)
join public.branches b on b.code = v.branch_code;

-- PVC (from Facebook posters: 290cm length, ₱770)
insert into public.products (sku, name, category, subtype, finish, length_cm, width_cm, unit, price, reorder_level, is_sample) values
  ('40-PT001', 'PVC Partition 40-PT001', 'pvc', 'Partition', 'Light wood',   290, 40, 'pc', 770, 20, true),
  ('40-PT003', 'PVC Partition 40-PT003', 'pvc', 'Partition', 'Walnut wood',  290, 40, 'pc', 770, 20, true),
  ('40-PT004', 'PVC Partition 40-PT004', 'pvc', 'Partition', 'Oak wood',     290, 40, 'pc', 770, 20, true),
  ('40-PT005', 'PVC Partition 40-PT005', 'pvc', 'Partition', 'Gold marble',  290, 40, 'pc', 770, 20, true),
  ('40-PT006', 'PVC Partition 40-PT006', 'pvc', 'Partition', 'White marble', 290, 40, 'pc', 770, 20, true),
  ('PVC-FL001', 'PVC Flooring FL001',    'pvc', 'Flooring',  'Teak wood',    290, 33, 'pc', 770, 20, true),
  ('PVC-FL002', 'PVC Flooring FL002',    'pvc', 'Flooring',  'Honey oak',    290, 33, 'pc', 770, 20, true),
  ('PVC-FL003', 'PVC Flooring FL003',    'pvc', 'Flooring',  'White marble', 290, 33, 'pc', 770, 20, true),
  ('PVC-FL004', 'PVC Flooring FL004',    'pvc', 'Flooring',  'Grey wood',    290, 33, 'pc', 770, 20, true);

-- Rolls (raw coil) — placeholder specs
insert into public.products (sku, name, category, subtype, finish, width_cm, thickness_mm, gauge, unit, price, reorder_level, is_sample) values
  ('COIL-PP-040-RED',  'Pre-painted Coil 0.40mm Red',  'roll', 'Coil', 'Red',  91.4, 0.40, 'GA 26', 'kg', 75, 1000, true),
  ('COIL-PP-040-BLU',  'Pre-painted Coil 0.40mm Blue', 'roll', 'Coil', 'Blue', 91.4, 0.40, 'GA 26', 'kg', 75, 1000, true),
  ('COIL-GI-050',      'GI Coil 0.50mm',               'roll', 'Coil', 'Galvanized', 91.4, 0.50, 'GA 24', 'kg', 68, 1000, true);

-- Roofing (finished sheets) — placeholder specs, priced per linear meter
insert into public.products (sku, name, category, subtype, finish, width_cm, thickness_mm, gauge, unit, price, reorder_level, is_sample) values
  ('RF-RIB-040-RED',  'Rib-type Roofing 0.40mm Red',    'roofing', 'Rib-type',   'Red',  76, 0.40, 'GA 26', 'lm', 320, 100, true),
  ('RF-RIB-040-BLU',  'Rib-type Roofing 0.40mm Blue',   'roofing', 'Rib-type',   'Blue', 76, 0.40, 'GA 26', 'lm', 320, 100, true),
  ('RF-COR-040-GI',   'Corrugated Roofing 0.40mm GI',   'roofing', 'Corrugated', 'Galvanized', 80, 0.40, 'GA 26', 'lm', 260, 100, true),
  ('RF-TILE-040-RED', 'Tile-span Roofing 0.40mm Red',   'roofing', 'Tile-span',  'Red',  80, 0.40, 'GA 26', 'lm', 380, 100, true);

-- Opening stock (goes through the ledger trigger like any other movement)
insert into public.stock_movements (product_id, location_id, type, qty, ref_type, note, created_by)
select p.id, l.id, 'receive', v.qty, 'opening', 'Opening stock (sample)', null
from (values
  ('40-PT001',  'MAIN-STORE', 35), ('40-PT001',  'MAIN-WH-A', 120),
  ('40-PT003',  'MAIN-STORE', 18), ('40-PT003',  'MAIN-WH-A',  80),
  ('40-PT004',  'MAIN-STORE', 40), ('40-PT004',  'MAIN-WH-B',  60),
  ('40-PT005',  'MAIN-STORE', 12), ('40-PT005',  'MAIN-WH-A',  45),
  ('40-PT006',  'MAIN-STORE',  9), ('40-PT006',  'MAIN-WH-B',  30),
  ('PVC-FL001', 'MAIN-STORE', 50), ('PVC-FL001', 'MAIN-WH-A', 150),
  ('PVC-FL002', 'MAIN-STORE', 25), ('PVC-FL002', 'MAIN-WH-B',  90),
  ('PVC-FL003', 'MAIN-STORE', 15),
  ('PVC-FL004', 'MAIN-STORE', 30), ('PVC-FL004', 'MAIN-WH-A',  70),
  ('COIL-PP-040-RED', 'MAIN-YARD', 4800), ('COIL-PP-040-BLU', 'MAIN-YARD', 3200),
  ('COIL-GI-050',     'MAIN-YARD', 2500), ('COIL-GI-050',     'MAIN-WH-B',  800),
  ('RF-RIB-040-RED',  'MAIN-STORE', 240), ('RF-RIB-040-BLU', 'MAIN-STORE', 180),
  ('RF-COR-040-GI',   'MAIN-STORE', 300), ('RF-TILE-040-RED', 'MAIN-STORE', 60),
  ('40-PT001',  'BR2-STORE', 20), ('RF-RIB-040-RED', 'BR2-STORE', 90)
) as v(sku, loc, qty)
join public.products  p on p.sku  = v.sku
join public.locations l on l.code = v.loc;
