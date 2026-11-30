-- ระบบใบเสร็จส่ง HN/ชื่อคนไข้มาตอนหักมัดจำ ใช้แนะนำให้แอดมินผูกแชทที่ส่งสลิปกับ HN
alter table deposits add column if not exists used_hn text;
alter table deposits add column if not exists used_patient_name text;
alter table deposits add column if not exists link_dismissed boolean not null default false;
create index if not exists deposits_link_suggest_idx on deposits (conversation_id) where status = 'used' and used_hn is not null and not link_dismissed;
