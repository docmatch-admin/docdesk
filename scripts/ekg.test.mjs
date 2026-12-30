// ผล EKG: แนบ → แพทย์อ่าน → เจ้าหน้าที่กดส่ง → คนไข้เห็น: npm test
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import sharp from "sharp";
import { fake } from "./fakes/hooks.mjs";

const { nextTime, resetDb, state } = await import(fake("admin"));
const S = await import("../src/lib/ekg-store.ts");
const R = await import("../src/lib/ekg-rules.ts");
const HB = await import("../src/lib/health-book-store.ts");
const route = await import("../src/app/api/ekg/route.ts");
const files = await import("../src/app/api/ekg/[id]/file/route.ts");
const HN = "000004444", U = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", OTHER = "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const NOW = Date.parse("2026-12-30T03:00:00Z");
const slot = (n) => `uploads/staff-00000000-0000-4000-8000-00000000000${n}`;
const realFetch = globalThis.fetch;
let pushes, lineOk;
const put = (n, data) => state.files["chat-media"].set(slot(n), { data, created_at: "" });
const png = (w, h, c = "#fff") => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();
const body = (x = {}) => ({ hn: "4444", confirmName: "กิตติ ทดสอบ", files: [slot(1)], examDate: "2026-12-29", reading: "pending", note: "", ...x });

beforeEach(async () => {
  const conv = (n, u, lang) => ({ ct: { id: `c${n}`, channel_id: "line", external_id: u, display_name: "x", language: lang }, cv: { id: `v${n}`, contact_id: `c${n}`, channel_id: "line", status: "open", tags: [], archived: false } });
  const a = conv(1, U, "th"), b = conv(2, OTHER, "en");
  resetDb({ settings: [], channels: [{ id: "line", type: "line", name: "LINE", enabled: true, created_at: nextTime() }], contacts: [a.ct, b.ct], conversations: [a.cv, b.cv], messages: [], line_sends: [],
    patients: [{ hn: HN, full_name: "กิตติ ทดสอบ" }, { hn: "000000555", full_name: "คนอื่น" }], patient_links: [{ conversation_id: "v1", hn: HN, role: "patient", linked_at: nextTime() }, { conversation_id: "v2", hn: "000000555", role: "patient", linked_at: nextTime() }],
    ekg_results: [], ekg_events: [], hb_people: [], hb_prefs: [], lab_results: [], his_visit_cache: [], hb_vaccines: [], hb_meds: [], appointments: [], staff: [{ id: "agent", role: "agent", active: true, display_name: "เอ", must_change_password: false }] });
  state.currentUser = { id: "agent", email: "a@test" };
  state.files["chat-media"] = new Map();
  process.env.NEXT_PUBLIC_LINE_HEALTH_LIFF_ID = "2000-hb";
  pushes = []; lineOk = true;
  globalThis.fetch = async (u, i) => { if (String(u).includes("api.line.me")) { if (!lineOk) return new Response("{}", { status: 400 }); pushes.push(JSON.parse(i.body)); } return Response.json({}); };
  put(1, await png(300, 200)); put(2, await png(200, 300));
});
afterEach(() => { globalThis.fetch = realFetch; });

test("รูปหลายหน้ารวมเป็น PDF เดียว · ไฟล์พักถูกลบ · ยังไม่อ่านส่งไม่ได้", async () => {
  const r = await S.addEkg("agent", body({ files: [slot(1), slot(2)] }), NOW);
  assert.deepEqual([r.pages, r.reading, r.sentAt ?? null, r.hn], [2, "pending", null, HN]);
  const pdf = [...state.files["ekg-results"].values()][0].data.toString("latin1");
  assert.ok(pdf.startsWith("%PDF-") && /\/Count 2\//.test(pdf) && pdf.trimEnd().endsWith("%%EOF"));
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref, xref + 4), "xref");
  for (const [i, off] of [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1])).entries()) assert.ok(pdf.slice(off).startsWith(`${i + 1} 0 obj`));
  assert.equal(state.files["chat-media"].size, 0);
  await assert.rejects(() => S.sendEkg("agent", r.id, NOW), /ยังไม่ได้อ่านผล/);
  assert.equal(pushes.length, 0);
});

test("กันแนบผิด: ชื่อไม่ตรง · HN ไม่มี · วันในอนาคต · ชนิดไฟล์ · PDF ปนรูป", async () => {
  await assert.rejects(() => S.addEkg("agent", body({ confirmName: "คนอื่น" }), NOW), /ยืนยันชื่อ/);
  await assert.rejects(() => S.addEkg("agent", body({ hn: "9999" }), NOW), /ไม่พบ HN/);
  await assert.rejects(() => S.addEkg("agent", body({ examDate: "2026-12-31" }), NOW), /วันที่ตรวจ/);
  await assert.rejects(() => S.addEkg("agent", body({ files: ["../x"] }), NOW), /ยังไม่ได้เลือกไฟล์/);
  put(1, Buffer.from("hello world hello world"));
  await assert.rejects(() => S.addEkg("agent", body(), NOW), /รองรับเฉพาะ/);
  put(1, Buffer.from("%PDF-1.4 x")); put(2, await png(20, 20));
  await assert.rejects(() => S.addEkg("agent", body({ files: [slot(1), slot(2)] }), NOW), /ไม่ปนกัน/);
  assert.equal(state.tables.ekg_results.length, 0);
});

test("คนไข้เห็นหลังกดส่งเท่านั้น · แก้แล้วต้องส่งใหม่ · ลบแล้วไม่เห็น · คนอื่นเปิดไม่ได้", async () => {
  const subj = `hn:${HN}`;
  const r = await S.addEkg("agent", body({ reading: "see_doctor", note: "มาพบแพทย์" }), NOW);
  const list = async () => (await HB.historyData(U, subj, "lab")).items.filter((i) => i.kind === "ekg").length;
  assert.equal(await list(), 0);
  await assert.rejects(() => HB.ekgData(U, subj, r.id), /ไม่พบผลนี้/);
  await assert.rejects(() => HB.ekgOwner(U, r.id), /ไม่พบผลนี้/);

  const s = await S.sendEkg("agent", r.id, NOW);
  assert.equal(s.accounts, 1);
  assert.equal(pushes[0].to, U);
  assert.ok(!/ควรพบ|แนะนำ|ปกติ/.test(pushes[0].messages[0].altText), "จอล็อกไม่บอกผล");
  assert.ok(JSON.stringify(pushes[0]).includes(`?ekg=${r.id}`));
  assert.equal(state.tables.messages[0].sender_type, "system");
  assert.equal(await list(), 1);
  assert.deepEqual(await HB.ekgOwner(U, r.id), { subject: subj });
  assert.equal((await HB.ekgData(U, subj, r.id)).note, "มาพบแพทย์");
  assert.ok((await HB.ekgFile(U, subj, r.id)).url);
  await assert.rejects(() => HB.ekgData(OTHER, "hn:000000555", r.id), /ไม่พบผลนี้/);
  await assert.rejects(() => HB.ekgFile(OTHER, subj, r.id));

  const e = await S.editEkg("agent", r.id, { examDate: "2026-12-29", reading: "normal", note: "" }, NOW + 1000);
  assert.deepEqual([e.sentAt, e.viewedAt], [null, null]);
  await assert.rejects(() => HB.ekgFile(U, subj, r.id), /ไม่พบผลนี้/);
  await S.sendEkg("agent", r.id, NOW + 2000);
  assert.equal(await list(), 1);
  await S.deleteEkg("agent", r.id, NOW + 3000);
  assert.equal(await list(), 0);
  assert.deepEqual(state.tables.ekg_events.map((x) => x.action), ["add", "send", "edit", "send", "delete"]);
});

test("ไม่ผูก LINE / ส่งไม่ถึง: บอกเหตุผล และคนไข้ยังไม่เห็น", async () => {
  state.tables.patient_links = state.tables.patient_links.filter((l) => l.hn !== HN);
  const r = await S.addEkg("agent", body({ reading: "normal" }), NOW);
  await assert.rejects(() => S.sendEkg("agent", r.id, NOW), /ยังไม่ได้ผูก LINE/);
  state.tables.patient_links.push({ conversation_id: "v1", hn: HN, role: "patient", linked_at: nextTime() });
  lineOk = false;
  await assert.rejects(() => S.sendEkg("agent", r.id, NOW), /ส่งไม่สำเร็จ/);
  const row = state.tables.ekg_results[0];
  assert.equal(row.sent_at ?? null, null);
  assert.ok(row.send_error);
  assert.equal(R.ekgSendState((await S.ekgOfHns([HN]))[0]).label, "ส่งไม่สำเร็จ");
});

test("การ์ดภาษาอังกฤษไม่มีภาษาไทย · route ต้องเข้าสู่ระบบและไม่ใช่ห้องยา", async () => {
  const f = R.ekgFlex({ lang: "en", reading: "see_doctor", examDate: "2026-12-29", patientName: null, showName: false, clinic: "HappiWell", viewUrl: "https://x" });
  assert.ok(!/[ก-๙]/.test(JSON.stringify(f)));
  const l = await (await route.GET(new Request("http://x/api/ekg"))).json();
  assert.deepEqual([l.rows, l.waitRead], [[], 0]);
  state.tables.staff[0].role = "pharmacy";
  assert.equal((await route.GET(new Request("http://x/api/ekg"))).status, 403);
  state.currentUser = null;
  assert.equal((await files.GET(new Request("http://x"), { params: Promise.resolve({ id: "a" }) })).status, 401);
});
