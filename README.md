# 🚀 Skincare Clinic Management System

<p align="center">
  <!-- Repo Stats -->
  <img src="https://img.shields.io/github/stars/Akai-Abd/skincare-clinic-management?style=for-the-badge" />
  <img src="https://img.shields.io/github/forks/Akai-Abd/skincare-clinic-management?style=for-the-badge" />
  <img src="https://img.shields.io/github/issues/Akai-Abd/skincare-clinic-management?style=for-the-badge" />
  <img src="https://img.shields.io/github/license/Akai-Abd/skincare-clinic-management?style=for-the-badge" />
</p>

<p align="center">
  <!-- Tech Stack -->
  <img src="https://img.shields.io/badge/Next.js-15-black?style=for-the-badge&logo=next.js" />
  <img src="https://img.shields.io/badge/TypeScript-Enabled-blue?style=for-the-badge&logo=typescript" />
  <img src="https://img.shields.io/badge/TailwindCSS-Optional-38B2AC?style=for-the-badge&logo=tailwind-css" />
  <img src="https://img.shields.io/badge/Node.js-Runtime-339933?style=for-the-badge&logo=node.js" />
</p>

<p align="center">
  <!-- Deploy / Platform -->
  <img src="https://img.shields.io/badge/Deploy-Vercel-black?style=for-the-badge&logo=vercel" />
  <img src="https://img.shields.io/badge/Status-Active-success?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Maintained-Yes-blue?style=for-the-badge" />
</p>

An enhanced, production‑ready **Next.js Skincare Clinic Management System** built to streamline clinic operations, manage patients, track treatments, and handle appointments — all in one modern web platform.

🔗 **Repository:** [https://github.com/Akai-Abd/skincare-clinic-management](https://github.com/Akai-Abd/skincare-clinic-management)

---

## ✨ Overview

The **Skincare Clinic Management System** is designed to digitize and automate daily clinic workflows.

It helps clinics manage:

* Patient records
* Appointment scheduling
* Treatment history
* Staff coordination
* Billing & service tracking

Built with scalability and performance in mind, this system can evolve from a single‑clinic setup to a multi‑branch SaaS platform.

---

## 🧠 Tech Stack

* **Framework:** Next.js (App Router)
* **Language:** TypeScript
* **Styling:** CSS / Tailwind (optional if added)
* **Fonts:** next/font optimization
* **Runtime:** Node.js / Bun
* **Package Managers:** npm · yarn · pnpm · bun

---

## 📂 Project Structure

```bash
.
├── app/
│   ├── page.tsx        # Main entry page
│   ├── layout.tsx      # Root layout
│   └── globals.css     # Global styles
│
├── public/             # Static assets
├── styles/             # Additional styling
├── package.json
└── next.config.js
```

---

## ⚡ Getting Started

Clone the repo and install dependencies:

```bash
git clone https://github.com/Akai-Abd/skincare-clinic-management.git
cd skincare-clinic-management
npm install
```

Run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open your browser:

👉 [http://localhost:3000](http://localhost:3000)

Live reload is enabled — edits update instantly.

---

## 🛠️ Development Guide

Start editing here:

```bash
app/page.tsx
```

The App Router enables:

* Nested layouts
* Server Components
* Streaming & Suspense
* Colocation of data + UI

---

## 🔤 Font Optimization

This project uses **next/font** for automatic font optimization.

Included font:

* **Geist** — Vercel’s modern typeface

Benefits:

* Zero layout shift
* Automatic subsetting
* Built‑in performance optimization

---

## 📚 Learn More

Deep dive into the ecosystem:

* Next.js Documentation — [https://nextjs.org/docs](https://nextjs.org/docs)
* Interactive Tutorial — [https://nextjs.org/learn](https://nextjs.org/learn)
* GitHub Repository — [https://github.com/vercel/next.js](https://github.com/vercel/next.js)

---

## 🚀 Deployment

The easiest deployment method is **Vercel** — built by the creators of Next.js.

One‑click deploy:

[https://vercel.com/new?filter=next.js](https://vercel.com/new?filter=next.js)

Features:

* Edge Functions
* Analytics
* Serverless scaling
* Automatic CI/CD

---

## 🔐 Environment Variables

Create a `.env.local` file:

```bash
NEXT_PUBLIC_APP_URL=http://localhost:3000
API_KEY=your_api_key_here
```

Never commit env files — use `.gitignore`.

---

## 🧪 Scripts

```bash
npm run dev        # Start dev server
npm run build      # Production build
npm run start      # Start production server
npm run lint       # Run ESLint
```

---

## 📸 Screenshots

*Add your project screenshots here*

```md
![Preview](./public/preview.png)
```

---

---

## 🧾 Features

### 👑 Admin

* Manage doctors & staff
* Clinic service & treatment setup
* View financial reports
* Manage appointments globally
* Patient database access
* System configuration controls

### 🩺 Doctor

* View assigned appointments
* Update treatment notes
* Manage patient prescriptions
* Track treatment progress
* Access patient history

### 🧑‍💼 Reception / Staff

* Book & reschedule appointments
* Register new patients
* Manage billing & invoices
* Check doctor availability
* Handle walk‑ins & queues

---

## 🗄️ Database Schema Preview

```mermaid
erDiagram
    PATIENT ||--o{ APPOINTMENT : books
    DOCTOR ||--o{ APPOINTMENT : attends
    PATIENT ||--o{ TREATMENT : receives
    DOCTOR ||--o{ TREATMENT : performs
    APPOINTMENT ||--|| BILLING : generates

    PATIENT {
        string id
        string name
        string phone
        string gender
        date dob
    }

    DOCTOR {
        string id
        string name
        string specialization
    }

    APPOINTMENT {
        string id
        date appointment_date
        string status
    }

    TREATMENT {
        string id
        string type
        string notes
    }

    BILLING {
        string id
        float amount
        string status
    }
```

---

## 🔐 Authentication Flow

```mermaid
flowchart TD
    A[User Login] --> B{Role Check}
    B -->|Admin| C[Admin Dashboard]
    B -->|Doctor| D[Doctor Panel]
    B -->|Reception| E[Reception Desk]
    C --> F[Manage System]
    D --> G[Manage Treatments]
    E --> H[Manage Appointments]
```

Secure authentication supports:

* Role‑based access control (RBAC)
* Protected routes
* Session management
* JWT / NextAuth ready integration

---

## 📊 Dashboard Preview

*Add screenshots of your system UI below*

```md
![Admin Dashboard](<img width="1917" height="935" alt="login" src="https://github.com/user-attachments/assets/c44555ba-b0c8-4302-9ba4-bbd4f292f77d" />
)
![Doctor Panel](./public/screenshots/doctor.png)
![Reception Desk](./public/screenshots/reception.png)
```

Suggested captures:

* Appointment calendar
* Patient records table
* Billing panel
* Treatment history view

---

## 🧱 System Architecture

```mermaid
flowchart LR

    UI[Next.js Frontend]
    API[API Routes / Server Actions]
    DB[(Database)]
    AUTH[Auth System]

    UI --> API
    API --> DB
    API --> AUTH
    AUTH --> DB
```

**Architecture Highlights**

* App Router + Server Components
* API Route backend layer
* Scalable DB design
* Auth middleware protection
* Ready for microservices expansion

---

## 🤝 Contributing

Contributions are welcome.

1. Fork the repo
2. Create a feature branch
3. Commit changes
4. Open a PR

---

## 🪪 License

MIT License — free to use, modify, and distribute.

---

## 💡 Author Note

If you find this starter useful, consider starring ⭐ the repo — it helps more than you think.

---

## 🧭 Roadmap (Optional Ideas)

* Authentication (NextAuth)
* Database (Prisma + PostgreSQL)
* Payments (Stripe)
* Dashboard UI
* API layer expansion

---

**Built with ❤️ using Next.js**
