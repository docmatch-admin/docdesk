-- ผลแล็บที่พบโรค (HBsAg / Anti-HCV / HIV / ซิฟิลิส ฯลฯ เป็นบวก): พักไว้ให้แพทย์แจ้งผลเอง
-- คนไข้ได้ข้อความ "ผลตรวจออกแล้ว กรุณามาพบแพทย์" ไม่มีปุ่มดูผล · PDF และค่าไม่เปิดในสมุดจนเจ้าหน้าที่กด "แพทย์แจ้งผลแล้ว"
alter table lab_results
  add column if not exists doctor_hold boolean not null default false,
  add column if not exists doctor_released_at timestamptz,
  add column if not exists doctor_released_by uuid;

create index if not exists lab_results_doctor_hold_idx on lab_results (doctor_hold) where doctor_hold and doctor_released_at is null;

-- อ่านค่าจาก PDF อัตโนมัติ (ต้องรู้ว่าพบโรคไหมก่อนส่งแจ้งผล)
insert into settings (key, value) values ('lab_values_auto', 'true') on conflict (key) do update set value = 'true';
