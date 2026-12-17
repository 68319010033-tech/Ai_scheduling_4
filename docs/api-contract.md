# API Contract — AI60-FINAL (`Ai_scheduling_4`)

เอกสารข้อตกลงกลางระหว่าง **Frontend (`./frontend`)** และ **Backend (`./backend`)** ตามโจทย์ **AI60-FINAL · Smart Campus: Resource Clash Challenge**

## 1. การตั้งค่าการเชื่อมต่อ

| รายการ | ค่าที่ตกลง |
| :--- | :--- |
| Local Backend URL | `http://localhost:8000` (ปรับได้ใน `frontend/vite.config.js`) |
| API Prefix | `/api` |
| Frontend Toggle | ตั้งค่า `VITE_USE_BACKEND_API=true` ใน `frontend/.env` เพื่อสลับจาก Local AI Solver มาเรียก Backend |

## 2. ชุดข้อมูลนำเข้า 7 ไฟล์ CSV (`DATA_A` / `DATA_B`)

| ไฟล์ | คอลัมน์ตามลำดับ | ข้อกำหนด |
| :--- | :--- | :--- |
| `teacher.csv` | `teacher_id, teacher_name, role` | รหัสครูไม่ซ้ำ, `role` ∈ `{Teacher, Leader}` |
| `room.csv` | `room_id, room_name, room_type, capacity` | `room_type` ∈ `{Theory, Lab}`, `capacity` เป็นจำนวนเต็มบวก |
| `student_group.csv` | `group_id, group_name, student_count, advisor` | `student_count > 0`, `advisor` อ้างอิง `teacher_id` |
| `teach.csv` | `teacher_id, subject_id` | คู่ครู–วิชาที่มีสิทธิ์สอน ไม่ซ้ำ |
| `timeslot.csv` | `timeslot_id, day, period, start, end` | `day` ∈ `Mon–Fri`, `period` ∈ `1–10`, `HH:MM` (ห้ามยึดลำดับแถว) |
| `register.csv` | `group_id, subject_id` | คู่กลุ่ม–วิชาที่ลงทะเบียน ไม่ซ้ำ |
| `subject.csv` | `subject_id, subject_name, theory, practice, credit` | `theory, practice >= 0`, `credit` เป็นหน่วยกิต (`HR01`, `ACT01`) |

## 3. เงื่อนไขบังคับ (`H1–H10`) และเงื่อนไขพิเศษจับสลาก (`A–E`)

- **Hard Constraints (`H1–H10`)**:
  - `H1`: จัดครบทุกคู่ใน `register.csv` ตาม `theory + practice`
  - `H2`: ใช้เฉพาะคาบที่มีจริงใน `timeslot.csv` และห้ามจัดคาบที่ 5 (`12:00–13:00`) ทุกวัน
  - `H3`: กลุ่มเรียนไม่ชน และไม่เกิน 8 คาบ/วัน
  - `H4`: ครู 1 คนสอนได้ 1 กลุ่มต่อช่วงเวลา
  - `H5`: ห้อง 1 ห้องใช้ได้ 1 กลุ่มต่อช่วงเวลา
  - `H6`: ครูต้องมีสิทธิ์สอนตาม `teach.csv`
  - `H7`: `capacity >= student_count`
  - `H8`: Output ใช้รหัสจริงทั้งหมด (`group_id, timeslot_id, subject_id, teacher_id, room_id`)
  - `H9`: ครูสอนได้ไม่เกิน 6 คาบ/วัน และ 26 คาบ/สัปดาห์ (รวม `HR01`, `ACT01`)
  - `H10`: แต่ละคู่ `group_id + subject_id` ใช้ครูคนเดิมทุกคาบตลอดสัปดาห์
- **Special Constraints (`specialRules`: array ของ `'A' | 'B' | 'C' | 'D' | 'E'`)**:
  - `A`: ห้องตรงประเภท (`practice > 0` → `Lab`, `practice = 0` → `Theory`, ยกเว้น `HR01`, `ACT01`)
  - `B`: ครู `role = Leader` ห้ามสอนวันอังคาร คาบ 8 (`15:00–16:00`)
  - `C`: `HR01` (1 คาบ) สอนโดยครู `advisor` ของกลุ่ม (และมีสิทธิ์ตาม `teach.csv`)
  - `D`: `ACT01` (2 คาบ) จัดวันพุธ คาบ 8–9 ติดกัน ครูและห้องเดิม
  - `E`: ทุกวิชาที่ `practice > 0` ยกเว้น `ACT01` จัด `theory + practice` เป็นบล็อกเดียวในวันเดียว คาบติดกัน ไม่ข้ามคาบพัก ครูและห้องเดิม

## 4. Endpoints หลัก

### `GET /api/health`
ตรวจความพร้อมของ Backend

### `POST /api/schedule/generate`
**Request Body (JSON):**
```json
{
  "datasets": {
    "teacher": [],
    "room": [],
    "student_group": [],
    "teach": [],
    "timeslot": [],
    "register": [],
    "subject": []
  },
  "specialRules": ["A", "D"],
  "customConstraints": [],
  "seed": 2569
}
```

**Response Body (JSON):**
```json
{
  "seed": 2569,
  "mode": "api",
  "algorithm": "CSP + MRV + Best-Fit + Repair",
  "durationMs": 48,
  "entries": [
    {
      "id": "entry-1",
      "group_id": "FG001",
      "timeslot_id": "1",
      "day": "Mon",
      "period": 1,
      "start": "08:00",
      "end": "09:00",
      "subject_id": "31901-0101",
      "teacher_id": "FT013",
      "room_id": "FL01"
    }
  ],
  "unscheduled": [],
  "baselineBenchmark": {
    "algorithm": "Baseline Sequential Greedy",
    "scheduled": 480,
    "totalRequired": 518,
    "unscheduled": 38,
    "conflicts": 0,
    "durationMs": 14,
    "roomUtilizationPct": 68.4
  },
  "agentTrace": []
}
```

## 5. รูปแบบไฟล์ผลลัพธ์ส่งคะแนน (`output.csv`)

ต้องมี **5 คอลัมน์ตามลำดับเป๊ะ ห้ามเพิ่มคอลัมน์**:

```csv
group_id,timeslot_id,subject_id,teacher_id,room_id
```
