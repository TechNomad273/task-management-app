import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FolderKanban,
  LogOut,
  Plus,
  Shield,
  Users
} from "lucide-react";
import "./styles.css";

const API_BASE = "";
const emptyTask = { projectId: "", title: "", description: "", assigneeId: "", status: "Todo", priority: "Medium", dueDate: "" };

function App() {
  const [auth, setAuth] = useState(() => {
    const token = localStorage.getItem("token");
    const user = localStorage.getItem("user");
    return token && user ? { token, user: JSON.parse(user) } : null;
  });
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [projectForm, setProjectForm] = useState({ name: "", description: "" });
  const [taskForm, setTaskForm] = useState(emptyTask);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === Number(selectedProjectId)) || projects[0],
    [projects, selectedProjectId]
  );

  const isAdmin = auth?.user?.role === "Admin";

  async function api(path, options = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
        ...options.headers
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  async function refresh() {
    if (!auth?.token) return;
    const [projectData, userData, dashData] = await Promise.all([
      api("/api/projects"),
      api("/api/users"),
      api("/api/dashboard")
    ]);
    setProjects(projectData.projects);
    setUsers(userData.users);
    setDashboard(dashData);
    if (!selectedProjectId && projectData.projects[0]) setSelectedProjectId(String(projectData.projects[0].id));
  }

  useEffect(() => {
    refresh().catch((error) => setMessage(error.message));
  }, [auth?.token]);

  async function submitAuth(event) {
    event.preventDefault();
    setLoading(true);
    setMessage("");
    try {
      const payload = mode === "signup" ? form : { email: form.email, password: form.password };
      const data = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        return body;
      });
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      setAuth(data);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    localStorage.clear();
    setAuth(null);
    setProjects([]);
    setDashboard(null);
  }

  async function createProject(event) {
    event.preventDefault();
    await api("/api/projects", { method: "POST", body: JSON.stringify(projectForm) });
    setProjectForm({ name: "", description: "" });
    await refresh();
  }

  async function addMember(projectId, userId) {
    if (!userId) return;
    await api(`/api/projects/${projectId}/members`, { method: "POST", body: JSON.stringify({ userId }) });
    await refresh();
  }

  async function createTask(event) {
    event.preventDefault();
    await api("/api/tasks", { method: "POST", body: JSON.stringify(taskForm) });
    setTaskForm({ ...emptyTask, projectId: taskForm.projectId });
    await refresh();
  }

  async function updateStatus(taskId, status) {
    await api(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify({ status }) });
    await refresh();
  }

  if (!auth) {
    return (
      <main className="auth-shell">
        <section className="auth-panel">
          <div className="brand-row">
            <div className="brand-mark"><FolderKanban size={28} /></div>
            <div>
              <h1>TeamFlow</h1>
              <p>Project work, permissions, and progress in one focused workspace.</p>
            </div>
          </div>
          <form onSubmit={submitAuth} className="auth-form">
            <div className="segmented">
              <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Login</button>
              <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>Signup</button>
            </div>
            {mode === "signup" && (
              <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
            )}
            <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <label>Password<input type="password" minLength="8" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
            {message && <p className="error">{message}</p>}
            <button className="primary" disabled={loading}>{loading ? "Working..." : mode === "signup" ? "Create account" : "Login"}</button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-row compact">
          <div className="brand-mark"><FolderKanban size={24} /></div>
          <div>
            <h1>TeamFlow</h1>
            <p>{auth.user.role}</p>
          </div>
        </div>
        <nav>
          <a href="#dashboard"><BarChart3 size={18} /> Dashboard</a>
          <a href="#projects"><FolderKanban size={18} /> Projects</a>
          <a href="#tasks"><ClipboardList size={18} /> Tasks</a>
          <a href="#team"><Users size={18} /> Team</a>
        </nav>
        <button className="ghost" onClick={logout}><LogOut size={18} /> Logout</button>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Welcome back</p>
            <h2>{auth.user.name}</h2>
          </div>
          <span className="role-pill"><Shield size={16} /> {auth.user.role}</span>
        </header>

        <section id="dashboard" className="metrics-grid">
          <Metric icon={<ClipboardList />} label="Tasks" value={dashboard?.summary.totalTasks || 0} />
          <Metric icon={<CalendarClock />} label="Overdue" value={dashboard?.summary.overdue || 0} tone="danger" />
          <Metric icon={<CheckCircle2 />} label="Completed" value={dashboard?.summary.completed || 0} tone="success" />
          <Metric icon={<FolderKanban />} label="Active Projects" value={dashboard?.summary.activeProjects || projects.length} />
        </section>

        <section className="content-grid">
          <div id="projects" className="panel">
            <div className="panel-head">
              <h3>Projects</h3>
              <span>{projects.length} total</span>
            </div>
            {isAdmin && (
              <form className="inline-form" onSubmit={createProject}>
                <input placeholder="Project name" value={projectForm.name} onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })} required />
                <input placeholder="Description" value={projectForm.description} onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })} />
                <button className="icon-button" title="Create project"><Plus size={18} /></button>
              </form>
            )}
            <div className="project-list">
              {projects.map((project) => (
                <button key={project.id} className={selectedProject?.id === project.id ? "project-row selected" : "project-row"} onClick={() => {
                  setSelectedProjectId(String(project.id));
                  setTaskForm((current) => ({ ...current, projectId: String(project.id) }));
                }}>
                  <span>{project.name}</span>
                  <progress value={project.progress} max="100" />
                  <strong>{project.progress}%</strong>
                </button>
              ))}
              {projects.length === 0 && <p className="muted">No projects yet.</p>}
            </div>
          </div>

          <div id="team" className="panel">
            <div className="panel-head">
              <h3>Team</h3>
              <span>{selectedProject?.members.length || 0} assigned</span>
            </div>
            {selectedProject ? (
              <>
                <div className="member-list">
                  {selectedProject.members.map((member) => (
                    <div key={member.id} className="member-row">
                      <div>
                        <strong>{member.name}</strong>
                        <span>{member.email}</span>
                      </div>
                      <em>{member.role}</em>
                    </div>
                  ))}
                </div>
                {isAdmin && (
                  <select className="wide" defaultValue="" onChange={(e) => addMember(selectedProject.id, e.target.value)}>
                    <option value="" disabled>Add member to {selectedProject.name}</option>
                    {users.filter((user) => !selectedProject.members.some((member) => member.id === user.id)).map((user) => (
                      <option key={user.id} value={user.id}>{user.name} ({user.role})</option>
                    ))}
                  </select>
                )}
              </>
            ) : <p className="muted">Select a project to manage its team.</p>}
          </div>
        </section>

        <section id="tasks" className="panel">
          <div className="panel-head">
            <h3>Tasks</h3>
            <span>{selectedProject?.name || "All work"}</span>
          </div>
          {isAdmin && selectedProject && (
            <form className="task-form" onSubmit={createTask}>
              <input type="hidden" value={taskForm.projectId || selectedProject.id} />
              <input placeholder="Task title" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value, projectId: selectedProject.id })} required />
              <select value={taskForm.assigneeId} onChange={(e) => setTaskForm({ ...taskForm, assigneeId: e.target.value, projectId: selectedProject.id })}>
                <option value="">Unassigned</option>
                {selectedProject.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
              </select>
              <select value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value, projectId: selectedProject.id })}>
                <option>Low</option><option>Medium</option><option>High</option>
              </select>
              <input type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value, projectId: selectedProject.id })} required />
              <button className="primary"><Plus size={18} /> Create task</button>
            </form>
          )}
          <div className="task-table">
            {(selectedProject?.tasks || dashboard?.tasks || []).map((task) => (
              <article key={task.id} className={`task-row ${task.priority.toLowerCase()}`}>
                <div>
                  <strong>{task.title}</strong>
                  <span>{task.assignee_name || "Unassigned"} · due {task.due_date}</span>
                </div>
                <span className="priority">{task.priority}</span>
                <select value={task.status} onChange={(e) => updateStatus(task.id, e.target.value)}>
                  <option>Todo</option><option>In Progress</option><option>Done</option>
                </select>
              </article>
            ))}
            {selectedProject && selectedProject.tasks.length === 0 && <p className="muted">This project is ready for its first task.</p>}
          </div>
        </section>
      </section>
    </main>
  );
}

function Metric({ icon, label, value, tone = "" }) {
  return (
    <article className={`metric ${tone}`}>
      <div>{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

createRoot(document.getElementById("root")).render(<App />);
