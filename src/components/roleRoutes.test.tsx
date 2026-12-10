// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

// Destino por papel: admin e financeiro entram no Dashboard; quem está sem papel fica em /seguranca, sem ciclo; enquanto
// o papel não resolve, só o carregando (sem redirecionar nem montar a tela protegida). Papel desconhecido: papelDesconhecido.test.
const auth = { user: { id: "u" } as unknown, loading: false };
const master = { isMasterAdmin: false, viewingSchoolId: null as string | null };
const roleState = { role: null as string | null, isOwner: false, roleLoading: false, roleResolved: true };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/contexts/MasterAdminContext", () => ({ useMasterAdmin: () => master }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolStatus: "ready", loading: false }) }));
vi.mock("@/hooks/use-role", () => ({ useRole: () => roleState }));
vi.mock("@/components/security/MfaGate", () => ({ MfaGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/pages/Landing", () => ({ default: () => <div>LANDING</div> }));

import ProtectedRoute from "./ProtectedRoute";
import { RootRoute } from "./RootRoute";
import NotFound from "@/pages/NotFound";
import { DASHBOARD_ROLES, deniedTo, homeFor } from "@/lib/roleHome";

let hops: string[] = [];
function Where() {
  const l = useLocation();
  hops.push(l.pathname);
  return <output data-testid="path">{l.pathname}</output>;
}
const FIN = ["admin", "financial"] as never;
const tree = (path: string) => (
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/" element={<RootRoute hostname="app.classcash.com.br" />} />
        <Route path="/auth" element={<div>LOGIN</div>} />
        <Route path="/dashboard" element={<ProtectedRoute requireSchool allowedRoles={DASHBOARD_ROLES}><div>DASHBOARD</div></ProtectedRoute>} />
        <Route path="/contratos" element={<ProtectedRoute requireSchool allowedRoles={FIN}><div>CONTRATOS</div></ProtectedRoute>} />
        <Route path="/alunos" element={<ProtectedRoute requireSchool allowedRoles={FIN}><div>ALUNOS</div></ProtectedRoute>} />
        <Route path="/seguranca" element={<ProtectedRoute><div>SEGURANCA</div></ProtectedRoute>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </MemoryRouter>
);
const open = (path: string) => render(tree(path));
const path = () => screen.getByTestId("path").textContent;

beforeEach(() => {
  hops = [];
  auth.user = { id: "u" };
  auth.loading = false;
  master.isMasterAdmin = false;
  master.viewingSchoolId = null;
  Object.assign(roleState, { role: null, isOwner: false, roleLoading: false, roleResolved: true });
});
afterEach(() => cleanup());

describe("admin e financeiro continuam entrando no Dashboard", () => {
  it.each(["admin", "financial"])("%s em /dashboard e na raiz", (role) => {
    roleState.role = role;
    open("/dashboard");
    expect(screen.getByText("DASHBOARD")).toBeTruthy();
    cleanup();
    open("/");
    expect(path()).toBe("/dashboard");
  });

  it("financeiro entra em /contratos", () => {
    roleState.role = "financial";
    open("/contratos");
    expect(screen.getByText("CONTRATOS")).toBeTruthy();
  });

  it("dono da escola (sem linha de papel) e master vendo uma escola entram no Dashboard", () => {
    Object.assign(roleState, { role: "admin", isOwner: true });
    open("/dashboard");
    expect(screen.getByText("DASHBOARD")).toBeTruthy();
    cleanup();
    Object.assign(roleState, { role: null, isOwner: false });
    master.isMasterAdmin = true;
    master.viewingSchoolId = "escola";
    open("/dashboard");
    expect(screen.getByText("DASHBOARD")).toBeTruthy();
  });

  it("master sem escola vai para /master pela raiz", () => {
    master.isMasterAdmin = true;
    roleState.role = null;
    open("/");
    expect(path()).toBe("/master");
  });
});

describe("papel ainda não resolvido: só carregando", () => {
  beforeEach(() => Object.assign(roleState, { role: null, roleResolved: false }));

  it.each(["/dashboard", "/contratos", "/alunos"])("%s não redireciona nem mostra a tela", (from) => {
    open(from);
    expect(path()).toBe(from);
    for (const t of ["DASHBOARD", "CONTRATOS", "ALUNOS"]) expect(screen.queryByText(t)).toBeNull();
  });

  it("a raiz espera sem redirecionar", () => {
    open("/");
    expect(path()).toBe("/");
  });
});

describe("outros casos", () => {
  it("logado sem nenhum papel: vai para a tela aberta a todos e para ali (sem ciclo)", () => {
    roleState.role = null;
    open("/dashboard");
    expect(path()).toBe("/seguranca");
    expect(hops.length).toBeLessThanOrEqual(3);
  });

  it("visitante em rota inexistente vê o 404 (não é redirecionado)", () => {
    auth.user = null;
    open("/rota-que-nao-existe");
    expect(screen.getByText("404")).toBeTruthy();
  });

  it("admin em rota inexistente continua vendo o 404", () => {
    roleState.role = "admin";
    open("/rota-que-nao-existe");
    expect(screen.getByText("404")).toBeTruthy();
  });
});

describe("regra de destino e a tabela de rotas do app", () => {
  it("homeFor e deniedTo: sem papel vai para /seguranca; admin e financeiro, para o Dashboard", () => {
    expect(homeFor(null, false)).toBe("/seguranca");
    expect(deniedTo(null)).toBe("/seguranca");
    expect(deniedTo("financial")).toBe("/dashboard");
    expect(homeFor("admin", false)).toBe("/dashboard");
    expect(homeFor("financial", false)).toBe("/dashboard");
    expect(homeFor(null, true)).toBe("/master");
    expect(DASHBOARD_ROLES).toEqual(["admin", "financial"]);
  });

  it("App.tsx: /dashboard só para DASHBOARD_ROLES e rota inexistente no 404", () => {
    const app = readFileSync("src/App.tsx", "utf-8");
    expect(app).toMatch(/path="\/dashboard"\s+element=\{\s*<ProtectedRoute requireSchool allowedRoles=\{DASHBOARD_ROLES\}>/);
    expect(app).toContain('<Route path="*" element={<NotFound />} />');
  });

  it("o menu esconde o Dashboard de quem não está em DASHBOARD_ROLES", () => {
    const side = readFileSync("src/components/layout/AppSidebar.tsx", "utf-8");
    expect(side).toMatch(/url: "\/dashboard",\s+icon: LayoutDashboard,\s+roles: DASHBOARD_ROLES,/);
  });

  it("nenhum redirect fixo para /dashboard fora da regra central (ProtectedRoute, RootRoute, Auth)", () => {
    for (const f of ["src/components/ProtectedRoute.tsx", "src/components/RootRoute.tsx", "src/pages/Auth.tsx"]) {
      expect(readFileSync(f, "utf-8")).not.toMatch(/(Navigate to=|href = |navigate\()["']\/dashboard["']/);
    }
  });
});
