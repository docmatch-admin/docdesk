-- ใบรับเงินมัดจำ (โอนจอง): เลขชุด DP<ปี พ.ศ. 2 หลัก>-NNNNN แยกจากใบเสร็จ RE ของระบบใบเสร็จ
-- สถานะ open = ค้างอยู่ · used = หักในใบเสร็จวันมาแล้ว · refunded = คืนเงินแล้ว (ไม่ลบแถว เลขที่ไม่หาย)
create table if not exists deposit_counters (
  year_be int primary key,
  last_seq int not null default 0
);

create table if not exists deposits (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  year_be int not null,
  seq int not null,
  conversation_id uuid references conversations(id) on delete set null,
  slip_message_id uuid references messages(id) on delete set null,
  appointment_id uuid references appointments(id) on delete set null,
  booking_id uuid references bookings(id) on delete set null,
  hn text,
  customer_name text not null,
  phone text,
  service text,
  appoint_date date,
  amount numeric(12, 2) not null check (amount > 0),
  paid_at timestamptz,
  payer_name text,
  bank text,
  slip_ref text,
  note text,
  status text not null default 'open' check (status in ('open', 'used', 'refunded')),
  used_at timestamptz,
  used_receipt_no text,
  refunded_at timestamptz,
  refund_reason text,
  refunded_by uuid references staff(id) on delete set null,
  issued_by uuid references staff(id) on delete set null,
  public_token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (year_be, seq)
);
-- สลิปหนึ่งใบใช้ออกใบรับมัดจำได้ครั้งเดียว (เลขอ้างอิงธนาคาร)
create unique index if not exists deposits_slip_ref_uniq on deposits (slip_ref) where slip_ref is not null;
create index if not exists deposits_status_idx on deposits (status, created_at desc);
create index if not exists deposits_conversation_idx on deposits (conversation_id);
create index if not exists deposits_hn_idx on deposits (hn) where hn is not null;
create index if not exists deposits_phone_idx on deposits (phone) where phone is not null;

create table if not exists deposit_events (
  id bigint generated always as identity primary key,
  deposit_id uuid not null references deposits(id) on delete cascade,
  kind text not null,
  staff_id uuid references staff(id) on delete set null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists deposit_events_deposit_idx on deposit_events (deposit_id, created_at);

-- ออกเลขถัดไปแบบ atomic (ออกพร้อมกันหลายเครื่องก็ไม่ซ้ำ)
create or replace function next_deposit_seq(p_year_be int) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into deposit_counters (year_be, last_seq) values (p_year_be, 1)
  on conflict (year_be) do update set last_seq = deposit_counters.last_seq + 1
  returning last_seq into v;
  return v;
end;
$$;
revoke all on function next_deposit_seq(int) from public, anon, authenticated;
grant execute on function next_deposit_seq(int) to service_role;

alter table deposits enable row level security;
alter table deposit_events enable row level security;
alter table deposit_counters enable row level security;
drop policy if exists staff_read on deposits;
create policy staff_read on deposits for select to authenticated using (is_staff());
drop policy if exists staff_read on deposit_events;
create policy staff_read on deposit_events for select to authenticated using (is_staff());
revoke insert, update, delete on deposits, deposit_events, deposit_counters from anon, authenticated;
