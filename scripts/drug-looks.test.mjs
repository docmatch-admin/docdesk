// รูป/สียาจริง: ไม่เดาสี · เปลี่ยนยี่ห้อแล้วคนได้ล็อตเก่ายังเห็นเดิม · แคปซูลจากหน่วย iService · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const R = await import("../src/lib/drug-look-rules.ts");
const S = await import("../src/lib/drug-looks.ts");
const { pillShape, pillAmount, doseWords } = await import("../src/lib/home-looks-rules.ts");
const { toEnglish } = await import("../src/lib/health-i18n.ts");
const white = { shape: "round", c1: "white", c2: null }, yellow = { shape: "oval", c1: "yellow", c2: null };

beforeEach(() => resetDb({ hb_drug_looks: [], his_visit_drug_cache: [{ vn: "V1", icode: "A", unit: "CAP" }, { vn: "V2", icode: "B", unit: "TAB" }] }));

test("ยังไม่ตั้ง = ไม่มีสี · แคปซูลรู้จากหน่วยแม้วิธีกินเขียนว่าเม็ด", async () => {
  const f = await S.facesOf([{ id: "1", icode: "A", vn: "V1", start_date: "2027-01-01" }, { id: "2", icode: "B", vn: "V2", start_date: "2027-01-01" }, { id: "3", icode: null, start_date: "2027-01-01" }]);
  assert.deepEqual(f.get("1"), { look: null, unit: "capsule" });
  assert.deepEqual(f.get("2"), { look: null, unit: null });
  assert.equal(f.has("3"), false);
  assert.equal(pillShape("AMOXICILLIN 500 MG", "1 เม็ด", "capsule"), "capsule");
});
test("เปลี่ยนยี่ห้อ: ยาที่จ่ายก่อนวันเปลี่ยนเห็นสีเดิม ยาที่จ่ายก่อนตั้งครั้งแรกไม่เดา", async () => {
  await S.saveLook("B", "2026-12-10", white, "s"); await S.saveLook("B", "2027-01-05", yellow, "s");
  const day = (d) => S.facesOf([{ id: "x", icode: "B", vn: "V2", start_date: d }]).then((m) => m.get("x").look);
  assert.equal(await day("2026-12-01"), null);
  assert.deepEqual(await day("2027-01-04"), white);
  assert.deepEqual(await day("2027-01-05"), yellow);
});
test("ตั้งซ้ำเหมือนเดิมไม่เพิ่มแถว · วันเดิมแก้ทับ · ลบได้ · ค่าแปลกไม่รับ", async () => {
  await S.saveLook("B", "2026-12-10", white, "s"); await S.saveLook("B", "2026-12-20", white, "s");
  assert.equal(state.tables.hb_drug_looks.length, 1);
  await S.saveLook("B", "2026-12-10", yellow, "s");
  assert.equal(state.tables.hb_drug_looks.length, 1); assert.equal(state.tables.hb_drug_looks[0].color1, "yellow");
  await S.saveLook("B", "2026-12-10", null, "s");
  assert.equal(state.tables.hb_drug_looks.length, 0);
  await assert.rejects(() => S.saveLook("B", "2026-12-10", { shape: "star", c1: "white" }, "s"));
  await assert.rejects(() => S.saveLook("B", "x", white, "s"));
});
test("ข้อความ: สีที่ 2 เฉพาะแคปซูล · อังกฤษ", () => {
  assert.equal(R.lookText(R.parseLook({ shape: "capsule", c1: "red", c2: "pink" })), "แคปซูล สีแดง-ชมพู");
  assert.equal(R.parseLook({ shape: "round", c1: "red", c2: "pink" }).c2, null);
  assert.equal(R.parseLook({ shape: "round", c1: "toString" }), null);
  assert.equal(toEnglish("เม็ดกลม สีเหลือง"), "Round tablet, yellow");
  assert.equal(toEnglish("แคปซูล สีแดง-ชมพู"), "Capsule, red/pink");
});
test("จำนวนเม็ดต่อครั้งจากขนาดยา: ครึ่ง เศษ เม็ดครึ่ง · อ่านไม่ได้หรือเศษที่วาดไม่ได้ = 1", () => {
  const cases = { "ครึ่งเม็ด": 0.5, "ครึ่ง เม็ด": 0.5, "1/2 เม็ด": 0.5, "½ เม็ด": 0.5, "0.5 เม็ด": 0.5, "1/4 เม็ด": 0.25, "3/4 เม็ด": 0.75, "1 เม็ดครึ่ง": 1.5, "1 ครึ่ง เม็ด": 1.5, "1 1/2 เม็ด": 1.5, "1½ เม็ด": 1.5, "1.5 เม็ด": 1.5, "1 เม็ด": 1, "2 เม็ด": 2, "3 เม็ด": 3, "1-2 เม็ด": 1, "1/3 เม็ด": 1, "": 1 };
  for (const [d, n] of Object.entries(cases)) assert.equal(pillAmount(d), n, d);
  assert.equal(doseWords("1/2 เม็ด"), "ครึ่งเม็ด"); assert.equal(doseWords("11/2 เม็ด"), "11/2 เม็ด"); assert.equal(doseWords("1 เม็ด"), "1 เม็ด");
});
test("รูปตามชนิดยา: หน่วยจริงในทะเบียนยา · น้ำยาพ่นฝอยไม่ใช่กระบอกพ่น · ซองที่กินเป็นเม็ดเป็นเม็ด", () => {
  const cases = [
    ["ACYCLOVIR CREAM 5 G", "ทาบางๆ", "TUBE", "tube"], ["CHLORAMPHENICOL EYE OINT 5 G", "หยอดตา", "TUBE", "tube"], ["CLOTRIMAZOLE CREAM 1G", null, "JAR", "jar"], ["UREA CREAM 10%", null, "\u0e3a\u0e3aJAR", "jar"],
    ["ORS POWDER 3.3 G", "1 ซอง", "SACHET", "sachet"], ["ACETYLCYSETEINE (MYSOVEN) 100MG", "1 ซอง", "SAC", "sachet"], ["VITA-C ORANGE", "1 เม็ด", "SAC", "tablet"],
    ["SALBUTAMOL INHALER 200 DOSE", "พ่น 2 ครั้ง", "BOT", "inhaler"], ["VENTOLIN SOLUTION 20 ML", "พ่น", "BOT", "bottle"], ["BERODUAL 20 ML", "พ่น", "BOT", "bottle"], ["AMOGIN-GEL", "1 ช้อนโต๊ะ", "BOT", "bottle"],
    ["HISTA-OPH 10 ML", "1-2 หยด", "BOT", "drop"], ["CALAMINE LOTION 60 ML", "ทา", "BOT", "bottle"], ["TA CREAM 0.1%", null, null, "tube"], ["OMEPRAZOLE 20 MG", "1 เม็ด", "CAP", "capsule"],
  ];
  for (const [n, d, u, want] of cases) assert.equal(pillShape(n, d, R.unitKind(u)), want, n);
});
test("ขีดกลาง: วาดเฉพาะที่ติ๊ก · แคปซูลไม่มี · เก็บแล้วอ่านกลับได้", async () => {
  await S.saveLook("B", "2026-12-10", { ...white, scored: true }, "s");
  assert.equal(state.tables.hb_drug_looks[0].scored, true);
  const f = await S.facesOf([{ id: "x", icode: "B", vn: "V2", start_date: "2026-12-10" }]);
  assert.equal(f.get("x").look.scored, true);
  await S.saveLook("B", "2026-12-10", white, "s");
  assert.equal(state.tables.hb_drug_looks[0].scored, false);
  assert.equal(R.parseLook({ shape: "capsule", c1: "red", scored: true }).scored, undefined);
  assert.equal(R.lookText({ ...white, scored: true }), "เม็ดกลม สีขาว มีขีดกลาง");
  assert.equal(toEnglish("เม็ดกลม สีขาว มีขีดกลาง"), "Round tablet, white, with a score line");
});
