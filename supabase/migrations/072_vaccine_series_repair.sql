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
