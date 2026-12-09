import { useState, useEffect } from "react";
import { ROLE_BADGE_CLASS } from "@/lib/roleBadge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSchool } from "@/contexts/SchoolContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { callEdgeFunction, callInviteFunction } from "@/lib/edgeFunctionCall";
import { UserPlus, Users, RefreshCw, Mail, Pencil, Trash2 } from "lucide-react";
import { MfaRecoveryButton } from "@/components/settings/MfaRecoveryButton";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

interface Member {
  user_id: string;
  full_name: string;
  email: string;
  role: string; // 'owner' for the school's owner, otherwise a real user_roles role
  created_at: string;
}

interface Invitation {
  id: string;
  email: string;
  role: string;
  created_at: string;
}

type ModalType = "invite" | "edit-role" | "remove" | null;

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  financial: "Financeiro",
  teacher: "Professor",
};

const roleBadge = (role: string) => {
  switch (role) {
    case "owner":     return <Badge className={ROLE_BADGE_CLASS.owner}>Owner</Badge>;
    case "admin":     return <Badge className={ROLE_BADGE_CLASS.admin}>Admin</Badge>;
    case "financial": return <Badge className={ROLE_BADGE_CLASS.financial}>Financeiro</Badge>;
    case "teacher":   return <Badge className={ROLE_BADGE_CLASS.teacher}>Professor</Badge>;
    default:          return <Badge variant="secondary">{role}</Badge>;
  }
};

export default function Team() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { schoolId, school } = useSchool();

  const [members, setMembers]         = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingInvites, setLoadingInvites] = useState(true);
  const [submitting, setSubmitting]   = useState(false);
  const [resending, setResending]     = useState<string | null>(null);

  // Modal state
  const [modal, setModal]             = useState<ModalType>(null);
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole]   = useState<"admin" | "financial">("financial");

  // Edit role
  const [newRole, setNewRole] = useState<"admin" | "financial">("financial");

  useEffect(() => {
    if (schoolId) {
      fetchMembers();
      fetchInvitations();
    }
  }, [schoolId]);

  const fetchMembers = async () => {
    setLoadingMembers(true);

    // Busca profiles da escola
    const { data: profiles, error } = await (supabase as any)
      .from("profiles")
      .select("user_id, full_name, email, created_at")
      .eq("school_id", schoolId);

    if (error) { console.error("fetchMembers:", error); setLoadingMembers(false); return; }

    // Owner real vem da tabela schools
    const ownerUserId = school?.owner_user_id ?? null;

    const userIds = (profiles || []).map((p: any) => p.user_id);
    const { data: roles } = userIds.length
      ? await supabase.from("user_roles").select("user_id, role").in("user_id", userIds)
      : { data: [] };

    const roleMap: Record<string, string> = {};
    (roles || []).forEach((r: any) => { roleMap[r.user_id] = r.role; });

    // O usuário logado aparece na lista (com o selo "Você" e sem ações). O owner
    // aparece com role "owner" — sempre, mesmo que por algum motivo falte o
    // registro dele em user_roles (não deveria, mas já vimos esse tipo de
    // inconsistência acontecer num convite que falhou parcialmente).
    // Demais membros só aparecem se tiverem role em user_roles.
    setMembers(
      (profiles || [])
        .filter((p: any) => p.user_id === user?.id || p.user_id === ownerUserId || roleMap[p.user_id] !== undefined)
        .map((p: any) => ({
          user_id: p.user_id,
          full_name: p.full_name || "—",
          email: p.email,
          role: p.user_id === ownerUserId ? "owner" : roleMap[p.user_id],
          created_at: p.created_at,
        }))
    );
    setLoadingMembers(false);
  };

  const fetchInvitations = async () => {
    if (!schoolId) return;
    setLoadingInvites(true);
    const { data, error } = await (supabase as any)
      .from("invitations")
      .select("id, email, role, status, created_at")
      .eq("school_id", schoolId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) {
      console.error('[Team] fetchInvitations error:', error);
    } else {
      setInvitations(data || []);
    }
    setLoadingInvites(false);
  };

  const closeModal = () => {
    setModal(null);
    setSelectedMember(null);
    setInviteEmail("");
    setInviteRole("financial");
  };

  // ── Convidar novo usuário ─────────────────────────────────────
  const handleInvite = async () => {
    if (!inviteEmail || !schoolId) return;
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await callInviteFunction(
        "invite-user",
        { email: inviteEmail, role: inviteRole, school_id: schoolId },
        session?.access_token ?? ""
      );
      if (!res.ok) {
        toast({ title: "Erro", description: res.message, variant: "destructive" });
      } else {
        toast({ title: "Convite enviado!", description: `Email enviado para ${inviteEmail}.` });
        closeModal();
        fetchInvitations();
      }
    } catch {
      toast({ title: "Erro", description: "Não foi possível enviar o convite. Tente novamente.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  // ── Reenviar convite ──────────────────────────────────────────
  const handleResend = async (invite: Invitation) => {
    setResending(invite.id);
    try {
      // Deleta convite antigo antes de tentar reenviar
      await (supabase as any).from("invitations").delete().eq("id", invite.id);
      const { data: { session } } = await supabase.auth.getSession();
      const res = await callInviteFunction(
        "invite-user",
        { email: invite.email, role: invite.role, school_id: schoolId },
        session?.access_token ?? ""
      );

      if (!res.ok) {
        if (res.code === "user_exists") {
          toast({ title: "Usuário já possui conta", description: res.message });
        } else {
          toast({ title: "Erro ao reenviar", description: res.message, variant: "destructive" });
        }
      } else {
        toast({ title: "Convite reenviado!", description: `Novo link enviado para ${invite.email}.` });
      }
    } catch {
      toast({ title: "Erro ao reenviar", description: "Não foi possível reenviar o convite. Tente novamente.", variant: "destructive" });
    } finally {
      // o convite antigo foi apagado acima: recarrega a lista em qualquer desfecho
      fetchInvitations();
      setResending(null);
    }
  };

  // ── Editar role ───────────────────────────────────────────────
  const openEditRole = (m: Member) => {
    setSelectedMember(m);
    setNewRole(m.role === "admin" ? "admin" : "financial");
    setModal("edit-role");
  };

  const handleEditRole = async () => {
    if (!selectedMember) return;
    setSubmitting(true);

    // Upsert (não delete + insert) — user_roles tem UNIQUE(user_id), então isso
    // é um único UPDATE/INSERT atômico. O padrão antigo (apagar a role e só
    // depois inserir a nova) deixava o membro sem NENHUMA role se o insert
    // falhasse depois do delete ter tido sucesso — travado do sistema.
    const { error } = await supabase
      .from("user_roles")
      .upsert({ user_id: selectedMember.user_id, role: newRole as any }, { onConflict: "user_id" });

    if (error) {
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, error.message), variant: "destructive" });
    } else {
      toast({ title: "Função atualizada!", description: `${selectedMember.full_name} agora é ${ROLE_LABELS[newRole]}.` });
      closeModal();
      fetchMembers();
    }
    setSubmitting(false);
  };

  // ── Remover membro ────────────────────────────────────────────
  const openRemove = (m: Member) => {
    setSelectedMember(m);
    setModal("remove");
  };

  const handleRemove = async () => {
    if (!selectedMember || !schoolId) return;
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await callEdgeFunction(
        "remove-user",
        { user_id: selectedMember.user_id, school_id: schoolId },
        session?.access_token ?? ""
      );
      if (!res.ok) {
        toast({ title: "Erro", description: res.message, variant: "destructive" });
      } else {
        toast({ title: "Usuário removido", description: `${selectedMember.full_name} foi excluído do sistema.` });
        closeModal();
        fetchMembers();
      }
    } catch {
      toast({ title: "Erro", description: "Não foi possível remover o usuário. Tente novamente.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const fmt = (d: string) => format(new Date(d), "dd/MM/yyyy", { locale: ptBR });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Equipe</h1>
          <p className="text-muted-foreground">Gerencie os membros da sua escola</p>
        </div>
        <Button onClick={() => setModal("invite")} className="gap-2">
          <UserPlus className="h-4 w-4" />
          Convidar membro
        </Button>
      </div>

      {/* Membros ativos */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Membros ativos
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loadingMembers ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
          ) : members.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground">
              Nenhum membro encontrado.
            </p>
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Função</TableHead>
                    <TableHead>Desde</TableHead>
                    <TableHead>Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => (
                    <TableRow key={m.user_id}>
                      <TableCell className="font-medium">
                        <span className="inline-flex items-center gap-2">
                          {m.full_name}
                          {m.user_id === user?.id && <Badge variant="outline">Você</Badge>}
                        </span>
                      </TableCell>
                      <TableCell>{m.email}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {roleBadge(m.role)}
                          {m.role !== "owner" && m.user_id !== user?.id && (
                            <button
                              onClick={() => openEditRole(m)}
                              className="text-muted-foreground hover:text-foreground transition-colors"
                              title="Editar função"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{fmt(m.created_at)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {/* Recuperação de 2FA vale para todos, inclusive o owner
                              (quem perde o celular precisa de outro admin). */}
                          {m.user_id !== user?.id && (
                            <MfaRecoveryButton userId={m.user_id} fullName={m.full_name} />
                          )}
                          {/* Owner não pode ser editado/removido por aqui — é
                              dono da escola (schools.owner_user_id), não um
                              vínculo comum de user_roles. */}
                          {m.role !== "owner" && m.user_id !== user?.id && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openRemove(m)}
                              className="text-red-500 hover:text-red-600 hover:bg-red-50"
                              title="Remover acesso"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {!loadingMembers && members.length === 1 && members[0].user_id === user?.id && (
            <p className="text-sm text-muted-foreground pt-3">Você é o único membro por enquanto. Convide alguém!</p>
          )}
        </CardContent>
      </Card>

      {/* Convites pendentes */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5" />
            Convites pendentes
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loadingInvites ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
          ) : invitations.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground">Nenhum convite pendente.</p>
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Função</TableHead>
                    <TableHead>Enviado em</TableHead>
                    <TableHead>Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invitations.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>{inv.email}</TableCell>
                      <TableCell>{roleBadge(inv.role)}</TableCell>
                      <TableCell>{fmt(inv.created_at)}</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={resending === inv.id}
                          onClick={() => handleResend(inv)}
                          className="gap-1"
                        >
                          <RefreshCw className={`h-3 w-3 ${resending === inv.id ? "animate-spin" : ""}`} />
                          Reenviar
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Modal: Convidar novo membro ── */}
      {modal === "invite" && (
        <Dialog open onOpenChange={closeModal}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Convidar membro</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div className="space-y-1">
                <Label htmlFor="invite-email">Email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="colaborador@email.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1">
                <Label>Função</Label>
                <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as any)} disabled={submitting}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="financial">Financeiro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={closeModal} disabled={submitting}>Cancelar</Button>
                <Button onClick={handleInvite} disabled={submitting || !inviteEmail}>
                  {submitting ? "Enviando..." : "Enviar convite"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Modal: Editar role ── */}
      {modal === "edit-role" && selectedMember && (
        <Dialog open onOpenChange={closeModal}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Editar função — {selectedMember.full_name}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div className="space-y-1">
                <Label>Nova função</Label>
                <Select value={newRole} onValueChange={(v) => setNewRole(v as any)} disabled={submitting}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="financial">Financeiro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={closeModal} disabled={submitting}>Cancelar</Button>
                <Button onClick={handleEditRole} disabled={submitting}>
                  {submitting ? "Salvando..." : "Salvar"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Modal: Confirmar remoção ── */}
      {modal === "remove" && selectedMember && (
        <Dialog open onOpenChange={closeModal}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Remover acesso</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Tem certeza que deseja remover o acesso de{" "}
              <span className="font-semibold text-foreground">{selectedMember.full_name}</span>?
              A conta do usuário continuará existindo, mas ele perderá acesso à escola.
            </p>
            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={closeModal} disabled={submitting}>Cancelar</Button>
              <Button variant="destructive" onClick={handleRemove} disabled={submitting}>
                {submitting ? "Removendo..." : "Remover acesso"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
