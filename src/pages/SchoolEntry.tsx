// Rota /onboarding: quem está logado e sem escola. Equipe convidada é vinculada aqui mesmo; "Criar escola" só aparece
// para dono convidado; os demais são orientados a falar com o administrador.
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useSchool } from "@/contexts/SchoolContext";
import { useMasterAdmin } from "@/contexts/MasterAdminContext";
import { claimInvite } from "@/lib/inviteEntry";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { goTo } from "@/lib/navigation";
import Onboarding from "./Onboarding";

// Evita laço de recarga quando o servidor diz que há vínculo mas a escola não aparece.
const RELOADED_KEY = "classcash:entrada-recarregada";
const LOOP_WINDOW_MS = 15_000;
const reloadedJustNow = () => Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < LOOP_WINDOW_MS;

type State = { kind: "checking" } | { kind: "owner" } | { kind: "blocked" } | { kind: "error"; message: string };

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="min-h-screen bg-background flex items-center justify-center p-6">
    <div className="w-full max-w-md space-y-4 text-center">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {children}
    </div>
  </div>
);

export default function SchoolEntry() {
  const { user, signOut } = useAuth();
  const { schoolStatus, refetch } = useSchool();
  const { isMasterAdmin } = useMasterAdmin();
  const [state, setState] = useState<State>({ kind: "checking" });
  const canClaim = !isMasterAdmin && schoolStatus === "not_found";

  const check = useCallback(async () => {
    setState({ kind: "checking" });
    try {
      const status = await claimInvite();
      if (status === "owner") return setState({ kind: "owner" });
      if (status === "none" || status === "conflict") return setState({ kind: "blocked" });
      if (status === "member" && reloadedJustNow()) {
        return setState({ kind: "error", message: "Seu acesso existe, mas a escola não carregou." });
      }
      sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
      goTo("/");
    } catch (err) {
      setState({ kind: "error", message: getFriendlyErrorMessage(err, "Não foi possível verificar o seu convite.") });
    }
  }, []);

  useEffect(() => {
    if (canClaim) void check();
  }, [canClaim, check, user?.id]);

  if (isMasterAdmin) return <Navigate to="/master" replace />;
  if (schoolStatus === "found") return <Navigate to="/" replace />;

  const signOutButton = <Button variant="outline" onClick={() => void signOut()}>Sair</Button>;
  const failed = schoolStatus === "error" ? "Não foi possível carregar a sua escola." : state.kind === "error" ? state.message : null;

  if (failed) {
    return (
      <Panel title="Não foi possível continuar">
        <p role="alert" className="text-muted-foreground">{failed}</p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => (schoolStatus === "error" ? void refetch() : void check())}>Tentar de novo</Button>
          {signOutButton}
        </div>
      </Panel>
    );
  }
  if (state.kind === "owner") return <Onboarding />;
  if (state.kind === "blocked") {
    return (
      <Panel title="Seu acesso ainda não foi liberado">
        <p className="text-muted-foreground">
          Fale com o administrador da escola e peça um novo convite para este e-mail.
        </p>
        {signOutButton}
      </Panel>
    );
  }
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
    </div>
  );
}
