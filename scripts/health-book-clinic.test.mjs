// ขั้นที่ 3: ค่าที่คลินิกวัด (ความดัน/น้ำหนัก/BMI/อุณหภูมิ) และวัคซีนจาก iService
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { toVisit } = await import("../supabase/functions/_shared/iservice.ts");
const cache = await import("../supabase/functions/_shared/his-cache.ts");
const staff = await import("../src/lib/health-book-staff.ts").catch(() => null);

const row = { hn: "000000790", vn: "691216091500", vstdate: "2026-12-16", bps: "147", bpd: "71", temperature: "36.3", bw: "74", bmi: "28.906", pt_name: "x" };

test("ovst_list: อ่าน BPS/BPD/Temperature/BW/BMI เป็นตัวเลข · ว่าง/0 = null", () => {
  const v = toVisit(row);
  assert.deepEqual([v.bps, v.bpd, v.temp, v.bw, v.bmi], [147, 71, 36.3, 74, 28.906]);
  const e = toVisit({ hn: "1", vn: "2", bps: "", bpd: "0", bw: null });
  assert.deepEqual([e.bps, e.bpd, e.temp, e.bw, e.bmi], [null, null, null, null, null]);
});

test("vitalsColumns: ปัดทศนิยม 1 ตำแหน่ง · ค่าผิดช่วงหรือตัวล่าง ≥ ตัวบน ไม่ถูกเขียน", () => {
  assert.deepEqual(cache.vitalsColumns(toVisit(row)), { bps: 147, bpd: 71, temp: 36.3, bw: 74, bmi: 28.9 });
  assert.deepEqual(cache.vitalsColumns({ ...toVisit(row), bps: 80, bpd: 90 }), { temp: 36.3, bw: 74, bmi: 28.9 });
  assert.deepEqual(cache.vitalsColumns({ ...toVisit(row), bps: 999, bw: 1000, temp: 12 }), { bmi: 28.9 });
  assert.deepEqual(cache.vitalsColumns(toVisit({ hn: "1", vn: "2" })), {}, "ไม่มีค่า = ไม่เขียนทับของเดิม");
});

function fakeDb() {
  const calls = [];
  return { calls, from: (t) => ({ upsert: async (rows, opt) => { calls.push({ t, rows, opt }); return { error: null }; } }) };
}

test("saveClinicBp: ลง hb_vitals แบบ clinic ผูก VN · เวลาเปิด visit · upsert ไม่ซ้ำ · ข้าม visit ที่ไม่มีความดัน", async () => {
  const db = fakeDb();
  const v = { ...toVisit(row), date: "2026-12-16", time: "09:15" };
  const none = { ...toVisit({ hn: "000000001", vn: "5" }), date: "2026-12-16", time: "" };
  const n = await cache.saveClinicBp(db, [v, none]);
  assert.equal(n, 1);
  const c = db.calls[0];
  assert.equal(c.t, "hb_vitals");
  assert.deepEqual(c.opt, { onConflict: "vn,kind" });
  assert.deepEqual(c.rows[0], { subject: "hn:000000790", kind: "bp", sys: 147, dia: 71, source: "clinic", vn: "691216091500", measured_at: "2026-12-16T09:15:00+07:00", created_by: "iservice" });
  const db2 = fakeDb();
  await cache.saveClinicBp(db2, [{ ...v, time: "" }]);
  assert.equal(db2.calls[0].rows[0].measured_at, "2026-12-16T08:00:00+07:00", "ไม่มีเวลา = 08:00");
});

test("saveVisits: คอลัมน์ค่าที่วัดไปกับ cache และส่งความดันเข้าสมุด", async () => {
  const db = fakeDb();
  db.rpc = async () => ({ error: null });
  await cache.saveVisits(db, [{ ...toVisit(row), date: "2026-12-16", time: "09:15", doctor: "นพ.ก" }]);
  const visit = db.calls.find((c) => c.t === "his_visit_cache");
  assert.equal(visit.rows[0].bps, 147);
  assert.equal(visit.rows[0].bw, 74);
  assert.ok(db.calls.some((c) => c.t === "hb_vitals"));
});

test("planVaccines: เลขเข็มตามลำดับวันที่ · ข้ามเข็มที่มีแล้ว · ไม่ซ้อนกับที่เจ้าหน้าที่บันทึกวันเดียวกัน", () => {
  const s = "hn:000000790", name = "VACCINE A";
  const existing = [{ subject: s, name, given_on: "2026-06-01", vn: null, icode: null }, { subject: s, name, given_on: "2026-09-01", vn: "V1", icode: "7" }];
  const out = cache.planVaccines(existing, [
    { subject: s, name, given_on: "2026-09-01", vn: "V1", icode: "7" },
    { subject: s, name, given_on: "2026-06-01", vn: "V0", icode: "7" },
    { subject: s, name, given_on: "2026-12-16", vn: "V2", icode: "7" },
    { subject: "hn:000000001", name, given_on: "2026-12-16", vn: "V3", icode: "7" },
  ]);
  assert.deepEqual(out.map((o) => [o.vn, o.dose_no]), [["V2", 3], ["V3", 1]]);
});

test("syncClinicVaccines: ใช้รหัสวัคซีนจากตั้งค่า · ไม่มีรหัส = ไม่ทำอะไร · เขียนแบบไม่ทับ", async () => {
  const mk = (codes) => {
    const writes = [];
    const q = (data) => { const o = { select: () => o, eq: () => o, in: () => o, maybeSingle: async () => ({ data }), then: (r) => r({ data }) }; return o; };
    return { writes, from: (t) => t === "settings" ? q({ value: codes }) : t === "his_visit_cache" ? q([{ vn: "V9", hn: "000000790" }]) : t === "hb_vaccines" ? { select: () => q([]), upsert: async (rows, opt) => { writes.push({ rows, opt }); return { error: null }; } } : q([]) };
  };
  const drugs = [{ vn: "V9", icode: "7", drug_name: "X", qty: 1, unit: "VIAL", usage_text: null, visit_date: "2026-12-16" }, { vn: "V9", icode: "8", drug_name: "Y", qty: 1, unit: "TAB", usage_text: null, visit_date: "2026-12-16" }];
  assert.equal(await cache.syncClinicVaccines(mk([]), drugs), 0);
  const db = mk([{ icode: "7", name: "VACCINE A" }]);
  assert.equal(await cache.syncClinicVaccines(db, drugs), 1);
  assert.deepEqual(db.writes[0].rows[0], { subject: "hn:000000790", name: "VACCINE A", dose_no: 1, given_on: "2026-12-16", source: "clinic", vn: "V9", icode: "7", created_by: "iservice" });
  assert.deepEqual(db.writes[0].opt, { onConflict: "vn,icode", ignoreDuplicates: true });
});

test("ข้อความค่าที่วัดใน visit · ดึงย้อนหลังและวัคซีนต่อสายใน edge function · migration 084", () => {
  if (staff) {
    assert.equal(staff.clinicVitalsText({ bps: 147, bpd: 71, bw: 74, bmi: 28.9, temp: 36.3 }), "ความดัน 147/71 · น้ำหนัก 74 กก. · BMI 28.9 · อุณหภูมิ 36.3 °C");
    assert.equal(staff.clinicVitalsText({}), null);
  }
  const fn = readFileSync("supabase/functions/iservice/index.ts", "utf8");
  assert.match(fn, /await saveVisits\(admin, visits\); \/\/ เติมความดัน/, "backfill เติมค่าที่วัดย้อนหลัง");
  assert.match(fn, /syncClinicVaccines\(admin, drugRows\)/);
  assert.match(fn, /syncClinicVaccines\(admin, d\)/);
  const sql = readFileSync("supabase/migrations/084_health_book_clinic_vitals.sql", "utf8");
  for (const c of ["bps smallint", "bpd smallint", "temp numeric", "bw numeric", "bmi numeric", "hb_vitals (vn, kind)", "hb_vaccines (vn, icode)"]) assert.ok(sql.includes(c), c);
});
