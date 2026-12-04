import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LoadError } from "@/components/base/LoadError";
import { PageHeader } from "@/components/base/PageHeader";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import { OverdueStudentsList } from "@/components/tuitions/OverdueStudentsList";
import { RenegotiationModal } from "@/components/tuitions/RenegotiationModal";
import { TuitionForm } from "@/components/tuitions/TuitionForm";
import { TuitionsList, type TuitionData } from "@/components/tuitions/TuitionsList";
import { useSchool } from "@/contexts/SchoolContext";
import { useUrlListState } from "@/hooks/use-url-list-state";
import { supabase } from "@/integrations/supabase/client";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { isTuitionLate } from "@/lib/delinquency";
import { fetchAllRows, isIncompleteDataError } from "@/lib/fetchAllRows";
import { formatInteger } from "@/lib/format";
import { ALL_MONTHS, FILTER_KEYS, monthRange, overdueByStudent, parseMonthParam, type OverdueStudent } from "@/lib/tuitionList";

const Tuitions = () => {
  const { schoolId } = useSchool();
  const [params] = useSearchParams();
  const list = useUrlListState({ filterKeys: FILTER_KEYS, defaultTab: "mensalidades" });
  const [tuitions, setTuitions] = useState<TuitionData[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "incomplete">("loading");
  const [showForm, setShowForm] = useState(false);
  const [editingTuition, setEditingTuition] = useState<TuitionData | null>(null);
  const [renegotiating, setRenegotiating] = useState<OverdueStudent | null>(null);
  const request = useRef(0);

  const today = todaySaoPaulo();
  const month = parseMonthParam(params, currentMonthSaoPaulo());
  const tab = list.tab === "atraso" ? "atraso" : "mensalidades";

  useEffect(() => {
    if (!schoolId) return;
    setStatus("loading");
    fetchTuitions();
  }, [schoolId]);

  // Recarregar depois de uma ação não volta ao esqueleto; só a primeira carga e o "Tentar de novo".
  const fetchTuitions = async () => {
    const id = ++request.current;
    try {
      // Turma vem de contracts.class_id, não de students — students.class_id
      // foi removida (enrollments é a fonte real de turma do aluno); um embed
      // direto de classes sob students não acha mais relação nenhuma e
      // quebra a query inteira.
      const buildQuery = () =>
        supabase
          .from("tuitions")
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
              id,
              name
            )
          )
        `)
          .eq("school_id", schoolId!);
      type Row = NonNullable<Awaited<ReturnType<typeof buildQuery>>["data"]>[number];
      // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API, que escondia mensalidades na lista.
      const data = await fetchAllRows<Row>(buildQuery, { label: "mensalidades", order: [{ column: "due_date", ascending: false }] });
      if (id !== request.current) return;

      const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
      setTuitions(
        data.map((item) => {
          const student = one(item.students) as { name?: string | null; full_name?: string | null } | null;
          const contract = one(item.contracts) as { classes?: { id: string; name: string } | null } | null;
          return {
            ...item,
            status: isTuitionLate(item, today) ? "overdue" : item.status,
            renegotiation_id: item.renegotiation_id ?? null,
            renegotiations: one(item.renegotiations),
            student_name: student?.full_name ?? student?.name ?? "Aluno sem nome",
            class_id: contract?.classes?.id ?? null,
            class_name: contract?.classes?.name ?? null,
          } as unknown as TuitionData;
        }),
      );
      setStatus("ready");
    } catch (error) {
      if (id !== request.current) return;
      console.error("Error fetching tuitions:", error);
      setStatus(isIncompleteDataError(error) ? "incomplete" : "error");
    }
  };

  const retry = () => {
    setStatus("loading");
    fetchTuitions();
  };

  const openForm = (tuition: TuitionData | null) => {
    setEditingTuition(tuition);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingTuition(null);
  };

  const loading = status === "loading";
  const failed = status === "error" || status === "incomplete";
  const overdue = overdueByStudent(tuitions, today);

  const newButton = (
    <Button className="h-11" onClick={() => openForm(null)}>
      <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
      Nova Mensalidade
    </Button>
  );

  return (
    <div className="space-y-6">
      {tab === "atraso" ? (
        <PageHeader title="Mensalidades" stateLabel="Todos os meses" actions={newButton} />
      ) : (
        <PageHeader title="Mensalidades" actions={newButton} selectedMonth={month} allMonthsValue={ALL_MONTHS}
          monthRange={monthRange(tuitions, currentMonthSaoPaulo(), month)}
          onMonthChange={(mes) => list.setFilters({ mes })} />
      )}

      {status === "error" && <LoadError onRetry={retry} />}
      {status === "incomplete" && <IncompleteDataNotice area="Mensalidades" />}

      <Tabs value={tab} onValueChange={(next) => list.open(next, { mes: params.get("mes") ?? "" })}>
        <TabsList className="h-auto">
          <TabsTrigger value="mensalidades" className="h-11">Mensalidades</TabsTrigger>
          <TabsTrigger value="atraso"
            className={status === "ready" && overdue.length > 0 ? "h-11 text-tone-alerta data-[state=active]:text-tone-alerta" : "h-11"}>
            {status === "ready"
              ? `Em atraso (${formatInteger(overdue.length)} ${overdue.length === 1 ? "aluno" : "alunos"})`
              : "Em atraso"}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="mensalidades" className="mt-4">
          <TuitionsList rows={tuitions} month={month} today={today} list={list} loading={loading} failed={failed}
            onEdit={openForm} onRefresh={fetchTuitions} />
        </TabsContent>
        <TabsContent value="atraso" className="mt-4">
          <OverdueStudentsList students={overdue} list={list} loading={loading} failed={failed} onRenegotiate={setRenegotiating} />
        </TabsContent>
      </Tabs>

      <Dialog open={showForm} onOpenChange={(open) => (open ? setShowForm(true) : closeForm())}>
        {showForm && (
          <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingTuition ? "Editar Mensalidade" : "Nova Mensalidade"}</DialogTitle>
            </DialogHeader>
            <TuitionForm
              tuition={editingTuition}
              onSubmit={() => {
                closeForm();
                fetchTuitions();
              }}
              onCancel={closeForm}
            />
          </DialogContent>
        )}
      </Dialog>

      {renegotiating && schoolId && (
        <RenegotiationModal
          studentId={renegotiating.studentId}
          studentName={renegotiating.studentName}
          schoolId={schoolId}
          onSuccess={() => {
            setRenegotiating(null);
            fetchTuitions();
          }}
          onClose={() => setRenegotiating(null)}
        />
      )}
    </div>
  );
};

export default Tuitions;
