-- template ชุดนัดวัคซีนตามแนวทางสากล (WHO / US CDC-ACIP) เป็นค่าเริ่มต้น — แพทย์/แอดมินปรับได้ที่ ตั้งค่า > นัดหมาย > Template ชุดนัด
-- vaccine = ชื่อวัคซีน (จัดกลุ่มในฟอร์มนัด) · code = ตัวย่อสูตร (ภาษาอังกฤษ ให้ติ๊กเลือกเมื่อวัคซีนมีหลายสูตร) · note = ใช้กับใคร
alter table appointment_series_templates add column if not exists vaccine text check (vaccine is null or char_length(btrim(vaccine)) between 1 and 60);
alter table appointment_series_templates add column if not exists code text check (code is null or char_length(btrim(code)) between 1 and 30);
alter table appointment_series_templates add column if not exists note text check (note is null or char_length(note) <= 120);

do $$
declare
  p uuid := (select id from appointment_purposes where name ilike '%วัคซีน%' order by sort_order nulls last limit 1);
  d0 jsonb := '{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"}';
begin
  -- ใส่ครั้งเดียว: มี template ของวัคซีน+สูตรนั้นแล้ว (หรือเคยลบเพราะไม่ใช้ ก็ไม่ใส่กลับ ถ้ามีกลุ่มวัคซีนนั้นอยู่แล้ว) ข้าม
  if exists (select 1 from appointment_series_templates where vaccine is not null) then return; end if;

  insert into appointment_series_templates (name, vaccine, code, note, purpose_id, items, sort_order, active) values
  -- ตับอักเสบบี (WHO/CDC: 0, 1, 6 เดือน)
  ('วัคซีนตับอักเสบบี 3 เข็ม', 'ตับอักเสบบี', '0-1-6', 'ผู้ใหญ่/เด็กที่ไม่เคยฉีด', p,
    jsonb_build_array(d0, '{"label":"เข็ม 2","offset_value":1,"offset_unit":"month","from":"first"}'::jsonb, '{"label":"เข็ม 3","offset_value":6,"offset_unit":"month","from":"first"}'::jsonb), 1010, true),
  -- HPV Gardasil 9 (CDC: 9–14 ปี 2 เข็ม 0, 6–12 เดือน · 15 ปีขึ้นไป 3 เข็ม 0, 1–2, 6 เดือน)
  ('วัคซีน HPV 2 เข็ม', 'HPV (Gardasil 9)', '2 doses', 'เริ่มฉีดอายุ 9–14 ปี', p,
    jsonb_build_array(d0, '{"label":"เข็ม 2","offset_value":6,"offset_unit":"month","from":"first"}'::jsonb), 1020, true),
  ('วัคซีน HPV 3 เข็ม', 'HPV (Gardasil 9)', '3 doses', 'เริ่มฉีดอายุ 15 ปีขึ้นไป', p,
    jsonb_build_array(d0, '{"label":"เข็ม 2","offset_value":2,"offset_unit":"month","from":"first"}'::jsonb, '{"label":"เข็ม 3","offset_value":6,"offset_unit":"month","from":"first"}'::jsonb), 1021, true),
  -- ไข้เลือดออก Qdenga (WHO SAGE: 2 เข็ม ห่าง 3 เดือน)
  ('วัคซีนไข้เลือดออก 2 เข็ม', 'ไข้เลือดออก (Qdenga)', '0-3M', null, p,
    jsonb_build_array(d0, '{"label":"เข็ม 2","offset_value":3,"offset_unit":"month","from":"first"}'::jsonb), 1030, true),
  -- บาดทะยัก Td/Tdap ชุดแรก (CDC: เข็ม 2 ห่าง 4 สัปดาห์ · เข็ม 3 ห่างเข็ม 2 6–12 เดือน)
  ('วัคซีนบาดทะยัก 3 เข็ม', 'บาดทะยัก (Td/Tdap)', 'Primary', 'ไม่เคยฉีด/ประวัติไม่ครบ', p,
    jsonb_build_array(d0, '{"label":"เข็ม 2","offset_value":4,"offset_unit":"week","from":"first"}'::jsonb, '{"label":"เข็ม 3","offset_value":6,"offset_unit":"month","from":"previous"}'::jsonb), 1040, true),
  -- ไข้หวัดใหญ่ (CDC: เด็กอายุ 6 เดือน–8 ปีที่ฉีดครั้งแรก 2 เข็ม ห่าง 4 สัปดาห์ · คนอื่นเข็มเดียว ไม่ต้องใช้ชุดนัด)
  ('วัคซีนไข้หวัดใหญ่ เด็กฉีดครั้งแรก', 'ไข้หวัดใหญ่', 'Child 2 doses', 'เด็ก 6 เดือน–8 ปี ฉีดครั้งแรก', p,
    jsonb_build_array(d0, '{"label":"เข็ม 2","offset_value":4,"offset_unit":"week","from":"first"}'::jsonb), 1050, true),
  -- พิษสุนัขบ้า (WHO position paper 2018 · TRC = สูตรสภากาชาดไทยที่ยังใช้ในไทย)
  ('พิษสุนัขบ้า PEP · IPC', 'พิษสุนัขบ้า', 'IPC', 'PEP · ฉีดเข้าผิวหนัง 2 จุด วันที่ 0, 3, 7', p,
    '[{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"},{"label":"เข็ม 2","offset_value":3,"offset_unit":"day","from":"first"},{"label":"เข็ม 3","offset_value":7,"offset_unit":"day","from":"first"}]', 1060, true),
  ('พิษสุนัขบ้า PEP · TRC-ID', 'พิษสุนัขบ้า', 'TRC-ID', 'PEP · ฉีดเข้าผิวหนัง 2 จุด วันที่ 0, 3, 7, 28', p,
    '[{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"},{"label":"เข็ม 2","offset_value":3,"offset_unit":"day","from":"first"},{"label":"เข็ม 3","offset_value":7,"offset_unit":"day","from":"first"},{"label":"เข็ม 4","offset_value":28,"offset_unit":"day","from":"first"}]', 1061, true),
  ('พิษสุนัขบ้า PEP · Essen', 'พิษสุนัขบ้า', 'Essen', 'PEP · ฉีดเข้ากล้าม วันที่ 0, 3, 7, 14', p,
    '[{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"},{"label":"เข็ม 2","offset_value":3,"offset_unit":"day","from":"first"},{"label":"เข็ม 3","offset_value":7,"offset_unit":"day","from":"first"},{"label":"เข็ม 4","offset_value":14,"offset_unit":"day","from":"first"}]', 1062, true),
  ('พิษสุนัขบ้า PEP · Zagreb', 'พิษสุนัขบ้า', 'Zagreb', 'PEP · ฉีดเข้ากล้าม 2-1-1 (เข็มแรกฉีด 2 จุด) วันที่ 0, 7, 21', p,
    '[{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"},{"label":"เข็ม 2","offset_value":7,"offset_unit":"day","from":"first"},{"label":"เข็ม 3","offset_value":21,"offset_unit":"day","from":"first"}]', 1063, true),
  ('พิษสุนัขบ้า PrEP', 'พิษสุนัขบ้า', 'PrEP', 'ฉีดป้องกันล่วงหน้า วันที่ 0, 7', p,
    '[{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"},{"label":"เข็ม 2","offset_value":7,"offset_unit":"day","from":"first"}]', 1064, true),
  ('พิษสุนัขบ้า กระตุ้น (เคยฉีดครบ)', 'พิษสุนัขบ้า', 'Booster', 'เคยฉีดครบมาก่อน ถูกกัดซ้ำ วันที่ 0, 3', p,
    '[{"label":"เข็ม 1","offset_value":0,"offset_unit":"day","from":"first"},{"label":"เข็ม 2","offset_value":3,"offset_unit":"day","from":"first"}]', 1065, true);
end $$;
