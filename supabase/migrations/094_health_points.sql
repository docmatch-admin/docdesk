-- แต้มสุขภาพ: บัญชีแต้มรายคน (subject = hn:XXXXXXXXX) · หมดอายุสิ้นปี (นับเฉพาะ year ปีนี้)
-- rule: แต้มที่ระบบคิดเอง (bp a1c appt ...) · eye/foot เจ้าหน้าที่ติ๊ก · adjust เจ้าหน้าที่ปรับ · redeem แลกรางวัล (ติดลบ)
-- ref ไม่ซ้ำต่อคน: คิดแต้มซ้ำกี่รอบก็ได้แต้มเท่าเดิม · ข้อมูลต้นทางหาย = ระบบลบแถวนั้น · ต่อจาก 093_purpose_health_check.sql

create table if not exists hb_points (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  rule text not null,
  ref text not null check (char_length(ref) <= 120),
  pts integer not null check (pts between -100000 and 100000),
  earned_on date not null,
  year smallint not null,
  note text check (char_length(note) <= 200),
  staff_id uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (subject, ref)
);
create index if not exists hb_points_subject_year_idx on hb_points (subject, year, earned_on desc);
alter table hb_points enable row level security;
revoke all on hb_points from anon, authenticated;

-- โรคที่ใช้คิดแต้มคุมโรค (เจ้าหน้าที่ติ๊ก)
create table if not exists hb_point_flags (
  subject text primary key,
  dm boolean not null default false,
  htn boolean not null default false,
  updated_by uuid references staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table hb_point_flags enable row level security;
revoke all on hb_point_flags from anon, authenticated;

-- รหัสส่วนลดจากการแลกแต้ม · ใช้ครั้งเดียว · หมดอายุ/ยกเลิก = คืนแต้ม (ลบแถว redeem)
create table if not exists hb_point_codes (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  subject text not null,
  reward_id text not null,
  reward_name text not null,
  off integer not null check (off > 0),
  cost integer not null check (cost > 0),
  status text not null default 'open' check (status in ('open', 'used', 'expired', 'cancelled')),
  expires_on date not null,
  used_at timestamptz,
  used_ref text check (char_length(used_ref) <= 60),
  created_at timestamptz not null default now()
);
create index if not exists hb_point_codes_subject_idx on hb_point_codes (subject, created_at desc);
alter table hb_point_codes enable row level security;
revoke all on hb_point_codes from anon, authenticated;
