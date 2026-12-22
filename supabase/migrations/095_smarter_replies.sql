-- AI ตอบแชทฉลาดขึ้น: ค้นข้อมูลบริการแยกจากบทความ · เก็บสิ่งที่ AI อ่านจากรูป · หาคำตอบที่ควรตั้งเป็นมาตรฐาน
-- รันซ้ำได้ ไม่แก้และไม่ลบข้อมูลเดิม ยังไม่รันระบบก็ทำงานแบบเดิมได้

-- 1) ข้อมูลบริการกับบทความแยกโควตากัน บทความเยอะแค่ไหนก็ไม่เบียดราคา/เงื่อนไขบริการ
-- materialized = คำนวณครบทุกแถว (หลักร้อย) ไม่ผ่าน index แบบประมาณ ซึ่งกรองหมวดทีหลังแล้วอาจได้ไม่ครบ
create or replace function match_knowledge_split(query_embedding vector(1536), service_count int default 8, article_count int default 2)
returns table (id uuid, category text, title text, content text, updated_at timestamptz, similarity float)
language sql stable as $$
  with pool as materialized (
    select k.id, k.category, k.title, k.content, k.updated_at,
           (1 - (k.embedding <=> query_embedding))::float as similarity,
           k.category = 'บทความเว็บไซต์' as is_article
    from knowledge_items k
    where k.active and k.review_status = 'approved' and k.embedding is not null
  ), ranked as (
    select p.*, row_number() over (partition by p.is_article order by p.similarity desc) as rn from pool p
  )
  select r.id, r.category, r.title, r.content, r.updated_at, r.similarity
  from ranked r
  where r.rn <= case when r.is_article then article_count else service_count end
  order by r.is_article, r.similarity desc;
$$;

-- 2) สิ่งที่ AI อ่านจากรูปลูกค้า อ่านครั้งเดียวต่อรูป ลบตามข้อความ และลบเมื่อรูปหมดอายุหรือแชทเป็นแชทลับ
create table if not exists message_image_readings (
  message_id uuid primary key references messages(id) on delete cascade,
  kind text not null,
  content text not null default '',
  created_at timestamptz not null default now()
);
-- ไม่มี policy = อ่านเขียนได้เฉพาะ server
alter table message_image_readings enable row level security;
revoke all on message_image_readings from anon, authenticated;

-- 3) คำถามเดิมถูกถามซ้ำกี่ครั้ง (500 คำตอบล่าสุด) ใช้เสนอคำตอบที่ควรติดดาว · สิทธิ์ตาม RLS ของผู้เรียก
create or replace function example_repeats(min_similarity float default 0.85)
returns table (id uuid, repeats int, group_id uuid)
language sql stable as $$
  with recent as materialized (
    select e.id, e.embedding from reply_examples e
    where e.active and e.embedding is not null
    order by e.created_at desc limit 500
  )
  select a.id, count(*)::int as repeats, min(b.id::text)::uuid as group_id
  from recent a join recent b on 1 - (a.embedding <=> b.embedding) >= min_similarity
  group by a.id
  having count(*) >= 2;
$$;
revoke all on function example_repeats(float) from public, anon;
grant execute on function example_repeats(float) to authenticated, service_role;
