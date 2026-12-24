-- บันทึกการเปิดสมุดสุขภาพ: เดิมระบบนับว่า "ใช้สมุด" เฉพาะตอนบันทึกค่า/กดกินยา/เปลี่ยนตั้งค่า
-- คนที่แค่เปิดดู (เช่น กดดูผลแล็บจาก LINE) จึงไม่ขึ้นว่าใช้สมุด
create table if not exists hb_opens (
  line_user_id text not null,
  subject text not null,
  opened_at timestamptz not null default now(),
  primary key (line_user_id, subject)
);
create index if not exists hb_opens_subject_idx on hb_opens (subject, opened_at desc);
alter table hb_opens enable row level security;

-- ผลแล็บที่คนไข้เปิดดูในสมุดสุขภาพ (เดิมนับเฉพาะหน้าผลแล็บแบบเก่า)
alter table lab_results add column if not exists viewed_in_book_at timestamptz;
