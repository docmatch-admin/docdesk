-- ดึง visit + ยาของวันนี้จาก iService ทุก 1 นาทีในเวลาทำการ (เดิม 5 นาที) ให้ยาเข้าหน้ารอบันทึกยาเร็วขึ้น
-- 08:00–18:59 เวลาไทย = 01:00–11:59 UTC · ใช้ค่าลับ docdesk_cron_secret เดิม
select cron.unschedule('docdesk-his-visit-cache')
where exists (select 1 from cron.job where jobname = 'docdesk-his-visit-cache');

select cron.schedule(
  'docdesk-his-visit-cache',
  '* 1-11 * * *',
  $$
  select net.http_post(
    url := 'https://kbhhmjyipvnuyyveexpj.supabase.co/functions/v1/iservice',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'docdesk_cron_secret'), 'Content-Type', 'application/json'),
    body := '{"action":"refresh"}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);
