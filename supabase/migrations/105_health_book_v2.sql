-- สมุดสุขภาพ: เตือนกินยาทาง LINE · ยาใกล้หมด · รูปแบบหน้าแรกที่คนไข้เลือกได้
-- รันซ้ำได้ ไม่แก้ข้อมูลเดิม

-- 1) รูปแบบหน้าแรก: classic = แบบเดิม (ค่าเริ่มต้น) · pack = แผงยา · big = ตัวใหญ่
alter table hb_prefs add column if not exists layout text not null default 'classic';
alter table hb_prefs drop constraint if exists hb_prefs_layout_check;
alter table hb_prefs add constraint hb_prefs_layout_check check (layout in ('classic', 'pack', 'big'));

-- 2) เตือนกินยา: 1 แถวต่อบัญชี LINE ต่อวันต่อมื้อ · จองแถวก่อนส่ง cron ซ้อนกันจึงไม่ส่งซ้ำ
create table if not exists hb_med_reminders (
  id bigserial primary key,
  line_user_id text not null,
  day date not null,
  slot text not null,                      -- "08:00"
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  unique (line_user_id, day, slot)
);
create index if not exists hb_med_reminders_day_idx on hb_med_reminders (day);
create index if not exists hb_meds_remind_idx on hb_meds (subject) where active and remind;

-- 3) ยาใกล้หมด: เจ้าหน้าที่ติดต่อคนไข้แล้ว (ยารอบวันหมดนี้) · ได้ยารอบใหม่ = วันหมดใหม่ = ขึ้นใหม่เอง
create table if not exists hb_refill_contacts (
  subject text not null,
  end_date date not null,
  staff_id uuid,
  created_at timestamptz not null default now(),
  primary key (subject, end_date)
);
create index if not exists hb_meds_end_idx on hb_meds (end_date) where active and source = 'clinic';

alter table hb_med_reminders enable row level security;
alter table hb_refill_contacts enable row level security;
revoke all on hb_med_reminders, hb_refill_contacts from anon, authenticated;
revoke all on sequence hb_med_reminders_id_seq from anon, authenticated;

-- 4) นับข้อความเตือนกินยาแยกในหน้าการใช้ LINE
alter table line_sends drop constraint if exists line_sends_kind_check;
alter table line_sends add constraint line_sends_kind_check check (kind in ('chat', 'appointment', 'reminder', 'broadcast', 'lab', 'med'));

-- 5) สวิตช์ของคลินิก: เริ่มต้นปิด แอดมินเปิดเองในตั้งค่า → สมุดสุขภาพ
insert into settings (key, value) values ('health_book_reminders', '{"enabled": false}'::jsonb) on conflict (key) do nothing;

notify pgrst, 'reload schema';
