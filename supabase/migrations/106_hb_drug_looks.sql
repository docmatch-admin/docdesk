-- รูปและสีของเม็ดยาจริงที่เจ้าหน้าที่ตั้งตอนพิมพ์ฉลาก (ยา 1 ตัว มีได้หลายแถวตามวันที่เริ่มจ่ายหน้าตานั้น)
-- ยาเปลี่ยนยี่ห้อ = เพิ่มแถวใหม่ คนที่ได้ยาล็อตก่อนยังเห็นหน้าตาเดิม · ยังไม่มีแถว = แสดงสีกลาง ไม่เดาสี
create table if not exists hb_drug_looks (
  icode text not null,
  from_date date not null,
  shape text not null check (shape in ('round', 'oval', 'oblong', 'capsule')),
  color1 text not null,
  color2 text,
  staff_id uuid,
  updated_at timestamptz not null default now(),
  primary key (icode, from_date)
);
alter table hb_drug_looks enable row level security;
revoke all on hb_drug_looks from anon, authenticated;
notify pgrst, 'reload schema';
