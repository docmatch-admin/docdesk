// แต้มสุขภาพ: กติกาคิดแต้ม · เพดานรายเดือน · ตั้งค่า · รหัสแลก · npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const R = await import("../src/lib/health-points-rules.ts");
const cfg = { ...R.DEFAULT_POINTS, startOn: "2027-01-01" };
const base = (o = {}) => ({ today: "2027-12-20", flags: { dm: false, htn: true }, visits: [], labs: [], appts: [], vaccines: [], selfVitals: [], ...o });
const rules = (a) => a.map((x) => x.rule);

test("ความดันในเกณฑ์: เดือนละครั้ง เฉพาะโรคเรื้อรัง · เบาหวานใช้เกณฑ์ 130/80", () => {
  const visits = [{ vn: "1", date: "2027-03-02", sys: 135, dia: 85 }, { vn: "2", date: "2027-03-20", sys: 120, dia: 70 }, { vn: "3", date: "2027-04-02", sys: 150, dia: 95 }];
  assert.deepEqual(R.computeAwards(cfg, base({ visits })).map((a) => a.ref), ["bp:2027-03"]);
  assert.equal(R.computeAwards(cfg, base({ visits })).find((a) => a.rule === "bp").earnedOn, "2027-03-02");
  assert.equal(R.computeAwards(cfg, base({ visits, flags: { dm: true, htn: true } })).find((a) => a.rule === "bp").earnedOn, "2027-03-20");
  assert.deepEqual(R.computeAwards(cfg, base({ visits, flags: { dm: false, htn: false } })), []);
});

test("ไม่ให้แต้มก่อนวันเริ่ม และไม่นับปีก่อน", () => {
  const visits = [{ vn: "1", date: "2026-12-30", sys: 120, dia: 70 }];
  assert.deepEqual(R.computeAwards(cfg, base({ today: "2027-01-05", visits })), []);
  assert.deepEqual(R.computeAwards(cfg, base({ today: "2028-02-01", visits: [{ vn: "1", date: "2027-12-30", sys: 120, dia: 70 }] })), []);
});

test("HbA1c: ตรวจ + ในเกณฑ์ + ลดลง ไตรมาสละครั้ง เฉพาะเบาหวาน", () => {
  const labs = [
    { id: "a", date: "2026-11-01", name: "HbA1c", value: 7.8 },
    { id: "b", date: "2027-02-01", name: "HbA1c", value: 6.9 },
    { id: "c", date: "2027-03-01", name: "Hemoglobin A1c", value: 6.5 },
  ];
  const a = R.computeAwards(cfg, base({ flags: { dm: true, htn: false }, labs }));
  assert.deepEqual(rules(a).sort(), ["a1c", "a1cDrop", "a1cTest"]);
  assert.equal(a.find((x) => x.rule === "a1cDrop").note, "7.8% → 6.9%");
  assert.deepEqual(R.computeAwards(cfg, base({ labs })), []);
});

test("มาตามนัด: ไม่เกิน 2 ครั้งต่อเดือน · ตรวจสุขภาพปีละครั้ง · ครบ 6 เดือน", () => {
  const appts = [
    { id: "1", date: "2027-01-05", status: "attended", purpose: "ติดตามอาการ" },
    { id: "2", date: "2027-01-12", status: "attended", purpose: "ตรวจสุขภาพประจำปี" },
    { id: "3", date: "2027-01-19", status: "attended", purpose: "เจาะเลือด" },
    { id: "4", date: "2027-04-01", status: "cancelled", purpose: "" },
    { id: "5", date: "2027-07-01", status: "attended", purpose: "" },
    { id: "6", date: "2027-08-01", status: "no_show", purpose: "" },
  ];
  const a = R.computeAwards(cfg, base({ appts }));
  assert.equal(a.filter((x) => x.rule === "appt").length, 3);
  assert.equal(a.filter((x) => x.rule === "checkup").length, 1);
  assert.deepEqual(a.filter((x) => x.rule === "appt6m").map((x) => x.ref), ["appt6m:2027-H1"]);
});

test("วัคซีน: เข็มละ · ไข้หวัดใหญ่ปีละเข็ม · ครบชุด", () => {
  const vaccines = [
    { name: "ไข้หวัดใหญ่", date: "2027-01-10", doseNo: 1, doseTotal: null, yearly: true },
    { name: "ไข้หวัดใหญ่", date: "2027-06-10", doseNo: 2, doseTotal: null, yearly: true },
    { name: "HPV", date: "2027-02-01", doseNo: 1, doseTotal: 2, yearly: false },
    { name: "HPV", date: "2027-08-01", doseNo: 2, doseTotal: 2, yearly: false },
  ];
  const a = R.computeAwards(cfg, base({ flags: { dm: false, htn: false }, vaccines }));
  assert.equal(a.filter((x) => x.rule === "vaccine").length, 3);
  assert.deepEqual(a.filter((x) => x.rule === "vaccineSet").map((x) => x.earnedOn), ["2027-08-01"]);
});

test("บันทึกเอง: 3 วันในสัปดาห์ บันทึกวันเดียวกับที่วัด (ย้อนหลังไม่นับ)", () => {
  const sv = (d, c = d) => ({ kind: "bp", measuredOn: d, createdOn: c });
  const a = R.computeAwards(cfg, base({ selfVitals: [sv("2027-03-01"), sv("2027-03-02"), sv("2027-03-03", "2027-03-05"), sv("2027-03-04")] }));
  assert.deepEqual(a.map((x) => [x.ref, x.earnedOn]), [["logBp:2027-03-01", "2027-03-04"]]);
  assert.deepEqual(R.computeAwards(cfg, base({ selfVitals: [sv("2027-03-01"), sv("2027-03-02"), sv("2027-03-03", "2027-03-05")] })), []);
});

test("เพดานรายเดือน: นับแต้มที่เจ้าหน้าที่ให้ก่อน แล้วตัดส่วนเกิน", () => {
  const aw = (ref, d, pts) => ({ rule: "a1c", ref, pts, earnedOn: d, note: null });
  const out = R.applyCap({ ...cfg, monthCap: 150 }, [aw("a", "2027-03-01", 80), aw("b", "2027-03-02", 80), aw("c", "2027-03-03", 10), aw("d", "2027-04-01", 80)], [{ earnedOn: "2027-03-01", pts: 20 }]);
  assert.deepEqual(out.map((x) => [x.ref, x.pts]), [["a", 80], ["b", 50], ["d", 80]]);
  assert.equal(R.applyCap({ ...cfg, monthCap: 0 }, [aw("a", "2027-03-01", 999)], []).length, 1);
});

test("ตั้งค่า: ค่าเพี้ยนกลับเป็นค่าเริ่มต้น · รางวัลไม่มีชื่อถูกตัด · ตรวจค่าผิด", () => {
  const c = R.normalizePoints({ monthCap: -5, pts: { bp: "abc", a1c: 50 }, rewards: [{ id: "x", name: " ลด ", off: 10, cost: 30 }, { name: "" }] });
  assert.equal(c.monthCap, R.DEFAULT_POINTS.monthCap);
  assert.equal(c.pts.bp, 30); assert.equal(c.pts.a1c, 50);
  assert.deepEqual(c.rewards, [{ id: "x", name: "ลด", off: 10, cost: 30, active: true }]);
  assert.equal(R.normalizePoints(null).rewards.length, R.DEFAULT_POINTS.rewards.length);
  assert.match(R.pointsConfigError({ rewards: [{ name: "ก", off: 0, cost: 10 }] }), /อย่างน้อย 1/);
  assert.equal(R.pointsConfigError({ startOn: "2027-01-01" }), null);
});

test("รหัสแลก: 6 ตัว ไม่มี 0 O 1 I · อายุ 30 วันแต่ไม่เกินสิ้นปี · รางวัลถัดไป", () => {
  for (let i = 0; i < 50; i++) assert.match(R.makeCode(), /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(R.normalizeCode(" hw 4k7q "), "HW4K7Q");
  assert.equal(R.codeExpiry("2027-03-01"), "2027-03-31");
  assert.equal(R.codeExpiry("2027-12-20"), "2027-12-31");
  const rw = R.DEFAULT_POINTS.rewards;
  assert.equal(R.nextReward(rw, 100).cost, 120);
  assert.equal(R.nextReward(rw, 5000).cost, 300);
});

// ---------------------------------------------------------------------------
// เก็บแต้ม/แลก กับฐานข้อมูลจำลอง
// ---------------------------------------------------------------------------
const { fake } = await import("./fakes/hooks.mjs");
const { resetDb, state } = await import(fake("admin"));
const S = await import("../src/lib/health-points.ts");
const SUB = "hn:000005077";
const NOW = Date.parse("2027-03-25T05:00:00Z");
const seed = () => resetDb({
  settings: [], hb_points: [], hb_point_codes: [], hb_point_flags: [{ subject: SUB, dm: false, htn: true }],
  his_visit_cache: [{ vn: "v1", hn: "000005077", visit_date: "2027-03-02", bps: 128, bpd: 78 }],
  his_visit_drug_cache: [], lab_results: [], lab_result_values: [], hb_vitals: [], hb_vaccines: [], appointments: [
    { id: "ap1", hn: "000005077", appoint_date: "2027-03-02", status: "attended", purpose_text: "ติดตามอาการ" },
  ],
  appointment_series: [], his_visit_vaccine_cache: [],
});

test("sync: คิดแต้มเข้าบัญชี · ต้นทางหาย แต้มหายตาม · คิดซ้ำไม่เพิ่ม", async () => {
  seed();
  await S.syncPoints(SUB, NOW);
  await S.syncPoints(SUB, NOW);
  assert.deepEqual(state.tables.hb_points.map((r) => r.rule).sort(), ["appt", "bp"]);
  assert.equal((await S.pointsBalance(SUB, NOW)).balance, 40);
  state.tables.his_visit_cache[0].bps = 150;
  await S.syncPoints(SUB, NOW);
  assert.deepEqual(state.tables.hb_points.map((r) => r.rule), ["appt"]);
});

test("แลก: หักแต้ม ได้รหัส · แต้มไม่พอแลกไม่ได้ · ยกเลิกคืนแต้ม · ใช้ได้ครั้งเดียว", async () => {
  seed();
  await S.adjustPoints(SUB, "staff", { pts: 100, reason: "ทดสอบ" }, NOW);
  await assert.rejects(S.redeemPoints(SUB, "chkS", NOW), /แต้มไม่พอ/);
  const c = await S.redeemPoints(SUB, "ekg", NOW);
  assert.match(c.code, /^[A-Z2-9]{6}$/);
  assert.equal((await S.pointsView(SUB, NOW)).balance, 140 - 120);
  const used = await S.useCode(c.code, "R-001", NOW);
  assert.equal(used.status, "used");
  assert.equal((await S.useCode(c.code, "R-001", NOW)).status, "used");
  await assert.rejects(S.useCode(c.code, "R-002", NOW), /ใช้ไปแล้ว/);
  await S.releaseCode(c.code, "R-001", NOW);
  await S.cancelCode(c.code);
  assert.equal((await S.pointsView(SUB, NOW)).balance, 140);
  await assert.rejects(S.adjustPoints(SUB, "staff", { pts: -500, reason: "x" }, NOW), /เกิน/);
});

test("รหัสหมดอายุ → คืนแต้มอัตโนมัติ", async () => {
  seed();
  await S.adjustPoints(SUB, "staff", { pts: 200, reason: "ทดสอบ" }, NOW);
  const c = await S.redeemPoints(SUB, "flu", NOW);
  state.tables.hb_point_codes[0].expires_on = "2027-03-01";
  assert.equal((await S.checkCode(c.code, NOW)).status, "expired");
  assert.equal((await S.pointsView(SUB, NOW)).balance, 240);
});
