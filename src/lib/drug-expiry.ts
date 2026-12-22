import { RCPT_KEY, RCPT_URL } from "./receipt-patients";

/**
 * วันหมดอายุจากระบบจัดซื้อยา (Supabase ของคลินิก): ล็อตที่จ่ายออกตาม FEFO ของแต่ละรหัสยา
 * RPC docdesk_drug_expiry(p_token, p_icodes) → [{ icode, lot_no, expiry_date }] · token เดียวกับดึงชื่อคนไข้ (RCPT_PATIENT_TOKEN)
 * เรียกไม่ได้ (ยังไม่ได้ติดตั้ง RPC / ระบบยาล่ม) = คืนว่าง ฉลากยังพิมพ์ได้ เจ้าหน้าที่ใส่ EXP เอง
 */
export interface DrugExpiry { lotNo: string | null; expiry: string }

const p2 = (n: number) => String(n).padStart(2, "0");
/** "2028-06-30" → "30/06/71" (พ.ศ. 2 หลัก) */
export function expFromIso(d: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? "");
  return m ? `${m[3]}/${m[2]}/${p2((Number(m[1]) + 543) % 100)}` : null;
}

// จำผลไว้ 10 นาทีต่อรหัสยา (พิมพ์ยาตัวเดิมหลายคนติดกันไม่ต้องถามระบบยาซ้ำ) · null = ระบบยาไม่มีล็อตของยานี้
const EXP_TTL_MS = 10 * 60_000;
const expCache = new Map<string, { at: number; v: DrugExpiry | null }>();

export async function drugExpiries(icodes: string[], now = Date.now()): Promise<Map<string, DrugExpiry>> {
  const out = new Map<string, DrugExpiry>();
  const token = process.env.RCPT_PATIENT_TOKEN;
  if (!token || !icodes.length) return out;
  const need: string[] = [];
  for (const ic of new Set(icodes)) {
    const c = expCache.get(ic);
    if (c && now - c.at < EXP_TTL_MS) { if (c.v) out.set(ic, c.v); } else need.push(ic);
  }
  if (!need.length) return out;
  icodes = need;
  try {
    const res = await fetch(`${RCPT_URL}/rest/v1/rpc/docdesk_drug_expiry`, {
      method: "POST",
      headers: { apikey: RCPT_KEY, Authorization: `Bearer ${RCPT_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token, p_icodes: icodes.slice(0, 50) }),
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) { console.error("drug expiry: ระบบยาตอบ", res.status); return out; }
    const rows = (await res.json()) as { icode?: unknown; lot_no?: unknown; expiry_date?: unknown }[];
    for (const r of Array.isArray(rows) ? rows : []) {
      const exp = typeof r.expiry_date === "string" ? expFromIso(r.expiry_date) : null;
      if (typeof r.icode === "string" && exp) out.set(r.icode, { lotNo: typeof r.lot_no === "string" && r.lot_no.trim() ? r.lot_no.trim() : null, expiry: exp });
    }
    for (const ic of icodes) expCache.set(ic, { at: now, v: out.get(ic) ?? null });
  } catch (e) {
    console.error("drug expiry fetch failed", e instanceof Error ? e.message : e);
  }
  return out;
}
