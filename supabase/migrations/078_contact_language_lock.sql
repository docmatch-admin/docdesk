-- ภาษาของลูกค้า: ยึดภาษาแรกที่ลูกค้าพิมพ์มา (ข้อความที่ยาวพอจะเชื่อการตรวจภาษา) ไม่สลับตามข้อความล่าสุดอีก
-- ลูกค้าต่างชาติที่พิมพ์ไทยผ่านแอปแปลภาษา ยังได้ข้อความแปลเป็นภาษาของเขา (ผลแล็บ นัด แชท)
alter table contacts add column if not exists language_locked boolean not null default false;

-- ย้อนหลัง: ข้อความแรกของลูกค้าที่ยาวพอ (ต่างชาติ ≥ 4 ตัวอักษร · ไทย ≥ 3 ตัวอักษรไทย)
with first_msg as (
  select distinct on (c.contact_id) c.contact_id, m.language
  from messages m
  join conversations c on c.id = m.conversation_id
  where m.direction = 'in' and m.sender_type = 'customer' and coalesce(m.imported, false) = false
    and m.language is not null and m.body is not null
    and (
      (m.language <> 'th' and char_length(regexp_replace(m.body, '[^[:alpha:]]', '', 'g')) >= 4)
      or (m.language = 'th' and m.body ~ '[ก-ฮ].*[ก-ฮ].*[ก-ฮ]')
    )
  order by c.contact_id, m.created_at
)
update contacts ct
set language = f.language, language_locked = true
from first_msg f
where f.contact_id = ct.id and ct.language_locked = false;
