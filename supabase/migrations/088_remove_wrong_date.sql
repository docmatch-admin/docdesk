-- เลิกใช้สถานะ "มาผิดนัด" (wrong_date): ตัดสินผิดบ่อย เช่น นัดที่ยังไม่ถึงถูกนับว่ามาแล้วเพราะคนไข้มาเรื่องอื่น
-- นัดที่ยังไม่ถึง/วันนี้ → กลับเป็นรอนัด (ยืนยันแล้ว ถ้าคนไข้เคยกดยืนยัน) และส่งเตือนตามปกติ · นัดที่ผ่านแล้ว → ไม่มาตามนัด
with fixed as (
  update appointments a
  set status = case
      when a.appoint_date >= (now() at time zone 'Asia/Bangkok')::date then
        case when exists (select 1 from appointment_events e where e.appointment_id = a.id and e.kind = 'confirmed') then 'confirmed' else 'scheduled' end
      else 'no_show' end,
    attended_on = null,
    updated_at = now()
  where a.status = 'wrong_date'
  returning a.id, a.status
)
insert into appointment_events (appointment_id, kind, actor, detail)
select id, 'wrong_date_reverted', 'system', jsonb_build_object('reason', 'เลิกใช้สถานะมาผิดนัด', 'status', status) from fixed;

alter table appointments drop constraint if exists appointments_status_check;
alter table appointments add constraint appointments_status_check
  check (status in ('scheduled', 'confirmed', 'reschedule_requested', 'cancelled', 'attended', 'no_show'));
