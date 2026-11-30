-- ซ่อม template วัคซีนที่ migration 071 (รอบแรก) ใส่ข้อมูลเข็มที่ 2 เป็นข้อความแทนที่จะเป็นข้อมูลเข็ม
-- อาการ: เปิดแก้ template แล้วเข็มที่ 2+ ว่าง (ไม่มีชื่อ ไม่มีจำนวนวัน) และฟอร์มนัดคำนวณวันเข็มถัดไปไม่ถูก
-- รันซ้ำได้ไม่เสียหาย (แถวที่ถูกต้องอยู่แล้วไม่ถูกแตะ)
update appointment_series_templates t
set items = (
  select jsonb_agg(case when jsonb_typeof(e.v) = 'string' then (e.v #>> '{}')::jsonb else e.v end order by e.ord)
  from jsonb_array_elements(t.items) with ordinality as e(v, ord)
), updated_at = now()
where exists (select 1 from jsonb_array_elements(t.items) x(v) where jsonb_typeof(x.v) = 'string');

-- ไข้เลือดออก: เติมหมายเหตุที่ขาด (ถ้ายังว่าง)
update appointment_series_templates
set note = '2 เข็ม ห่างกัน 3 เดือน', updated_at = now()
where vaccine = 'ไข้เลือดออก (Qdenga)' and code = '0-3M' and (note is null or btrim(note) = '');

-- พิษสุนัขบ้า: ชื่อนัดใช้ "เข็ม 1, 2, 3…" แทน D0/D3/D7 (คนไข้อ่านง่าย — ชื่อนี้ขึ้นในใบนัดและข้อความถึงคนไข้) · วันที่แต่ละเข็มคงเดิม
update appointment_series_templates t
set items = (select jsonb_agg(jsonb_set(e.v, '{label}', to_jsonb('เข็ม ' || e.ord::text)) order by e.ord) from jsonb_array_elements(t.items) with ordinality as e(v, ord)),
    updated_at = now()
where t.vaccine = 'พิษสุนัขบ้า'
  and exists (select 1 from jsonb_array_elements(t.items) x(v) where x.v->>'label' ~ '^D[0-9]+$');

update appointment_series_templates set note = case code
  when 'IPC' then 'PEP · ฉีดเข้าผิวหนัง 2 จุด วันที่ 0, 3, 7'
  when 'TRC-ID' then 'PEP · ฉีดเข้าผิวหนัง 2 จุด วันที่ 0, 3, 7, 28'
  when 'Essen' then 'PEP · ฉีดเข้ากล้าม วันที่ 0, 3, 7, 14'
  when 'Zagreb' then 'PEP · ฉีดเข้ากล้าม 2-1-1 (เข็มแรกฉีด 2 จุด) วันที่ 0, 7, 21'
  when 'PrEP' then 'ฉีดป้องกันล่วงหน้า วันที่ 0, 7'
  when 'Booster' then 'เคยฉีดครบมาก่อน ถูกกัดซ้ำ วันที่ 0, 3' end,
  updated_at = now()
where vaccine = 'พิษสุนัขบ้า' and code in ('IPC', 'TRC-ID', 'Essen', 'Zagreb', 'PrEP', 'Booster') and note ~ 'D[0-9]';
