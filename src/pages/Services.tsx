import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { useSchool } from "@/contexts/SchoolContext";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/base/PageHeader";
import { LoadError } from "@/components/base/LoadError";
import { ServiceCatalogSection } from "@/components/services/ServiceCatalogSection";
import { AddServiceChargeDialog } from "@/components/services/AddServiceChargeDialog";
import { ServiceChargesList } from "@/components/services/ServiceChargesList";
import { useUrlListState } from "@/hooks/use-url-list-state";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { formatInteger } from "@/lib/format";
import { ALL_MONTHS, FILTER_KEYS, listScope, type ListCharge } from "@/lib/serviceList";
import { monthRange } from "@/lib/tuitionList";

type LoadStatus = "loading" | "ready" | "error";

// Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

function parseMonth(raw: string | null, current: string): string {
  return raw === ALL_MONTHS || (raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) ? raw : current;
}

const Services = () => {
  const { schoolId } = useSchool();
  const [params] = useSearchParams();
  const list = useUrlListState({ filterKeys: FILTER_KEYS, defaultTab: "cobrancas" });
  const [charges, setCharges] = useState<ListCharge[]>([]);
  const [services, setServices] = useState<{ id: string; name: string }[]>([]);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [showAdd, setShowAdd] = useState(false);
  const current = currentMonthSaoPaulo();
  const month = parseMonth(params.get("mes"), current);
  const tab = list.tab === "catalogo" ? "catalogo" : "cobrancas";

  const fetchAll = useCallback(async () => {
    if (!schoolId) return;
    setStatus("loading");
    try {
      const build = () =>
        db.from("service_charges")
          .select("id, description, amount, status, due_date, paid_date, payment_method, student_id, service_id, student_service_id, students(full_name), school_services(name)")
          .eq("school_id", schoolId);
      // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API. Cartões, chips e filtros usam o conjunto inteiro.
      // Cada consulta numa função assíncrona: um erro ao montar uma delas vira rejeição tratada aqui, sem deixar a outra
      // rejeitar solta (Unhandled Rejection).
      const [data, svc, subs] = await Promise.all([
        (async () => fetchAllRows<Record<string, unknown>>(build, { label: "serviços", order: [{ column: "due_date", ascending: false }] }))(),
        (async () => db.from("school_services").select("id, name").eq("school_id", schoolId).order("name"))(),
        // Assinaturas ativas: o menu da cobrança só oferece "Cancelar assinatura" quando a dela ainda está ativa.
        (async () => fetchAllRows<{ id: string; active: boolean }>(() => db.from("student_services").select("id, active").eq("school_id", schoolId), { label: "assinaturas" }))(),
      ]);
      const activeSubs = new Set(subs.filter((x) => x.active).map((x) => x.id));
      if (svc.error) throw svc.error;
      setCharges(
        data.map((c) => ({
          id: c.id as string,
          description: (c.description as string | null) ?? null,
          amount: Number(c.amount),
          status: c.status as string,
          due_date: c.due_date as string,
          paid_date: (c.paid_date as string | null) ?? null,
          payment_method: (c.payment_method as string | null) ?? null,
          student_id: (c.student_id as string | null) ?? null,
          service_id: (c.service_id as string | null) ?? null,
          student_service_id: (c.student_service_id as string | null) ?? null,
          subscription_active: !!c.student_service_id && activeSubs.has(c.student_service_id as string),
          studentName: (c.students as { full_name: string } | null)?.full_name ?? "Aluno sem nome",
          serviceName: (c.school_services as { name: string } | null)?.name ?? "Serviço removido",
        })),
      );
      setServices(svc.data || []);
      setStatus("ready");
    } catch (error) {
      console.error("Error fetching service charges:", error);
      setStatus("error");
    }
  }, [schoolId]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const failed = status === "error";
  const ready = status === "ready";
  const chargeCount = listScope(charges, month).length;
  const label = (name: string, n: number) => (ready ? `${name} (${formatInteger(n)})` : name);
  const newButton = (
    <Button onClick={() => setShowAdd(true)} className="h-11 gap-2">
      <Plus className="h-4 w-4" aria-hidden="true" />
      Nova cobrança
    </Button>
  );
  const description = "Uniformes, materiais, atividades extras e outros pagamentos avulsos";

  return (
    <div className="space-y-6">
      {tab === "cobrancas" ? (
        <PageHeader title="Serviços" description={description} actions={newButton} selectedMonth={month} allMonthsValue={ALL_MONTHS}
          monthRange={monthRange(charges, current, month)} onMonthChange={(mes) => list.setFilters({ mes })} />
      ) : (
        <PageHeader title="Serviços" description={description} actions={newButton} />
      )}

      {failed && <LoadError onRetry={fetchAll} message="Não carregou as cobranças de serviço. Verifique a conexão e tente de novo." />}

      <Tabs value={tab} onValueChange={(next) => list.open(next, { mes: params.get("mes") ?? "" })}>
        <TabsList className="h-auto">
          <TabsTrigger value="cobrancas" className="h-11">{label("Cobranças", chargeCount)}</TabsTrigger>
          <TabsTrigger value="catalogo" className="h-11">{label("Catálogo", services.length)}</TabsTrigger>
        </TabsList>
        <TabsContent value="cobrancas" className="mt-4">
          <ServiceChargesList rows={charges} month={month} list={list} loading={status === "loading"} failed={failed} services={services}
            onNew={() => setShowAdd(true)} onRefresh={fetchAll} />
        </TabsContent>
        <TabsContent value="catalogo" className="mt-4">
          {!failed && <ServiceCatalogSection />}
        </TabsContent>
      </Tabs>

      {schoolId && <AddServiceChargeDialog open={showAdd} onOpenChange={setShowAdd} schoolId={schoolId} onSuccess={fetchAll} />}
    </div>
  );
};

export default Services;
