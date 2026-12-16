-- มาผิดนัด: คนไข้มาตรวจวันอื่นที่ห่างจากวันนัดไม่เกิน 7 วัน (ก่อนหรือหลัง) แทนที่จะนับเป็นไม่มาตามนัด
-- attended_on = วันที่มาจริง
alter table appointments add column if not exists attended_on date;

alter table appointments drop constraint if exists appointments_status_check;
alter table appointments add constraint appointments_status_check
  check (status in ('scheduled', 'confirmed', 'reschedule_requested', 'cancelled', 'attended', 'no_show', 'wrong_date'));
