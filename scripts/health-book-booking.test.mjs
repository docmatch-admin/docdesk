// สมุดสุขภาพ: นัดใหม่จากกล่องนัด → คำขอรอคลินิกยืนยัน (คิว "ยืนยันนัด" เดียวกับนัดที่ AI รับในแชท) · npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const S = await import("../src/lib/health-book-store.ts");

const NOW = Date.parse("2026-12-21T02:00:00Z"); // จันทร์ 09:00 เวลาไทย
// ช่วงของคลินิก: เช้าทุกวัน · บ่ายจันทร์–ศุกร์ (พักเที่ยง 12–13) · หยุดพิเศษ 25/12
const CLINIC_HOURS = [0, 1, 2, 3, 4, 5, 6].flatMap((d) => [
  { weekday: d, slot_id: "morning", label: "ช่วงเช้า", start_time: "08:00:00", end_time: "12:00:00", sort_order: 1 },
  ...(d >= 1 && d <= 5 ? [{ weekday: d, slot_id: "afternoon", label: "ช่วงบ่าย", start_time: "13:00:00", end_time: "18:00:00", sort_order: 2 }] : []),
]);

beforeEach(() => {
  resetDb({
    channels: [{ id: "line", type: "line" }],
    contacts: [{ id: "ct1", channel_id: "line", external_id: "U1" }, { id: "ct2", channel_id: "line", external_id: "U2" }],
    conversations: [{ id: "conv1", contact_id: "ct1", channel_id: "line" }, { id: "conv2", contact_id: "ct2", channel_id: "line" }],
    patient_links: [
      { conversation_id: "conv1", hn: "000005077", role: "patient", patient_name: "สมใจ รักดี", linked_at: "2026-11-01T00:00:00Z" },
      { conversation_id: "conv1", hn: "5210", role: "relative", patient_name: "ด.ช.ภูมิ รักดี", linked_at: "2026-11-02T00:00:00Z" },
    ],
    appointment_purposes: [
      { id: "p-lab", name: "ฟังผลแล็บ", active: true, sort_order: 10 },
      { id: "p-vax", name: "ฉีดวัคซีน", active: true, sort_order: 20 },
      { id: "p-old", name: "เลิกใช้", active: false, sort_order: 30 },
      { id: "p-other", name: "อื่นๆ", active: true, sort_order: 90 },
    ],
    clinic_hours: CLINIC_HOURS, clinic_closures: [{ closed_on: "2026-12-25", reason: "หยุดคริสต์มาส" }], settings: [],
    bookings: [], messages: [], appointments: [], appointment_recipients: [],
    hb_people: [], his_patient_cache: [],
  });
});

const subjectOf = async (name) => (await S.newBookingOptions("U1", NOW)).people.find((p) => p.name.includes(name)).subject;

test("ตัวเลือก: คนในบัญชี · เรื่องนัดที่เปิดใช้ · ช่วงเวลาของคลินิกตั้งแต่พรุ่งนี้ ข้ามวันหยุดพิเศษ", async () => {
  const o = await S.newBookingOptions("U1", NOW);
  assert.equal(o.people.length, 2);
  assert.deepEqual(o.purposes.map((p) => p.name), ["ฟังผลแล็บ", "ฉีดวัคซีน"], "ไม่มี อื่นๆ ซ้ำกับปุ่ม อื่นๆ ของหน้าคนไข้");
  for (const n of ["อื่นๆ", "อื่น ๆ", "อื่น", "Other", "อื่นๆ..."]) assert.equal(S.isOtherPurpose(n), true, n);
  assert.equal(S.isOtherPurpose("อื่นๆ ตรวจสุขภาพ"), false);
  assert.equal(o.days[0].date, "2026-12-22");
  assert.ok(!o.days.some((d) => d.date === "2026-12-25"), "วันหยุดพิเศษไม่มีให้เลือก");
  assert.deepEqual(o.days[0].slots.map((x) => `${x.label} ${x.start}–${x.end}`), ["ช่วงเช้า 08:00–12:00", "ช่วงบ่าย 13:00–18:00"]);
  assert.deepEqual(o.days.find((d) => d.date === "2026-12-26").slots.map((x) => x.id), ["morning"], "เสาร์มีแค่ช่วงเช้า");
  assert.equal(o.days.length, 14);
});

test("ส่งคำขอ: เข้า bookings รอยืนยัน + ข้อความในแชทของเจ้าหน้าที่ · ขึ้นในหน้านัดของคนไข้", async () => {
  const subject = await subjectOf("ภูมิ");
  const d = await S.requestNewBooking("U1", { subject, purposeId: "p-vax", date: "2026-12-22", slotId: "morning" }, NOW);
  const b = state.tables.bookings[0];
  assert.deepEqual([b.conversation_id, b.service, b.date, b.time, b.status, b.name], ["conv1", "ฉีดวัคซีน", "2026-12-22", "08:00", "ai_confirmed", "ด.ช.ภูมิ รักดี"]);
  assert.match(state.tables.messages.at(-1).body, /ขอนัดผ่านสมุดสุขภาพ: ฉีดวัคซีน · ด\.ช\.ภูมิ รักดี HN 5210 · .*ช่วงเช้า 08:00–12:00 น\. — รอเจ้าหน้าที่ลงนัด/);
  assert.deepEqual(d.requests.map((r) => [r.purpose, r.date, r.time]), [["ฉีดวัคซีน", "2026-12-22", "ช่วงเช้า 08:00–12:00"]]);
});

test("คนเดียวกันส่งซ้ำ = แก้คำขอเดิม ไม่เพิ่มแถว · อีกคนในบัญชีขอแยกได้", async () => {
  const kid = await subjectOf("ภูมิ"), mom = await subjectOf("สมใจ");
  await S.requestNewBooking("U1", { subject: kid, purposeId: "p-vax", date: "2026-12-22", slotId: "morning" }, NOW);
  await S.requestNewBooking("U1", { subject: kid, purposeId: "other", other: "ตรวจสุขภาพก่อนเข้าเรียน", date: "2026-12-23", slotId: "afternoon" }, NOW);
  assert.equal(state.tables.bookings.length, 1);
  assert.deepEqual([state.tables.bookings[0].service, state.tables.bookings[0].date], ["ตรวจสุขภาพก่อนเข้าเรียน", "2026-12-23"]);
  await S.requestNewBooking("U1", { subject: mom, purposeId: "p-lab", date: "2026-12-22", slotId: "morning" }, NOW);
  assert.equal(state.tables.bookings.length, 2);
});

test("ไม่รับ: วันปิด/เลยเวลา · เรื่องที่ปิดใช้ · อื่นๆ ว่าง · คนที่ไม่อยู่ในบัญชี", async () => {
  const kid = await subjectOf("ภูมิ");
  await assert.rejects(S.requestNewBooking("U1", { subject: kid, purposeId: "p-vax", date: "2026-12-21", slotId: "afternoon" }, NOW), /เลือกวันเวลานี้ไม่ได้/, "วันนี้ไม่รับ");
  await assert.rejects(S.requestNewBooking("U1", { subject: kid, purposeId: "p-vax", date: "2026-12-25", slotId: "morning" }, NOW), /เลือกวันเวลานี้ไม่ได้/, "วันหยุดพิเศษ");
  await assert.rejects(S.requestNewBooking("U1", { subject: kid, purposeId: "p-vax", date: "2026-12-26", slotId: "afternoon" }, NOW), /เลือกวันเวลานี้ไม่ได้/, "เสาร์ไม่มีช่วงบ่าย");
  await assert.rejects(S.requestNewBooking("U1", { subject: kid, purposeId: "p-old", date: "2026-12-22", slotId: "morning" }, NOW), /เลือกเรื่อง/);
  await assert.rejects(S.requestNewBooking("U1", { subject: kid, purposeId: "other", other: " ", date: "2026-12-22", slotId: "morning" }, NOW), /พิมพ์เรื่อง/);
  await assert.rejects(S.requestNewBooking("U2", { subject: kid, purposeId: "p-vax", date: "2026-12-22", slotId: "morning" }, NOW), /ไม่พบคน/);
  assert.equal(state.tables.bookings.length, 0);
});

test("ยกเลิกคำขอ: เฉพาะของบัญชีตัวเอง · หายจากหน้านัด", async () => {
  const kid = await subjectOf("ภูมิ");
  await S.requestNewBooking("U1", { subject: kid, purposeId: "p-vax", date: "2026-12-22", slotId: "morning" }, NOW);
  const id = state.tables.bookings[0].id;
  await assert.rejects(S.cancelBookingRequest("U2", id, NOW), /ไม่พบคำขอ/);
  const d = await S.cancelBookingRequest("U1", id, NOW);
  assert.equal(state.tables.bookings[0].status, "cancelled");
  assert.equal(d.requests.length, 0);
});
