-- ระบบใบเสร็จดึงมัดจำตาม updated_at: บังคับให้ updated_at เปลี่ยนทุกครั้งที่แก้ (กันโค้ดจุดไหนลืมตั้ง)
create or replace function deposits_touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists deposits_touch_updated_at on deposits;
create trigger deposits_touch_updated_at before update on deposits for each row execute function deposits_touch_updated_at();
create index if not exists deposits_updated_idx on deposits (updated_at, id);
