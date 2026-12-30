-- ผลที่แล็บส่งมาผิดคลินิก: เจ้าหน้าที่กด "ไม่ใช่คนไข้คลินิก" → ลบผลและไฟล์ทิ้ง จำแค่เลขรายการของแล็บ ไม่ให้รอบดึงนำกลับมา
-- ไม่เก็บชื่อหรือผลของคนนั้น · ต่อจาก 103_ekg_results.sql · รันซ้ำได้
create table if not exists lab_dismissed (
  bml_id text primary key,
  ln text,
  dismissed_by uuid references staff(id) on delete set null,
  dismissed_at timestamptz not null default now()
);
alter table lab_dismissed enable row level security;
revoke all on lab_dismissed from anon, authenticated;
notify pgrst, 'reload schema';
