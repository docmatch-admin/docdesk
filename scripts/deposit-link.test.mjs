// ใบเสร็จหักมัดจำพร้อม HN → แนะนำแอดมินผูกแชท (ไม่ผูกอัตโนมัติ): npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { fake } from "./fakes/hooks.mjs";

const { resetDb, state } = await import(fake("admin"));
const store = await import("../src/lib/deposit-store.ts");
const { conversationAppointments } = await import("../src/lib/conversation-appointments.ts");
const dismissRoute = await import("../src/app/api/deposits/[id]/dismiss-link/route.ts");

const dep = (o = {}) => ({
  id: "d1", receipt_no: "DP69-00001", conversation_id: "conv1", status: "open", hn: null, customer_name: "ลูกค้า", amount: 500,
  used_hn: null, used_patient_name: null, used_receipt_no: null, link_dismissed: false, used_at: null, ...o,
});
const deposits = () => state.tables.deposits;

beforeEach(() => {
  resetDb({
    deposits: [dep()], deposit_events: [], patient_links: [], appointments: [], conversations: [{ id: "conv1", contacts: { hn: null } }],
    staff: [
      { id: "admin", role: "admin", active: true, display_name: "แอดมิน", must_change_password: false },
      { id: "agent", role: "agent", active: true, display_name: "เอเจนต์", must_change_password: false },
    ],
  });
});

test("หักมัดจำพร้อม HN/ชื่อ: เก็บ used_hn/used_patient_name, ใส่ HN ให้ใบที่ยังไม่มี, link_dismissed = false", async () => {
  deposits()[0].link_dismissed = true;
  await store.markDepositUsed("d1", "RE69-00010", { hn: " 4807 ", name: "นาย ก ข" });
  const d = deposits()[0];
  assert.deepEqual([d.status, d.used_receipt_no, d.used_hn, d.used_patient_name, d.hn, d.link_dismissed], ["used", "RE69-00010", "4807", "นาย ก ข", "4807", false]);
});

test("ใบที่มี HN อยู่แล้วไม่ถูกทับ · ไม่ส่ง HN มาก็หักได้ตามเดิม", async () => {
  deposits()[0].hn = "000001234";
  await store.markDepositUsed("d1", "RE69-00011", { hn: "4807", name: null });
  assert.equal(deposits()[0].hn, "000001234");
  state.tables.deposits = [dep({ id: "d2" })];
  await store.markDepositUsed("d2", "RE69-00012");
  assert.deepEqual([deposits()[0].status, deposits()[0].used_hn], ["used", null]);
});

test("ใบเสร็จถูกยกเลิก: ล้าง used_hn/used_patient_name", async () => {
  await store.markDepositUsed("d1", "RE69-00013", { hn: "4807", name: "นาย ก" });
  await store.releaseDeposit("d1", "RE69-00013");
  const d = deposits()[0];
  assert.deepEqual([d.status, d.used_hn, d.used_patient_name, d.used_receipt_no], ["open", null, null, null]);
});

test("แผงขวา: แนะนำเมื่อหักแล้วและ HN ยังไม่ผูกกับแชท · ผูกแล้ว/ปัดตกแล้ว/ยังไม่หัก ไม่แนะนำ", async () => {
  await store.markDepositUsed("d1", "RE69-00014", { hn: "4807", name: "นาย ก" });
  const s1 = (await conversationAppointments("conv1")).linkSuggestions;
  assert.deepEqual(s1.map((d) => [d.receipt_no, d.used_receipt_no, d.used_hn, d.used_patient_name]), [["DP69-00001", "RE69-00014", "4807", "นาย ก"]]);
  // ผูกแล้ว (HN รูปแบบต่างกันก็นับว่าเดียวกัน)
  state.tables.patient_links.push({ conversation_id: "conv1", hn: "000004807", role: "patient", linked_at: "2026-12-01T00:00:00Z" });
  assert.deepEqual((await conversationAppointments("conv1")).linkSuggestions, []);
  state.tables.patient_links = [];
  deposits()[0].link_dismissed = true;
  assert.deepEqual((await conversationAppointments("conv1")).linkSuggestions, []);
  state.tables.deposits = [dep({ status: "open", used_hn: "4807" })];
  assert.deepEqual((await conversationAppointments("conv1")).linkSuggestions, []);
});

const post = (id) => dismissRoute.POST(new Request(`http://x/api/deposits/${id}/dismiss-link`, { method: "POST" }), { params: Promise.resolve({ id }) });

test("ปุ่ม \"ไม่ใช่\": แอดมินเท่านั้น ตั้ง link_dismissed = true", async () => {
  state.currentUser = { id: "agent", email: "a@test" };
  assert.equal((await post("d1")).status, 403);
  assert.equal(deposits()[0].link_dismissed, false);
  state.currentUser = { id: "admin", email: "ad@test" };
  assert.equal((await post("d1")).status, 200);
  assert.equal(deposits()[0].link_dismissed, true);
  assert.equal((await post("nope")).status, 404);
});

test("UI: กล่องแนะนำในข้อมูลลูกค้า ปุ่มจางเมื่อไม่ใช่แอดมิน · ข้อมูลมากับชุดข้อมูลแชทเดิม", () => {
  const card = readFileSync("src/app/(staff)/inbox/customer-card.tsx", "utf8");
  assert.match(card, /ผูกแชทนี้กับคนไข้คนนี้\?/);
  assert.match(card, /disabled=\{!isAdmin \|\| busy\}[^>]*\n?[^>]*onClick=\{\(\) => act\(`\/api\/conversations\/\$\{conversationId\}\/patient-link`, \{ hn: d\.used_hn \}\)\}>ยืนยันผูก/);
  assert.match(card, /act\(`\/api\/deposits\/\$\{d\.id\}\/dismiss-link`\)\}>ไม่ใช่/);
  const block = readFileSync("src/app/(staff)/inbox/appointments-block.tsx", "utf8");
  assert.match(block, /summarize\(g, b\.appointments\.linkSuggestions \?\? \[\]\)/, "ใช้ชุดข้อมูลตอนเปิดแชท ไม่ยิงแยก");
  const migration = readFileSync("supabase/migrations/076_deposits_used_patient.sql", "utf8");
  assert.match(migration, /link_dismissed boolean not null default false/);
});
