// เตือนกินยาทาง LINE: มื้อละ 1 ข้อความ ไม่ส่งซ้ำ ไม่ส่งที่กดแล้ว หยุดเมื่อโควตาเหลือน้อย · ปุ่มใช้ยาแล้ว · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const R = await import("../src/lib/med-reminder-rules.ts");
const S = await import("../src/lib/med-reminders.ts");
const { clearQuotaMemo } = await import("../src/lib/line-quota.ts");

const NOW = Date.parse("2027-01-04T05:05:00Z"); // 12:05 เวลาไทย
const DAY = "2027-01-04";
const med = (id, o = {}) => ({ id, subject: "hn:000005077", name: "METFORMIN 500 MG", dose: "1 เม็ด", times: ["08:00", "12:00"], meal: "after", start_date: "2026-12-01", end_date: null, active: true, prn: false, alt_day: false, method: "รับประทาน", remind: true, ...o });
let calls;
const quota = (used, limit = 1000) => ({ key: "line_quota_state", value: { type: "limited", limit, used, checked_at: new Date(NOW - 1000).toISOString(), month: "2027-01", exhausted_at: null } });

beforeEach(() => {
  clearQuotaMemo();
  calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response("{}", { status: 200 }); };
  resetDb({
    settings: [{ key: "health_book_reminders", value: { enabled: true } }, quota(10)],
    channels: [{ id: "line", type: "line" }],
    contacts: [
      { id: "c1", channel_id: "line", external_id: "U1", language: "th", line_unfollowed_at: null },
      { id: "c2", channel_id: "line", external_id: "U2", language: "en", line_unfollowed_at: null },
    ],
    conversations: [{ id: "v1", contact_id: "c1" }, { id: "v2", contact_id: "c2" }],
    patient_links: [
      { conversation_id: "v1", hn: "000005077", role: "patient", patient_name: "สมใจ รักดี" },
      { conversation_id: "v2", hn: "5077", role: "relative", patient_name: "สมใจ รักดี" },
      { conversation_id: "v2", hn: "000005210", role: "relative", patient_name: "ด.ช.ภูมิ รักดี" },
    ],
    hb_people: [], hb_prefs: [], hb_med_logs: [], hb_med_reminders: [], line_sends: [],
    hb_meds: [med("m1"), med("m2", { name: "AMLODIPINE 5 MG", times: ["12:00"] }), med("m3", { subject: "hn:000005210", name: "AMOXICILLIN 250 MG", times: ["12:00"] })],
  });
});
const pushes = () => calls.filter((c) => c.url.endsWith("/push"));

test("เวลาที่เตือน: ตั้งแต่ถึงเวลา ไม่เกิน 30 นาที", () => {
  assert.equal(R.slotDueNow("12:00", "11:59"), false);
  assert.equal(R.slotDueNow("12:00", "12:00"), true);
  assert.equal(R.slotDueNow("12:00", "12:29"), true);
  assert.equal(R.slotDueNow("12:00", "12:30"), false);
});

test("สวิตช์คลินิกปิด = ไม่ส่งอะไร", async () => {
  state.tables.settings[0].value = { enabled: false };
  assert.deepEqual(await S.runMedReminders(NOW), { enabled: false, sent: 0, failed: 0 });
  assert.equal(calls.length, 0);
});

test("คนไข้มีบัญชีเอง: ส่งเฉพาะบัญชีคนไข้ รวมยาทุกตัวในข้อความเดียว · ลูกที่มีแต่ญาติ ส่งบัญชีญาติ", async () => {
  const r = await S.runMedReminders(NOW);
  assert.equal(r.sent, 2);
  const by = Object.fromEntries(pushes().map((c) => [c.body.to, JSON.stringify(c.body.messages)]));
  assert.equal(pushes().every((c) => c.body.messages.length === 1), true, "1 ข้อความต่อบัญชี");
  assert.match(by.U1, /METFORMIN 500 MG/); assert.match(by.U1, /AMLODIPINE 5 MG/); assert.doesNotMatch(by.U1, /AMOXICILLIN/);
  assert.match(by.U2, /AMOXICILLIN 250 MG/); assert.doesNotMatch(by.U2, /METFORMIN/); assert.match(by.U2, /Taken/);
  const alt = pushes().map((c) => c.body.messages[0].altText).join(" ");
  assert.doesNotMatch(alt, /METFORMIN|AMOXICILLIN/, "หน้าจอล็อกไม่บอกชื่อยา");
});

test("cron รอบถัดไปไม่ส่งซ้ำ", async () => {
  await S.runMedReminders(NOW);
  const n = pushes().length;
  const r = await S.runMedReminders(NOW + 5 * 60_000);
  assert.equal(r.sent, 0); assert.equal(pushes().length, n);
});

test("กดกินไปแล้วไม่เตือนตัวนั้น · กดครบทั้งมื้อไม่ส่ง", async () => {
  state.tables.hb_med_logs.push({ id: 1, med_id: "m1", day: DAY, slot: "12:00" });
  await S.runMedReminders(NOW);
  const u1 = JSON.stringify(pushes().find((c) => c.body.to === "U1").body);
  assert.doesNotMatch(u1, /METFORMIN/); assert.match(u1, /AMLODIPINE/);
});

test("ปิดเตือนในสมุด / บล็อก OA / ยาไม่เปิดเตือน = ไม่ส่ง", async () => {
  state.tables.hb_prefs.push({ line_user_id: "U1", reminders: false });
  state.tables.contacts[1].line_unfollowed_at = "2027-01-01T00:00:00Z";
  assert.equal((await S.runMedReminders(NOW)).sent, 0);
  assert.equal(pushes().length, 0);
});

test("โควตาเหลือไม่ถึง 10%: ไม่ส่ง และไม่จองมื้อไว้", async () => {
  state.tables.settings[1] = quota(950);
  const r = await S.runMedReminders(NOW);
  assert.equal(r.quotaLow, true); assert.equal(pushes().length, 0); assert.equal(state.tables.hb_med_reminders.length, 0);
});

test("ยาชื่อเดียวกันสองรอบซ้อนกัน เตือนครั้งเดียว · วันเว้นวันเฉพาะวันที่ต้องกิน", () => {
  const two = R.dueItems([med("a"), med("b")], new Set(), DAY, "12:05");
  assert.equal(two.length, 1);
  assert.equal(R.dueItems([med("a", { alt_day: true, start_date: "2027-01-03" })], new Set(), DAY, "12:05").length, 0);
  assert.equal(R.dueItems([med("a", { alt_day: true, start_date: "2027-01-02" })], new Set(), DAY, "12:05").length, 1);
});

test("ประมาณข้อความต่อเดือน: นับเวลาที่ไม่ซ้ำ", () => {
  assert.equal(R.monthlyMessages([med("a"), med("b", { name: "X", times: ["12:00", "18:00"] })], DAY), 90);
});

test("ปุ่มใช้ยาแล้ว: บันทึกทั้งมื้อ กดซ้ำไม่ซ้ำ ตอบด้วย reply ไม่ push", async () => {
  await S.runMedReminders(NOW);
  calls = [];
  const data = R.doseData(DAY, ["12:00"]);
  assert.equal(await S.takeFromReminder("U1", data, "tok", NOW), "saved");
  assert.deepEqual(state.tables.hb_med_logs.map((l) => [l.med_id, l.slot, l.via]).sort(), [["m1", "12:00", "line"], ["m2", "12:00", "line"]]);
  assert.equal(await S.takeFromReminder("U1", data, "tok2", NOW), "already");
  assert.equal(state.tables.hb_med_logs.length, 2);
  assert.ok(calls.length && calls.every((c) => c.url.endsWith("/reply")));
});

test("ปุ่มของเมื่อวาน / บัญชีที่ไม่เคยได้เตือน: ไม่บันทึก", async () => {
  await S.runMedReminders(NOW);
  assert.equal(await S.takeFromReminder("U1", R.doseData("2027-01-03", ["12:00"]), "t", NOW), "old");
  assert.equal(await S.takeFromReminder("U9", R.doseData(DAY, ["12:00"]), "t", NOW), "none");
  assert.equal(await S.takeFromReminder("U1", R.doseData(DAY, ["08:00"]), "t", NOW), "none");
  assert.equal(state.tables.hb_med_logs.length, 0);
});

test("ข้อมูลปุ่ม: ไป-กลับได้ ค่าแปลกไม่รับ", () => {
  assert.deepEqual(R.parseDoseData(R.doseData(DAY, ["12:00", "08:00"])), { day: DAY, slots: ["08:00", "12:00"] });
  for (const x of ["", "hbdose:", "hbdose:2027-01-04|", "hbdose:x|12:00", "appt:confirm", null]) assert.equal(R.parseDoseData(x), null);
});
