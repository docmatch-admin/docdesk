-- ข้อมูลยากลางจากระบบยา: ขีดกลาง + เม็ดเคลือบ · หน้าแรกสมุดสุขภาพแบบ "ท้องฟ้าวันนี้" · รันซ้ำได้
alter table hb_drug_looks add column if not exists scored boolean not null default false;
alter table hb_drug_looks add column if not exists coated boolean not null default false;
alter table hb_prefs drop constraint if exists hb_prefs_layout_check;
alter table hb_prefs add constraint hb_prefs_layout_check check (layout in ('classic', 'sky', 'pack', 'big'));
notify pgrst, 'reload schema';
