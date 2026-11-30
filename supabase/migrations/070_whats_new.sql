-- หน้าต่าง "มีอะไรใหม่" ตอนเปิดครั้งแรกของวัน: เก็บต่อผู้ใช้ (ทุกเครื่องของคนนั้นเห็นตรงกัน)
-- whats_new_seen = เลขอัปเดตล่าสุดที่อ่านแล้ว · last_open_day = วันที่ (เวลาไทย) ที่เปิดแอปครั้งแรกล่าสุด
alter table user_preferences add column if not exists whats_new_seen integer;
alter table user_preferences add column if not exists last_open_day date;
