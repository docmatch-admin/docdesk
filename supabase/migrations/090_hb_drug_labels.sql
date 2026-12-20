-- ฉลากยา (ประกาศกระทรวงสาธารณสุข เรื่อง มาตรฐานการให้บริการของสถานพยาบาลเกี่ยวกับฉลากบรรจุยา พ.ศ. 2565 ข้อ 4)
-- ข้อมูลฉลากรายตัวยา (รหัสยา iService): ชื่อสามัญไทย · รูปแบบยา · ข้อบ่งใช้ · คำเตือน (ไทย/อังกฤษ) · แบ่งบรรจุหรือไม่
-- AI ร่างครั้งแรก (confirmed = false) → เจ้าหน้าที่ตรวจแล้วกดยืนยันครั้งเดียว · ต่อจาก 089_hb_med_requests.sql

create table if not exists hb_drug_labels (
  icode text primary key,
  name text not null,                                   -- ชื่อยาตอนบันทึก (ตัวพิมพ์ใหญ่)
  th_name text not null default '' check (char_length(th_name) <= 60),
  form_th text not null default '' check (char_length(form_th) <= 30),   -- "ยาเม็ด" · "ยาแคปซูล"
  form_en text not null default '' check (char_length(form_en) <= 30),   -- "tablet" · "capsule"
  ind_th text not null default '' check (char_length(ind_th) <= 40),
  ind_en text not null default '' check (char_length(ind_en) <= 45),
  warn_th text not null default '' check (char_length(warn_th) <= 80),
  warn_en text not null default '' check (char_length(warn_en) <= 110),
  repack boolean not null default false,               -- แบ่งบรรจุ: ต้องใส่วันหมดอายุตอนพิมพ์
  last_exp text check (last_exp is null or last_exp ~ '^\d{2}/\d{2}/\d{2}$'),
  confirmed boolean not null default false,            -- false = AI ร่าง รอเจ้าหน้าที่ยืนยัน
  updated_by uuid references staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table hb_drug_labels enable row level security;
revoke all on hb_drug_labels from anon, authenticated;

-- ใครพิมพ์ฉลากอะไร เมื่อไร
create table if not exists hb_label_prints (
  id bigserial primary key,
  hn text not null,
  vn text,
  med_ids uuid[] not null default '{}',
  lang text not null default 'th' check (lang in ('th', 'en')),
  printed_by uuid references staff(id) on delete set null,
  printed_at timestamptz not null default now()
);
create index if not exists hb_label_prints_hn_idx on hb_label_prints (hn, printed_at desc);
alter table hb_label_prints enable row level security;
revoke all on hb_label_prints from anon, authenticated;
revoke all on sequence hb_label_prints_id_seq from anon, authenticated;
