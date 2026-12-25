-- วิธีใช้ยาที่หมอสั่งใน EHP CiS (หน้า One Stop Service แท็บ "สั่งยา")
-- iService ไม่ส่งวิธีใช้มา · ส่วนขยายเบราว์เซอร์บนเครื่องหมออ่านจากหน้าจอแล้วส่งเข้า DocDesk
-- เก็บแยกจาก his_visit_drug_cache เพราะการดึงจาก iService เขียนทับแถวนั้นทุกรอบ และหมอสั่งยาก่อน iService มี visit
create table if not exists his_rx_usage (
  hn text not null,
  visit_date date not null,
  visit_time text,
  drug_key text not null,
  drug_name text not null,
  usage_text text not null,
  qty text,
  device_id uuid,
  captured_at timestamptz not null default now(),
  primary key (hn, visit_date, drug_key)
);
create index if not exists his_rx_usage_date_idx on his_rx_usage (visit_date);
alter table his_rx_usage enable row level security;
revoke all on his_rx_usage from anon, authenticated;

-- เครื่องที่ส่งได้: รหัสเครื่อง 1 ตัวต่อเครื่อง (เก็บเฉพาะ hash) · ยกเลิกได้
create table if not exists rx_devices (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  created_by uuid,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  last_count integer
);
alter table rx_devices enable row level security;
revoke all on rx_devices from anon, authenticated;
