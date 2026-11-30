<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## "มีอะไรใหม่" (หน้าต่างอัปเดตสำหรับเจ้าหน้าที่)

ทุกครั้งที่แก้หรือเพิ่มสิ่งที่เจ้าหน้าที่เห็นหรือใช้งานได้ (ปุ่ม หน้าจอ ขั้นตอน ข้อความถึงคนไข้ บั๊กที่เจ้าหน้าที่เจอ) ให้เพิ่มรายการใน `src/lib/whats-new.ts` ใน commit เดียวกัน:
- เพิ่มไว้บนสุด `id` = ค่าสูงสุดเดิม + 1 · `date` = วันที่ deploy (YYYY-MM-DD) · ห้ามแก้ id เดิม
- ภาษาไทยง่าย ๆ สั้น ๆ บอกว่าเปลี่ยนอะไรและใช้ยังไง ไม่ใช้ศัพท์เทคนิค (เจ้าหน้าที่ไม่ถนัดเทคโนโลยี)
- เปลี่ยนเฉพาะบาง role ให้ใส่ `roles` · งานหลังบ้านที่เจ้าหน้าที่ไม่เห็น (refactor, ความเร็ว, log) ไม่ต้องเพิ่ม
- หลายอย่างในวันเดียวกันให้รวมเป็นรายการเดียว
