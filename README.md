# Ai_scheduling_4 — AI60-FINAL Full-Stack Monorepo

ระบบจัดตารางเรียนและตารางสอนอัตโนมัติ (**AI60-FINAL · Smart Campus: Resource Clash Challenge**) รวมทั้ง **Frontend (Vue 3 + Tailwind CSS v4)** และ **Backend (Express 5 + OR-Tools CP-SAT Worker)** ไว้ด้วยกันบน branch `feat/integration`

## โครงสร้างโฟลเดอร์

```text
Ai_scheduling_4/
├── frontend/                  # Vue 3 + Vite + Tailwind CSS v4 + Pinia + Vue Router
├── backend/                   # Express 5 ESM + OR-Tools CP-SAT Python Worker + Tests
│   ├── API_CONTRACT.md        # คู่มือ API ครบทุก Route
│   └── postman_collection.json
├── docs/
│   └── api-contract.md        # สรุปสคีมา 7 ไฟล์ + H1–H10 + A–E
├── render.yaml
└── README.md
```

## วิธีรัน Full-Stack ในเครื่อง

### 1. รัน Backend API (`http://localhost:4000`)
```bash
npm --prefix backend install
npm --prefix backend run dev
```

### 2. รัน Frontend (`http://localhost:5173` — proxy `/api` → `:4000`)
```bash
npm --prefix frontend install
npm --prefix frontend run dev
```

เปิด `http://localhost:5173` แล้วกด **เข้าใช้งานด่วนด้วยบัญชี Demo** (ระบบจะเชื่อมต่อ HTTP-only Cookie กับ Backend อัตโนมัติ และหากไม่ได้เปิด Backend จะสลับเข้าโหมดสำรอง Offline ให้อัตโนมัติ)

## คำสั่งทดสอบ

```bash
# Backend unit & integration tests (18 tests)
npm --prefix backend test

# Backend live HTTP smoke test (19 checks)
npm --prefix backend run smoke

# Frontend production build check
npm --prefix frontend run build
```

## โครงสร้าง Branch

- `main` — โครงตั้งต้นของ Repo
- `feat/frontend` — งานพัฒนาฝั่ง Frontend
- `Feature/Backend` — งานพัฒนาฝั่ง Backend
- `feat/integration` — Branch รวม Frontend + Backend ที่เชื่อมต่อ API ครบทุก route แล้ว
