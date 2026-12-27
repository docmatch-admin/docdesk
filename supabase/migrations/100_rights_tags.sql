-- แท็กสิทธิการรักษาจาก iService: แชทที่ผูก HN (คนไข้เอง) ได้แท็กตามสิทธิของ visit ล่าสุด และเปลี่ยนตามเมื่อสิทธิเปลี่ยน
--   บัตรทอง → "บัตรทอง" · ประกันสังคม → "ประกันสังคม" · ประกันอื่น → "สิทธิ/ประกัน" · ชำระเงิน/อื่น ๆ → เอาแท็กสิทธิที่ไม่ตรงออก
-- ยึด iService เสมอ: เจ้าหน้าที่/กฎคำในแชทแก้แท็กสิทธิ ระบบปรับกลับ · ยังไม่ผูก HN หรือไม่รู้สิทธิ = ไม่แตะ
-- ทำในฐานข้อมูล เพราะข้อมูลเข้ามาหลายทาง (cron, หน้าเว็บ, Edge Function)
insert into tags (name, color, "group", sort) values
  ('บัตรทอง', '#b8860b', 'customer', 30),
  ('ประกันสังคม', '#0369a1', 'customer', 40)
on conflict (name) do nothing;

create or replace function rights_tag_of(p_rights text) returns text
language sql immutable as $$
  select case
    when p_rights ~* 'บัตรทอง|หลักประกันสุขภาพ|30 ?บาท' then 'บัตรทอง'
    when p_rights ~* 'ประกันสังคม' then 'ประกันสังคม'
    when p_rights ~* 'ประกัน' then 'สิทธิ/ประกัน'
  end;
$$;

create or replace function sync_rights_tag(p_conversation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_hn text; v_rights text; v_want text; v_tag text; v_tags text[];
begin
  -- HN ที่บัญชีเป็นคนไข้เอง (ไม่ใช้สิทธิของญาติ)
  select hn into v_hn from patient_links
    where conversation_id = p_conversation and role = 'patient' order by linked_at desc limit 1;
  if v_hn is null then return; end if;
  select btrim(rights) into v_rights from his_visit_cache
    where hn = any(hn_variants(v_hn)) and btrim(coalesce(rights, '')) <> ''
    order by visit_date desc, visit_time desc nulls last limit 1;
  if v_rights is null then return; end if;
  v_want := rights_tag_of(v_rights);
  -- แท็กถูกปิด/ลบในตั้งค่า = ไม่ติด
  if v_want is not null and not exists (select 1 from tags where name = v_want and active) then v_want := null; end if;

  select tags into v_tags from conversations where id = p_conversation for update;
  if not found then return; end if;
  foreach v_tag in array array['บัตรทอง', 'ประกันสังคม', 'สิทธิ/ประกัน'] loop
    if v_tag = any(v_tags) and v_tag is distinct from v_want
      -- ไม่มีแท็กสิทธิมาแทน (เช่น ชำระเงิน): "สิทธิ/ประกัน" ที่ติดจากเรื่องที่ถามยังอยู่
      and not (v_tag = 'สิทธิ/ประกัน' and v_want is null) then
      update conversations set tags = array_remove(tags, v_tag) where id = p_conversation;
      insert into tag_events (conversation_id, tag, action, "by") values (p_conversation, v_tag, 'remove', 'rule');
    end if;
  end loop;
  if v_want is not null and not (v_want = any(v_tags)) then
    update conversations set tags = array_append(tags, v_want) where id = p_conversation;
    insert into tag_events (conversation_id, tag, action, "by") values (p_conversation, v_want, 'add', 'rule');
  end if;
end $$;
revoke all on function sync_rights_tag(uuid) from public, anon, authenticated;
grant execute on function sync_rights_tag(uuid) to service_role;

-- แท็กพลาดต้องไม่ทำให้การดึง visit หรือการผูก HN ล้ม
create or replace function rights_tag_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  begin
    if tg_table_name = 'his_visit_cache' then
      for cid in select distinct conversation_id from patient_links where hn = any(hn_variants(new.hn)) and role = 'patient' loop
        perform sync_rights_tag(cid);
      end loop;
    else
      perform sync_rights_tag(new.conversation_id);
    end if;
  exception when others then
    raise warning 'rights tag failed: %', sqlerrm;
  end;
  return null;
end $$;

-- visit ถูกดึงซ้ำทุกนาที: ทำงานเฉพาะ visit ใหม่หรือสิทธิเปลี่ยน
drop trigger if exists his_visit_rights_ins on his_visit_cache;
create trigger his_visit_rights_ins after insert on his_visit_cache
  for each row when (new.rights is not null) execute function rights_tag_trigger();
drop trigger if exists his_visit_rights_upd on his_visit_cache;
create trigger his_visit_rights_upd after update of rights on his_visit_cache
  for each row when (old.rights is distinct from new.rights) execute function rights_tag_trigger();
drop trigger if exists patient_links_rights on patient_links;
create trigger patient_links_rights after insert or update of hn, role, conversation_id on patient_links
  for each row execute function rights_tag_trigger();

-- เหมือนเดิม (migration 010) + แท็กสิทธิปรับให้ตรง iService ทันที
create or replace function set_conversation_tag(p_conversation uuid, p_tag text, p_action text, p_by text)
returns text[]
language plpgsql
set search_path = public
as $$
declare
  v_tags text[];
begin
  if p_action = 'add' then
    if p_by = 'staff' or not exists (
      select 1 from tag_events
      where conversation_id = p_conversation and tag = p_tag and action = 'remove' and "by" = 'staff'
    ) then
      update conversations set tags = array_append(tags, p_tag)
        where id = p_conversation and not (p_tag = any(tags));
      if found then
        insert into tag_events (conversation_id, tag, action, "by") values (p_conversation, p_tag, 'add', p_by);
      end if;
    end if;
  elsif p_action = 'remove' then
    update conversations set tags = array_remove(tags, p_tag)
      where id = p_conversation and p_tag = any(tags);
    if found then
      insert into tag_events (conversation_id, tag, action, "by") values (p_conversation, p_tag, 'remove', p_by);
    end if;
  else
    raise exception 'invalid action %', p_action;
  end if;
  if p_tag in ('บัตรทอง', 'ประกันสังคม', 'สิทธิ/ประกัน') then
    perform sync_rights_tag(p_conversation);
  end if;
  select tags into v_tags from conversations where id = p_conversation;
  return v_tags;
end;
$$;
revoke all on function set_conversation_tag(uuid, text, text, text) from public, anon, authenticated;
grant execute on function set_conversation_tag(uuid, text, text, text) to service_role;

-- เปลี่ยนชื่อแท็กที่ระบบใช้ตามชื่อไม่ได้ (เหมือน migration 054 + แท็กสิทธิ)
create or replace function rename_tag(p_id uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_old text;
  v_new text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if not is_settings_editor() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(v_new) not between 1 and 40 then raise exception 'ชื่อแท็กต้องยาว 1–40 ตัวอักษร'; end if;
  select name into v_old from tags where id = p_id for update;
  if v_old is null then raise exception 'ไม่พบแท็ก'; end if;
  if v_old = v_new then return v_new; end if;
  if v_old in ('นัดแล้ว', 'ตามต่อ', 'รอนัด', 'STD', 'บัตรทอง', 'ประกันสังคม', 'สิทธิ/ประกัน') then raise exception 'แท็กนี้ระบบใช้ตามชื่อ เปลี่ยนชื่อไม่ได้'; end if;
  if exists (select 1 from tags where lower(name) = lower(v_new) and id <> p_id) then raise exception 'มีแท็กชื่อนี้แล้ว' using errcode = '23505'; end if;
  update tags set name = v_new where id = p_id;
  update conversations set tags = array_replace(tags, v_old, v_new) where v_old = any(tags);
  update suggestions set suggested_tags = array_replace(suggested_tags, v_old, v_new) where v_old = any(suggested_tags);
  update tag_rules set tag = v_new where tag = v_old;
  update tag_events set tag = v_new where tag = v_old;
  return v_new;
end $$;
revoke all on function rename_tag(uuid, text) from public, anon;
grant execute on function rename_tag(uuid, text) to authenticated;

-- แชทที่ผูก HN ไว้แล้ว: ติดให้ครั้งเดียว
do $$
declare cid uuid;
begin
  for cid in select distinct conversation_id from patient_links where role = 'patient' loop
    perform sync_rights_tag(cid);
  end loop;
end $$;
