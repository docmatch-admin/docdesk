// ดึงผลแล็บเก่ารายคนจากสมุดสุขภาพ: npm test
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const { oldLabMatch } = await import("../src/lib/lab-results-rules.ts");
const old = await import("../src/lib/lab-old-import.ts");
const bml = await import("../src/lib/bml-client.ts");
const route = await import("../src/app/api/lab-results/old/route.ts");
const realFetch = globalThis.fetch;
const HN = "000004444";
let pages, pushes, pdfs;
const it = (id, day, x = {}) => ({ id, ln: "26100001", location_hn: "4444", location_hn_extraction_status: "ok", patient_name: "นาย กิตติ ทดสอบ", order_datetime: `${day}T11:00:00`, status: "completed", current_version_number: 1, ...x });

beforeEach(() => {
  resetDb({ patients: [{ hn: HN, full_name: "กิตติ ทดสอบ" }], his_visit_cache: [{ vn: "1", hn: HN, visit_date: "2026-09-26", patient_name: "นาย กิตติ ทดสอบ" }, { vn: "2", hn: HN, visit_date: "2026-10-20", patient_name: "นาย กิตติ ทดสอบ" }],
    lab_results: [], lab_result_values: [], settings: [], staff: [{ id: "agent", role: "agent", active: true, display_name: "เอ", must_change_password: false }] });
  state.currentUser = { id: "agent", email: "a@test" };
  process.env.BML_USERNAME = "c"; process.env.BML_PASSWORD = "p";
  bml.resetBmlSession(); pushes = 0; pdfs = 0;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/api/login")) return new Response("{}", { headers: { "set-cookie": "s=1" } });
    if (u.includes("/api/labs?")) {
      const cid = new URL(u).searchParams.get("cursor_id");
      const i = cid ? pages.findIndex((p) => String(p.at(-1).id) === cid) + 1 : 0;
      const items = pages[i], more = i < pages.length - 1;
      return Response.json({ items, has_more: more, next_cursor: more ? { cursor_value: items.at(-1).order_datetime, cursor_id: String(items.at(-1).id) } : null });
    }
    if (u.endsWith("/pdf")) { pdfs++; return new Response(Buffer.from("%PDF-1.4 x"), { headers: { "content-type": "application/pdf" } }); }
    pushes++; return Response.json({});
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

test("กติกาจับคู่ผลเก่า", () => {
  const days = ["2026-09-26"];
  assert.equal(oldLabMatch(it("1", "2026-09-26"), HN, "same", days), "hn");
  assert.equal(oldLabMatch(it("1", "2026-09-26"), HN, "diff", days), "name_diff");
  assert.equal(oldLabMatch(it("1", "2026-09-26", { location_hn: "555" }), HN, "same", days), null, "HN อื่น แม้ชื่อเหมือน");
  const noHn = { location_hn: null, location_hn_extraction_status: "failed" };
  assert.equal(oldLabMatch(it("1", "2026-09-26", noHn), HN, "same", days), "name");
  assert.equal(oldLabMatch(it("1", "2026-09-27", noHn), HN, "same", days), "name");
  assert.equal(oldLabMatch(it("1", "2026-09-30", noHn), HN, "same", days), null, "ชื่อตรงแต่ไม่ใช่วันที่มา");
  assert.equal(oldLabMatch(it("1", "2026-09-26", noHn), HN, "unknown", days), null);
});

test("ไล่หลายหน้า เก็บเฉพาะของคนนี้ · ยังไม่ผูกคนไข้จนอ่านค่า · ไม่ส่ง LINE · กดซ้ำไม่ซ้ำ", async () => {
  pages = [[it("9", "2026-12-20", { ln: "26150000" }), it("8", "2026-11-01", { location_hn: "777", patient_name: "คนอื่น" })], [it("7", "2026-09-26"), it("6", "2026-09-26", { patient_name: "สมหญิง รักดี" })], [it("5", "2026-08-01")], [it("4", "2026-07-01")]];
  const s = await old.scanOldLabs("4444", null);
  assert.equal(s.ids.length, 2, "26/09 และ 01/08 (หน้าที่ข้ามวันแรก)");
  assert.deepEqual(s.nameDiff, ["2026-09-26"]);
  assert.equal(s.next, null);
  const rows = state.tables.lab_results;
  assert.ok(rows.every((r) => r.patient_id === null && r.notify_status === "skipped" && r.pdf_path));
  assert.ok(!rows.some((r) => r.bml_id === "9"), "ผลใหม่ปล่อยให้รอบปกติ");

  let seen = "unset";
  const f = await old.finishOldLab(s.ids[0], "4444", "agent", { download: async () => { seen = state.tables.lab_results.find((r) => r.id === s.ids[0]).patient_id; return Buffer.from("%PDF"); } });
  assert.equal(seen, null, "อ่านค่าก่อนผูก");
  assert.equal(f.values, "failed");
  const row = rows.find((r) => r.id === s.ids[0]);
  assert.deepEqual([row.patient_id, row.match_status, row.notify_status], [HN, "matched", "skipped"]);
  await assert.rejects(() => old.finishOldLab(s.ids[1], "555", "agent"), /ไม่ใช่ของคนไข้คนนี้/);

  const n = pdfs, again = await old.scanOldLabs("4444", null);
  assert.deepEqual([again.already, again.ids, pdfs], [1, [s.ids[1]], n]);
  assert.equal(pushes, 0);
});

test("ค่าที่อ่านแล้ว: HN ตรงขึ้นสมุดเลย", async () => {
  pages = [[it("7", "2026-09-26")]];
  const s = await old.scanOldLabs(HN, null);
  Object.assign(state.tables.lab_results[0], { values_status: "review", values_error: "ยังไม่ได้จับคู่คนไข้" });
  assert.equal((await old.finishOldLab(s.ids[0], HN, "agent")).values, "done");
  assert.equal(state.tables.lab_results[0].values_error, null);
});

test("route: ต้องเข้าสู่ระบบ", async () => {
  state.currentUser = null;
  const r = await route.POST(new Request("http://x", { method: "POST", body: JSON.stringify({ action: "scan", hn: "4444" }) }));
  assert.equal(r.status, 401);
});
