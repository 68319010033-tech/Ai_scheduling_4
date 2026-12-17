# Frontend — ระบบจัดตารางเรียนอัตโนมัติ (AI Class Timetable Scheduler)

พัฒนาด้วย **Vue 3 + Vite + Tailwind CSS v4 + Pinia + Vue Router + Lucide Icons** ตามมาตรฐาน Emerald Vue Frontend Kit บน branch `feat/frontend`

## วิธีรันใช้งาน

```bash
cd frontend
npm install
npm run dev
```

เปิดเบราว์เซอร์ที่ `http://localhost:5173` (บัญชี Demo: `admin@school.ac.th` / `password123` หรือกดปุ่ม **เข้าใช้งานด่วนด้วยบัญชี Demo**)

## ตรวจสอบ Build

```bash
npm run build
```

## เส้นทาง (Routes) ที่รองรับ

| Route | คำอธิบาย |
| :--- | :--- |
| `/login` | หน้าเข้าสู่ระบบ (Emerald Orbit Backdrop + Demo Login) |
| `/` | ภาพรวม (Dashboard, Next-Step Hero, KPI, Readiness & Workflow Steps) |
| `/guide` | คู่มือการใช้งาน + โหลดชุดข้อมูลตัวอย่าง (สะอาด / ทดสอบ Auto-Fix) + Sample Files Modal |
| `/upload` | นำเข้าไฟล์ CSV 6 ตารางแบบ Dropzone ตรวจหัวตารางอัตโนมัติ + Backup/Restore JSON |
| `/validate` | ตรวจสอบข้อมูลแบบ Real-time + แก้ไขสด + Auto-Fix All ปลอดภัย + Undo + Cleaned ZIP |
| `/generate` | ตั้งกฎเสริม + เงื่อนไขกำหนดเอง + Seed คงที่/สุ่ม + Mock Solver + Saved Snapshots |
| `/timetable` | ดูตารางแยกกลุ่ม/อาจารย์/ห้อง + โหมดสี/ขาวดำ + โหมดย้ายคาบพร้อมตรวจชน + โหลด PNG |
| `/export` | ส่งออก Excel (`.xlsx`), Word (`.docx`), PDF โหลดตรง (`.pdf`) และ CSV (UTF-8 BOM) |

## การเชื่อมต่อ Backend ในอนาคต

1. ตั้งค่าพอร์ต Backend ใน `vite.config.js` (ค่าเริ่มต้น proxy `/api` → `http://localhost:8000`)
2. สร้างไฟล์ `.env` และตั้ง `VITE_USE_BACKEND_API=true` เพื่อสลับ `src/services/schedulerService.js` จาก Local Mock Solver ไปเรียก `/api/schedule/generate`
