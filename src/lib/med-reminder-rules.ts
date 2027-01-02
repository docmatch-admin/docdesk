import { dmy, dmyCE } from "./date-format";
import { isDate, isTime, medDueOn, type MedLite } from "./health-book-rules";

/**
 * เตือนกินยาทาง LINE: กฎที่ไม่แตะฐานข้อมูล (เทสต์ scripts/med-reminders.test.mjs)
 * - บัญชีหนึ่งได้ข้อความเดียวต่อรอบ รวมยาทุกตัวและทุกคนในบัญชี
 * - เตือนเฉพาะยาที่เปิดเตือน ถึงเวลาแล้ว และยังไม่กดว่าใช้
 * - เลยเวลาเกิน LATE_MIN นาทีไม่ส่ง (ระบบล่มแล้วกลับมา ไม่ส่งของเก่ารวดเดียว)
 */
export const LATE_MIN = 30;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** มื้อที่ต้องเตือนตอนนี้ */
export const slotDueNow = (slot: string, clock: string) => { const d = mins(clock) - mins(slot); return d >= 0 && d < LATE_MIN; };

export interface RemindMed extends MedLite { subject: string; method?: string | null }
export interface DueItem { medId: string; name: string; dose: string | null; meal: MedLite["meal"]; method: string | null; slot: string }

/** ยาที่ต้องเตือนของคนหนึ่ง · ยาชื่อเดียวกันมื้อเดียวกัน (ยารอบเก่ากับรอบใหม่ซ้อนกัน) นับครั้งเดียว */
export function dueItems(meds: RemindMed[], taken: Set<string>, day: string, clock: string): DueItem[] {
  const seen = new Set<string>();
  const out: DueItem[] = [];
  for (const m of meds) {
    if (!medDueOn(m, day)) continue;
    for (const slot of [...new Set(m.times)].filter(isTime)) {
      if (!slotDueNow(slot, clock)) continue;
      const key = `${m.name}|${slot}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!taken.has(`${m.id}|${slot}`)) out.push({ medId: m.id, name: m.name, dose: m.dose, meal: m.meal, method: m.method ?? null, slot });
    }
  }
  return out.sort((a, b) => a.slot.localeCompare(b.slot) || a.name.localeCompare(b.name));
}

/** ประมาณข้อความต่อเดือนของบัญชีหนึ่ง: จำนวนเวลาที่ไม่ซ้ำ × 30 (วันเว้นวันอย่างเดียว = ครึ่งหนึ่ง) */
export function monthlyMessages(meds: RemindMed[], day: string): number {
  const perSlot = new Map<string, number>();
  for (const m of meds) {
    if (!m.active || m.prn || m.start_date > day || (m.end_date && m.end_date < day)) continue;
    for (const t of m.times.filter(isTime)) perSlot.set(t, Math.max(perSlot.get(t) ?? 0, m.alt_day ? 15 : 30));
  }
  return [...perSlot.values()].reduce((n, x) => n + x, 0);
}

const PREFIX = "hbdose:";
export const doseData = (day: string, slots: string[]) => `${PREFIX}${day}|${[...new Set(slots)].sort().join(",")}`;
export function parseDoseData(v: unknown): { day: string; slots: string[] } | null {
  if (typeof v !== "string" || !v.startsWith(PREFIX)) return null;
  const [day, raw = ""] = v.slice(PREFIX.length).split("|");
  const slots = raw.split(",").filter(isTime).slice(0, 12);
  return isDate(day) && slots.length ? { day, slots } : null;
}

const MEAL = { th: { before: "ก่อนอาหาร", after: "หลังอาหาร" }, en: { before: "before meals", after: "after meals" } } as const;
const doseText = (i: DueItem, en: boolean) => {
  const dose = i.dose && en ? i.dose.replace(/เม็ด/g, "tablet(s)").replace(/แคปซูล/g, "capsule(s)").replace(/หยด/g, "drop(s)") : i.dose;
  return [i.method && i.method !== "รับประทาน" && !en ? i.method : null, dose, i.meal ? MEAL[en ? "en" : "th"][i.meal] : null].filter(Boolean).join(" ");
};

export interface ReminderPerson { name: string; items: DueItem[] }
/** การ์ดเตือนกินยา · หน้าจอล็อก (altText) ไม่บอกชื่อยา · บัญชีที่ดูแลหลายคนมีชื่อกำกับ */
export function reminderFlex(o: { lang: "th" | "en"; day: string; people: ReminderPerson[]; showNames: boolean; bookUrl: string | null }) {
  const en = o.lang === "en";
  const slots = [...new Set(o.people.flatMap((p) => p.items.map((i) => i.slot)))].sort();
  const head = en ? `Time for your medicine · ${slots.join(", ")}` : `ถึงเวลาใช้ยา ${slots.join(", ")} น.`;
  const text = (t: string, extra: Record<string, unknown> = {}) => ({ type: "text", text: t, wrap: true, size: "md", color: "#14235c", ...extra });
  const body: unknown[] = [text(head, { weight: "bold", size: "lg" })];
  for (const p of o.people) {
    if (o.showNames) body.push(text(p.name, { weight: "bold", size: "sm", color: "#3450c8", margin: "lg" }));
    for (const i of p.items.slice(0, 12)) {
      const d = doseText(i, en);
      body.push({ type: "box", layout: "vertical", margin: "md", contents: [text(i.name.toUpperCase(), { weight: "bold" }), ...(d ? [text(d, { size: "sm", color: "#4a5680" })] : [])] });
    }
    if (p.items.length > 12) body.push(text(en ? `and ${p.items.length - 12} more` : `และอีก ${p.items.length - 12} รายการ`, { size: "sm" }));
  }
  return {
    type: "flex", altText: head,
    contents: {
      type: "bubble", size: "kilo",
      body: { type: "box", layout: "vertical", contents: body },
      footer: {
        type: "box", layout: "vertical", spacing: "sm", contents: [
          { type: "button", style: "primary", color: "#3450c8", height: "md", action: { type: "postback", label: en ? "Taken" : "ใช้ยาแล้ว", data: doseData(o.day, slots), displayText: en ? "Taken" : "ใช้ยาแล้ว" } },
          ...(o.bookUrl ? [{ type: "button", style: "link", color: "#3450c8", height: "sm", action: { type: "uri", label: en ? "Open Health Book" : "เปิดสมุดสุขภาพ", uri: `${o.bookUrl}?s=meds` } }] : []),
        ],
      },
    },
  };
}

/** ข้อความตอบหลังกดปุ่ม (ใช้ reply ไม่กินโควตา) */
export function doseReply(lang: "th" | "en", r: { kind: "saved"; names: string[] } | { kind: "already" } | { kind: "old"; day: string } | { kind: "none" }): string {
  const en = lang === "en";
  switch (r.kind) {
    case "saved": return en ? `Saved: ${r.names.join(", ")}` : `บันทึกแล้ว ${r.names.join(", ")}`;
    case "already": return en ? "Already recorded." : "บันทึกไว้แล้ว";
    case "old": return en ? `This button was for ${dmyCE(r.day)}, so nothing was recorded.` : `ปุ่มนี้เป็นของวันที่ ${dmy(r.day)} จึงไม่ได้บันทึก`;
    default: return en ? "No medicine is due at this time. Please check your Health Book." : "ไม่พบยาของมื้อนี้ เปิดดูในสมุดสุขภาพได้";
  }
}
