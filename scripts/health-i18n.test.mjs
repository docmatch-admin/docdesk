// สมุดสุขภาพคนไข้: ทุกข้อความไทยในหน้าต้องมีคำแปลอังกฤษ · npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const { toEnglish } = await import("../src/lib/health-i18n.ts");

const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
/** ข้อความไทยที่เป็นของจริงในหน้า: ตัดชื่อคำนำหน้า regex และชื่อคลินิก/โลโก้ออก */
const IGNORE = new Set(["ไทย", "นางสาว", "นาง", "นาย", "เด็กชาย", "เด็กหญิง"]);
function fragments(file) {
  const out = new Set();
  for (const m of strip(readFileSync(file, "utf8")).matchAll(/[ก-๙][ก-๙ .\-–·,:!?()/…]*[ก-๙…)]?|[ก-๙]/g)) {
    const t = m[0].trim();
    if (t.length >= 3 && !IGNORE.has(t)) out.add(t);
  }
  return [...out];
}

test("ข้อความไทยในหน้าคนไข้แปลครบ", () => {
  const missing = [];
  for (const f of ["src/app/health/app.tsx", "src/app/health/ui.tsx", "src/app/health/points.tsx", "src/app/health/vital-chart.tsx", "src/app/health/home-looks.tsx", "src/lib/refill-rules.ts"]) {
    for (const t of fragments(f)) {
      if (/[ก-๙]/.test(toEnglish(t))) missing.push(`${f.split("/").pop()}: ${t}`);
    }
  }
  assert.deepEqual(missing, [], "เติมคำแปลใน src/lib/health-i18n.ts");
});

test("แปลวันที่เป็น ค.ศ. และคงชื่อยาตัวใหญ่", () => {
  assert.equal(toEnglish("17/12/69"), "17/12/2026");
  assert.equal(toEnglish("METFORMIN 500 MG"), "METFORMIN 500 MG");
  assert.equal(toEnglish("วันนี้ 10:30"), "Today 10:30");
  assert.equal(toEnglish("ตับอักเสบบี"), "Hepatitis B");
});

test("ชื่อเดือนและปี พ.ศ. 4 หลักแปลเป็น ค.ศ.", () => {
  assert.equal(toEnglish("17 ธันวาคม 2569"), "17 December 2026");
  assert.equal(toEnglish("ตัวบนต้องอยู่ระหว่าง 50–260"), "Systolic must be between 50–260");
});

test("วิธีกินที่พิมพ์เอง แสดงตามที่กรอก แปลเฉพาะข้อความสำเร็จรูป", async () => {
  const { usageToEnglish } = await import("../src/lib/health-i18n.ts");
  assert.equal(usageToEnglish("รับประทานจนหมด"), "Take until finished");
  assert.equal(usageToEnglish("1 เม็ด หลังอาหาร"), "1 tablet(s) After meals");
  assert.equal(usageToEnglish("กินครั้งละครึ่งเม็ด วันละครั้ง"), "กินครั้งละครึ่งเม็ด วันละครั้ง");
});
