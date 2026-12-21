// ร่างฉลากยาล่วงหน้า (รันครั้งเดียว): ยาที่มีวิธีใช้จำไว้ (hb_drug_presets) แต่ยังไม่มีข้อมูลฉลาก (hb_drug_labels)
// ใช้โค้ดร่างตัวเดียวกับหน้าต่างฉลาก (draftDrugLabel): เก็บเป็นฉบับร่าง confirmed = false · ไม่ยืนยันแทนเจ้าหน้าที่ · ไม่ทับฉลากที่มีอยู่
// ครั้งละไม่เกิน 5 ยาพร้อมกัน · อ่านค่าจาก .env.local (Supabase service role + OpenAI) · AI ได้แค่ชื่อยาและหน่วย
//   node scripts/predraft-drug-labels.mjs --dry-run   ดูจำนวนที่จะร่าง
//   node scripts/predraft-drug-labels.mjs             ร่างจริง
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const CONCURRENCY = 5;
const PER_DRUG_TIMEOUT_MS = 60_000;
const dryRun = process.argv.includes("--dry-run");

process.loadEnvFile(new URL("../.env.local", import.meta.url));
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("ไม่มีค่า Supabase ใน .env.local");
if (!dryRun && !process.env.OPENAI_API_KEY) throw new Error("ไม่มี OPENAI_API_KEY ใน .env.local");

// โหลดไฟล์ .ts ใน src ได้ตรง ๆ (Node ตัด type เอง) · next/server นอกคำขอ: after() ทำงานทันที
const SRC = new URL("../src/", import.meta.url);
const NEXT_SERVER = `data:text/javascript,${encodeURIComponent("export const after = (fn) => { Promise.resolve().then(fn).catch(() => {}); };")}`;
const asTs = (base) => (existsSync(`${base}.ts`) ? pathToFileURL(`${base}.ts`).href : existsSync(`${base}/index.ts`) ? pathToFileURL(`${base}/index.ts`).href : null);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/server") return { url: NEXT_SERVER, shortCircuit: true };
    let base = null;
    if (specifier.startsWith("@/")) base = fileURLToPath(new URL(specifier.slice(2), SRC));
    else if (specifier.startsWith(".") && /\/src\//.test(context.parentURL ?? "")) base = fileURLToPath(new URL(specifier, context.parentURL));
    const url = base && asTs(base);
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});

const { supabaseAdmin } = await import("../src/lib/supabase/admin.ts");
const { draftDrugLabel } = await import("../src/lib/drug-label-store.ts");

const db = supabaseAdmin();
const [{ data: presets, error: e1 }, { data: labels, error: e2 }] = await Promise.all([
  db.from("hb_drug_presets").select("icode, name").order("name"),
  db.from("hb_drug_labels").select("icode"),
]);
if (e1 || e2) throw new Error(`อ่านข้อมูลไม่ได้: ${(e1 ?? e2).message}`);
const have = new Set(labels.map((l) => l.icode));
const todo = presets.filter((p) => p.icode && !have.has(p.icode));
console.log(`วิธีใช้ที่จำไว้ ${presets.length} ยา · มีฉลากแล้ว ${presets.length - todo.length} · ต้องร่าง ${todo.length}`);
if (dryRun || !todo.length) process.exit(0);

const done = [], blank = [], failed = [];
let i = 0;
async function worker() {
  while (i < todo.length) {
    const p = todo[i++];
    try {
      const r = await draftDrugLabel(p.icode, PER_DRUG_TIMEOUT_MS);
      (r.drafted ? done : blank).push(p.name);
      console.log(`${r.drafted ? "ร่างแล้ว" : "ร่างไม่ได้"} ${p.name}`);
    } catch (e) {
      failed.push(`${p.name}: ${e instanceof Error ? e.message : e}`);
      console.log(`ผิดพลาด ${p.name}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log(`\nสรุป: ร่างได้ ${done.length} · AI ร่างไม่ได้ ${blank.length} · ผิดพลาด ${failed.length} (จาก ${todo.length})`);
for (const x of [...blank, ...failed]) console.log(`  - ${x}`);
