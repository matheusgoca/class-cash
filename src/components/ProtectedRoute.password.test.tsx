// @vitest-environment jsdom
// Senha pendente leva a /definir-senha antes de qualquer tela protegida. Dados fictícios.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  auth: { user: null as unknown, loading: false },
  master: { isMasterAdmin: false, viewingSchoolId: null },
  school: { schoolStatus: "found", loading: false },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => mocks.school }));
vi.mock("@/contexts/MasterAdminContext", () => ({ useMasterAdmin: () => mocks.master }));
vi.mock("@/hooks/use-role", () => ({ useRole: () => ({ role: "admin", isOwner: false, roleLoading: false, roleResolved: true }) }));
vi.mock("@/components/security/MfaGate", () => ({ MfaGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import ProtectedRoute from "./ProtectedRoute";

const open = () =>
  render(
    <MemoryRouter initialEntries={["/alunos"]}>
      <Routes>
        <Route path="/alunos" element={<ProtectedRoute requireSchool><p>tela protegida</p></ProtectedRoute>} />
        <Route path="/definir-senha" element={<p>definir senha</p>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  mocks.master.isMasterAdmin = false;
  mocks.school.schoolStatus = "found";
  mocks.auth.user = { id: "u1", user_metadata: { password_pending: true } };
});
afterEach(cleanup);

describe("ProtectedRoute: senha pendente", () => {
  it("leva a definir a senha", () => {
    open();
    expect(screen.getByText("definir senha")).toBeTruthy();
    expect(screen.queryByText("tela protegida")).toBeNull();
  });
  it("sem a marca, segue normalmente", () => {
    mocks.auth.user = { id: "u1", user_metadata: {} };
    open();
    expect(screen.getByText("tela protegida")).toBeTruthy();
  });
});

// Quem está sem papel cai em /seguranca, que não exige escola: ainda assim tem de passar pela entrada.
const openNoSchoolRoute = () =>
  render(
    <MemoryRouter initialEntries={["/seguranca"]}>
      <Routes>
        <Route path="/seguranca" element={<ProtectedRoute><p>segurança</p></ProtectedRoute>} />
        <Route path="/onboarding" element={<ProtectedRoute><p>entrada</p></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );

describe("ProtectedRoute: sem escola", () => {
  beforeEach(() => {
    mocks.auth.user = { id: "u1", user_metadata: {} };
    mocks.school.schoolStatus = "not_found";
  });
  it("vai para a entrada mesmo em rota que não exige escola", () => {
    openNoSchoolRoute();
    expect(screen.getByText("entrada")).toBeTruthy();
  });
  it("o master sem escola não é desviado", () => {
    mocks.master.isMasterAdmin = true;
    openNoSchoolRoute();
    expect(screen.getByText("segurança")).toBeTruthy();
  });
});
