# CampusFlow UI integration

This folder contains the CampusFlow interface, isolated from the original Hacss frontend under `../`.

## Modes

- `npm run dev` / `npm run build`: original CampusFlow demo with MSW and invented demo data.
- `npm run dev:integration`: connects to the Hacss backend at `http://127.0.0.1:8080`.
- `npm run build:integration`: production bundle for the Hacss API. The mock service worker is not started.

For local integration development, start the database, migrations and backend from the repository root:

```bash
docker compose up --build -d db migrate backend
cd frontend/campusflow
npm ci
npm run dev:integration
```

Open `http://127.0.0.1:5173`. Before starting the backend, set `FRONTEND_ORIGINS=http://127.0.0.1:5173` in the root `.env` file for this development origin (restore `http://localhost:8081` when testing through Compose). Vite proxies `/api/v1` to the backend on port 8080.

The admin-only `/admin/management` page retains group/organization management, curator assignment, organizer organization assignment and one-time organizer invites. Invitation links open `/organizer/register#token=…`.

The normal Docker Compose frontend service builds this folder and serves it behind Nginx. Nginx proxies same-origin `/api/v1` requests to the Go backend. Browser authentication therefore uses the backend HttpOnly cookie and in-memory CSRF token; no session token is stored in browser storage.

## Role mapping

- Student: public event catalogue, registration/cancellation, own registration and attendance history.
- Curator: assigned group dashboard and server-provided group/student roster.
- Organizer: own event drafts, editing, submission, participant list and server CSV.
- Administrator: college-wide attendance dashboard, group summaries, moderation and participants.

## API limitations kept visible

The current Hacss backend does not expose student profile updates, individual student analytics/history, administrator-side manual attendance marking, category/period-filtered analytics, or AI recommendations. These actions are not simulated in the integrated build. The student profile is read-only, individual student detail links and attendance-edit checkboxes are hidden, and the AI demo route is not registered. Attendance totals come from the backend's student-confirmed attendance records.
