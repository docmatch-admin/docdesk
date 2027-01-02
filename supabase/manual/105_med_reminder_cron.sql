-- เตือนกินยา: ตั้ง pg_cron ทุก 5 นาที (รันหลัง migration 105 และ deploy แอปแล้ว)
-- ใช้ค่าลับเดิมใน Vault (docdesk_cron_secret) เหมือนงานเตือนนัด · สวิตช์ในตั้งค่ายังปิดอยู่ = เรียกแล้วไม่ส่งอะไร
select cron.unschedule('docdesk-med-reminders')
where exists (select 1 from cron.job where jobname = 'docdesk-med-reminders');

select cron.schedule(
  'docdesk-med-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://docdesk-tau.vercel.app/api/cron/med-reminders',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'docdesk_cron_secret')),
    timeout_milliseconds := 55000
  );
  $$
);
