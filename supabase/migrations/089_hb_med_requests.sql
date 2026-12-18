-- คนไข้ขอแจ้งเตือนกินยา (ยาที่ระบบยังไม่รู้วิธีกิน) / ขอแก้วิธีกิน → เป็นงานของเจ้าหน้าที่ในแท็บรอบันทึกยา
create table if not exists hb_med_requests (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  hn text,
  vn text,
  icode text,
  med_id uuid references hb_meds(id) on delete cascade,
  kind text not null check (kind in ('setup','change')),
  note text check (char_length(note) <= 300),
  status text not null default 'open' check (status in ('open','done','dismissed')),
  created_by text not null,
  created_at timestamptz not null default now(),
  done_by uuid references staff(id) on delete set null,
  done_at timestamptz
);
create index if not exists hb_med_requests_open_idx on hb_med_requests (status, created_at) where status = 'open';
create unique index if not exists hb_med_requests_setup_once on hb_med_requests (subject, vn, icode) where kind = 'setup' and status = 'open';
alter table hb_med_requests enable row level security;
revoke all on hb_med_requests from anon, authenticated;

-- คนไข้ย้ายเวลาเตือนของยาที่คลินิกสั่งเอง (จำนวนครั้งต่อวันเท่าเดิม) · เจ้าหน้าที่เห็นป้าย
alter table hb_meds add column if not exists patient_times boolean not null default false;

-- ยาที่ต้องรับประทานจนหมด (คำในชื่อยา) · แก้ได้ที่ ตั้งค่า > สมุดสุขภาพ
insert into settings (key, value) values ('health_book_complete_course',
  '["AMOXICILLIN","AMOXY","AUGMENTIN","AMOXICILLIN+CLAVULANATE","CEPHALEXIN","CEFDINIR","CEFUROXIME","CEFIXIME","AZITHROMYCIN","CLARITHROMYCIN","ROXITHROMYCIN","ERYTHROMYCIN","CIPROFLOXACIN","NORFLOXACIN","OFLOXACIN","LEVOFLOXACIN","DOXYCYCLINE","TETRACYCLINE","METRONIDAZOLE","DICLOXACILLIN","CLOXACILLIN","CLINDAMYCIN","NITROFURANTOIN","CO-TRIMOXAZOLE","BACTRIM","FLUCONAZOLE","ACYCLOVIR","OSELTAMIVIR"]'::jsonb)
on conflict (key) do nothing;
