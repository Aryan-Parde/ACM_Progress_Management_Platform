# ACM CodeHub

Centralized Competitive Programming Management Platform for ACM chapters, built around the **ACM Core → Mentors → Members** organizational hierarchy with a Python FastAPI backend, React + JavaScript + CSS frontend, and pluggable GitHub/Local JSON storage.

## Repository Layout

- `apps/frontend` — React + JavaScript + Vite + CSS / Tailwind CSS + Recharts dark-mode UI
- `apps/backend` — Python FastAPI REST API, Pydantic validation, RBAC, storage abstraction, and CP integrations
- `apps/worker` — Standalone Python daily CP synchronization scheduler (`00:00 Asia/Kolkata`)
- `../acm-codehub-data/` — Separate JSON data repository (used locally via `STORAGE_DRIVER=local`, ready to switch to `STORAGE_DRIVER=github`)

## Quick Start

```bash
cd acm-codehub
python3 -m pip install -r apps/backend/requirements.txt
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000/api`
- OpenAPI Spec / Docs: `http://localhost:4000/api/docs` (`http://localhost:4000/api/docs.json`)

## Demo Accounts (Local Testing)

| Role | Email | Password |
| --- | --- | --- |
| ACM Core | `core@acm.college.edu` | `CodeHub@123` |
| Mentor A | `mentor.a@acm.college.edu` | `CodeHub@123` |
| Mentor B | `mentor.b@acm.college.edu` | `CodeHub@123` |
| Member 1 | `aarav@college.edu` | `CodeHub@123` |
| Member 2 | `diya@college.edu` | `CodeHub@123` |
| Member 4 | `rohan@college.edu` | `CodeHub@123` |

## Switching from Local Folder to Private GitHub Repo

Set environment variables in `apps/backend/.env`:

```env
STORAGE_DRIVER=github
GITHUB_TOKEN=ghp_xxx
GITHUB_OWNER=your-org
GITHUB_REPO=acm-codehub-data
GITHUB_BRANCH=main
```
