-- 077: บันทึกการส่งข้อความออกทุกช่องทาง (LINE / Facebook / Instagram / เว็บ) ค้นย้อนหลังได้
-- ส่งไม่สำเร็จ: เก็บข้อความและสาเหตุไว้ หน้าแชทแสดงป้ายแดง + ปุ่ม "ส่งอีกครั้ง"
-- โค้ดใหม่ทำงานได้ก่อนรัน migration นี้ (แค่ไม่มีบันทึก/ป้าย failed)
create table if not exists send_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  conversation_id uuid references conversations(id) on delete cascade,
  channel text not null,
  kind text not null default 'text' check (kind in ('text', 'media')),
  sender_type text not null check (sender_type in ('staff', 'ai')),
  sender_id uuid,
  -- sent = ส่งแล้ว · failed = ส่งไม่สำเร็จ (รอส่งอีกครั้ง) · resent = ส่งอีกครั้งสำเร็จ · superseded = ส่งอีกครั้งแล้วล้มอีก (มีแถว failed ใหม่แทน)
  status text not null check (status in ('sent', 'failed', 'resent', 'superseded')),
  error text check (char_length(error) <= 500),
  -- ข้อความที่จะส่ง เก็บเฉพาะที่ส่งไม่สำเร็จ (ใช้ส่งอีกครั้ง)
  body_th text,
  skip_translate boolean not null default false,
  duration_ms int,
  message_id uuid references messages(id) on delete set null,
  resolved_at timestamptz
);
create index if not exists send_log_created_idx on send_log (created_at desc);
create index if not exists send_log_failed_idx on send_log (conversation_id, created_at desc) where status = 'failed';
create index if not exists send_log_channel_idx on send_log (channel, status, created_at desc);
alter table send_log enable row level security;
-- อ่านจากหน้าเว็บได้เฉพาะแอดมิน (ค้นใน Supabase) หน้าแชทอ่านผ่าน server
drop policy if exists send_log_admin_read on send_log;
create policy send_log_admin_read on send_log for select to authenticated using (is_admin());

-- รูปโปรไฟล์ลูกค้า: เก็บสำเนาจาก LINE/Meta (URL ของแพลตฟอร์มหมดอายุ/โหลดช้า) ชื่อไฟล์ = id ของ contact
insert into storage.buckets (id, name, public, file_size_limit)
values ('avatars', 'avatars', true, 1048576)
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;
