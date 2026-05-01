# TeamFlow RBAC Project Manager

TeamFlow is a full-stack project management app with authentication, Admin/Member role-based access, project teams, task assignment, status tracking, and dashboard metrics.

## Features

- Signup/login with JWT sessions and hashed passwords
- SQLite database with normalized users, projects, project members, and tasks
- Admin role can create projects, add members, assign tasks, and manage task details
- Member role can view assigned project work and update assigned task status
- Dashboard for total tasks, completed tasks, overdue tasks, active projects, and status counts
- REST API with validation and relationship checks
- Railway-ready deployment config

## Tech Stack

- Frontend: React, Vite, lucide-react
- Backend: Node.js, Express
- Database: SQLite with `better-sqlite3`
- Auth: JWT + bcrypt password hashing
- Validation: Zod

## Local Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`.

The first signed-up user is automatically created as `Admin`. Every later signup is created as `Member`.

## Verification

After starting the production server with `npm start`, run:

```bash
npm run smoke
```

The smoke test exercises signup, RBAC roles, project creation, member assignment, task assignment, member status update, and dashboard data.

## REST API

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | Public | Create account |
| `POST` | `/api/auth/login` | Public | Login |
| `GET` | `/api/me` | Authenticated | Current user |
| `GET` | `/api/users` | Authenticated | List users |
| `PATCH` | `/api/users/:id/role` | Admin | Change user role |
| `GET` | `/api/projects` | Authenticated | List accessible projects |
| `POST` | `/api/projects` | Admin | Create project |
| `POST` | `/api/projects/:id/members` | Admin | Add project member |
| `DELETE` | `/api/projects/:projectId/members/:userId` | Admin | Remove project member |
| `POST` | `/api/tasks` | Admin | Create and assign task |
| `PATCH` | `/api/tasks/:id` | Authenticated | Admin edits task; member updates own task status |
| `DELETE` | `/api/tasks/:id` | Admin | Delete task |
| `GET` | `/api/dashboard` | Authenticated | Dashboard metrics |

## Railway Deployment

1. Push this project to GitHub.
2. Create a new Railway project from the GitHub repository.
3. Add environment variables:

```bash
JWT_SECRET=use-a-long-random-secret
DATABASE_PATH=./data/app.db
```

4. Add a Railway volume mounted at `/app/data` if you want SQLite data to persist across redeploys. Then set:

```bash
DATABASE_PATH=/app/data/app.db
```

5. Railway will run `npm install`, `npm run build`, and `npm start` through the included Nixpacks/Railway configuration.

## Submission Checklist

- Live URL: add your Railway deployment URL here
- GitHub repo: add your repository URL here
- Demo video: record a 2-5 minute walkthrough showing signup, Admin project creation, member assignment, task assignment, member login, status update, and dashboard changes
