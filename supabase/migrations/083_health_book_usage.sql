-- สมุดสุขภาพ: วิธีใช้ยาแบบเทเลเมด (วิธีใช้ · คำแนะนำ · เมื่อมีอาการ · วันเว้นวัน) + จำวิธีใช้ล่าสุดของแต่ละยา
-- ต่อจาก 082_health_book_staff.sql

alter table hb_meds add column if not exists method text;                          -- "รับประทาน" · "หยอดตาขวา" · "ทาบางๆ เฉพาะที่"
alter table hb_meds add column if not exists note text;                            -- คำแนะนำเพิ่มเติม เช่น "รับประทานจนหมด"
alter table hb_meds add column if not exists prn boolean not null default false;   -- ใช้เมื่อมีอาการ: ไม่มีเวลา ไม่เตือน ไม่นับ % ใช้ยาครบ
alter table hb_meds add column if not exists alt_day boolean not null default false; -- วันเว้นวัน (นับจากวันเริ่ม)

-- ยาใช้เมื่อมีอาการ: บันทึกว่าใช้ได้หลายครั้งต่อวัน (slot = เวลาที่ใช้ HH:MM)
-- unique (med_id, day, slot) เดิมยังใช้ได้

-- วิธีใช้ล่าสุดที่เจ้าหน้าที่บันทึกของแต่ละยา (รหัสยา iService) ใช้เติมให้ครั้งต่อไป
create table if not exists hb_drug_presets (
  icode text primary key,
  name text not null,
  plan jsonb not null,           -- { dose, method, meal, times, prn, altDay, note }
  updated_by uuid references staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table hb_drug_presets enable row level security;
revoke all on hb_drug_presets from anon, authenticated;
