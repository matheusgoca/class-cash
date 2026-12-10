// Rota /definir-senha: conta convidada que entrou sem criar a própria senha (fechou ou recarregou a tela do convite).
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { passwordPayload } from "@/lib/inviteEntry";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { goTo } from "@/lib/navigation";

export default function DefinePassword() {
  const { user, loading, signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (loading) return null;
  if (!user) return <Navigate to="/auth" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError("As senhas não coincidem.");
    if (password.length < 6) return setError("A senha deve ter ao menos 6 caracteres.");
    setSaving(true);
    setError(null);
    const { error: updateError } = await supabase.auth.updateUser(passwordPayload(password));
    if (updateError) {
      setError(getFriendlyErrorMessage(updateError));
      setSaving(false);
      return;
    }
    goTo("/");
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4">
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-bold tracking-tight">Crie a sua senha</h1>
          <p className="text-sm text-muted-foreground">Para continuar, defina a senha que você vai usar para entrar.</p>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-2">
          <Label htmlFor="new-password">Nova senha</Label>
          <Input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm-password">Confirmar senha</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <Button type="submit" className="w-full" disabled={saving}>{saving ? "Salvando..." : "Salvar senha"}</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => void signOut()}>Sair</Button>
      </form>
    </div>
  );
}
