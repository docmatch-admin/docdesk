// วิธีใช้ยาจาก EHP CiS (ส่วนขยายบนเครื่องหมอ): รับ · จับคู่กับรายการยาจาก iService · แปลงเป็นวิธีใช้ · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const X = await import("../src/lib/rx-capture.ts");
const R = await import("../src/lib/health-book-staff-rules.ts");

const NOW = Date.parse("2026-12-25T05:00:00Z"); // 12:00 เวลาไทย
const req = (token) => new Request("https://x/api/rx-capture", { headers: { authorization: `Bearer ${token}` } });

beforeEach(() => {
  resetDb({
    rx_devices: [], his_rx_usage: [],
    his_visit_cache: [
      { vn: "691225081000", hn: "000005161", visit_date: "2026-12-25", visit_time: "08:10:00" },
      { vn: "691225150000", hn: "000005161", visit_date: "2026-12-25", visit_time: "15:00:00" },
    ],
    his_visit_drug_cache: [
      { vn: "691225081000", icode: "1000804", drug_name: "IBUPROFEN 400 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-25" },
      { vn: "691225081000", icode: "1003638", drug_name: "BROMHEXINE HCI 8 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-25" },
    ],
  });
});

test("ชื่อยา CiS ตรงกับ iService (CiS ต่อท้ายด้วยหน่วย) · วันที่ พ.ศ.", () => {
  const k = X.drugKey("IBUPROFEN 400 MG TAB");
  assert.equal(X.sameDrug(k, "IBUPROFEN 400 MG", "TAB"), true);
  assert.equal(X.sameDrug(k, "IBUPROFEN 400 MG", null), true);
  assert.equal(X.sameDrug(k, "IBUPROFEN 200 MG", "TAB"), false);
  assert.equal(X.sameDrug(X.drugKey("PARACETAMOL 500 MG TAB EXTRA"), "PARACETAMOL 500 MG", "TAB"), false, "ต่อท้ายหลายคำ = คนละยา");
  assert.equal(X.cisDate("25/12/2569"), "2026-12-25");
  assert.equal(X.cisDate("31/02/2569"), null);
});

test("แปลงวิธีใช้ที่หมอสั่ง: ขนาด เวลา ก่อน/หลังอาหาร · ใช้เมื่อมีอาการ · ยาทา/หยอด · อ่านไม่ออก = เก็บข้อความ", () => {
  assert.deepEqual(R.rxPlan("#รับประทาน ครั้งละ   1   เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", "TAB"),
    { dose: "1 เม็ด", method: "รับประทาน", meal: "after", times: ["08:00", "12:00", "18:00"], prn: false, altDay: false, note: "" });
  const prn = R.rxPlan("#รับประทาน ครั้งละ 1-2 เม็ด เมื่อมีอาการปวด ทุก 4-6 ชั่วโมง", "TAB");
  assert.equal(prn.dose, "1-2 เม็ด"); assert.equal(prn.prn, true); assert.equal(prn.note, "เมื่อมีอาการปวด ทุก 4-6 ชั่วโมง");
  const eye = R.rxPlan("#หยอดตาขวา ครั้งละ 1 หยด วันละ 4 ครั้ง", "BOT");
  assert.equal(eye.method, "หยอดตาขวา"); assert.equal(eye.dose, "1 หยด"); assert.equal(eye.meal, null);
  const cream = R.rxPlan("#ทาบางๆ บริเวณที่เป็น วันละ 2 ครั้ง เช้า-เย็น", "TUBE");
  assert.equal(cream.method, "ทาบางๆ เฉพาะที่"); assert.equal(cream.dose, ""); assert.deepEqual(cream.times, ["08:00", "18:00"]);
  assert.equal(R.rxPlan("#รับประทาน ครั้งละ 1 เม็ด ก่อนนอน", "TAB").method, "รับประทาน", "รับประทาน มีคำว่า ทา ข้างใน ต้องไม่กลายเป็นยาทา");
  const odd = R.rxPlan("#ใช้ตามแพทย์สั่ง", "TAB");
  assert.deepEqual(odd.times, []); assert.equal(odd.note, "ใช้ตามแพทย์สั่ง");
});

test("รหัสเครื่อง: สร้าง (เก็บแค่ hash) · ใช้ได้ · ยกเลิกแล้วใช้ไม่ได้ · รหัสมั่ว = 401", async () => {
  const { device, token } = await X.createDevice("ห้องตรวจ 1", null);
  assert.match(token, /^rx_/);
  assert.ok(!JSON.stringify(state.tables.rx_devices).includes(token), "ไม่เก็บรหัสจริง");
  assert.equal((await X.deviceOf(req(token))).name, "ห้องตรวจ 1");
  await assert.rejects(X.deviceOf(req("rx_xxxxxxxxxxxxxxxxxxxxxxxxxxxx")), (e) => e.status === 401);
  await X.revokeDevice(device.id);
  await assert.rejects(X.deviceOf(req(token)), (e) => e.status === 401);
  await assert.rejects(X.createDevice("  ", null), (e) => e.status === 400);
});

test("รับจากส่วนขยาย → เติมวิธีใช้ให้รายการยาจาก iService · หมอแก้ = ค่าล่าสุด · หมอลบยา = ลบด้วย · visit อื่นวันเดียวกันไม่ปน", async () => {
  const { device } = await X.createDevice("ห้องตรวจ 1", null);
  const send = (items, time = "08:10") => X.captureRx(device.id, { hn: "000005161", date: "25/12/2569", time, items }, NOW);
  const r = await send([
    { name: "ค่าบริการตรวจวินิจฉัย", usage: "", qty: "1" },
    { name: "IBUPROFEN 400 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", qty: "10" },
    { name: "BROMHEXINE HCI 8 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", qty: "10" },
  ]);
  assert.equal(r.saved, 2, "ค่าบริการไม่มีวิธีใช้ ไม่เก็บ");
  assert.ok(state.tables.rx_devices[0].last_seen_at);
  let lines = await X.withRxUsage(state.tables.his_visit_drug_cache);
  assert.equal(lines[0].usage_text, "รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", "ตัด # ข้างหน้า");
  // หมอแก้วิธีใช้ แล้วลบ BROMHEXINE
  await send([{ name: "IBUPROFEN 400 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด เมื่อมีอาการปวด", qty: "10" }]);
  lines = await X.withRxUsage(state.tables.his_visit_drug_cache);
  assert.equal(lines.find((l) => l.icode === "1000804").usage_text, "รับประทาน ครั้งละ 1 เม็ด เมื่อมีอาการปวด");
  assert.equal(lines.find((l) => l.icode === "1003638").usage_text, null);
  // visit บ่ายของคนเดียวกัน: ไม่ลบของตอนเช้า และไม่เอาไปใส่ visit เช้า
  await send([{ name: "PARACETAMOL 500 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด เมื่อมีไข้", qty: "10" }], "15:00");
  state.tables.his_visit_drug_cache.push({ vn: "691225150000", icode: "1001227", drug_name: "PARACETAMOL 500 MG", qty: 10, unit: "TAB", usage_text: null, visit_date: "2026-12-25" });
  lines = await X.withRxUsage(state.tables.his_visit_drug_cache);
  assert.equal(lines.find((l) => l.icode === "1000804").usage_text, "รับประทาน ครั้งละ 1 เม็ด เมื่อมีอาการปวด");
  assert.equal(lines.find((l) => l.icode === "1001227").usage_text, "รับประทาน ครั้งละ 1 เม็ด เมื่อมีไข้");
});

test("ไม่รับข้อมูลที่ไม่ครบหรือผิดวัน", async () => {
  const { device } = await X.createDevice("ห้องตรวจ 1", null);
  await assert.rejects(X.captureRx(device.id, { date: "25/12/2569", items: [] }, NOW), (e) => e.status === 400);
  await assert.rejects(X.captureRx(device.id, { hn: "5161", date: "01/12/2569", items: [] }, NOW), (e) => e.status === 400, "เก่ากว่า 3 วัน");
  await assert.rejects(X.captureRx(device.id, { hn: "5161", date: "26/12/2569", items: [] }, NOW), (e) => e.status === 400, "วันในอนาคต");
  await X.captureRx(device.id, { hn: "5161", date: "25/12/2569", items: [{ name: "X 1 MG", usage: "#รับประทาน ครั้งละ 1 เม็ด ก่อนนอน" }] }, NOW);
  assert.equal(state.tables.his_rx_usage[0].hn, "000005161", "HN เติม 0 ให้ครบ 9 หลัก");
});

test("เตือนวันนี้ยังไม่ได้รับ: มีเครื่องแต่ยังไม่ส่งวันนี้ · ไม่มีเครื่อง = ไม่เตือน", async () => {
  assert.equal(await X.rxQuietToday(NOW), false);
  const { device } = await X.createDevice("ห้องตรวจ 1", null);
  assert.equal(await X.rxQuietToday(NOW), true);
  await X.captureRx(device.id, { hn: "5161", date: "25/12/2569", items: [] }, NOW);
  assert.equal(await X.rxQuietToday(NOW), false);
});

test("ลงสมุดให้เอง: วิธีใช้จากหมอ = ลงเลย รอพิมพ์ฉลาก · ไม่ได้รับ = รอบันทึก · หมอแก้ = แก้ตาม · เจ้าหน้าที่แก้แล้ว = ไม่ทับ · พิมพ์แล้วนับครั้ง", async () => {
  const S = await import("../src/lib/health-book-staff.ts");
  const L = await import("../src/lib/drug-label-store.ts");
  const R = await import("../src/lib/health-book-staff-rules.ts");
  Object.assign(state.tables, { hb_meds: [], hb_visit_reviews: [], hb_vaccine_reviews: [], hb_med_requests: [], hb_drug_presets: [], app_settings: [], hb_label_prints: [], hb_drug_labels: [] });
  const { device } = await X.createDevice("ห้องตรวจ 1", null);
  const send = (items) => X.captureRx(device.id, { hn: "000005161", date: "25/12/2569", time: "08:10", items }, NOW);
  const VN = "691225081000";
  const mine = () => state.tables.hb_meds.filter((m) => m.vn === VN);
  const ibu = () => mine().find((m) => m.icode === "1000804");
  const bro = () => mine().find((m) => m.icode === "1003638");
  const review = () => state.tables.hb_visit_reviews.find((r) => r.vn === VN);
  // ได้จากหมอแค่ตัวเดียว: ลงตัวนั้น · visit ยังรอบันทึก (BROMHEXINE ไม่มีวิธีใช้)
  await send([{ name: "IBUPROFEN 400 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", qty: "10" }]);
  await S.autoRecordVisits("000005161", NOW);
  assert.equal(ibu().created_by, "auto:rx");
  assert.deepEqual(ibu().times, ["08:00", "12:00", "18:00"]);
  assert.equal(ibu().end_date, "2026-12-28", "10 เม็ด วันละ 3 = 4 วัน");
  assert.equal(bro(), undefined, "ไม่มีวิธีใช้ = ไม่ลงเอง");
  assert.equal(review(), undefined, "ยังรอบันทึก");
  // ได้ครบ: รอพิมพ์ฉลาก · หมอแก้ IBUPROFEN เป็นเมื่อมีอาการ = แก้ตาม
  await send([
    { name: "IBUPROFEN 400 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด เมื่อมีอาการปวด", qty: "10" },
    { name: "BROMHEXINE HCI 8 MG TAB", usage: "#รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", qty: "10" },
  ]);
  await S.autoRecordVisits("000005161", NOW);
  assert.equal(ibu().prn, true);
  assert.deepEqual(bro().times, ["08:00", "12:00", "18:00"]);
  assert.equal(review().status, "recorded");
  let book = await S.patientBook("000005161", NOW);
  assert.equal(R.reviewLabel(book.visits.find((x) => x.vn === VN).review), "รอพิมพ์ฉลาก");
  // พิมพ์ทั้ง visit 1 ครั้ง + พิมพ์ทีละตัว 1 ครั้ง = พิมพ์แล้ว 2 ครั้ง
  await L.logLabelPrint("00000000-0000-0000-0000-000000000001", "000005161", { ids: [ibu().id, bro().id], vn: VN });
  await L.logLabelPrint("00000000-0000-0000-0000-000000000001", "000005161", { ids: [bro().id] });
  book = await S.patientBook("000005161", NOW);
  assert.equal(R.reviewLabel(book.visits.find((x) => x.vn === VN).review), "พิมพ์แล้ว 2 ครั้ง");
  // เจ้าหน้าที่แก้เองแล้ว: หมอส่งค่าใหม่ก็ไม่ทับ · หมอลบยา = เอาที่ระบบลงเองออก
  bro().staff_id = "00000000-0000-0000-0000-000000000001";
  await send([{ name: "BROMHEXINE HCI 8 MG TAB", usage: "#รับประทาน ครั้งละ 2 เม็ด วันละ 1 เวลา ก่อนนอน", qty: "10" }]);
  await S.autoRecordVisits("000005161", NOW);
  assert.deepEqual(bro().times, ["08:00", "12:00", "18:00"]);
  assert.equal(ibu().active, false);
});
