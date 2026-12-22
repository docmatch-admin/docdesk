-- เหตุผลนัด "ตรวจสุขภาพ": แพ็กเกจตรวจสุขภาพที่จองจากเว็บ/AI/พิมพ์เอง ใช้การปฏิบัติตัวนี้เติมให้ในฟอร์มนัด
-- ข้อความเดียวกับ "เจาะเลือด" ที่ตั้งไว้ปัจจุบัน แก้ได้ที่ ตั้งค่า → นัดหมาย
insert into appointment_purposes (name, default_days, reminder_extra_text, sort_order)
select 'ตรวจสุขภาพ', null,
  coalesce((select reminder_extra_text from appointment_purposes where name = 'เจาะเลือด'), 'งดน้ำงดอาหาร 8–12 ชม. (ดื่มน้ำเปล่าได้)'),
  coalesce((select sort_order from appointment_purposes where name = 'เจาะเลือด'), 20)
where not exists (select 1 from appointment_purposes where lower(btrim(name)) = 'ตรวจสุขภาพ');
