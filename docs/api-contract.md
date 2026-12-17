# API Contract (`Ai_scheduling_4`)

เอกสารกลางสำหรับตกลงรายละเอียดการเชื่อมต่อระหว่าง **Frontend (`./frontend`)** และ **Backend (`./backend`)**

## 1. การตั้งค่าการเชื่อมต่อ

| รายการ | ค่าที่ตกลง (แก้ไขตามจริง) |
| :--- | :--- |
| Backend Framework | _เช่น FastAPI / Express / NestJS_ |
| Local Backend URL | `http://localhost:8000` _(หรือ `3000`)_ |
| API Prefix | `/api` |
| Auth Mode | _เช่น Demo / JWT Bearer / Session Cookie_ |

## 2. รูปแบบข้อมูลนำเข้า (Input Datasets / CSV)

ระบุชื่อไฟล์และคอลัมน์หลักที่ทั้งสองฝั่งใช้ร่วมกัน:

- _ตัวอย่าง: `teachers.csv` — `teacher_id, name, department`_
- _ตัวอย่าง: `rooms.csv` — `room_id, name, type, capacity`_
- _ตัวอย่าง: `subjects.csv` — `subject_id, name, hours, room_type`_

## 3. Endpoints หลัก

| Method | Path | คำอธิบาย |
| :--- | :--- | :--- |
| `GET` | `/api/health` | ตรวจสถานะ Backend |
| `POST` | `/api/auth/login` | เข้าสู่ระบบ (ถ้าเปิดใช้ Auth) |
| `POST` | `/api/schedule/validate` | ตรวจสอบความถูกต้องของข้อมูลนำเข้า (ถ้าทำฝั่ง Backend เพิ่มเติม) |
| `POST` | `/api/schedule/generate` | ส่งข้อมูล + กฎ/เงื่อนไข + `seed` เพื่อจัดตาราง |
| `GET` | `/api/schedules` | ดึงรายการตารางที่บันทึกไว้ |

## 4. รูปแบบ Error Response มาตรฐาน

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "คำอธิบายข้อผิดพลาดสำหรับแสดงใน ActionModal"
  }
}
```
