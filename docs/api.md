# ACM CodeHub REST API Reference

Base URL: `/api` (OpenAPI JSON served at `/api/docs.json`)

- `POST /auth/login` — Authenticate with email and password.
- `GET /auth/me` — Current authenticated user profile.
- `POST /auth/register-invite` — Activate an invited account with invite token.
- `GET /users`, `POST /users`, `PATCH /users/:id`, `POST /users/:id/promote`, `POST /users/:id/deactivate` — User lifecycle management.
- `GET /mentors`, `GET /mentors/:id/members`, `POST /mentors/assign`, `POST /mentors/feedback` — Mentor groups, assignments (with history), and feedback.
- `POST /profiles/connect`, `GET /profiles/:id`, `POST /profiles/:id/sync` — Competitive programming handle linking and sync.
- `GET /potd/rotation`, `PUT /potd/rotation`, `GET /potd/today`, `GET /potd/history`, `POST /potd`, `POST /potd/submit`, `POST /potd/verify`, `GET /potd/pending` — Daily mentor POTD rotation, lifecycle, and verification.
- `GET /analytics/member/:id`, `GET /analytics/mentor/:id`, `GET /analytics/club`, `GET /analytics/mentor/:id/report` — Member, Mentor, and Core analytics + CSV export.
- `GET /leaderboard?type=...` — `acm-overall`, `leetcode`, `codeforces`, `codechef`, `acm-potd`, `most-improved`, `most-consistent`, `mentor-group`.
- `GET /notifications`, `POST /notifications/announce`, `GET /achievements` — In-app alerts and badges.
- `GET /admin/overview`, `GET /admin/audit-logs`, `GET /admin/settings`, `PATCH /admin/settings`, `POST /admin/batches`, `POST /admin/sync-all`, `GET /admin/export` — ACM Core administration.
