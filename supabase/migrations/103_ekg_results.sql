-- ผล EKG ที่เจ้าหน้าที่แนบเอง (สมุดสุขภาพ / หน้าผลแล็บ) · ต่อจาก 102_telemed.sql · รันซ้ำได้
-- คนไข้เห็นเฉพาะผลที่เจ้าหน้าที่กดส่งแล้ว (sent_at) และแพทย์อ่านแล้ว · ผลไม่ส่งเข้า AI
create table if not exists ekg_results (
  id uuid primary key default gen_random_uuid(),
  hn text not null check (hn ~ '^[0-9]{9}$'),
  patient_name text,
  exam_date date not null,
  file_path text not null,                    -- PDF ไฟล์เดียว (รูปหลายหน้ารวมเป็น PDF แล้ว)
  pages integer,
  reading text not null default 'pending' check (reading in ('pending', 'normal', 'see_doctor')),
  note text,                                  -- คนไข้เห็นหลังส่ง
  read_by uuid references staff(id) on delete set null,
  read_at timestamptz,
  sent_at timestamptz,                        -- แก้ผลหลังส่ง = ล้างค่า ต้องกดส่งใหม่
  sent_by uuid references staff(id) on delete set null,
  send_error text,
  first_viewed_at timestamptz,
  view_count integer not null default 0,
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                     -- ลบ = ซ่อน เก็บไว้ตรวจสอบย้อนหลัง
  deleted_by uuid references staff(id) on delete set null,
  constraint ekg_sent_needs_reading check (sent_at is null or reading <> 'pending')
);
create index if not exists ekg_results_hn_idx on ekg_results (hn, exam_date desc) where deleted_at is null;
create index if not exists ekg_results_date_idx on ekg_results (exam_date desc, created_at desc) where deleted_at is null;

-- ใครทำอะไรกับผลไหน เมื่อไร
create table if not exists ekg_events (
  id uuid primary key default gen_random_uuid(),
  ekg_id uuid not null references ekg_results(id) on delete cascade,
  action text not null check (action in ('add', 'edit', 'send', 'delete')),
  detail jsonb,
  staff_id uuid references staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ekg_events_ekg_idx on ekg_events (ekg_id, created_at desc);

-- อ่าน/เขียนผ่าน API ด้วย service role เท่านั้น
alter table ekg_results enable row level security;
alter table ekg_events enable row level security;
revoke all on ekg_results, ekg_events from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ekg-results', 'ekg-results', false, 26214400, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
notify pgrst, 'reload schema';
