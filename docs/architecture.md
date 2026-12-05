# ACM CodeHub Architecture

## Organizational Hierarchy & RBAC
- **ACM Core**: Platform-wide authority (users, mentor promotions & assignments, POTD rotation & overrides, scoring weights, batch management, audit logs, exports).
- **ACM Mentors**: Manage assigned member groups (one mentor per member; multiple mentees per mentor), inspect full mentee performance & analytics, verify POTD submissions, leave feedback, and post daily POTDs for all members on their scheduled rotation turn.
- **ACM Members**: Personal dashboard, connect LeetCode/Codeforces/CodeChef handles, submit daily POTDs, track progress and leaderboards.

## System Topology
- **Frontend (`apps/frontend`)**: React + TypeScript + Vite + Tailwind CSS + Recharts. Communicates strictly with the backend REST API (`/api/*`).
- **Backend (`apps/backend`)**: Express + TypeScript. Handles JWT session authentication, RBAC enforcement, Zod input validation, scoring calculations, external CP synchronization, and storage operations.
- **Worker (`apps/worker`)**: `node-cron` daily synchronization scheduler (`0 0 * * *` `Asia/Kolkata`).
- **Storage (`StorageService`)**: Swappable persistence layer supporting `LocalFileStorageService` (local `acm-codehub-data` directory) and `GitHubStorageService` (private GitHub repository via Contents API).
