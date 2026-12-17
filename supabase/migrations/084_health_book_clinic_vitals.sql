-- ขั้นที่ 3: สัญญาณชีพที่คลินิกวัด (จาก iService ovst_list) เก็บต่อ visit + ความดันเข้าสมุดสุขภาพ
alter table his_visit_cache add column if not exists bps smallint;
alter table his_visit_cache add column if not exists bpd smallint;
alter table his_visit_cache add column if not exists temp numeric(4,1);
alter table his_visit_cache add column if not exists bw numeric(5,1);
alter table his_visit_cache add column if not exists bmi numeric(5,1);

-- ความดันที่คลินิกวัด 1 แถวต่อ VN (upsert ได้ ไม่ซ้ำเมื่อดึงซ้ำ) · แถวที่คนไข้บันทึกเองมี vn เป็นค่าว่าง ไม่ชนกัน
create unique index if not exists hb_vitals_vn_kind_idx on hb_vitals (vn, kind);

-- วัคซีนจากรายการยา iService: 1 แถวต่อ (VN, รหัสยา) ดึงซ้ำไม่ซ้อน · เข็มที่เจ้าหน้าที่บันทึกเอง (vn ว่าง) ไม่ชนกัน
create unique index if not exists hb_vaccines_vn_icode_idx on hb_vaccines (vn, icode);
