import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { useSchool } from "@/contexts/SchoolContext";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/base/PageHeader";
import { LoadError } from "@/components/base/LoadError";
import { ExpenseForm, type ExpenseRecord } from "@/components/expenses/ExpenseForm";
import { ExpensesList, type ExpenseRow } from "@/components/expenses/ExpensesList";
import { RecurringExpensesList, type RecurringExpenseRow } from "@/components/expenses/RecurringExpensesList";
import { ExpenseCategoriesSection } from "@/components/expenses/ExpenseCategoriesSection";
import { useUrlListState } from "@/hooks/use-url-list-state";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { formatInteger } from "@/lib/format";
import { ALL_MONTHS, FILTER_KEYS, listScope } from "@/lib/expenseList";
import { monthRange } from "@/lib/tuitionList";

type LoadStatus = "loading" | "ready" | "error";

// Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** `?mes=`: mês válido, "todos" ou, sem ele, o mês corrente de São Paulo. */
function parseMonth(raw: string | null, current: string): string {
  return raw === ALL_MONTHS || (raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) ? raw : current;
}

const Expenses = () => {
  const { schoolId } = useSchool();
  const [params] = useSearchParams();
  const list = useUrlListState({ filterKeys: FILTER_KEYS, defaultTab: "lista" });
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [recurring, setRecurring] = useState<RecurringExpenseRow[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [categoryCount, setCategoryCount] = useState<number | null>(null);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const current = currentMonthSaoPaulo();
  const month = parseMonth(params.get("mes"), current);
  const tab = ["lista", "recorrentes", "categorias"].includes(list.tab) ? list.tab : "lista";

  const fetchExpenses = useCallback(async () => {
    const build = () =>
      db.from("expenses")
        .select(`id, category_id, class_id, description, amount, due_date, paid_date, status, payment_method, notes, recurring_expense_id,
          expense_categories ( name, color ), classes ( name )`)
        .eq("school_id", schoolId);
    // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API. Cartões, chips e filtros usam o conjunto inteiro.
    const data = await fetchAllRows<Record<string, unknown>>(build, { label: "despesas", order: [{ column: "due_date", ascending: false }] });
    setExpenses(
      data.map((item) => ({
        ...(item as unknown as ExpenseRow),
        amount: Number(item.amount),
        category: (item.expense_categories as ExpenseRow["category"]) ?? null,
        className: (item.classes as { name: string } | null)?.name ?? null,
      })),
    );
  }, [schoolId]);

  const fetchRecurring = useCallback(async () => {
    const { data, error } = await db
      .from("recurring_expenses")
      .select("id, description, amount, due_day, start_date, end_date, active, expense_categories ( name, color ), classes ( name )")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    setRecurring(
      (data || []).map((item: Record<string, unknown>) => ({
        ...(item as unknown as RecurringExpenseRow),
        category: (item.expense_categories as RecurringExpenseRow["category"]) ?? null,
        className: (item.classes as { name: string } | null)?.name ?? null,
      })),
    );
  }, [schoolId]);

  const fetchOptions = useCallback(async () => {
    const [cats, cls] = await Promise.all([
      db.from("expense_categories").select("id, name").eq("school_id", schoolId).order("name"),
      db.from("classes").select("id, name").eq("school_id", schoolId).order("name"),
    ]);
    if (cats.error) throw cats.error;
    if (cls.error) throw cls.error;
    setCategories(cats.data || []);
    setCategoryCount((cats.data || []).length);
    setClasses(cls.data || []);
  }, [schoolId]);

  const fetchAll = useCallback(async () => {
    if (!schoolId) return;
    setStatus("loading");
    try {
      await Promise.all([fetchExpenses(), fetchRecurring(), fetchOptions()]);
      setStatus("ready");
    } catch (error) {
      console.error("Error fetching expenses:", error);
      setStatus("error");
    }
  }, [schoolId, fetchExpenses, fetchRecurring, fetchOptions]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const failed = status === "error";
  const loading = status === "loading";
  const ready = status === "ready";
  const listCount = listScope(expenses, month, todaySaoPaulo()).length;
  const label = (name: string, n: number | null) => (ready && n !== null ? `${name} (${formatInteger(n)})` : name);

  const newButton = (
    <Button onClick={() => { setEditing(null); setShowForm(true); }} className="h-11 gap-2">
      <Plus className="h-4 w-4" aria-hidden="true" />
      Nova despesa
    </Button>
  );
  const description = "Água, luz, IPTU, coordenação e qualquer outro custo da escola — livre para organizar por categoria";

  return (
    <div className="space-y-6">
      {tab === "lista" ? (
        <PageHeader title="Despesas" description={description} actions={newButton} selectedMonth={month} allMonthsValue={ALL_MONTHS}
          monthRange={monthRange(expenses, current, month)} onMonthChange={(mes) => list.setFilters({ mes })} />
      ) : (
        <PageHeader title="Despesas" description={description} actions={newButton} />
      )}

      {failed && <LoadError onRetry={fetchAll} message="Não carregou as despesas. Verifique a conexão e tente de novo." />}

      <Tabs value={tab} onValueChange={(next) => list.open(next, { mes: params.get("mes") ?? "" })}>
        <TabsList className="h-auto">
          <TabsTrigger value="lista" className="h-11">{label("Lista", listCount)}</TabsTrigger>
          <TabsTrigger value="recorrentes" className="h-11">{label("Recorrentes", recurring.length)}</TabsTrigger>
          <TabsTrigger value="categorias" className="h-11">{label("Categorias", categoryCount)}</TabsTrigger>
        </TabsList>
        <TabsContent value="lista" className="mt-4">
          <ExpensesList rows={expenses} month={month} list={list} loading={loading} failed={failed} categories={categories} classes={classes}
            onEdit={(e) => { setEditing(e); setShowForm(true); }} onRefresh={fetchAll} />
        </TabsContent>
        <TabsContent value="recorrentes" className="mt-4">
          {!failed && <RecurringExpensesList rows={recurring} onChanged={() => fetchAll()} />}
        </TabsContent>
        <TabsContent value="categorias" className="mt-4">
          {!failed && <ExpenseCategoriesSection />}
        </TabsContent>
      </Tabs>

      {showForm && (
        <Dialog open={showForm} onOpenChange={setShowForm}>
          <ExpenseForm
            expense={(editing as unknown as ExpenseRecord) ?? undefined}
            onSubmit={() => { setShowForm(false); setEditing(null); fetchAll(); }}
            onCancel={() => { setShowForm(false); setEditing(null); }}
          />
        </Dialog>
      )}
    </div>
  );
};

export default Expenses;
