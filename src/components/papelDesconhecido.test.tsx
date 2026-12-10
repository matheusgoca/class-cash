// @vitest-environment jsdom
// O app conhece só admin e financeiro. Qualquer outro valor vindo do banco vale como "sem papel": nada liberado no menu,
// nas rotas ou no botão de reportar problema, e nenhum ciclo de redirecionamento. Aqui o useRole é o de verdade.
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, renderHook } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const db = vi.hoisted(() => ({ role: null as string | null }));
const auth = vi.hoisted(() => ({ user: { id: "u" }, loading: false, profile: { school_id: "s", full_name: "Pessoa" }, signOut: () => {} }));
const school = vi.hoisted(() => ({ school: { name: "Escola Teste", owner_user_id: "outra-pessoa" }, schoolStatus: "ready", loading: false }));
const master = vi.hoisted(() => ({ isMasterAdmin: false, viewingSchoolId: null as string | null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => school }));
vi.mock("@/contexts/MasterAdminContext", () => ({ useMasterAdmin: () => master }));
vi.mock("@/components/security/MfaGate", () => ({ MfaGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/debug/DebugReportSheet", () => ({ DebugReportSheet: () => null }));
vi.mock("@/pages/Landing", () => ({ default: () => <div>LANDING</div> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: db.role ? { role: db.role } : null }) }) }) }) },
}));

import ProtectedRoute from "./ProtectedRoute";
import { RootRoute } from "./RootRoute";
import { AppSidebar } from "./layout/AppSidebar";
import { DebugReportButton } from "./debug/DebugReportButton";
import { SidebarProvider } from "@/components/ui/sidebar";
import { parseRole, useRole } from "@/hooks/use-role";

let hops: string[] = [];
function Where() {
  const l = useLocation();
  hops.push(l.pathname);
  return <output data-testid="path">{l.pathname}</output>;
}
const FIN = ["admin", "financial"] as ("admin" | "financial")[];
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/" element={<RootRoute hostname="app.classcash.com.br" />} />
        <Route path="/dashboard" element={<ProtectedRoute requireSchool allowedRoles={FIN}><div>DASHBOARD</div></ProtectedRoute>} />
        <Route path="/alunos" element={<ProtectedRoute requireSchool allowedRoles={FIN}><div>ALUNOS</div></ProtectedRoute>} />
        <Route path="/turmas" element={<ProtectedRoute requireSchool allowedRoles={FIN}><div>TURMAS</div></ProtectedRoute>} />
        <Route path="/seguranca" element={<ProtectedRoute><div>SEGURANCA</div></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );
const path = () => screen.getByTestId("path").textContent;

beforeEach(() => {
  hops = [];
  db.role = "teacher";
  master.isMasterAdmin = false;
  master.viewingSchoolId = null;
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as never;
});
afterEach(() => cleanup());

describe("papel que o app não conhece", () => {
  it("parseRole só aceita admin e financeiro", () => {
    expect(parseRole("admin")).toBe("admin");
    expect(parseRole("financial")).toBe("financial");
    for (const v of ["teacher", "owner", "", null, undefined, 1]) expect(parseRole(v)).toBeNull();
  });

  it("useRole devolve sem papel, resolvido, e hasRole nega", async () => {
    const { result } = renderHook(() => useRole());
    await waitFor(() => expect(result.current.roleResolved).toBe(true));
    expect(result.current.role).toBeNull();
    expect(result.current.hasRole("admin", "financial")).toBe(false);
  });

  it.each(["/", "/dashboard", "/alunos", "/turmas"])("%s termina em /seguranca, sem ciclo", async (from) => {
    open(from);
    await screen.findByText("SEGURANCA");
    expect(path()).toBe("/seguranca");
    for (const t of ["DASHBOARD", "ALUNOS", "TURMAS"]) expect(screen.queryByText(t)).toBeNull();
    expect(new Set(hops).size).toBeLessThanOrEqual(2);
  });
});

const menu = () =>
  render(
    <MemoryRouter initialEntries={["/seguranca"]}>
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>
    </MemoryRouter>,
  );
const ITEMS = ["Dashboard", "Alunos", "Turmas", "Mensalidades", "Equipe"];

describe("menu e botão de reportar problema", () => {
  it("sem papel: só a Conta", async () => {
    menu();
    await waitFor(() => expect(screen.queryByText("Alunos")).toBeNull());
    for (const t of ITEMS) expect(screen.queryByText(t)).toBeNull();
    expect(screen.getByText("Segurança da conta")).toBeTruthy();
  });

  it("financeiro vê Alunos e Turmas, mas não Equipe", async () => {
    db.role = "financial";
    menu();
    await waitFor(() => expect(screen.queryByText("Equipe")).toBeNull());
    for (const t of ["Dashboard", "Alunos", "Turmas", "Mensalidades"]) expect(screen.getByText(t)).toBeTruthy();
  });

  it("master vendo uma escola, sem papel próprio, continua com o menu inteiro e o botão", async () => {
    db.role = null;
    master.isMasterAdmin = true;
    master.viewingSchoolId = "s";
    menu();
    await new Promise((r) => setTimeout(r, 20));
    for (const t of ITEMS) expect(screen.getByText(t)).toBeTruthy();
    cleanup();
    render(<DebugReportButton />);
    expect(screen.getByText("Reportar um problema")).toBeTruthy();
  });

  it("sem papel: sem o botão de reportar problema", async () => {
    render(<DebugReportButton />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Reportar um problema")).toBeNull();
  });
});

describe("o papel saiu do código do front", () => {
  const FILES = [
    "src/App.tsx", "src/components/layout/AppSidebar.tsx", "src/lib/roleHome.ts", "src/hooks/use-role.ts",
    "src/pages/Team.tsx", "src/pages/Students.tsx", "src/lib/roleBadge.ts", "src/types/index.ts",
  ];
  it.each(FILES)("%s não cita o papel teacher", (f) => {
    expect(readFileSync(f, "utf-8")).not.toMatch(/['"]teacher['"]|\bteacher:|isTeacher|TEACHER_HOME/);
  });

  it("App.tsx: /alunos e /turmas só para admin e financeiro", () => {
    const app = readFileSync("src/App.tsx", "utf-8");
    for (const p of ["alunos", "turmas"]) {
      expect(app).toMatch(new RegExp(`path="/${p}"\\s+element=\\{\\s*<ProtectedRoute requireSchool allowedRoles=\\{\\['admin', 'financial'\\]\\}>`));
    }
  });
});
