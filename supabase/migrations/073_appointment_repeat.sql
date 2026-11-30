-- นัดซ้ำ: จำว่านัดนี้ถูกถาม/จัดการเรื่อง "นัดครั้งต่อไป" แล้ว (ไม่ให้ popup เด้งซ้ำ ทุกเครื่องเห็นตรงกัน)
alter table appointments add column if not exists repeat_prompted_at timestamptz;
create index if not exists appointments_repeat_pending_idx on appointments (appoint_date)
  where status = 'attended' and repeat_prompted_at is null;
