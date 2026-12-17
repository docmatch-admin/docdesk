-- ส่วนสูงของเจ้าของสมุด (คนไข้กรอกเอง หรือเจ้าหน้าที่แก้) · subject = 'hn:<hn>' หรือ 'p:<uuid>'
create table if not exists hb_body (
  subject text primary key,
  height_cm numeric(4,1) not null check (height_cm between 50 and 250),
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table hb_body enable row level security;
revoke all on hb_body from anon, authenticated;
