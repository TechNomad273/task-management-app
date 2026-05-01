import express from "express";
import cors from "cors";
import morgan from "morgan";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { db, isProjectMember, publicUser, serializeProject } from "./db.js";

const app = express();
const PORT = process.env.PORT || 8080;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-before-production";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.join(__dirname, "..", "dist");

app.use(cors());
app.use(express.json());
app.use(morgan("dev"));

const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120).transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128)
});

const loginSchema = z.object({
  email: z.string().trim().email().transform((value) => value.toLowerCase()),
  password: z.string().min(1)
});

const projectSchema = z.object({
  name: z.string().trim().min(3).max(100),
  description: z.string().trim().max(500).optional().default("")
});

const taskSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(800).optional().default(""),
  assigneeId: z.union([z.coerce.number().int().positive(), z.literal("").transform(() => null), z.null()]).optional(),
  status: z.enum(["Todo", "In Progress", "Done"]).default("Todo"),
  priority: z.enum(["Low", "Medium", "High"]).default("Medium"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

const statusSchema = z.object({
  status: z.enum(["Todo", "In Progress", "Done"])
});

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
}

function validate(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.errors.map((error) => `${error.path.join(".")}: ${error.message}`).join(", ");
    const err = new Error(message || "Invalid request");
    err.status = 400;
    throw err;
  }
  return result.data;
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Authentication required" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(payload.id);
    if (!user) return res.status(401).json({ error: "Invalid session" });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: "Invalid session" });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== "Admin") return res.status(403).json({ error: "Admin access required" });
  next();
}

function canAccessProject(projectId, user) {
  return user.role === "Admin" || isProjectMember(projectId, user.id);
}

function getProjectDetails(projectId) {
  const project = db.prepare(`
    SELECT p.*, u.name AS owner_name
    FROM projects p
    JOIN users u ON u.id = p.owner_id
    WHERE p.id = ?
  `).get(projectId);

  if (!project) return null;

  const members = db.prepare(`
    SELECT u.id, u.name, u.email, u.role
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = ?
    ORDER BY u.name
  `).all(projectId);

  const tasks = db.prepare(`
    SELECT t.*, u.name AS assignee_name
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assignee_id
    WHERE t.project_id = ?
    ORDER BY t.due_date ASC, t.created_at DESC
  `).all(projectId);

  return serializeProject(project, members, tasks);
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.post("/api/auth/signup", (req, res, next) => {
  try {
    const input = validate(signupSchema, req.body);
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(input.email);
    if (existing) return res.status(409).json({ error: "Email is already registered" });

    const usersCount = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const role = usersCount === 0 ? "Admin" : "Member";
    const hash = bcrypt.hashSync(input.password, 12);
    const info = db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)")
      .run(input.name, input.email, hash, role);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid);
    res.status(201).json({ user: publicUser(user), token: signToken(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", (req, res, next) => {
  try {
    const input = validate(loginSchema, req.body);
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(input.email);
    if (!user || !bcrypt.compareSync(input.password, user.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    res.json({ user: publicUser(user), token: signToken(user) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get("/api/users", requireAuth, (req, res) => {
  const users = db.prepare("SELECT id, name, email, role, created_at FROM users ORDER BY name").all();
  res.json({ users });
});

app.patch("/api/users/:id/role", requireAuth, requireAdmin, (req, res, next) => {
  try {
    const role = z.object({ role: z.enum(["Admin", "Member"]) }).parse(req.body).role;
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, req.params.id);
    const user = db.prepare("SELECT id, name, email, role, created_at FROM users WHERE id = ?").get(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user });
  } catch (error) {
    next(error);
  }
});

app.get("/api/projects", requireAuth, (req, res) => {
  const rows = req.user.role === "Admin"
    ? db.prepare(`
        SELECT DISTINCT p.*, u.name AS owner_name
        FROM projects p
        JOIN users u ON u.id = p.owner_id
        ORDER BY p.created_at DESC
      `).all()
    : db.prepare(`
        SELECT DISTINCT p.*, u.name AS owner_name
        FROM projects p
        JOIN users u ON u.id = p.owner_id
        JOIN project_members pm ON pm.project_id = p.id
        WHERE pm.user_id = ?
        ORDER BY p.created_at DESC
      `).all(req.user.id);

  const projects = rows.map((project) => getProjectDetails(project.id));
  res.json({ projects });
});

app.post("/api/projects", requireAuth, requireAdmin, (req, res, next) => {
  try {
    const input = validate(projectSchema, req.body);
    const info = db.prepare("INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)")
      .run(input.name, input.description, req.user.id);
    db.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)").run(info.lastInsertRowid, req.user.id);
    res.status(201).json({ project: getProjectDetails(info.lastInsertRowid) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/projects/:id/members", requireAuth, requireAdmin, (req, res, next) => {
  try {
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const { userId } = z.object({ userId: z.coerce.number().int().positive() }).parse(req.body);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    db.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)").run(project.id, userId);
    res.status(201).json({ project: getProjectDetails(project.id) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/projects/:projectId/members/:userId", requireAuth, requireAdmin, (req, res) => {
  db.prepare("DELETE FROM project_members WHERE project_id = ? AND user_id = ?").run(req.params.projectId, req.params.userId);
  res.json({ project: getProjectDetails(req.params.projectId) });
});

app.post("/api/tasks", requireAuth, requireAdmin, (req, res, next) => {
  try {
    const input = validate(taskSchema, req.body);
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(input.projectId);
    if (!project) return res.status(404).json({ error: "Project not found" });
    if (input.assigneeId && !isProjectMember(input.projectId, input.assigneeId)) {
      return res.status(400).json({ error: "Assignee must be a project member" });
    }
    const info = db.prepare(`
      INSERT INTO tasks (project_id, title, description, assignee_id, status, priority, due_date)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(input.projectId, input.title, input.description, input.assigneeId || null, input.status, input.priority, input.dueDate);
    const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(info.lastInsertRowid);
    res.status(201).json({ task, project: getProjectDetails(input.projectId) });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/tasks/:id", requireAuth, (req, res, next) => {
  try {
    const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(req.params.id);
    if (!task) return res.status(404).json({ error: "Task not found" });
    if (!canAccessProject(task.project_id, req.user)) return res.status(403).json({ error: "Project access required" });

    if (req.user.role !== "Admin") {
      if (task.assignee_id !== req.user.id) return res.status(403).json({ error: "Members can only update their assigned tasks" });
      const { status } = validate(statusSchema, req.body);
      db.prepare("UPDATE tasks SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(status, task.id);
    } else {
      const input = validate(taskSchema.partial().extend({ projectId: z.coerce.number().int().positive().optional() }), req.body);
      const nextProjectId = input.projectId || task.project_id;
      if (input.assigneeId && !isProjectMember(nextProjectId, input.assigneeId)) {
        return res.status(400).json({ error: "Assignee must be a project member" });
      }
      db.prepare(`
        UPDATE tasks
        SET project_id = ?, title = ?, description = ?, assignee_id = ?, status = ?, priority = ?, due_date = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        nextProjectId,
        input.title ?? task.title,
        input.description ?? task.description,
        input.assigneeId === undefined ? task.assignee_id : input.assigneeId,
        input.status ?? task.status,
        input.priority ?? task.priority,
        input.dueDate ?? task.due_date,
        task.id
      );
    }

    const updated = db.prepare("SELECT * FROM tasks WHERE id = ?").get(task.id);
    res.json({ task: updated, project: getProjectDetails(updated.project_id) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/tasks/:id", requireAuth, requireAdmin, (req, res) => {
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found" });
  db.prepare("DELETE FROM tasks WHERE id = ?").run(task.id);
  res.json({ project: getProjectDetails(task.project_id) });
});

app.get("/api/dashboard", requireAuth, (req, res) => {
  const projectFilter = req.user.role === "Admin"
    ? ""
    : "JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = @userId";
  const params = { userId: req.user.id };
  const tasks = db.prepare(`
    SELECT t.*, p.name AS project_name, u.name AS assignee_name
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    LEFT JOIN users u ON u.id = t.assignee_id
    ${projectFilter}
    ${req.user.role === "Member" ? "WHERE t.assignee_id = @userId" : ""}
    ORDER BY t.due_date ASC
  `).all(params);

  const today = new Date().toISOString().slice(0, 10);
  const statusCounts = tasks.reduce((acc, task) => {
    acc[task.status] = (acc[task.status] || 0) + 1;
    return acc;
  }, { Todo: 0, "In Progress": 0, Done: 0 });

  res.json({
    summary: {
      totalTasks: tasks.length,
      overdue: tasks.filter((task) => task.status !== "Done" && task.due_date < today).length,
      completed: tasks.filter((task) => task.status === "Done").length,
      activeProjects: new Set(tasks.map((task) => task.project_id)).size
    },
    statusCounts,
    tasks
  });
});

app.use(express.static(distPath));
app.get("*", (req, res) => {
  res.sendFile(path.join(distPath, "index.html"));
});

app.use((err, req, res, next) => {
  if (err instanceof z.ZodError) {
    return res.status(400).json({ error: err.errors.map((error) => `${error.path.join(".")}: ${error.message}`).join(", ") });
  }
  const status = err.status || 500;
  res.status(status).json({ error: status === 500 ? "Something went wrong" : err.message });
});

app.listen(PORT, () => {
  console.log(`TeamFlow API running on port ${PORT}`);
});
