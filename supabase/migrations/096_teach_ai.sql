-- แท็บ "สอน AI": ข้อมูลชั่วคราวมีวันหมดอายุ และประวัติการสอนที่ย้อนกลับได้
-- รันซ้ำได้ ไม่แก้และไม่ลบข้อมูลเดิม

-- ว่าง = ไม่หมดอายุ · ถึงเวลาแล้ว cron ปิดใช้ให้ (ไม่ลบ)
alter table knowledge_items add column if not exists expires_at timestamptz;
create index if not exists knowledge_items_expires_idx on knowledge_items (expires_at) where active and expires_at is not null;

create table if not exists ai_teachings (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('fact', 'style', 'example')),
  target_table text not null check (target_table in ('knowledge_items', 'reply_examples')),
  target_id uuid not null,
  before jsonb,                          -- null = เพิ่มใหม่
  after jsonb not null,
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  reverted_at timestamptz,
  reverted_by uuid references staff(id) on delete set null
);
create index if not exists ai_teachings_created_idx on ai_teachings (created_at desc);
-- ไม่มี policy = อ่านเขียนผ่าน API ของแอดมินเท่านั้น
alter table ai_teachings enable row level security;
revoke all on ai_teachings from anon, authenticated;
