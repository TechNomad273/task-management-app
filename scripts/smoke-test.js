const baseUrl = process.env.SMOKE_BASE_URL || "http://localhost:8080";
const suffix = Date.now();
const isLocal = baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1");

async function ensureLocalAdmin() {
  if (!isLocal) return null;
  const [{ default: Database }, { default: bcrypt }] = await Promise.all([
    import("better-sqlite3"),
    import("bcryptjs")
  ]);
  const db = new Database(process.env.DATABASE_PATH || "./data/app.db");
  const email = "smoke-admin@example.com";
  const password = "password123";
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (!existing) {
    db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'Admin')")
      .run("Smoke Admin", email, bcrypt.hashSync(password, 12));
  } else {
    db.prepare("UPDATE users SET role = 'Admin' WHERE email = ?").run(email);
  }
  db.close();
  return { email, password };
}

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${options.method || "GET"} ${path} failed: ${body.error || response.statusText}`);
  }
  return body;
}

const localAdmin = await ensureLocalAdmin();
const admin = localAdmin
  ? await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(localAdmin)
    })
  : await request("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "Admin User",
        email: `admin-${suffix}@example.com`,
        password: "password123"
      })
    });

const member = await request("/api/auth/signup", {
  method: "POST",
  body: JSON.stringify({
    name: "Member User",
    email: `member-${suffix}@example.com`,
    password: "password123"
  })
});

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const project = await request("/api/projects", {
  method: "POST",
  headers: auth(admin.token),
  body: JSON.stringify({ name: "Launch Portal", description: "Selection demo project" })
});

await request(`/api/projects/${project.project.id}/members`, {
  method: "POST",
  headers: auth(admin.token),
  body: JSON.stringify({ userId: member.user.id })
});

const task = await request("/api/tasks", {
  method: "POST",
  headers: auth(admin.token),
  body: JSON.stringify({
    projectId: project.project.id,
    title: "Record demo video",
    description: "Show RBAC workflow",
    assigneeId: member.user.id,
    status: "Todo",
    priority: "High",
    dueDate: "2026-05-05"
  })
});

await request(`/api/tasks/${task.task.id}`, {
  method: "PATCH",
  headers: auth(member.token),
  body: JSON.stringify({ status: "In Progress" })
});

const dashboard = await request("/api/dashboard", {
  headers: auth(admin.token)
});

console.log(JSON.stringify({
  adminRole: admin.user.role,
  memberRole: member.user.role,
  project: project.project.name,
  task: task.task.title,
  totalTasks: dashboard.summary.totalTasks
}, null, 2));
