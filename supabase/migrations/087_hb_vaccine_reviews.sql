-- งานบันทึกวัคซีนจาก visit (แยกจากงานบันทึกยา hb_visit_reviews): เจ้าหน้าที่ตรวจ/แก้แล้วกดบันทึกเอง ไม่มีอะไรเข้าสมุดเอง
create table if not exists hb_vaccine_reviews (
  vn text primary key,
  hn text not null,
  visit_date date not null,
  status text not null check (status in ('recorded','none')),
  vax_count smallint not null default 0,
  reviewed_by uuid references staff(id) on delete set null,
  reviewed_at timestamptz not null default now()
);
create index if not exists hb_vaccine_reviews_day_idx on hb_vaccine_reviews (visit_date);
alter table hb_vaccine_reviews enable row level security;
revoke all on hb_vaccine_reviews from anon, authenticated;
