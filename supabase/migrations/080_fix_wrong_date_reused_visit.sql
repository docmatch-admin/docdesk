-- แก้ "มาผิดนัด" ที่ผิด: visit วันนั้นเป็นของนัดอื่นของคนเดียวกันที่มาตามนัดแล้ว (เช่น วัคซีนเข็ม 3 มาวันที่ 10 → เข็ม 4 ถูกนับว่ามาผิดนัด)
-- นัดที่ยังไม่ถึง/วันนี้ → กลับเป็นรอนัด (ยืนยันแล้ว ถ้าคนไข้เคยกดยืนยัน) · นัดที่ผ่านแล้ว → ไม่มาตามนัด
with bad as (
  select a.id, a.appoint_date
  from appointments a
  where a.status = 'wrong_date'
    and exists (
      select 1 from appointments b
      where b.id <> a.id and b.status = 'attended'
        and ltrim(b.hn, '0') = ltrim(a.hn, '0')
        and b.appoint_date = a.attended_on
    )
), fixed as (
  update appointments a
  set status = case
      when bad.appoint_date >= (now() at time zone 'Asia/Bangkok')::date then
        case when exists (select 1 from appointment_events e where e.appointment_id = a.id and e.kind = 'confirmed') then 'confirmed' else 'scheduled' end
      else 'no_show' end,
    attended_on = null,
    updated_at = now()
  from bad
  where a.id = bad.id
  returning a.id, a.status
)
insert into appointment_events (appointment_id, kind, actor, detail)
select id, 'wrong_date_reverted', 'system', jsonb_build_object('reason', 'visit เป็นของนัดอื่นที่มาตามนัดแล้ว', 'status', status) from fixed;
