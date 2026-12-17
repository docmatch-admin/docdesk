-- สมุดสุขภาพ (หน้า LIFF /health จากริชเมนู LINE): ยา บันทึกการกินยา ความดัน/น้ำตาล วัคซีน ค่าที่คนไข้ตั้ง
-- เจ้าของข้อมูล = "คน" (subject):
--   'hn:000005077' = คนไข้ที่มี HN (บัญชี LINE เห็นได้เมื่อเจ้าหน้าที่ผูก HN นั้นกับแชทแล้ว ใน patient_links)
--   'p:<uuid>'     = คนที่บัญชี LINE เพิ่มเอง ไม่มี HN (hb_people) บันทึกเองอย่างเดียว
-- ทุกตารางอ่าน/เขียนผ่าน server (service role) หลังตรวจ LINE ID token แล้วเท่านั้น: ปิด anon/authenticated ทั้งหมด

create table if not exists hb_people (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null,
  name text not null,
  relation text not null default 'other' check (relation in ('self','child','parent','spouse','other')),
  birth_date date,
  created_at timestamptz not null default now()
);
create index if not exists hb_people_owner_idx on hb_people (line_user_id);

create table if not exists hb_meds (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  name text not null,                      -- ตัวพิมพ์ใหญ่เสมอ (METFORMIN 500 MG)
  dose text,                               -- "1 เม็ด"
  times text[] not null default '{}',      -- {"08:00","18:00"}
  meal text check (meal in ('before','after')),
  start_date date not null default (now() at time zone 'Asia/Bangkok')::date,
  end_date date,
  source text not null default 'self' check (source in ('clinic','self')),
  vn text,
  icode text,
  remind boolean not null default false,   -- เตือนทาง LINE: คนไข้เปิดเองทีละตัว (ค่าเริ่มต้นปิด)
  active boolean not null default true,
  created_by text,                         -- LINE userId หรือ 'staff:<id>'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hb_meds_subject_idx on hb_meds (subject) where active;

create table if not exists hb_med_logs (
  id bigserial primary key,
  med_id uuid not null references hb_meds(id) on delete cascade,
  day date not null,
  slot text not null,                      -- "12:00"
  taken_at timestamptz not null default now(),
  via text not null default 'app' check (via in ('app','line')),
  unique (med_id, day, slot)
);
create index if not exists hb_med_logs_day_idx on hb_med_logs (day);

create table if not exists hb_vitals (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  kind text not null check (kind in ('bp','sugar')),
  sys smallint, dia smallint, pulse smallint,
  glucose smallint,
  meal text check (meal in ('before','after')),
  measured_at timestamptz not null default now(),
  source text not null default 'self' check (source in ('self','clinic','cgm')),
  vn text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists hb_vitals_subject_idx on hb_vitals (subject, kind, measured_at desc);

create table if not exists hb_vaccines (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  name text not null,
  dose_no smallint not null default 1,
  dose_total smallint,
  given_on date not null,
  next_due date,
  place text,
  source text not null default 'self' check (source in ('clinic','self')),
  vn text,
  icode text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists hb_vaccines_subject_idx on hb_vaccines (subject, given_on desc);

create table if not exists hb_prefs (
  line_user_id text primary key,
  active_subject text,
  home_cards jsonb not null default '[{"id":"meds","on":true},{"id":"bp","on":true},{"id":"sugar","on":true},{"id":"vaccine","on":true}]',
  text_size text not null default 'large' check (text_size in ('normal','large')),
  theme text not null default 'system' check (theme in ('system','light','dark')),
  reminders boolean not null default true,
  updated_at timestamptz not null default now()
);

-- เกณฑ์สถานะ (แก้ได้ในตั้งค่า DocDesk)
insert into settings (key, value) values ('health_book_thresholds', '{
  "bpHome": {"highSys":135,"highDia":85,"veryHighSys":180,"veryHighDia":110},
  "bpClinic": {"highSys":140,"highDia":90},
  "sugar": {"low":70,"beforeMax":130,"afterMax":180,"veryHigh":250}
}'::jsonb) on conflict (key) do nothing;

alter table hb_people enable row level security;
alter table hb_meds enable row level security;
alter table hb_med_logs enable row level security;
alter table hb_vitals enable row level security;
alter table hb_vaccines enable row level security;
alter table hb_prefs enable row level security;
revoke all on hb_people, hb_meds, hb_med_logs, hb_vitals, hb_vaccines, hb_prefs from anon, authenticated;
revoke all on sequence hb_med_logs_id_seq from anon, authenticated;
