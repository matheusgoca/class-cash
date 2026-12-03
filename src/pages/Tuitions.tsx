import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { parseStatusParam } from "@/lib/tuitionStatusParam";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { TuitionForm } from "@/components/tuitions/TuitionForm";
import { TuitionTable } from "@/components/tuitions/TuitionTable";
import { RenegotiationModal } from "@/components/tuitions/RenegotiationModal";
import { useToast } from "@/hooks/use-toast";
import { getTuitionValue } from "@/lib/calculations";
import { isTuitionLate } from "@/lib/delinquency";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { summarizeTuitions } from "@/lib/tuitionSummary";
import { SCHOLARSHIP_LABEL } from "@/lib/scholarship";

interface TuitionData {
  id: string;
  amount: number;
  due_date: string;
  paid_date: string | null;
  description: string;
  status: "pending" | "paid" | "overdue" | "cancelled";
  payment_method: string | null;
  student_id: string;
  contract_id: string | null;
  discount_applied: number;
  penalty_amount: number;
  final_amount: number;
  renegotiation_id: string | null;
  renegotiations?: {
    created_at: string;
    new_installment_amount: number;
    installments: number;
    total_renegotiated: number;
    notes: string | null;
  } | null;
  students: {
    name: string | null;
    full_name?: string | null;
  } | null;
  contracts: {
    monthly_amount: number;
    discount: number;
    classes?: { name: string } | null;
  } | null;
}

const Tuitions = () => {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [searchParams] = useSearchParams();
  const initialSearch = searchParams.get("search") ?? "";
  const initialStatus = parseStatusParam(searchParams.get("status"));
  const [tuitions, setTuitions] = useState<TuitionData[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingTuition, setEditingTuition] = useState<TuitionData | null>(null);
  const [renegotiatingTuition, setRenegotiatingTuition] = useState<TuitionData | null>(null);

  useEffect(() => {
    if (schoolId) fetchTuitions();
  }, [schoolId]);

  const fetchTuitions = async () => {
    try {
      setLoading(true);
      // Turma vem de contracts.class_id, não de students — students.class_id
      // foi removida (enrollments é a fonte real de turma do aluno); um embed
      // direto de classes sob students não acha mais relação nenhuma e
      // quebra a query inteira.
      const buildQuery = () =>
        supabase
        .from('tuitions')
        .select(`
          id,
          student_id,
          contract_id,
          amount,
          due_date,
          paid_date,
          description,
          status,
          payment_method,
          discount_applied,
          penalty_amount,
          final_amount,
          renegotiation_id,
          renegotiations (
            created_at,
            new_installment_amount,
            installments,
            total_renegotiated,
            notes
          ),
          students (
            name,
            full_name
          ),
          contracts (
            monthly_amount,
            discount,
            classes (
              name
            )
          )
        `)
        .eq('school_id', schoolId);
      type TuitionRow = NonNullable<Awaited<ReturnType<typeof buildQuery>>['data']>[number];
      // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API, que escondia mensalidades na lista.
      const data = await fetchAllRows<TuitionRow>(buildQuery, {
        label: 'mensalidades',
        order: [{ column: 'due_date', ascending: false }],
      });

      const typedData: TuitionData[] = (data || []).map(item => {
        const isOverdue = isTuitionLate(item);
        return {
          ...item,
          status: (isOverdue ? "overdue" : item.status) as "pending" | "paid" | "overdue" | "cancelled",
          renegotiation_id: item.renegotiation_id ?? null,
          renegotiations: Array.isArray(item.renegotiations) ? item.renegotiations[0] || null : (item.renegotiations ?? null),
          students: Array.isArray(item.students) ? item.students[0] || null : item.students,
          contracts: Array.isArray(item.contracts) ? item.contracts[0] || null : item.contracts,
        };
      });

      setTuitions(typedData);
    } catch (error) {
      console.error('Error fetching tuitions:', error);
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar mensalidades"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleNew = () => {
    setEditingTuition(null);
    setShowForm(true);
  };

  const handleEdit = (tuition: TuitionData) => {
    setEditingTuition(tuition);
    setShowForm(true);
  };

  const handleFormSubmit = () => {
    setShowForm(false);
    setEditingTuition(null);
    fetchTuitions();
  };

  const handleFormCancel = () => {
    setShowForm(false);
    setEditingTuition(null);
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number.isFinite(Number(value)) ? value : 0);

  const summary = summarizeTuitions(tuitions);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Gestão de Mensalidades</h1>
          <p className="text-muted-foreground">
            Mensalidades geradas pelos contratos, mais lançamentos avulsos
          </p>
        </div>
        <Dialog open={showForm} onOpenChange={setShowForm}>
          <DialogTrigger asChild>
            <Button onClick={handleNew}>
              <Plus className="h-4 w-4 mr-2" />
              Nova Mensalidade
            </Button>
          </DialogTrigger>
          {showForm && (
            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingTuition ? 'Editar Mensalidade' : 'Nova Mensalidade'}</DialogTitle>
              </DialogHeader>
              <TuitionForm
                tuition={editingTuition}
                onSubmit={handleFormSubmit}
                onCancel={handleFormCancel}
              />
            </DialogContent>
          )}
        </Dialog>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-card border rounded-2xl shadow">
          <CardHeader className="pb-3">
            <CardTitle className="text-card-foreground font-medium text-sm">Total</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-card-foreground">{summary.total}</div>
            <p className="text-muted-foreground text-sm">{formatCurrency(summary.totalAmount)}</p>
          </CardContent>
        </Card>

        <Card className="bg-card border rounded-2xl shadow">
          <CardHeader className="pb-3">
            <CardTitle className="text-card-foreground font-medium text-sm flex items-center justify-between">
              Pendentes
              <span className="bg-pending text-primary-foreground text-xs px-2 py-1 rounded-full">{summary.pending}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-card-foreground">{formatCurrency(summary.pendingAmount)}</div>
          </CardContent>
        </Card>

        <Card className="bg-card border rounded-2xl shadow">
          <CardHeader className="pb-3">
            <CardTitle className="text-card-foreground font-medium text-sm flex items-center justify-between">
              Pagos
              <span className="bg-paid text-success-foreground text-xs px-2 py-1 rounded-full">{summary.paid}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-card-foreground">{formatCurrency(summary.paidAmount)}</div>
            <p className="text-muted-foreground text-xs mt-1" data-testid="scholarship-count">
              {SCHOLARSHIP_LABEL}: {summary.scholarship} {summary.scholarship === 1 ? 'mensalidade' : 'mensalidades'} (fora dos pagos)
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card border rounded-2xl shadow">
          <CardHeader className="pb-3">
            <CardTitle className="text-card-foreground font-medium text-sm flex items-center justify-between">
              Atrasados
              <span className="bg-overdue text-danger-foreground text-xs px-2 py-1 rounded-full">{summary.overdue}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-card-foreground">{formatCurrency(summary.overdueAmount)}</div>
          </CardContent>
        </Card>
      </div>

      <TuitionTable
        data={tuitions}
        loading={loading}
        onEdit={handleEdit}
        onRefresh={fetchTuitions}
        onRenegotiate={(t) => setRenegotiatingTuition(t)}
        initialSearch={initialSearch}
        initialStatus={initialStatus}
      />

      {renegotiatingTuition && schoolId && (
        <RenegotiationModal
          studentId={renegotiatingTuition.student_id}
          studentName={renegotiatingTuition.students?.full_name ?? renegotiatingTuition.students?.name ?? "Aluno"}
          schoolId={schoolId}
          onSuccess={() => { setRenegotiatingTuition(null); fetchTuitions(); }}
          onClose={() => setRenegotiatingTuition(null)}
        />
      )}
    </div>
  );
};

export default Tuitions;
