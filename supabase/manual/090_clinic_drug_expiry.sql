-- รันบน Supabase ของคลินิก (brfddpdynusxiiqopark: ระบบจัดซื้อยา/ใบเสร็จ) ไม่ใช่ฐานข้อมูลของ DocDesk
-- DocDesk ฉลากยา: วันหมดอายุของล็อตที่จ่ายออกตาม FEFO (ยังไม่หมดอายุ มีของเหลือ หมดอายุก่อนสุด) · อ่านอย่างเดียว
-- ใช้ token เดียวกับ docdesk_patient_names (vault: docdesk_patient_sync = RCPT_PATIENT_TOKEN ของ DocDesk)
create or replace function public.docdesk_drug_expiry(p_token text, p_icodes text[])
returns table(icode text, lot_no text, expiry_date date)
language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if p_token is null or p_token <> (select decrypted_secret from vault.decrypted_secrets where name = 'docdesk_patient_sync' limit 1) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query
    select distinct on (b.icode) b.icode, b.lot_no, b.expiry_date
      from proc_lot_balance b
     where b.icode = any(p_icodes[1:50])
       and b.expiry_date is not null
       and b.qty_on_hand > 0
       and b.expiry_date >= (now() at time zone 'Asia/Bangkok')::date
     order by b.icode, b.expiry_date, b.received_date;
end;
$$;
revoke all on function public.docdesk_drug_expiry(text, text[]) from public;
grant execute on function public.docdesk_drug_expiry(text, text[]) to anon, authenticated, service_role;
