-- สมุดสุขภาพ ฝั่งเจ้าหน้าที่ (DocDesk): บันทึกยาจาก visit · ตั้งค่า · สถานะพับกล่องในแชท
-- ต่อจาก 081_health_book.sql

-- ผลการบันทึกยาของแต่ละ visit: recorded = บันทึกยาเข้าสมุดแล้ว · none = ไม่มียาที่ต้องบันทึก (ใบรับรองแพทย์ ค่าบริการ ฯลฯ)
-- ไม่มีแถว = รอบันทึกยา
create table if not exists hb_visit_reviews (
  vn text primary key,
  hn text not null,
  visit_date date not null,
  status text not null check (status in ('recorded','none')),
  med_count smallint not null default 0,
  reviewed_by uuid references staff(id) on delete set null,
  reviewed_at timestamptz not null default now()
);
create index if not exists hb_visit_reviews_hn_idx on hb_visit_reviews (hn, visit_date desc);

-- ยาที่เจ้าหน้าที่บันทึก: ใครบันทึก (staff id) แยกจาก created_by ของคนไข้
alter table hb_meds add column if not exists staff_id uuid references staff(id) on delete set null;
create index if not exists hb_meds_vn_idx on hb_meds (vn) where vn is not null;
alter table hb_vaccines add column if not exists staff_id uuid references staff(id) on delete set null;

-- พับ/ขยายกล่องสมุดสุขภาพในแผงข้อมูลลูกค้า (ต่อเจ้าหน้าที่ sync ทุกเครื่อง)
alter table user_preferences add column if not exists hb_panel_collapsed boolean not null default false;

-- รหัสยาใน iService ที่นับเป็นวัคซีน (ขั้นถัดไปใช้ดึงวัคซีนอัตโนมัติ · ตอนนี้ใช้ซ่อนจากรายการบันทึกยา)
insert into settings (key, value) values ('health_book_vaccine_codes', '[]'::jsonb) on conflict (key) do nothing;

alter table hb_visit_reviews enable row level security;
revoke all on hb_visit_reviews from anon, authenticated;
