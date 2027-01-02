-- เม็ดจริงมีขีดกลางหรือไม่ (เจ้าหน้าที่ติ๊กตอนพิมพ์ฉลาก) · แถวเดิม = ไม่มีขีด
alter table hb_drug_looks add column if not exists scored boolean not null default false;
notify pgrst, 'reload schema';
