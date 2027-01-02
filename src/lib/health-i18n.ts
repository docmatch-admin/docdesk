/**
 * สมุดสุขภาพฝั่งคนไข้: คำแปลอังกฤษ
 * ข้อความไทยในหน้าอ่านจากโค้ดโดยตรง ไม่ผ่านตัวแปรภาษา → แปลที่ตัวข้อความตอนแสดง (ดู useHealthLang ใน app.tsx)
 * ข้อความใหม่ในหน้าคนไข้ต้องเติมที่นี่ด้วย (เทสต์ scripts/health-i18n.test.mjs จะเตือนถ้าตกหล่น)
 */
export type HealthLang = "th" | "en";

const WORDS: Record<string, string> = {
  // กราฟค่าสุขภาพ
  "กราฟความดัน": "Blood pressure chart", "กราฟน้ำตาล": "Blood sugar chart", "ค่าเฉลี่ย": "Average", "เฉลี่ยก่อนอาหาร": "Avg before meals", "เฉลี่ยหลังอาหาร": "Avg after meals",
  "เฉลี่ยรายสัปดาห์": "Weekly average", "เกินเกณฑ์": "Above target", "ไม่เกินเกณฑ์เลย": "None above target", "ยังไม่มีค่าในช่วงนี้": "No readings in this period",
  "เกินเกณฑ์ทั้งตัวบนและตัวล่าง": "Both numbers above target", "เกินเกณฑ์เฉพาะตัวบน": "Only the top number is above target", "เกินเกณฑ์เฉพาะตัวล่าง": "Only the bottom number is above target",
  "วัดเอง": "Measured at home", "วันนั้นกินยาครบ": "All medicines taken that day", "วันนี้กินยาครบ": "All medicines taken today", "วันนั้นกินยา": "Medicines taken that day", "วันนี้กินยาแล้ว": "Medicines taken today",
  "ค่าก่อนหน้า": "Previous reading", "ค่าถัดไป": "Next reading", "สัปดาห์": "Week of",
  "วัด": "Readings", "ดูไฟล์ผล": "Open result file",
  // รูปยา
  "ครึ่งเม็ด": "Half a tablet",
  "เม็ดกลม": "Round tablet", "เม็ดรี": "Oval tablet", "เม็ดยาว": "Oblong tablet",
  // ยาใกล้หมด
  "เหลือ": "Left", "หมดแล้ว": "Ran out", "และอีก": "and", "กินแล้วทั้ง": "Mark all as taken", "เปิดสวิตช์ไว้ได้ จะเริ่มส่งเมื่อคลินิกเปิด": "You can leave yours on; they will start once the clinic does.",
  "ยาใกล้หมด": "Medicine running low", "ยาหมดแล้ว": "Medicine has run out", "นัดรับยา": "Book a refill", "รับยาต่อเนื่อง": "Medicine refill", "หมดวันนี้": "Last day today",
  // รูปแบบหน้าแรก
  "รูปแบบหน้าแรก": "Home style", "มาตรฐาน": "Standard", "ท้องฟ้าวันนี้": "Today's sky", "แผงยา": "Pill pack", "ตัวใหญ่": "Large", "แผงยาวันนี้": "Today's pill pack", "ช่วงนี้ไม่มียา": "No medicine at this time", "ไม่มียา": "None",
  "ครบแล้ว": "Done", "กินแล้วทั้งหมด": "Mark all as taken", "กดเพื่อบันทึก": "Tap to record", "ใหม่": "New",
  // เตือนกินยา
  "คลินิกยังไม่เปิดส่ง": "Not yet switched on by the clinic", "คลินิกยังไม่เปิดส่งเตือนทาง LINE เปิดสวิตช์ไว้ได้ จะเริ่มส่งเมื่อคลินิกเปิด": "The clinic has not switched on LINE reminders yet. You can leave yours on; they will start once the clinic does.",
  // เมนูและหัวข้อ
  "สมุดสุขภาพ": "Health Book", "วันนี้": "Today", "ยา": "Medicines", "ค่าสุขภาพ": "Vitals", "ประวัติ": "History", "การตั้งค่า": "Settings",
  "เมนูหลัก": "Main menu", "ย้อนกลับ": "Back", "กราฟ": "Chart", "กราฟ 7 วัน": "7-day chart", "แฮปปี้เวลล์ คลินิกเวชกรรม": "HappiWell Clinic",
  "ยาของฉัน": "My medicines", "ยาวันนี้": "Today's medicines", "ผลแล็บ": "Lab results", "วัคซีน": "Vaccines", "วัคซีน\u200b": "Vaccine: ", "นัดหมาย": "Appointments",
  "ความดัน": "Blood pressure", "น้ำตาล": "Blood sugar", "ความดันและน้ำตาล": "Blood pressure & sugar", "วัคซีนและผลแล็บ": "Vaccines & lab results",
  "แนวโน้มค่าเลือด": "Blood test trends", "แนวโน้ม": "Trend", "นัดครั้งต่อไป": "Next appointment", "วัคซีนเข็มถัดไป": "Next vaccine dose",
  "ปรับแต่งหน้าแรก": "Customize home", "ข้อมูลส่วนตัว": "Personal info", "การเตือนกินยา": "Medicine reminders", "เตือนกินยา": "Medicine reminders",
  "สวัสดี": "Hello", "สวัสดี คุณ": "Hello ", "คุณ": "", "กำลังเปิดสมุดสุขภาพ…": "Opening your Health Book…", "กำลังดู": "Viewing",
  // ปุ่มทั่วไป
  "บันทึก": "Save", "ยกเลิก": "Cancel", "ส่งคำขอ": "Send request", "ดูทั้งหมด": "See all", "ดูเพิ่ม": "Show more", "เริ่มใช้งาน": "Get started",
  "กลับไปที่แชท": "Back to chat", "เพิ่ม": "Add", "เพิ่มยา": "Add medicine", "เพิ่มยาเอง": "Add my own medicine", "บันทึกยา": "Save medicine",
  "บันทึกความดัน": "Save blood pressure", "บันทึกน้ำตาล": "Save blood sugar", "บันทึกวัคซีน": "Save vaccine", "เพิ่มวัคซีน": "Add vaccine",
  "เพิ่มคนในครอบครัว": "Add a family member", "เปลี่ยนเวลา": "Change time", "เลือกเวลา": "Choose a time", "เลือกวัน": "Choose a day",
  "เลือกวันก่อน": "Choose a day first", "เลือกวันใหม่": "Choose a new day", "ขอเลื่อนนัด": "Request to reschedule", "ยืนยันนัด": "Confirm appointment",
  "ขอเลื่อน": "Reschedule", "ส่งคำขอเลื่อน": "Send reschedule request", "ไปที่ยาของฉัน": "Go to My medicines",
  // ยา
  "ยาจากคลินิก": "Medicines from the clinic", "ยาที่ได้รับ": "Medicines received", "ยาใช้เมื่อมีอาการ": "As-needed medicines", "ใช้เมื่อมีอาการ": "As needed",
  "ใช้แล้วตอนนี้": "Used just now", "ยกเลิกครั้งล่าสุด": "Undo last use", "กดเมื่อกิน": "Tap when taken", "ยกเลิกกินแล้ว": "Undo taken", "กินแล้ว": "Taken",
  "กินครบแล้ว": "All taken", "ถึงเวลา": "due now", "ชื่อยา": "Medicine name", "ขนาดที่กิน": "Dose", "เวลากิน": "Times", "กินตอนไหน": "When to take",
  "ก่อนอาหาร": "Before meals", "หลังอาหาร": "After meals", "วันเริ่ม": "Start date", "วันสุดท้าย": "End date", "เตือนทาง LINE": "LINE reminder",
  "เตือนทาง": "Remind via", "เตือนกินยาทาง LINE": "Medicine reminders via LINE", "ตามเวลาของยาแต่ละตัว": "At each medicine's times",
  "เปิดเตือน": "Reminder on", "เปิดเตือนกินยา": "Turn on reminders", "ขอแจ้งเตือนกินยา": "Ask for reminders", "ย้ายเวลาเตือน": "Move reminder times",
  "ย้ายเวลาเตือนแล้ว": "Reminder times moved", "ขอแก้วิธีกิน": "Ask to change directions", "ส่งคำขอแก้แล้ว": "Change request sent",
  "ส่งคำขอแก้วิธีกินแล้ว": "Change request sent", "วิธีกินที่แพทย์สั่งให้คุณ": "Directions your doctor gave you", "ตอนนี้:": "Now:",
  "คลินิกสั่ง": "Prescribed", "บันทึกเอง": "Added by me", "รับยา": "Received", "ครั้งที่": "Time", "วันละ": "Daily,", "ครั้งเท่าเดิม เลือกเวลาที่สะดวก": "times as before. Choose times that suit you.",
  "เจ้าหน้าที่จะตรวจและแก้ให้ในสมุด": "Our staff will check and update it in your book.", "เช่น กินครั้งละครึ่งเม็ด วันละครั้งตอนเช้า": "e.g. half a tablet once a day in the morning",
  "เช่น METFORMIN 500 MG": "e.g. METFORMIN 500 MG", "เช่น 1 เม็ด": "e.g. 1 tablet", "เม็ด": "tablet",
  "วันนี้ไม่มียาที่ต้องกิน": "No medicines to take today", "ยังไม่มียาในสมุด": "No medicines in your book yet", "ยาจากคลินิกจะขึ้นเองหลังรับยา": "Medicines from the clinic appear here after you collect them.",
  "ยาแต่ละมื้อและปุ่มกดเมื่อกิน": "Each dose, with a button to tap when taken", "วันนี้ยังไม่ได้ใช้": "Not used today", "วันนี้ใช้": "Used today:", "ครั้ง · ล่าสุด": "times · last at",
  "ครั้ง ตั้งแต่": "times since", "บันทึกแล้ว ใช้": "Saved: used", "บันทึกแล้ว": "Saved", "บันทึกยาแล้ว": "Medicine saved", "เพิ่มแล้ว": "Added", "เพิ่มไม่สำเร็จ": "Could not add",
  "ส่งคำขอแล้ว เจ้าหน้าที่จะใส่วิธีกินให้": "Request sent. Our staff will add the directions.", "ส่งคำขอแล้ว เจ้าหน้าที่จะใส่วิธีกินและเปิดเตือนให้": "Request sent. Our staff will add the directions and turn on reminders.",
  "ใช้เมื่อมีอาการ ไม่มีเวลากินประจำ": "As needed, no fixed times", "ข้อความเตือนตามเวลา กดบันทึกได้ในแชท": "Timed reminders; tap to log in chat", "เตือนกินยาทาง LINE ": "Medicine reminders via LINE ",
  "ยาเช้า": "Morning medicines", "ยากลางวัน": "Midday medicines", "ยาเย็น": "Evening medicines", "ยาก่อนนอน": "Bedtime medicines", "เช้า": "Morning", "กลางวัน": "Midday", "เย็น": "Evening", "ก่อนนอน": "Bedtime",
  // ค่าสุขภาพ
  "ตัวบน": "Systolic", "ตัวล่าง": "Diastolic", "ชีพจร": "Pulse", "น้ำตาล mg/dL": "Sugar mg/dL", "ก่อน": "Before", "หลัง": "After", "เวลาที่วัด": "Time measured",
  "7 วันล่าสุด": "Last 7 days", "ยังไม่มีค่าใน": "No readings in", "ยังไม่มีค่า กดเพื่อบันทึก": "No readings yet. Tap to add one.", "ยังไม่มีค่าความดัน": "No blood pressure readings yet",
  "บันทึกค่าแรกเพื่อดูแนวโน้มย้อนหลัง": "Save your first reading to see trends over time.", "บันทึกเองที่บ้าน ดูแนวโน้มย้อนหลัง": "Record at home and see trends over time",
  "เป้าหมาย ก่อนอาหาร": "Target: before meals", "หลังอาหารไม่เกิน": "after meals no more than", "ตัวบนต้องอยู่ระหว่าง": "Systolic must be between", "ตัวล่างต้องอยู่ระหว่าง": "Diastolic must be between",
  "ตัวล่างต้องน้อยกว่าตัวบน": "Diastolic must be lower than systolic", "ชีพจรต้องอยู่ระหว่าง": "Pulse must be between", "น้ำตาลต้องอยู่ระหว่าง": "Sugar must be between",
  "ปกติ": "Normal", "ในเกณฑ์": "In range", "สูง": "High", "ต่ำ": "Low", "สูงมาก": "Very high", "ผิดปกติ": "Abnormal", "สูงมาก ควรพบแพทย์": "Very high. See a doctor.", "ต้องดู": "Watch:",
  "ล่าสุด": "Latest", "ค่าล่าสุด": "Latest value", "ครั้งล่าสุด ค่าล่าสุด": "Latest reading", "วันล่าสุด": "Latest date", "ครั้งก่อน": "Previous", "ผลใหม่": "New result",
  "ตัวอย่าง: เปิด": "Demo: opened", "น้ำหนัก": "Weight", "อุณหภูมิ": "Temperature", "กก.": "kg",
  // แล็บ
  "ผลตรวจเลือด": "Blood test results", "ผลย้อนหลัง": "Past results", "ค่าอ้างอิง": "Reference range", "ดูผล": "View result", "ส่งตรวจ": "Sent for testing",
  "ผลล่าสุด ขึ้นป้ายเมื่อมีผลใหม่": "Latest result, with a badge when new", "ดูผลฉบับเต็มได้ในไฟล์": "See the full report in the file",
  "มีข้อสงสัยเกี่ยวกับผล ทักแชทถามคลินิกได้เลย": "Questions about your results? Message the clinic in chat.",
  "ค่าอ้างอิงเป็นของห้องแล็บ ใช้ดูแนวโน้มเท่านั้น ปรึกษาแพทย์เมื่อต้องการแปลผล": "Reference ranges come from the lab and are for trends only. Ask your doctor to interpret results.",
  "แสดงเมื่อมีค่าผิดปกติที่เคยตรวจมาแล้ว": "Shown when a previously tested value is abnormal", "ยังไม่มีผลที่ใช้ดูแนวโน้มได้": "No results available for trends yet",
  "ช่วงนี้มีผลครั้งเดียว ลองเลือกช่วงที่กว้างขึ้น": "Only one result in this period. Try a longer range.", "เปิดไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง": "Could not open the file. Please try again.",
  // วัคซีน / ประวัติ / นัด
  "วันที่ฉีด": "Date given", "สถานที่ฉีด": "Place given", "ชื่อวัคซีน": "Vaccine name", "เข็มที่": "Dose", "เข็ม": "dose", "ทั้งหมดกี่เข็ม": "Total doses", "นัดเข็มถัดไป": "Next dose appointment",
  "ยังไม่มีวัคซีนในสมุด": "No vaccines in your book yet", "วัคซีนที่ฉีดที่คลินิกจะขึ้นเอง": "Vaccines given at the clinic appear automatically", "บันทึกวัคซีนแล้ว": "Vaccine saved",
  "คลินิกบันทึก": "Recorded by clinic", "เช่น ไข้หวัดใหญ่": "e.g. Influenza", "เช่น โรงพยาบาลใกล้บ้าน": "e.g. hospital near home", "เคยมาคลินิกแล้ว": "Visited the clinic before", "ยังไม่เคยมาคลินิก": "Never visited the clinic",
  "ทั้งหมด": "All", "มาคลินิก": "Clinic visit", "ตรวจรักษา": "Consultation", "การวินิจฉัย": "Diagnosis", "ยังไม่มีประวัติ": "No history yet",
  "ยังไม่มีประวัติ เชื่อมกับประวัติคลินิกเพื่อดูการตรวจและผลแล็บ": "No history yet. Link to your clinic record to see visits and lab results.",
  "ยังไม่มีนัด": "No appointments", "รอยืนยัน": "Awaiting confirmation", "ยืนยันแล้ว": "Confirmed", "ยืนยันนัดแล้ว": "Appointment confirmed", "ส่งคำขอเลื่อนแล้ว รอคลินิกยืนยัน": "Reschedule request sent. Waiting for the clinic to confirm.",
  "รอคลินิกยืนยัน": "Waiting for clinic confirmation", "นัดใหม่": "New appointment", "ส่งคำขอนัด": "Send request", "ส่งคำขอนัดแล้ว รอคลินิกยืนยัน": "Request sent. Waiting for the clinic to confirm.",
  "นัดให้ใคร": "Who is it for", "เรื่องที่นัด": "Reason", "เช่น ตรวจสุขภาพก่อนเข้างาน": "e.g. pre-employment check-up", "เรื่องที่ต้องการนัด": "Reason for the appointment",
  "แก้คำขอ": "Edit request", "ยกเลิกคำขอ": "Cancel request", "ยกเลิกคำขอนัดแล้ว": "Request cancelled", "มีคำถาม ทักแชท": "Questions? Message us", "ช่วงเช้า": "Morning", "ช่วงบ่าย": "Afternoon", "ทั้งวัน": "All day", "เลือกเรื่อง วัน และเวลาที่สะดวก คลินิกจะยืนยันนัดทาง": "Pick a reason, day and time. The clinic will confirm on", "คลินิกจะยืนยันนัดทาง": "The clinic will confirm on", "แล้วพิมพ์คำถาม": "and type your question",
  "คลินิกจะยืนยันนัดทาง LINE": "The clinic will confirm on LINE", "เลือกเรื่อง วัน และเวลาที่สะดวก คลินิกจะยืนยันนัดทาง LINE": "Pick a reason, day and time. The clinic will confirm on LINE.",
  "เปิดแชทของคลินิกใน LINE แล้วพิมพ์คำถาม": "Open the clinic chat in LINE and type your question", "ต้องการนัดใหม่": "Need a new appointment", "นัดใหม่ ทักแชท": "New appointment? Message us", "แล้วพิมพ์วันที่สะดวก": "then type a convenient date",
  "ทักแชทบอกวันที่สะดวก เจ้าหน้าที่จะลงนัดให้": "Message us a convenient date and our staff will book it.", "ไม่สะดวกวันไหนเลย ให้เจ้าหน้าที่โทร": "None of these work. Ask staff to call.",
  "ส่งเรื่องแล้ว เจ้าหน้าที่จะโทรหา": "Sent. Our staff will call you.", "เจ้าหน้าที่จะติดต่อกลับ": "Our staff will contact you", "ช่วงนี้ไม่มีวันว่างให้เลือก": "No available days to choose right now",
  "แสดงเมื่อมีนัด": "Shown when you have an appointment", "แสดงเมื่อใกล้ถึงกำหนด": "Shown when due soon", "ผลแล็บ ": "Lab results ",
  // วันที่/เวลา
  "เมื่อวาน": "Yesterday", "อีก": "in", "วัน": "days", "เวลา": "Time", "วันที่": "Date", "ถึง": "to", "ประมาณ": "about", "ประมาณจากน้ำหนักและ": "Estimated from weight and",
  "อา.": "Sun", "จ.": "Mon", "อ.": "Tue", "พ.": "Wed", "พฤ.": "Thu", "ศ.": "Fri", "ส.": "Sat",
  "วันอาทิตย์": "Sunday", "วันจันทร์": "Monday", "วันอังคาร": "Tuesday", "วันพุธ": "Wednesday", "วันพฤหัสบดี": "Thursday", "วันศุกร์": "Friday", "วันเสาร์": "Saturday",
  "วว/ดด/ปปปป": "dd/mm/yyyy", "ไม่กำหนด": "Not set", "จาก": "of",
  // ครอบครัว / เริ่มต้น
  "ดูสมุดสุขภาพของ": "View the Health Book of", "ของคุณและคนในครอบครัว ในแอป": "For you and your family, in the", "คนในครอบครัว": "Family members", "ความสัมพันธ์": "Relationship", "ชื่อ-นามสกุล": "Full name",
  "ชื่อ": "Name", "วันเกิด": "Date of birth", "ส่วนสูง (ซม.)": "Height (cm)", "บันทึกส่วนสูงแล้ว": "Height saved", "เปิดแชทของคลินิกใน": "Open the clinic chat in", "เข้าใช้ด้วยบัญชี": "Signed in with LINE account",
  "เข้าใช้ด้วยบัญชี LINE:": "Signed in with LINE account:", "คู่สมรส": "Spouse", "พ่อแม่": "Parent", "ลูก": "Child", "อื่นๆ": "Other", "ฉัน": "Me", "ไม่ทราบ": "Unknown",
  "เชื่อมกับประวัติคลินิก": "Link to clinic record", "เห็นยา วัคซีน และผลแล็บจากคลินิก": "See your medicines, vaccines and lab results from the clinic", "ผูกแล้ว ข้อมูลจากคลินิกจะขึ้นในสมุดทันที": "Linked. Clinic data will appear in your book right away.",
  "เตือนกินยา ": "Medicine reminders ", "ข้อมูลจากคลินิกขึ้นให้อัตโนมัติ": "Clinic data appears automatically", "ให้เจ้าหน้าที่ผูกให้ที่เคาน์เตอร์คลินิก": "Ask staff at the clinic counter to link it for you",
  "ต้องการแก้ชื่อหรือเบอร์โทร แจ้งเจ้าหน้าที่ทางแชทได้เลย": "To change your name or phone number, tell our staff in chat.", "การยินยอมข้อมูล": "Data consent", "นโยบายความเป็นส่วนตัว": "Privacy policy",
  "ผู้ใหญ่: เจ้าตัวต้องยินยอม": "Adults: the person must consent", "ลูก: นำสูติบัตรมาแสดง": "Children: bring the birth certificate", "เช่น ด.ญ.ใบเตย รักดี": "e.g. Baitoey Rakdee",
  // ตั้งค่า
  "ขนาดตัวอักษร": "Text size", "ใหญ่": "Large", "โหมดหน้าจอ": "Display mode", "ตามเครื่อง": "System", "สว่าง": "Light", "มืด": "Dark", "ภาษา": "Language", "ไทย": "ไทย",
  "เลือกและเรียงการ์ดในหน้าวันนี้": "Choose and order the cards on Today", "ลากเพื่อเรียงลำดับ": "Drag to reorder", "แสดง": "Show", "ผลล่าสุด ": "Latest result ",
  // ข้อความระบบ
  "กรุณาเปิดจาก LINE อีกครั้ง": "Please open this from LINE again.", "เชื่อมต่อไม่ได้ ลองใหม่อีกครั้ง": "Could not connect. Please try again.", "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง": "That did not work. Please try again.",
  "โหลดไม่สำเร็จ": "Could not load", "บันทึกไม่สำเร็จ": "Could not save", "ยังไม่ได้ตั้งค่าสมุดสุขภาพ กรุณาติดต่อคลินิก": "The Health Book is not set up yet. Please contact the clinic.",
  "เปิดผ่าน LINE ไม่สำเร็จ กรุณาเปิดจากแอป LINE อีกครั้ง": "Could not open through LINE. Please open it from the LINE app again.", "เปิดผ่าน": "Open via", "ไม่สำเร็จ กรุณาเปิดจากแอป": "Failed. Please open from the app",
  "ส่งรหัส": "Send the", "ตัวบนใบนัดมาในแชทของคลินิก หรือแจ้งเจ้าหน้าที่ที่เคาน์เตอร์ให้ผูกบัญชี": "code on your appointment slip in the clinic chat, or ask staff at the counter to link your account.",
  "นี้ ผูกแล้วยา วัคซีน และผลแล็บจากคลินิกจะขึ้นในสมุดเอง": "Once linked, medicines, vaccines and lab results from the clinic appear in your book automatically.",
  "กรุณาเปิดจาก": "Please open from", "แล้ว": "done", "เช่น": "e.g.", "วัดที่คลินิก": "measured at the clinic", "แพทย์": "Doctor", "เตือนกินยาทาง": "Medicine reminders via",
  "อาทิตย์": "Sunday", "จันทร์": "Monday", "อังคาร": "Tuesday", "พุธ": "Wednesday", "พฤหัสบดี": "Thursday", "ศุกร์": "Friday", "เสาร์": "Saturday",
  "ขอเป็น": "Requested:", "เดิม": "as before", "เดือน": "months", "6 เดือน": "6 months", "1 ปี": "1 year", "ปี": "year",
  "ที่คลินิกวัดล่าสุด กรอกค่าจริงเพื่อให้ตรงขึ้น": "last measured at the clinic. Enter your own value for a closer estimate.",
  // ข้อความจากเซิร์ฟเวอร์ (ตอบกลับเมื่อบันทึกไม่ได้ ฯลฯ)
  "ไม่พบข้อมูลคนนี้": "Person not found", "ไม่พบข้อมูลคนนี้ในบัญชี": "Person not found in this account", "ไม่พบข้อมูล": "Not found", "ส่วนสูงต้องอยู่ระหว่าง": "Height must be between", "ซม.": "cm",
  "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง": "Could not save. Please try again.", "เริ่มใช้งานไม่สำเร็จ ลองใหม่อีกครั้ง": "Could not get started. Please try again.", "กรอกชื่อ-นามสกุล": "Enter a full name",
  "เพิ่มได้ไม่เกิน": "You can add at most", "เพิ่มไม่สำเร็จ ลองใหม่อีกครั้ง": "Could not add. Please try again.", "กรอกชื่อยา": "Enter the medicine name", "เลือกเวลากินอย่างน้อย": "Choose at least",
  "เวลา หรือเลือก ใช้เมื่อมีอาการ": "time, or choose As needed", "วันสุดท้ายต้องไม่ก่อนวันเริ่ม": "The end date cannot be before the start date", "บันทึกยาไม่สำเร็จ ลองใหม่อีกครั้ง": "Could not save the medicine. Please try again.",
  "ไม่พบยานี้": "Medicine not found", "ยานี้ไม่มีเวลาเตือน": "This medicine has no reminder times", "เลือกให้ครบ": "Choose all", "เวลา ถ้าต้องการเปลี่ยนจำนวนครั้ง กดขอแก้วิธีกิน": "times. To change how many times a day, ask to change directions.",
  "ยาที่คลินิกสั่ง แก้ได้ที่คลินิก": "Prescribed medicines can be changed at the clinic", "ไม่พบยานี้ หรืออยู่ในสมุดแล้ว": "Medicine not found, or already in your book", "ยานี้ยังไม่มีวิธีกิน กดขอให้เจ้าหน้าที่ใส่ให้": "No directions yet. Ask staff to add them.",
  "รับประทาน": "Take", "ยาที่บันทึกเองแก้ได้เลย": "Medicines you added can be edited directly", "พิมพ์วิธีกินที่ต้องการ": "Type the directions you want", "ส่งคำขอไม่สำเร็จ": "Could not send the request",
  "ยานี้ไม่ใช่ยาใช้เมื่อมีอาการ": "This is not an as-needed medicine", "ไม่พบมื้อนี้": "Dose not found", "ไม่พบรายการนี้": "Item not found", "ค่าที่วัดที่คลินิกลบไม่ได้": "Readings taken at the clinic cannot be deleted",
  "กรอกชื่อวัคซีน": "Enter the vaccine name", "เลือกวันที่ฉีด": "Choose the date given", "นัดตรวจ": "Check-up", "ไม่พบนัดนี้": "Appointment not found", "ไม่พบการตรวจนี้": "Visit not found", "ไม่พบผลนี้": "Result not found",
  "ครอบครัว": "Family", "ของคุณ": "Yours", "ครั้ง": "times",
  "มกราคม": "January", "กุมภาพันธ์": "February", "มีนาคม": "March", "เมษายน": "April", "พฤษภาคม": "May", "มิถุนายน": "June", "กรกฎาคม": "July", "สิงหาคม": "August", "กันยายน": "September", "ตุลาคม": "October", "พฤศจิกายน": "November", "ธันวาคม": "December",
  "ผลตรวจออกแล้ว": "Your results are ready.", "กรุณามาพบแพทย์": "Please see the doctor.", "แพทย์จะอธิบายผลและแนวทางดูแลให้ที่คลินิก ผลของครั้งนี้จะแสดงในสมุดหลังพบแพทย์": "The doctor will explain your results at the clinic. They will appear in your book after the visit.",
  "นัดพบแพทย์": "Book a doctor visit", "คำแนะนำจากคลินิก": "Advice from the clinic", "ขอนัดฉีดวัคซีน": "Book a vaccination", "ส่งคำขอแล้ว เจ้าหน้าที่จะติดต่อกลับ": "Request sent. Our staff will contact you.",
  "อัปเดตไม่สำเร็จ ข้อมูลอาจไม่ล่าสุด": "Could not update. Data may be out of date.",
  "กำลังเตรียมผลตรวจ": "Preparing your results", "ระบบกำลังอ่านค่าจากผลแล็บ อีกสักครู่หน้านี้จะแสดงผลให้เอง": "We are reading the values from your lab report. This page will show them shortly.",
  // EKG
  "ผล EKG": "ECG result", "ควรพบแพทย์": "Please see the doctor", "แพทย์อ่านผล": "Doctor's reading", "ดูไฟล์ผล EKG": "View ECG file", "ตัวอย่าง: เปิดไฟล์": "Demo: open file",
  // แต้มสุขภาพ
  "แต้มสุขภาพ": "Health points", "แต้ม": "points", "แต้มที่ใช้ได้": "Points available", "แต้ม · แลกส่วนลดที่คลินิก": "points · redeem for clinic discounts",
  "แต้มสุขภาพใช้ได้กับคนไข้ที่มีประวัติที่คลินิก ให้เจ้าหน้าที่ผูกสมุดกับประวัติก่อน": "Health points are for patients with a clinic record. Ask our staff to link your book to your record first.",
  "แลกส่วนลด": "Redeem a discount:", "บาท": "baht", "แต้มพอแลกทุกรางวัลแล้ว": "You have enough points for any reward", "ใช้ได้ถึง": "Valid until",
  "เริ่มเก็บแต้ม": "Points start on", "รหัสส่วนลดที่ยังไม่ได้ใช้": "Unused discount codes", "บาท · ใช้ได้ถึง": "baht · valid until", "แต้มทั้งหมดหมดอายุ": "All points expire on",
  "วิธีได้แต้ม": "How to earn", "แลกรางวัล": "Rewards", "ยังไม่มีแต้ม มาตามนัดและตรวจตามรอบเพื่อเริ่มเก็บแต้ม": "No points yet. Keep your appointments and regular check-ups to start earning.",
  "นับเฉพาะค่าที่วัดและตรวจที่คลินิก · แต้มหมดอายุทุกสิ้นปี": "Only readings and tests done at the clinic count · points expire at the end of each year",
  "บาท · ใช้": "baht · uses", "แลก": "Redeem", "ใช้ได้": "Valid for", "รางวัลต่อใบเสร็จ · ใช้กับรายการที่ชำระเงินเอง": "reward per receipt · for self-paid items only",
  "แต้ม · เหลือ": "points · leaves", "กำลังแลก…": "Redeeming…", "แลกเลย": "Redeem now", "รหัสส่วนลด": "Discount code", "ส่วนลด": "Discount:",
  "แสดงรหัสนี้ที่เคาน์เตอร์ตอนชำระเงิน": "Show this code at the counter when you pay", "ใช้": "Uses", "ยกเลิก คืนแต้ม": "Cancel, refund points", "เสร็จ": "Done",
  "ยกเลิกแล้ว คืนแต้มให้แล้ว": "Cancelled. Points refunded.", "แต้มไม่พอ": "Not enough points", "ไม่พบรางวัลนี้": "Reward not found", "ยังไม่เปิดให้แลกแต้ม": "Redeeming is not open yet",
  "แลกแต้มได้เฉพาะคนไข้ที่มี HN": "Only patients with a clinic record can redeem points", "ไม่พบรหัสนี้": "Code not found", "แต้มสุขภาพ ": "Health points ",
  "คุมโรคได้ดี": "Good control", "มาตามนัด": "Keeping appointments", "ตรวจตามรอบ": "Regular check-ups", "บันทึกในสมุด": "Logging in your book",
  "ความดันที่คลินิกอยู่ในเกณฑ์": "Clinic blood pressure on target", "ค่าน้ำตาลสะสม (HbA1c) อยู่ในเกณฑ์": "HbA1c on target", "ค่าน้ำตาลสะสมอยู่ในเกณฑ์": "HbA1c on target",
  "ค่าน้ำตาลสะสมลดลงจากครั้งก่อน": "HbA1c lower than last time", "มาตรงวันนัด": "Came on the appointment day", "มาครบทุกนัดใน 6 เดือน": "Kept every appointment for 6 months",
  "ตรวจค่าน้ำตาลสะสม": "HbA1c test", "ตรวจไขมันในเลือด": "Blood lipid test", "ตรวจการทำงานของไต": "Kidney function test", "ตรวจโปรตีนในปัสสาวะ": "Urine protein test",
  "ตรวจตา": "Eye exam", "ตรวจเท้า": "Foot exam", "ตรวจสุขภาพประจำปี": "Annual check-up", "ฉีดวัคซีนที่คลินิก": "Vaccine at the clinic", "ฉีดวัคซีนครบชุด": "Completed a vaccine series",
  "บันทึกความดัน 3 วันขึ้นไป": "Logged blood pressure on 3+ days", "บันทึกน้ำตาล 3 วันขึ้นไป": "Logged blood sugar on 3+ days", "เจ้าหน้าที่ปรับแต้ม": "Adjusted by staff",
  "เดือนละครั้ง": "once a month", "ทุก 3 เดือน": "every 3 months", "เดือนละไม่เกิน 2 ครั้ง": "up to twice a month", "6 เดือนละครั้ง": "every 6 months", "ปีละครั้ง": "once a year",
  "เข็มละ": "per dose", "ต่อชุด": "per series", "สัปดาห์ละครั้ง": "once a week",
  "วัคซีนไข้หวัดใหญ่": "Flu vaccine", "ตรวจแล็บ 1 รายการ": "One lab test", "ตรวจคลื่นไฟฟ้าหัวใจ": "ECG", "วัคซีนปอดอักเสบ": "Pneumococcal vaccine", "วัคซีนไข้เลือดออก": "Dengue vaccine",
  "ตรวจสุขภาพชุดใหญ่ชาย": "Full check-up (men)", "ตรวจสุขภาพชุดเล็ก": "Basic check-up", "ตรวจสุขภาพชุดใหญ่หญิง": "Full check-up (women)", "วัคซีน HPV": "HPV vaccine",
  "รายการ": "items", "เมื่อมีอาการ": "when symptoms occur", "อีกครั้ง": "again", "ดู": "View", "หน้า": "page",
};

const VACCINES: Record<string, string> = {
  "ตับอักเสบบี": "Hepatitis B", "ตับอักเสบเอ": "Hepatitis A", "พิษสุนัขบ้า": "Rabies", "ไข้หวัดใหญ่": "Influenza", "บาดทะยัก": "Tetanus", "ไข้เลือดออก": "Dengue",
  "ปอดอักเสบ": "Pneumococcal", "อีสุกอีใส": "Chickenpox", "หัด คางทูม หัดเยอรมัน": "MMR (measles, mumps, rubella)", "ไข้สมองอักเสบ (JE)": "Japanese encephalitis (JE)",
  "ไทฟอยด์": "Typhoid", "ไข้กาฬหลังแอ่น": "Meningococcal", "โควิด-19": "COVID-19", "โรต้า": "Rotavirus",
};

/** วิธีกินยาที่เจ้าหน้าที่พิมพ์เอง แสดงตามที่กรอก · แปลเฉพาะข้อความสำเร็จรูปของระบบ */
const USAGE_PRESETS: Record<string, string> = { "รับประทานจนหมด": "Take until finished" };
/** ข้อความที่ระบบประกอบเอง ("1 เม็ด หลังอาหาร") ต่างจากที่เจ้าหน้าที่พิมพ์ → แปลได้ */
const GENERATED_USAGE = /^[\d.\/\-–]+ ?(เม็ด|หยด|แคปซูล|ซอง|ช้อนชา|ช้อนโต๊ะ|ซีซี|มล\.)?( ?(ก่อนอาหาร|หลังอาหาร|เมื่อมีอาการ))?$|^(ก่อนอาหาร|หลังอาหาร|เมื่อมีอาการ)$/;
export const usageToEnglish = (t: string) => USAGE_PRESETS[t.trim()] ?? (GENERATED_USAGE.test(t.trim()) ? toEnglish(t) : t);

const DICT: [string, string][] = Object.entries({ ...WORDS, ...VACCINES });
const EXACT = new Map(DICT);
/** แทนที่ทั้งวลีในข้อความผสม: ใช้เฉพาะวลียาว ≥ 4 ตัวอักษร เรียงยาวก่อน */
const PHRASES = DICT.filter(([k]) => k.length >= 4).sort((a, b) => b[0].length - a[0].length);

const THAI = /[ก-๙]/;
const WD_EN: Record<string, string> = { "อา.": "Sun", "จ.": "Mon", "อ.": "Tue", "พ.": "Wed", "พฤ.": "Thu", "ศ.": "Fri", "ส.": "Sat" };
/** รูปประโยคที่คำสลับลำดับหรือรวมกับตัวเลขในข้อความเดียว */
const LOOK_EN: Record<string, string> = { "ขาว": "white", "ครีม": "cream", "เหลือง": "yellow", "ส้ม": "orange", "ชมพู": "pink", "แดง": "red", "น้ำตาล": "brown", "เขียว": "green", "ฟ้า": "blue", "ม่วง": "purple", "เทา": "gray", "ดำ": "black" };
const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^(เม็ดกลม|เม็ดรี|เม็ดยาว|แคปซูล) สี([ก-๙]+)(?:-([ก-๙]+))?( เคลือบ)?( มีขีดกลาง)?$/, (_m, k, a, b, co, sc) => `${k === "แคปซูล" ? "Capsule" : WORDS[k]}, ${LOOK_EN[a] ?? a}${b ? `/${LOOK_EN[b] ?? b}` : ""}${co ? ", coated" : ""}${sc ? ", with a score line" : ""}`],
  [/ และอีก (\d+) รายการ$/, (_m, n) => ` and ${n} more`],
  [/^1 รายการ$/, () => "1 item"],
  [/^เหลือ (\d+) วัน$/, (_m, n) => `${n} day${n === "1" ? "" : "s"} left`],
  [/^เกินเกณฑ์ (\d+) ครั้ง$/, (_m, n) => `${n} above target`],
  [/^หมดแล้ว (\d+) วัน$/, (_m, n) => `ran out ${n} day${n === "1" ? "" : "s"} ago`],
  [/^วัด (\d+) ครั้ง$/, (_m, n) => `${n} reading${n === "1" ? "" : "s"}`],
  [/^กินแล้วทั้ง (\d+) รายการ$/, (_m, n) => `Mark all ${n} as taken`],
  [/^(วันนั้นกินยา|วันนี้กินยาแล้ว) (\d+) จาก (\d+)$/, (_m, k, a, b) => `${a} of ${b} doses taken ${k === "วันนั้นกินยา" ? "that day" : "today"}`],
  [/^ยา(เช้า|กลางวัน|เย็น|ก่อนนอน)$/, (_m, p) => `${WORDS[p]} medicines`],
  [/^(อา\.|จ\.|อ\.|พ\.|พฤ\.|ศ\.|ส\.)(?= )/, (_m, d) => WD_EN[d]],
  [/^(อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์)(?= )/, (_m, d) => WORDS[d]],
  [/วัคซีน(\S.*?) เข็ม (\d+)/, (_m, name, n) => `${toEnglish(name)} vaccine, dose ${n}`],
  [/ยา (\d+) รายการ/g, (_m, n) => `${n} medicine${n === "1" ? "" : "s"}`],
  [/ถึง(?= \d)/g, () => "to"],
  [/^(ฉัน|ลูก|คู่สมรส|พ่อแม่|อื่นๆ)(?= )/, (_m, d) => WORDS[d]],
  [/อีก (\d+) วัน/g, (_m, n) => `in ${n} ${n === "1" ? "day" : "days"}`],
  [/(\d)\s*(เม็ด|หยด|แคปซูล|ซอง|ช้อนชา|ช้อนโต๊ะ|ซีซี|มล\.|ครั้ง)(?![ก-๙])/g, (_m, n, u) => `${n} ${({ "เม็ด": "tablet(s)", "หยด": "drop(s)", "แคปซูล": "capsule(s)", "ซอง": "sachet(s)", "ช้อนชา": "tsp", "ช้อนโต๊ะ": "tbsp", "ซีซี": "cc", "มล.": "mL", "ครั้ง": "time(s)" } as Record<string, string>)[u]}`],
  [/(\d+) วัน(?![ก-๙])/g, (_m, n) => `${n} ${n === "1" ? "day" : "days"}`],
];
/** ปี พ.ศ. 2 หลักในวันที่เลข (17/12/69) → ค.ศ. 4 หลัก (17/12/2026) */
const BE_DATE = /\b(\d{1,2})\/(\d{1,2})\/(\d{2})\b/g;
const ceDates = (t: string) => t.replace(BE_DATE, (m, d, mo, y) => (+y >= 60 && +y <= 99 && +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? `${d}/${mo}/${1957 + +y}` : m));

/** แปลข้อความหนึ่งก้อน (ข้อความใน DOM หรือ attribute) เป็นอังกฤษ · ไม่เจอคำแปลคงเดิม */
export function toEnglish(text: string): string {
  if (!text) return text;
  let out = text;
  if (THAI.test(out)) {
    const lead = out.match(/^\s*/)![0], tail = out.match(/\s*$/)![0];
    const core = out.trim();
    const hit = EXACT.get(core);
    if (hit !== undefined) out = lead + hit + tail;
    else {
      for (const [re, fn] of PATTERNS) out = out.replace(re, fn as (...a: string[]) => string);
      for (const [th, en] of PHRASES) if (out.includes(th)) out = out.split(th).join(en);
    }
  }
  // ปี พ.ศ. 4 หลักที่ตามหลังชื่อเดือน (17 ธันวาคม 2569) → ค.ศ.
  out = out.replace(/(January|February|March|April|May|June|July|August|September|October|November|December) (25\d{2})\b/g, (_m, mo, y) => `${mo} ${+y - 543}`);
  return ceDates(out);
}

/** ข้อความไทยที่ยังเหลือหลังแปล (ใช้ในเทสต์และตรวจตกหล่น) */
export const leftoverThai = (text: string) => (THAI.test(toEnglish(text)) ? toEnglish(text) : null);
