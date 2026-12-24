// ขั้นที่ 5: อ่านค่าผลแล็บจากภาพ PDF → สมุดสุขภาพ (เจ้าหน้าที่แก้ไขได้)
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import sharp from "sharp";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const rules = await import("../src/lib/lab-values-rules.ts");
const store = await import("../src/lib/lab-values-store.ts");

test("parseNumber / flag / level", () => {
  assert.equal(rules.parseNumber("6.7"), 6.7);
  assert.equal(rules.parseNumber("1,200"), 1200);
  assert.equal(rules.parseNumber("5-10"), null);
  assert.equal(rules.parseNumber("< 0.5"), null);
  assert.equal(rules.normalizeFlag("h"), "H");
  assert.equal(rules.normalizeFlag("x"), null);
  assert.equal(rules.levelOf({ value_text: "11", value_num: 11, flag: "H", ref_text: "4-10" }), "high");
  assert.equal(rules.levelOf({ value_text: "3", value_num: 3, flag: "L", ref_text: "4-10" }), "low");
  assert.equal(rules.levelOf({ value_text: "6", value_num: 6, flag: null, ref_text: "4-10" }), "ok");
  assert.equal(rules.levelOf({ value_text: "3+", value_num: null, flag: null, ref_text: "Negative" }), "abn");
  assert.equal(rules.levelOf({ value_text: "Negative", value_num: null, flag: null, ref_text: "negative" }), "ok");
  assert.equal(rules.levelOf({ value_text: "Yellow", value_num: null, flag: null, ref_text: null }), "ok");
});

test("parseModelRows: ตัดแถวไม่มีชื่อ/ผล · ไม่รับชื่อคนไข้ · จำกัดจำนวน", () => {
  const rows = rules.parseModelRows({ results: [{ name: " WBC ", result: "6.7", flag: "", ref: "4.0 - 10.0", unit: "10^3/uL", section: "HEMATOLOGY" }, { name: "", result: "1" }, { name: "x", result: "" }, null] }, 2);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].name, rows[0].value_num, rows[0].page, rows[0].flag], ["WBC", 6.7, 2, null]);
  assert.deepEqual(rules.parseModelRows("bad", 1), []);
  assert.equal(rules.parseModelRows({ results: Array.from({ length: 400 }, (_, i) => ({ name: `t${i}`, result: "1" })) }, 1).length, 150);
});

test("โรคติดเชื้อ: ขึ้นสมุดได้แต่ไม่ดูแนวโน้ม", () => {
  for (const n of ["VDRL", "Anti-HIV", "HBs Ag", "Anti HBs", "HCV Ab", "Chlamydia"]) assert.ok(rules.isStdTest(n), n);
  for (const n of ["Glucose", "WBC", "Creatinine"]) assert.ok(!rules.isStdTest(n), n);
  assert.ok(rules.trendable({ name: "WBC", value_num: 6 }));
  assert.ok(!rules.trendable({ name: "Anti-HIV", value_num: 0.2 }));
  assert.ok(!rules.trendable({ name: "WBC", value_num: null }));
});

test("HN/ชื่อ: ตัดศูนย์นำหน้า · ชื่อต่างต้องรอตรวจ", () => {
  assert.ok(rules.hnSame("790", "000000790"));
  assert.ok(!rules.hnSame("791", "000000790"));
  assert.ok(!rules.hnSame("", ""));
  assert.equal(rules.nameCheck("น.ส. สมหญิง ใจดี", "สมหญิง ใจดี"), "same");
  assert.equal(rules.nameCheck("สมชาย ใจดี", "สมหญิง รักดี"), "diff");
  assert.equal(rules.nameCheck(null, "สมหญิง"), "unknown");
  assert.ok(rules.autoApprove({ patientId: "000000790", locationHn: "790", hnStatus: "ok", labName: null, ourName: "x" }).ok);
  assert.ok(!rules.autoApprove({ patientId: null, locationHn: null, hnStatus: null, labName: null, ourName: null }).ok);
  assert.ok(!rules.autoApprove({ patientId: "000000790", locationHn: "791", hnStatus: "ok", labName: null, ourName: null }).ok);
  assert.ok(!rules.autoApprove({ patientId: "000000790", locationHn: null, hnStatus: "failed", labName: null, ourName: null }).ok);
});

test("maskRect: เฉพาะสัดส่วนหน้าของแบบฟอร์ม · ปิดมุมขวาบน", () => {
  const r = rules.maskRect(765, 1082);
  assert.ok(r && r.left < 765 * 0.5 && r.top < 30 && r.left + r.width >= 765 * 0.97 && r.top + r.height > 1082 * 0.16);
  assert.equal(rules.maskRect(1000, 1000), null);
  assert.equal(rules.maskRect(300, 420), null);
});

const jpeg = async () => sharp({ create: { width: 765, height: 1082, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
const fakePdf = (jpgs) => Buffer.concat([Buffer.from("%PDF-1.4\n"), ...jpgs.flatMap((j, i) => [Buffer.from(`${i + 1} 0 obj\n<</Filter/DCTDecode>>\nstream\r\n`), j, Buffer.from("\r\nendstream\nendobj\n")])]);

test("extractJpegs: ดึงภาพทุกหน้าตามลำดับ", async () => {
  const a = await jpeg(), b = await sharp({ create: { width: 765, height: 1082, channels: 3, background: "#eeeeee" } }).jpeg().toBuffer();
  const out = rules.extractJpegs(fakePdf([a, b]));
  assert.equal(out.length, 2);
  assert.ok(out[0].equals(a) && out[1].equals(b));
  assert.equal(rules.extractJpegs(Buffer.from("%PDF-1.4 no images")).length, 0);
});

test("maskedPage: พิกเซลมุมขวาบนเป็นสีดำ ส่วนอื่นยังขาว", async () => {
  const m = await store.maskedPage(await jpeg());
  const { data, info } = await sharp(m).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => data[(Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels];
  assert.ok(px(0.7, 0.08) < 30, "กรอบชื่อ/HN ถูกปิด");
  assert.ok(px(0.2, 0.5) > 225, "ตารางผลไม่ถูกปิด");
  assert.equal(await store.maskedPage(await sharp({ create: { width: 800, height: 800, channels: 3, background: "#fff" } }).jpeg().toBuffer()), null);
});

test("maskedPage: ภาพที่มี EXIF orientation (กว้าง/สูงสลับ) ก็ปิดกรอบได้ ไม่ error", async () => {
  // เก็บเป็นภาพตะแคง 1082x765 + orientation 6 → หลังหมุนเป็น 765x1082
  const rotated = await sharp({ create: { width: 1082, height: 765, channels: 3, background: "#ffffff" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const m = await store.maskedPage(rotated);
  assert.ok(m);
  const { data, info } = await sharp(m).raw().toBuffer({ resolveWithObject: true });
  assert.ok(info.height > info.width);
  assert.ok(data[(Math.floor(0.08 * info.height) * info.width + Math.floor(0.7 * info.width)) * info.channels] < 30);
});

test("maskedPage: สแกนความละเอียดสูง (กว้าง 3309) ไม่ error และแถบดำยังอยู่ตำแหน่งเดิม", async () => {
  const big = await sharp({ create: { width: 3309, height: 4676, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
  const m = await store.maskedPage(big);
  const { data, info } = await sharp(m).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 1500);
  const px = (x, y) => data[(Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels];
  assert.ok(px(0.7, 0.08) < 30);
  assert.ok(px(0.2, 0.5) > 225);
});

test("levelOf: ค่าอ้างอิง '-' ไม่นับเป็นเกณฑ์ · Turbid/3+ ที่ต่างจากเกณฑ์ = ผิดปกติ", () => {
  assert.equal(rules.levelOf({ value_text: "1+", value_num: null, flag: null, ref_text: "-" }), "ok");
  assert.equal(rules.levelOf({ value_text: "Turbid", value_num: null, flag: null, ref_text: "Clear" }), "abn");
  assert.equal(rules.levelOf({ value_text: "3+", value_num: null, flag: null, ref_text: "Negative" }), "abn");
});

test("cron: อ่านค่าอัตโนมัติปิดเป็นค่าเริ่มต้น เปิดเมื่อ settings lab_values_auto = true", async () => {
  resetDb({ settings: [] });
  assert.equal(await store.labValuesAutoOn(), false);
  state.tables.settings.push({ key: "lab_values_auto", value: true });
  assert.equal(await store.labValuesAutoOn(), true);
});

const RID = "11111111-1111-1111-1111-111111111111";
const base = (extra = {}) => ({ id: RID, patient_id: "000000790", location_hn: "790", hn_extraction_status: "ok", patient_name: "นาย ทดสอบ ระบบ", pdf_path: "1/v1.pdf", pdf_version: 1, version_number: 1, order_datetime: "2026-12-10T09:00:00+07:00", values_status: null, ...extra });
const model = (calls) => async (b64) => { calls.push(b64); return { json: { results: [{ section: "HEMATOLOGY", name: "WBC", result: "11.2", flag: "H", ref: "4.0 - 10.0", unit: "10^3/uL" }, { section: "IMMUNOLOGY", name: "VDRL", result: "Non Reactive", ref: "Non Reactive" }] }, model: "m", input: 1, output: 1 }; };
let pdf;
beforeEach(async () => { pdf = fakePdf([await jpeg()]); });

test("อ่านค่า: HN/ชื่อตรง → done และบันทึกค่า · ภาพที่ส่งไม่ใช่ภาพต้นฉบับ", async () => {
  resetDb({ lab_results: [base()], lab_result_values: [], patients: [{ hn: "000000790", full_name: "ทดสอบ ระบบ" }] });
  const calls = [];
  const r = await store.extractLabValues(RID, { download: async () => pdf, vision: model(calls) });
  assert.deepEqual([r.status, r.count], ["done", 2]);
  assert.equal(calls.length, 1);
  assert.notEqual(calls[0], (await jpeg()).toString("base64"), "ส่งภาพที่ปิดกรอบชื่อแล้ว");
  assert.equal(state.tables.lab_results[0].values_status, "done");
  assert.equal(state.tables.lab_result_values.length, 2);
  assert.equal(state.tables.lab_result_values[0].value_num, 11.2);
});

test("อ่านค่า: HN จากแล็บไม่ตรง → review (ไม่ขึ้นสมุด)", async () => {
  resetDb({ lab_results: [base({ location_hn: "999" })], lab_result_values: [], patients: [{ hn: "000000790", full_name: "ทดสอบ ระบบ" }] });
  const r = await store.extractLabValues(RID, { download: async () => pdf, vision: model([]) });
  assert.equal(r.status, "review");
  assert.equal(state.tables.lab_results[0].values_status, "review");
});

test("อ่านค่า: ไฟล์ไม่ใช่ภาพ/โมเดลพัง → failed พร้อมเหตุผล ไม่ throw", async () => {
  resetDb({ lab_results: [base()], lab_result_values: [], patients: [] });
  let r = await store.extractLabValues(RID, { download: async () => Buffer.from("%PDF text only"), vision: model([]) });
  assert.equal(r.status, "failed");
  r = await store.extractLabValues(RID, { download: async () => pdf, vision: async () => { throw new Error("boom"); } });
  assert.equal(r.status, "failed");
  assert.match(state.tables.lab_results[0].values_error, /boom/);
});

test("อ่านใหม่แทนค่าเดิม · processPending อ่านเฉพาะที่ยังไม่เคยอ่าน และเฉพาะคนที่มีสมุด (ผูก LINE)", async () => {
  resetDb({ lab_results: [base(), base({ id: "22222222-2222-2222-2222-222222222222", values_status: "done", values_version: 1 }), base({ id: "33333333-3333-3333-3333-333333333333", patient_id: "000000791" })], lab_result_values: [], patients: [{ hn: "000000790", full_name: "ทดสอบ ระบบ" }], patient_links: [] });
  const calls = [];
  assert.equal((await store.processPendingLabValues(5, { download: async () => pdf, vision: model(calls) })).tried, 0, "ไม่มีสมุด = ไม่อ่าน (ไม่เสียค่า AI)");
  assert.equal(calls.length, 0);
  state.tables.patient_links.push({ conversation_id: "c1", hn: "790" });
  const out = await store.processPendingLabValues(5, { download: async () => pdf, vision: model(calls) });
  assert.equal(out.tried, 1, "ผูกแล้ว (HN ไม่มีศูนย์นำหน้าก็ตรง) · 000000791 ไม่มีสมุด ไม่อ่าน");
  await store.extractLabValues(RID, { download: async () => pdf, vision: model(calls) });
  assert.equal(state.tables.lab_result_values.filter((v) => v.result_id === RID).length, 2, "ไม่ซ้ำ");
});

test("เจ้าหน้าที่แก้/เพิ่ม/ลบ/ยืนยัน", async () => {
  resetDb({ lab_results: [base({ values_status: "review" })], lab_result_values: [], patients: [{ hn: "000000790", full_name: "ทดสอบ ระบบ" }] });
  await store.extractLabValues(RID, { download: async () => pdf, vision: model([]) });
  await store.approveLabValues(RID);
  assert.equal(state.tables.lab_results[0].values_status, "done");
  const wbc = state.tables.lab_result_values.find((v) => v.name === "WBC");
  let d = await store.editLabValue("staff-1", RID, wbc.id, { value: "9.1", flag: "" });
  assert.equal(d.values.find((v) => v.name === "WBC").level, "ok");
  assert.ok(d.values.find((v) => v.name === "WBC").edited);
  await assert.rejects(() => store.editLabValue("s", RID, wbc.id, { flag: "ZZ" }), /เครื่องหมาย/);
  await assert.rejects(() => store.editLabValue("s", RID, wbc.id, { value: "" }), /ค่าผล/);
  d = await store.addLabValue("staff-1", RID, { name: "Glucose", value: "130", unit: "mg/dL", flag: "H" });
  assert.equal(d.values.length, 3);
  d = await store.deleteLabValue(RID, wbc.id);
  assert.equal(d.values.length, 2);
  d = await store.hideLabValues(RID);
  assert.equal(d.status, "review");
});

test("คนไข้: เห็นเฉพาะที่ done · ค่าครั้งก่อนเฉพาะตัวเลขที่ไม่ใช่โรคติดเชื้อ · watch ไม่นับโรคติดเชื้อ", async () => {
  const OLD = "33333333-3333-3333-3333-333333333333";
  resetDb({
    lab_results: [base({ values_status: "done" }), base({ id: OLD, order_datetime: "2026-06-01T09:00:00+07:00", values_status: "done" })],
    lab_result_values: [
      { id: "a", result_id: RID, page: 1, sort: 0, name: "WBC", value_text: "11.2", value_num: 11.2, flag: "H", ref_text: "4-10", unit: "u", section: "HEMATOLOGY" },
      { id: "b", result_id: RID, page: 1, sort: 1, name: "VDRL", value_text: "Reactive", value_num: null, flag: null, ref_text: "Non Reactive", unit: null, section: "IMMUNOLOGY" },
      { id: "c", result_id: OLD, page: 1, sort: 0, name: "WBC", value_text: "7.0", value_num: 7, flag: null, ref_text: "4-10", unit: "u", section: "HEMATOLOGY" },
    ],
  });
  const v = await store.patientLabValues(RID, "000000790", "2026-12-10");
  assert.equal(v.length, 2);
  assert.deepEqual(v[0].prev, [{ date: "2026-06-01", text: "7.0" }]);
  assert.deepEqual([v[1].level, v[1].std, v[1].prev.length], ["abn", true, 0]);
  assert.equal((await store.watchCount(RID)).n, 2, "โรคติดเชื้อที่ผิดปกติ (VDRL) นับในหน้าแรกด้วย (ผลที่พักให้แพทย์แจ้งไม่นับ)");
  state.tables.lab_results[0].values_status = "review";
  assert.deepEqual(await store.patientLabValues(RID, "000000790", null), []);
  assert.equal((await store.watchCount(RID)).n, 0);
});

// ---------------------------------------------------------------------------
// แนวโน้ม (กราฟ)
// ---------------------------------------------------------------------------
function trendDb() {
  const res = (id, d) => ({ id, patient_id: "000000790", order_datetime: d, created_at: d, values_status: "done" });
  const v = (rid, name, num, over = {}) => ({ id: `${rid}-${name}`, result_id: rid, page: 1, sort: 1, name, value_text: String(num), value_num: num, flag: null, ref_text: "70 - 100", unit: "mg/dL", ...over });
  resetDb({
    lab_results: [res("r1", "2026-06-01T08:00:00Z"), res("r2", "2026-09-01T08:00:00Z"), res("r3", "2026-12-01T08:00:00Z")],
    lab_result_values: [
      v("r1", "Glucose", 90), v("r2", "Glucose", 118, { flag: "H" }), v("r3", "Glucose", 131, { flag: "H" }),
      v("r1", "Creatinine", 0.8, { ref_text: "0.6 - 1.2", unit: "mg/dL" }), v("r3", "Creatinine", 0.9, { ref_text: "0.6 - 1.2", unit: "mg/dL" }),
      v("r3", "VDRL", 0, { flag: "R", ref_text: "Non reactive", unit: "" }), v("r1", "VDRL", 0, { unit: "" }),
      v("r3", "Glucose", 5, { id: "u", unit: "mg/dL (urine)" }),
    ],
  });
}

test("labTrend: เรียงเวลา · ตัวเลขเท่านั้น · หน่วยตรงกัน · โรคติดเชื้อไม่มีกราฟ", async () => {
  trendDb();
  const t = await store.labTrend("000000790", "Glucose", "mg/dL");
  assert.deepEqual(t.points.map((p) => p.value), [90, 118, 131]);
  assert.deepEqual(t.points.map((p) => p.level), ["ok", "high", "high"]);
  assert.equal(t.ref, "70 - 100");
  await assert.rejects(() => store.labTrend("000000790", "VDRL", ""), /ไม่พบ/);
  assert.equal((await store.labTrend("999", "Glucose", "mg/dL")).points.length, 0);
});

test("homeTrends: เฉพาะค่าผิดปกติที่มี ≥2 ครั้ง · ไม่เอาค่าปกติ/โรคติดเชื้อ · ไม่มีผล = ว่าง", async () => {
  trendDb();
  const h = await store.homeTrends("000000790");
  assert.deepEqual(h.map((x) => x.name), ["Glucose"]);
  assert.deepEqual(h[0].series, [90, 118, 131]);
  resetDb({ lab_results: [], lab_result_values: [] });
  assert.deepEqual(await store.homeTrends("000000790"), []);
});

test("abnormalValues: เฉพาะผิดปกติ รวมโรคติดเชื้อ · ต้องอ่านค่าเสร็จแล้ว", async () => {
  trendDb();
  const a = await store.abnormalValues("r3");
  assert.deepEqual(a.map((x) => x.name), a.map((x) => x.name).filter((n) => n === "Glucose" || n === "VDRL"));
  assert.ok(a.every((x) => x.level !== "ok"));
  state.tables.lab_results.find((r) => r.id === "r3").values_status = "review";
  assert.deepEqual(await store.abnormalValues("r3"), []);
});

test("4 ระดับ: สูงมาก (HH หรือ ≥1.5 เท่าค่าบน) · สูง · ต่ำ · ไม่มีป้ายเทียบช่วงเอง", () => {
  const L = (value_num, flag, ref_text = "70 - 100") => rules.levelOf({ value_text: String(value_num), value_num, flag, ref_text });
  assert.equal(L(120, "H"), "high");
  assert.equal(L(150, "H"), "veryHigh");
  assert.equal(L(101, "HH"), "veryHigh");
  assert.equal(L(60, "L"), "low");
  assert.equal(L(160, null), "veryHigh");
  assert.equal(L(110, null), "high");
  assert.equal(L(65, null), "low");
  assert.equal(L(80, null), "ok");
  assert.equal(L(250, null, "< 200"), "high");
});

test("พบโรค: พักผลให้แพทย์แจ้ง · หน้าแรกไม่นับ · กดแพทย์แจ้งผลแล้วเปิดผล", async () => {
  resetDb({ lab_results: [base({ values_status: "done" })], lab_result_values: [{ id: "x1", result_id: RID, page: 1, sort: 1, section: null, name: "Anti-HIV", specimen: null, method: null, value_text: "Reactive", value_num: null, flag: null, ref_text: "Non Reactive", unit: null }] });
  assert.equal(await store.refreshDoctorHold(RID), true);
  assert.equal(state.tables.lab_results[0].doctor_hold, true);
  assert.equal((await store.watchCount(RID)).n, 0);
  const v = await store.releaseDoctorHold(RID, "doc1");
  assert.equal(v.hold, true);
  assert.ok(v.released);
  assert.equal((await store.watchCount(RID)).n, 1);
});

test("labPreview: ผิดปกติแย่สุดก่อน · ไม่รวมโรคติดเชื้อ/ภูมิ ทุกกรณี · ยังไม่อ่านค่า/ผลที่พัก = null", async () => {
  const v = (name, value_text, value_num, flag, sort) => ({ id: `v${sort}`, result_id: RID, page: 1, sort, section: null, name, specimen: null, method: null, value_text, value_num, flag, ref_text: null, unit: "mg/dL", edited_at: null });
  resetDb({
    lab_results: [base({ values_status: "done" })],
    lab_result_values: [v("Glucose", "128", 128, "H", 1), v("LDL", "250", 250, "HH", 2), v("Creatinine", "0.9", 0.9, null, 3), v("Anti-HBs", "Negative", null, null, 4), v("HBsAg", "Negative", null, null, 5), v("Hb", "11", 11, "L", 6)],
  });
  const p = await store.labPreview(RID);
  assert.deepEqual(p.watch.map((w) => [w.name, w.level]), [["LDL", "veryHigh"], ["Glucose", "high"], ["Hb", "low"]]);
  assert.equal(p.ok, 1, "Anti-HBs / HBsAg ไม่นับ");
  state.tables.lab_results[0].values_status = null;
  assert.equal(await store.labPreview(RID), null);
  state.tables.lab_results[0].values_status = "done"; state.tables.lab_results[0].doctor_hold = true;
  assert.equal(await store.labPreview(RID), null);
});
