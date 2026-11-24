import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./auth";
import type { Role } from "./api";
import { LoginPage } from "./pages/LoginPage";
import { UsersPage } from "./pages/UsersPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { DocumentDetailPage } from "./pages/DocumentDetailPage";
import { PlaygroundPage } from "./pages/PlaygroundPage";
import { SearchPage } from "./pages/SearchPage";
import { ChatPage } from "./pages/ChatPage";
import { AuditPage } from "./pages/AuditPage";
import { EvalPage } from "./pages/EvalPage";

/** Menu per role. Lab di kolom kanan menunjukkan kapan halaman mulai berfungsi penuh. */
const MENU: { to: string; label: string; roles: Role[]; lab?: number }[] = [
  { to: "/chat", label: "Chatbot", roles: ["admin", "editor", "user"], lab: 4 },
  { to: "/documents", label: "Dokumen", roles: ["admin", "editor"], lab: 2 },
  { to: "/search", label: "Uji Pencarian", roles: ["admin", "editor"], lab: 3 },
  { to: "/playground", label: "LLM Playground", roles: ["admin", "editor"], lab: 1 },
  { to: "/users", label: "User", roles: ["admin"] },
  { to: "/audit", label: "Audit Log", roles: ["admin"], lab: 4 },
  { to: "/eval", label: "Evaluasi", roles: ["admin", "editor"], lab: 5 },
];

function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="muted pad">Memuat...</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <p className="pad">Halaman ini tidak tersedia untuk role {user.role}.</p>;
  return <>{children}</>;
}

function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  if (!user) return <>{children}</>;
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">RAG Banking Lab</div>
        <nav>
          {MENU.filter((m) => m.roles.includes(user.role)).map((m) => (
            <NavLink key={m.to} to={m.to}>
              {m.label}
              {m.lab && <span className="lab">Lab {m.lab}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="me">
          <div>{user.name}</div>
          <div className="muted small">
            {user.email} · {user.role}
          </div>
          <button className="link" onClick={logout}>
            Keluar
          </button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}

const ALL: Role[] = ["admin", "editor", "user"];
const STAFF: Role[] = ["admin", "editor"];

export function App() {
  const { user } = useAuth();
  const home = user?.role === "user" ? "/chat" : "/documents";
  return (
    <Layout>
      <Routes>
        <Route path="/login" element={user ? <Navigate to={home} replace /> : <LoginPage />} />
        <Route path="/chat" element={<Guard roles={ALL}><ChatPage /></Guard>} />
        <Route path="/documents" element={<Guard roles={STAFF}><DocumentsPage /></Guard>} />
        <Route path="/documents/:id" element={<Guard roles={STAFF}><DocumentDetailPage /></Guard>} />
        <Route path="/search" element={<Guard roles={STAFF}><SearchPage /></Guard>} />
        <Route path="/playground" element={<Guard roles={STAFF}><PlaygroundPage /></Guard>} />
        <Route path="/users" element={<Guard roles={["admin"]}><UsersPage /></Guard>} />
        <Route path="/audit" element={<Guard roles={["admin"]}><AuditPage /></Guard>} />
        <Route path="/eval" element={<Guard roles={STAFF}><EvalPage /></Guard>} />
        <Route path="*" element={<Navigate to={user ? home : "/login"} replace />} />
      </Routes>
    </Layout>
  );
}
