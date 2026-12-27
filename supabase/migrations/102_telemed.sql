-- เชื่อม HappiWell Telemed: นัดปรึกษาออนไลน์ + ใบสั่งยาจากห้องตรวจออนไลน์
-- telemed = ห้องวิดีโอ/ตารางแพทย์/ใบสั่งยา · DocDesk = นัด ข้อความ LINE ฉลากยา สมุดสุขภาพ
alter table appointments drop constraint if exists appointments_source_check;
alter table appointments add constraint appointments_source_check check (source in ('docdesk', 'his', 'telemed'));
alter table appointments
  add column if not exists telemed_id uuid,
  add column if not exists join_url text,
  add column if not exists join_reminder_sent_at timestamptz,
  add column if not exists room_open_sent_at timestamptz,
  -- ป้าย "ติดตามหลังปรึกษาออนไลน์" ในแชท เอาออกเองเมื่อถึงเวลานี้
  add column if not exists telemed_follow_until timestamptz;
create unique index if not exists appointments_telemed_idx on appointments (telemed_id) where telemed_id is not null;
create index if not exists appointments_telemed_follow_idx on appointments (telemed_follow_until) where telemed_follow_until is not null;

insert into tags (name, color, "group", sort) values ('ติดตามหลังปรึกษาออนไลน์', '#0f766e', 'customer', 60)
on conflict (name) do nothing;

-- ใบสั่งยาจาก telemed (1 นัด 1 ใบ) · applied_at ว่าง = ยังลงไม่ได้ (คนไข้ยังไม่มี HN) cron ลองใหม่
create table if not exists telemed_rx (
  telemed_id uuid primary key,
  hn text,
  patient_name text,
  doctor_name text,
  visit_at timestamptz not null,
  items jsonb not null default '[]',
  applied_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists telemed_rx_pending_idx on telemed_rx (updated_at) where applied_at is null;
alter table telemed_rx enable row level security;
revoke all on telemed_rx from anon, authenticated;

-- visit จาก telemed (vn ขึ้นต้น TM-) ไม่ใช่การมาที่คลินิก: ไม่ขีดว่านัดอื่นวันเดียวกัน "มาแล้ว"
create or replace function mark_arrived_from_visit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_hn text := nullif(ltrim(trim(new.hn), '0'), '');
  v_time text := nullif(substring(coalesce(new.visit_time, '') from '^\d{1,2}:\d{2}'), '');
  r record;
begin
  if v_hn is null or new.vn like 'TM-%' then return new; end if;
  for r in
    update appointments a
       set status = 'attended', arrived_time = coalesce(a.arrived_time, v_time), updated_at = now()
     where a.appoint_date = new.visit_date
       and a.status in ('scheduled', 'confirmed', 'reschedule_requested')
       and coalesce(a.series_done, false) = false
       and a.telemed_id is null
       and a.hn is not null
       and ltrim(trim(a.hn), '0') = v_hn
    returning a.id
  loop
    insert into appointment_events (appointment_id, kind, actor, detail)
    values (r.id, 'attended', 'system', jsonb_build_object('source', 'visit', 'vn', new.vn, 'visit_time', v_time));
  end loop;
  return new;
end $$;
notify pgrst, 'reload schema';
