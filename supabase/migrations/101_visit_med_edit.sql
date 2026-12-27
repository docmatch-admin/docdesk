-- แก้ยาที่จ่ายหลังบันทึก/พิมพ์ฉลากแล้ว (หน้าสมุดสุขภาพ > แก้ยา) · ต่อจาก 100_rights_tags.sql · รันซ้ำได้
alter table hb_meds add column if not exists qty numeric;                          -- จำนวนที่เจ้าหน้าที่แก้ · ว่าง = ใช้จำนวนจาก iService
alter table hb_meds add column if not exists unit text;
alter table hb_meds add column if not exists relabel boolean not null default false; -- เปลี่ยนหลังพิมพ์ฉลากแล้ว = ต้องพิมพ์ใหม่
alter table hb_meds add column if not exists his_base jsonb;                        -- ค่าใน EHP/iService ตอนที่แก้ · ใช้ดูว่า EHP เปลี่ยนทีหลังหรือไม่
alter table hb_meds add column if not exists label_qty numeric;                     -- จำนวนบนฉลากที่พิมพ์ล่าสุด · EHP เปลี่ยนจำนวนทีหลัง = ต้องพิมพ์ใหม่
create index if not exists hb_meds_edited_idx on hb_meds (vn) where his_base is not null;
create index if not exists hb_meds_relabel_idx on hb_meds (vn) where relabel;

create table if not exists hb_visit_med_edits (
  id uuid primary key default gen_random_uuid(),
  vn text not null,
  hn text not null,
  changes jsonb not null,                    -- [{ kind, name, from?, qtyFrom?, qtyTo?, useFrom?, useTo?, unit? }]
  doctor_ok boolean not null default false,  -- ติ๊กยืนยันกับแพทย์แล้ว (บังคับเมื่อเปลี่ยน/เพิ่มยา)
  staff_id uuid references staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists hb_visit_med_edits_vn_idx on hb_visit_med_edits (vn, created_at desc);
alter table hb_visit_med_edits enable row level security;
revoke all on hb_visit_med_edits from anon, authenticated;
notify pgrst, 'reload schema';
