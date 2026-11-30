import type { StaffRole } from "./auth-types";

/**
 * รายการอัปเดตที่เจ้าหน้าที่เห็นในหน้าต่าง "มีอะไรใหม่" (เปิดแอปครั้งแรกของวัน)
 * เพิ่มรายการใหม่ไว้บนสุด · id เพิ่มทีละ 1 ห้ามแก้ id เดิม
 * เขียนภาษาง่าย ๆ ให้เจ้าหน้าที่เข้าใจ: บอกว่าเปลี่ยนอะไร ใช้ยังไง ไม่ใช้ศัพท์เทคนิค
 * แจ้งเฉพาะเรื่องสำคัญ (ฟีเจอร์ใหม่ ขั้นตอนทำงานที่เปลี่ยน บั๊กที่กระทบคนไข้) — ปรับหน้าตา/ช่องไฟ/จำนวนแถว ไม่ต้องแจ้ง
 * roles: เห็นเฉพาะ role ที่ระบุ (ไม่ใส่ = ทุกคน)
 */
export interface WhatsNewEntry { id: number; date: string; title: string; items: string[]; roles?: StaffRole[] }

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: 4, date: "2026-11-30", title: "นัดวัคซีนเป็นชุด เลือกวัคซีนได้เลย",
    items: [
      "ตอนทำนัด เลือกชื่อวัคซีน แล้วระบบลงวันนัดเข็มที่เหลือให้ตามตารางมาตรฐาน",
      "วัคซีนที่มีหลายสูตร (เช่น พิษสุนัขบ้า, HPV) ให้กดเลือกสูตรก่อน เช่น IPC, TRC-ID, Essen, Zagreb, PrEP, Booster",
      "ตารางวัคซีนแก้ได้ที่ ตั้งค่า > นัดหมาย > Template ชุดนัด",
    ],
  },
  {
    id: 2, date: "2026-11-30", title: "แจ้งอัปเดตตอนเปิดแอป",
    items: [
      "ทุกครั้งที่ระบบมีของใหม่ จะมีหน้าต่างนี้ขึ้นตอนเปิดแอปครั้งแรกของวัน",
      "อ่านย้อนหลังได้ที่ปุ่ม \"มีอะไรใหม่\" ในเมนูด้านซ้าย",
    ],
  },
  {
    id: 1, date: "2026-11-30", title: "ผลแล็บและนัดหมาย",
    items: [
      "แก้ปัญหาการ์ดผลแล็บส่งถึงคนไข้ซ้ำ 2 ครั้ง ตอนนี้ระบบส่งผลแต่ละใบให้คนไข้แค่ครั้งเดียว",
      "ฟอร์มนัดหมายมีปุ่ม \"ทั้งวัน\" นัดได้ตลอดเวลาเปิดของวันนั้น (เช่น 08:00–18:00)",
      "นัดวัคซีนเป็นชุด: เลือกวันของเข็มถัดไปจากปฏิทินได้ทุกเข็ม",
    ],
  },
];

export const latestWhatsNewId = () => WHATS_NEW.reduce((m, e) => Math.max(m, e.id), 0);

const visible = (role: StaffRole) => WHATS_NEW.filter((e) => !e.roles || e.roles.includes(role)).sort((a, b) => b.id - a.id);

/** อัปเดตที่ยังไม่ได้อ่าน (ใหม่สุดก่อน) · ยังไม่เคยอ่านเลย (ผู้ใช้ใหม่) = แสดงแค่อันล่าสุด ไม่ต้องอ่านย้อนทั้งหมด */
export function unseenWhatsNew(role: StaffRole, seen: number | null, limit = 5): WhatsNewEntry[] {
  const list = visible(role);
  if (seen == null) return list.slice(0, 1);
  return list.filter((e) => e.id > seen).slice(0, limit);
}

/** ทั้งหมดที่ role นี้เห็น (ปุ่ม "มีอะไรใหม่" ในเมนู) */
export const allWhatsNew = (role: StaffRole, limit = 20) => visible(role).slice(0, limit);

/** เด้งหน้าต่างไหม: เป็นการเปิดครั้งแรกของวันนี้ และมีอัปเดตที่ยังไม่อ่าน
 * (อัปเดตที่ออกระหว่างวันจะขึ้นตอนเปิดแอปครั้งแรกของวันถัดไป ไม่ขัดจังหวะงาน) */
export const shouldShowWhatsNew = (lastOpenDay: string | null, today: string, unseen: number) => lastOpenDay !== today && unseen > 0;
