// เชื่อม HappiWell Telemed: ทำนัดออนไลน์ · ข้อความ LINE · เหตุการณ์จาก telemed · ใบสั่งยา → รายการยา/สมุดสุขภาพ
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const SECRET = "s".repeat(40);
Object.assign(process.env, { LINE_CHANNEL_SECRET: "line-secret", LINE_CHANNEL_ACCESS_TOKEN: "line-token", NEXT_PUBLIC_SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "svc-key", TELEMED_URL: "https://tele.test", TELEMED_INTEGRATION_SECRET: SECRET });
const { resetDb, state } = await import(fake("admin"));
const store = await import("../src/lib/appointment-store.ts");
const rules = await import("../src/lib/appointment-rules.ts");
const TR = await import("../src/lib/telemed-rules.ts");
const T = await import("../src/lib/telemed.ts");
const H = await import("../src/lib/health-book-staff-rules.ts");
const eventsRoute = await import("../src/app/api/integrations/telemed/events/route.ts");
const linkRoute = await import("../src/app/api/integrations/telemed/link/route.ts");

// ข้อความจริงที่ฟังก์ชัน hw_docdesk_emit ของ telemed สร้าง (ต่างแค่ลิงก์)
const FIX = JSON.parse(readFileSync(new URL("./fixtures/telemed-completed.json", import.meta.url), "utf8"));
const DOC = "66666666-6666-4666-8666-666666666666", TID = FIX.appointment.telemed_id;
const JOIN = "https://tele.test/j/abcdefghijklmnopqrstuvwx";
const START = Date.parse("2026-12-28T02:15:00Z"); // 09:15
const NOW = START - 24 * 3600_000;
const payload = (event, extra = {}) => ({ event, appointment: { ...FIX.appointment, join_url: JOIN, rx: event === "completed" || event === "rx" ? FIX.appointment.rx : null, ...extra } });
const parsed = (event, extra) => TR.parseTelemedEvent(payload(event, extra), "https://tele.test").appointment;
const realFetch = globalThis.fetch;
let outbound, telemed;
const lines = () => outbound.filter((o) => o.url.includes("api.line.me/v2/bot/message/") && o.body?.messages);

beforeEach(() => {
  outbound = []; telemed = { status: 200, body: { telemed_id: TID, join_url: JOIN } };
  resetDb({
    channels: [{ id: "ch-line", type: "line", enabled: true, created_at: "2026-01-01" }],
    contacts: [{ id: "c1", channel_id: "ch-line", external_id: "U1", display_name: "สมมติ", language: "th" }, { id: "c2", channel_id: "ch-line", external_id: "U2", display_name: "John", language: "en" }],
    conversations: [{ id: "conv", contact_id: "c1", channel_id: "ch-line", status: "open", tags: [], sensitive: false }, { id: "conv-en", contact_id: "c2", channel_id: "ch-line", status: "open", tags: [], sensitive: false }],
    messages: [], settings: [{ key: "appointment_settings", value: { line_oa_id: "@p49clinic", send_on_create: true } }], appointments: [], appointment_events: [], appointment_recipients: [], appointment_series: [], clinic_hours: [], clinic_closures: [],
    patient_links: [], patients: [], bookings: [], chat_tasks: [], line_reply_tokens: [], appointment_translations: [], slip_translations: [], providers: [],
    telemed_rx: [], his_visit_cache: [], his_visit_drug_cache: [], his_rx_usage: [], hb_meds: [], hb_visit_reviews: [], hb_med_requests: [], hb_label_prints: [], tags: [],
  });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), body = init.body ? JSON.parse(init.body) : null;
    outbound.push({ url: u, body, headers: init.headers });
    if (u.startsWith("https://tele.test/")) return new Response(JSON.stringify(telemed.body), { status: telemed.status });
    return new Response(JSON.stringify({ message_id: "m" }), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const book = (extra = {}) => store.createAppointment({ patient_name: "นายสมมติ ทดสอบ", hn: "9999", phone: "0810000000", purpose_text: "ติดตามความดัน", conversation_id: "conv", telemed: { doctor_id: DOC, doctor_name: "พญ.ตัวอย่าง หนึ่ง", scheduled_at: "2026-12-28T02:15:00.000Z" }, ...extra }, "agent", {}, NOW);
const row = () => state.tables.appointments[0];
const flexOf = (o) => JSON.stringify(o.body.messages[0]);

test("ทำนัดออนไลน์จากแชท: จองช่องเวลาที่ telemed ก่อน แล้วส่งการ์ดพร้อมปุ่มเข้าห้อง ไม่มีปุ่มเลื่อน", async () => {
  const r = await book();
  const call = outbound.find((o) => o.url === "https://tele.test/api/integrations/docdesk/appointments");
  assert.equal(call.headers["x-docdesk-secret"], SECRET);
  assert.equal(call.body.docdesk_appointment_id, row().id, "telemed รู้รหัสนัดของ DocDesk");
  assert.deepEqual(call.body.patient, { name: "นายสมมติ ทดสอบ", phone: "0810000000", hn: "9999" });
  assert.deepEqual([row().appoint_date, row().time_start.slice(0, 5), row().telemed_id, row().provider], ["2026-12-28", "09:15", TID, "พญ.ตัวอย่าง หนึ่ง"]);
  assert.equal(r.delivery.sent, true);
  const f = flexOf(lines()[0]);
  assert.ok(f.includes(`"uri":"${JOIN}"`)); assert.ok(f.includes("ไม่ต้องมาที่คลินิก"));
  assert.ok(!f.includes("appt:reschedule"));
});

test("เวลาชนที่ telemed: ไม่บันทึกนัด แจ้งข้อความให้เจ้าหน้าที่เลือกใหม่", async () => {
  telemed = { status: 409, body: { error: "เวลานี้มีนัดแล้ว กรุณาเลือกเวลาอื่น" } };
  await assert.rejects(book(), /เวลานี้มีนัดแล้ว/);
  assert.equal(state.tables.appointments.length, 0); assert.equal(lines().length, 0);
});

test("แชทภาษาอังกฤษ: ปุ่มและลิงก์เป็นภาษาอังกฤษ", async () => {
  await book({ conversation_id: "conv-en", hn: undefined });
  const f = flexOf(lines()[0]);
  assert.ok(f.includes("Join the call")); assert.ok(f.includes(`${JOIN}?lang=en`)); assert.ok(!/[ก-๙]{3}/.test(JSON.stringify(lines()[0].body.messages[0].contents.footer)));
});

test("นัดปกติไม่เปลี่ยน: มีปุ่มยืนยันและเลื่อน ไม่มีลิงก์", async () => {
  await store.createAppointment({ patient_name: "ก", appoint_date: "2026-12-30", time_mode: "exact", time_start: "10:00", conversation_id: "conv", purpose_text: "x" }, "agent", {}, NOW);
  const f = flexOf(lines()[0]);
  assert.ok(f.includes("appt:reschedule")); assert.ok(!f.includes("เข้าห้อง"));
  assert.equal(outbound.filter((o) => o.url.startsWith("https://tele.test")).length, 0);
});

test("ยกเลิก: คืนช่องเวลาที่ telemed · telemed ล่ม = ยังไม่ยกเลิก · เหตุการณ์เด้งกลับไม่ส่งซ้ำ · กู้คืนไม่ได้", async () => {
  await book();
  telemed = { status: 500, body: {} };
  await assert.rejects(store.cancelAppointment(row().id, "agent", { code: "patient" }), /เทเลเมดขัดข้อง/);
  assert.equal(row().status, "scheduled");
  telemed = { status: 200, body: { ok: true } }; outbound = [];
  await store.cancelAppointment(row().id, "agent", { code: "patient" });
  const c = outbound.find((o) => o.url.endsWith(`/appointments/${TID}/cancel`));
  assert.ok(c.body.reason.startsWith("DocDesk:"));
  assert.equal(row().status, "cancelled"); assert.equal(lines().length, 1);
  await T.handleTelemedEvent("cancelled", parsed("cancelled", { cancelled_reason: c.body.reason }), NOW);
  assert.equal(lines().length, 1);
  assert.equal(rules.canRestore({ ...row(), cancelled_at: new Date().toISOString() }), false);
});

test("เปลี่ยนเวลานัดออนไลน์ใน DocDesk ไม่ได้ แต่แก้หมายเหตุได้", async () => {
  await book();
  await assert.rejects(store.updateAppointment(row().id, { time_start: "11:00" }, "agent", NOW), /ยกเลิกแล้วทำนัดใหม่/);
  await store.updateAppointment(row().id, { note: "โทรแล้ว" }, "agent", NOW);
  assert.equal(row().note, "โทรแล้ว");
});

test("route: รหัสลับผิด 401 · payload เสีย 400 · ลิงก์นอกเว็บ telemed ไม่รับ", async () => {
  const post = (body, h) => eventsRoute.POST(new Request("https://x/e", { method: "POST", headers: h, body: JSON.stringify(body) }));
  assert.equal((await post(payload("upsert"), {})).status, 401);
  assert.equal((await post(payload("upsert"), { "x-telemed-secret": "x".repeat(40) })).status, 401);
  assert.equal((await post({ event: "upsert", appointment: {} }, { "x-telemed-secret": SECRET })).status, 400);
  assert.equal(parsed("upsert", { join_url: "https://evil.test/j/a" }).join_url, null);
  const r = await post(payload("upsert"), { "x-telemed-secret": SECRET });
  assert.deepEqual([r.status, (await r.json()).result], [200, "created"]);
});

test("คนไข้จองเองใน telemed: ขึ้นนัดใน DocDesk ครั้งเดียว · ขอลิงก์ LINE ได้ · ยกเลิกใน telemed แจ้งคนไข้", async () => {
  state.tables.patient_links.push({ conversation_id: "conv", hn: "000009999", role: "patient", linked_at: "2026-12-01" });
  assert.equal(await T.handleTelemedEvent("upsert", parsed("upsert"), NOW), "created");
  assert.equal(await T.handleTelemedEvent("upsert", parsed("upsert"), NOW), "same");
  assert.equal(state.tables.appointments.length, 1); assert.equal(row().source, "telemed"); assert.equal(lines().length, 1);
  const r = await linkRoute.POST(new Request("https://x/l", { method: "POST", headers: { "x-telemed-secret": SECRET }, body: JSON.stringify({ appointment: payload("upsert").appointment }) }));
  assert.ok((await r.json()).url.startsWith("https://line.me/R/oaMessage/"));
  assert.equal(await T.handleTelemedEvent("cancelled", parsed("cancelled", { cancelled_reason: "ติดธุระ" }), NOW), "cancelled");
  assert.equal(row().status, "cancelled"); assert.equal(lines().length, 2);
});

test("นัดที่ DocDesk เพิ่งจอง: เหตุการณ์มาก่อนบันทึกเสร็จ ไม่สร้างนัดซ้ำ", async () => {
  assert.equal(await T.handleTelemedEvent("upsert", parsed("upsert", { docdesk_appointment_id: "99999999-9999-4999-8999-999999999999" }), NOW), "pending");
  assert.equal(state.tables.appointments.length, 0);
});

test("เตือนก่อนนัด 15 นาที ครั้งเดียว · จองกระชั้นไม่ส่งซ้ำ · แพทย์เปิดห้องแจ้งครั้งเดียว", async () => {
  await book(); row().confirm_sent_at = new Date(NOW).toISOString(); outbound = [];
  assert.equal((await T.runTelemed(START - 30 * 60_000)).reminded, 0);
  assert.equal((await T.runTelemed(START - 15 * 60_000)).reminded, 1);
  assert.equal((await T.runTelemed(START - 14 * 60_000)).reminded, 0);
  assert.ok(flexOf(lines()[0]).includes("ใกล้ถึงเวลาปรึกษาแพทย์ออนไลน์"));
  assert.equal(TR.joinReminderDue({ appoint_date: "2026-12-28", time_start: "09:15", confirm_sent_at: new Date(START - 20 * 60_000).toISOString() }, START - 15 * 60_000), false);
  assert.equal(await T.handleTelemedEvent("room_open", parsed("room_open"), START), "sent");
  assert.equal(await T.handleTelemedEvent("room_open", parsed("room_open"), START), "same");
  assert.equal(lines().length, 2); assert.ok(flexOf(lines()[1]).includes("แพทย์พร้อมแล้ว"));
});

test("ตรวจเสร็จ: นัดขึ้นมาตามนัด · ยาเข้ารายการ + สมุด รอพิมพ์ฉลาก · ส่งซ้ำไม่เพิ่ม · แก้ใบแล้วตามให้", async () => {
  await book();
  const at = START + 20 * 60_000;
  assert.equal(await T.handleTelemedEvent("completed", parsed("completed"), at), "rx_applied");
  await T.handleTelemedEvent("completed", parsed("completed"), at);
  assert.equal(row().status, "attended"); assert.ok(row().telemed_follow_until);
  const vn = `TM-${TID}`;
  assert.equal(state.tables.his_visit_cache.length, 1); assert.equal(state.tables.his_visit_drug_cache.length, 2);
  const med = (ic) => state.tables.hb_meds.filter((m) => m.vn === vn && m.icode === ic && m.active);
  assert.equal(med("1003688").length, 1);
  assert.deepEqual([med("1003688")[0].dose, med("1003688")[0].meal, med("1003688")[0].times], ["1 เม็ด", "after", ["08:00", "18:00"]]);
  assert.equal(med("1000097")[0].note, "รับประทานจนหมด", "คำแนะนำของแพทย์ไม่หาย");
  assert.equal(state.tables.hb_visit_reviews.find((r) => r.vn === vn)?.status, "recorded");
  // แพทย์เอา AMOXICILLIN ออก
  await T.handleTelemedEvent("rx", parsed("rx", { rx: [FIX.appointment.rx[0]] }), at + 60_000);
  assert.equal(med("1000097").length, 0); assert.equal(med("1003688").length, 1);
});

test("ไม่มี HN: เก็บใบไว้ก่อน เจ้าหน้าที่ใส่ HN ในนัดแล้วรอบถัดไปลงให้เอง", async () => {
  await book({ hn: undefined });
  const at = START + 20 * 60_000;
  assert.equal(await T.handleTelemedEvent("completed", parsed("completed", { hn: null }), at), "rx_waiting_hn");
  assert.equal(state.tables.his_visit_cache.length, 0);
  row().hn = "9999";
  assert.equal((await T.runTelemed(at + 900_000)).rx, 1);
  assert.equal(state.tables.his_visit_drug_cache.length, 2);
});

test("คลินิกเปิด visit ใน iService วันเดียวกันยาตัวเดียวกัน: สมุดไม่มียาซ้ำ", async () => {
  await book();
  const at = START + 20 * 60_000;
  await T.handleTelemedEvent("completed", parsed("completed"), at);
  state.tables.his_visit_cache.push({ vn: "691228100000", hn: "000009999", visit_date: "2026-12-28", visit_time: "10:00:00", doctor_name: "x" });
  state.tables.his_visit_drug_cache.push({ vn: "691228100000", icode: "1003688", drug_name: "METFORMIN 500 MG", qty: 60, unit: "TAB", usage_text: null, visit_date: "2026-12-28" });
  const S = await import("../src/lib/health-book-staff.ts");
  await S.autoRecordVisits("9999", at + 60_000);
  const active = state.tables.hb_meds.filter((m) => m.icode === "1003688" && m.active);
  assert.deepEqual(active.map((m) => m.vn), ["691228100000"]);
  assert.deepEqual(active[0].times, ["08:00", "18:00"], "visit จริงได้วิธีใช้ของแพทย์ telemed ด้วย");
});

test("ป้ายติดตามหลังปรึกษา ออกเองเมื่อครบ 7 วัน", async () => {
  await book(); await T.handleTelemedEvent("completed", parsed("completed"), START);
  assert.equal((await T.runTelemed(START + 6 * 86_400_000)).untagged, 0);
  assert.equal((await T.runTelemed(START + 7 * 86_400_000 + 1000)).untagged, 1);
});

test("วิธีใช้จากใบ telemed → แผนกินยา", () => {
  const plan = (dosage, frequency, instructions, unit = "TAB") => H.rxPlan(TR.rxUsageText({ dosage, frequency, instructions }), unit);
  assert.deepEqual(plan("ครึ่ง เม็ด", "วันละ 1 ครั้ง", "ก่อนอาหาร เช้า"), { dose: "1/2 เม็ด", method: "รับประทาน", meal: "before", times: ["08:00"], prn: false, altDay: false, note: "" });
  assert.equal(plan("1 ครึ่ง เม็ด", "วันละ 1 ครั้ง", "ก่อนนอน").dose, "1.5 เม็ด");
  const prn = plan("1-2 เม็ด", "เมื่อมีอาการ", "ทุก 4–6 ชั่วโมง เมื่อมีไข้หรือปวด ไม่เกิน 8 เม็ดต่อวัน");
  assert.equal(prn.prn, true); assert.equal(prn.dose, "1-2 เม็ด"); assert.match(prn.note, /ไม่เกิน 8 เม็ดต่อวัน/);
  const eye = plan("1-2 หยด", "วันละ 4 ครั้ง", "หยอดตาทั้ง 2 ข้าง เช้า-กลางวัน-เย็น-ก่อนนอน", "BOT");
  assert.deepEqual([eye.method, eye.dose, eye.times.length], ["หยอดตาทั้ง 2 ข้าง", "1-2 หยด", 4]);
  assert.deepEqual([plan(null, "วันละ 2 ครั้ง", "ทาบางๆ เฉพาะที่ เช้า-เย็น", "TUBE").method, plan(null, "วันละ 2 ครั้ง", "ทาบางๆ เฉพาะที่ เช้า-เย็น", "TUBE").dose], ["ทาบางๆ เฉพาะที่", ""]);
  assert.equal(plan("1 เม็ด", "วันเว้นวัน วันละ 1 ครั้ง", "หลังอาหาร เช้า").altDay, true);
  assert.equal(H.rxPlan("#รับประทาน ครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร เช้า-กลางวัน-เย็น", "TAB").note, "", "ข้อความจาก EHP เหมือนเดิม");
});
