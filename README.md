# Ai_scheduling_4

โปรเจคระบบจัดตารางอัตโนมัติ (AI Scheduling) แยกโครงสร้างแบบ Monorepo ระหว่าง Frontend และ Backend

## โครงสร้างโฟลเดอร์

```text
Ai_scheduling_4/
├── frontend/             # Frontend (Vue 3 + Vite + Tailwind CSS v4)
├── backend/              # Backend (API & AI Scheduling Solver)
├── docs/
│   └── api-contract.md   # ข้อตกลง API, Port, Auth และรูปแบบข้อมูลระหว่างทีม
├── .gitignore
└── README.md
```

## กติกาการทำงานร่วมกันผ่าน Git

- `main` — โค้ดหลักที่ผ่านการตรวจสอบแล้ว (ไม่แก้ตรงบน `main` ให้ส่งผ่าน Pull Request)
- `feat/frontend` — สำหรับพัฒนาฝั่ง Frontend ในโฟลเดอร์ `frontend/`
- `feat/backend` — สำหรับพัฒนาฝั่ง Backend ในโฟลเดอร์ `backend/`

### สำหรับทีม Backend (เริ่มต้นใช้งาน)

```bash
git clone https://github.com/68319010033-tech/Ai_scheduling_4.git
cd Ai_scheduling_4
git checkout -b feat/backend
```

### สำหรับทีม Frontend (เริ่มต้นใช้งาน)

```bash
git checkout feat/frontend
```

## ข้อตกลงการเชื่อมต่อ API

ดูและร่วมอัปเดตรายละเอียด Port, Endpoint, Auth และ Schema ข้อมูลได้ที่ [`docs/api-contract.md`](./docs/api-contract.md)
