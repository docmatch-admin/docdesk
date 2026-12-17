-- ขั้นที่ 5: ค่าผลแล็บที่อ่านจากภาพ PDF (ขึ้นสมุดสุขภาพทันที · เจ้าหน้าที่แก้ไขได้)
alter table lab_results add column if not exists values_status text check (values_status in ('done', 'review', 'failed'));
alter table lab_results add column if not exists values_version integer;
alter table lab_results add column if not exists values_error text;
alter table lab_results add column if not exists values_at timestamptz;

create table if not exists lab_result_values (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references lab_results(id) on delete cascade,
  page smallint not null default 1,
  sort integer not null default 0,
  section text,
  name text not null,
  specimen text,
  method text,
  value_text text not null,
  value_num numeric,
  flag text check (flag in ('H', 'L', 'HH', 'LL', 'R', 'A')),
  ref_text text,
  unit text,
  edited_by uuid references staff(id) on delete set null,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists lab_result_values_result_idx on lab_result_values (result_id, page, sort);
create index if not exists lab_result_values_name_idx on lab_result_values (name);
create index if not exists lab_results_values_pending_idx on lab_results (created_at desc) where values_status is null and pdf_path is not null;

alter table lab_result_values enable row level security;
revoke all on lab_result_values from anon, authenticated;
grant select on lab_result_values to authenticated;
drop policy if exists staff_read on lab_result_values;
create policy staff_read on lab_result_values for select to authenticated using (is_staff());
