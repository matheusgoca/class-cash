import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Download, FileText, FileSpreadsheet, ArrowUpDown, AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { ClassProfitability } from "@/components/reports/ClassProfitability";
import { PaginationCompact } from "@/components/ui/pagination-compact";
import { useSchool } from "@/contexts/SchoolContext";
import { RenegotiationModal } from "@/components/tuitions/RenegotiationModal";
import { getTuitionValue, isTuitionOverdue } from "@/lib/calculations";
import { isScholarshipTuition, SCHOLARSHIP_LABEL } from "@/lib/scholarship";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { computeDelinquency, formatDelinquencyRate, isDelinquent, rollingMonthsWindow, ROLLING_DELINQUENCY_MONTHS } from "@/lib/delinquency";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { MonthSelect } from "@/components/common/MonthSelect";
import { fetchAllRows, isIncompleteDataError } from "@/lib/fetchAllRows";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import { parseLocalDate } from "@/lib/dateUtils";
import { useToast } from "@/hooks/use-toast";

interface TuitionReport {
  id: string;
  student_id: string;
  student_name: string;
  class_id: string | null;
  class_name: string | null;
  amount: number;
  final_amount: number | null;
  status: "pending" | "paid" | "overdue";
  due_date: string;
  paid_date: string | null;
  description: string;
  /** Forma de pagamento; 'bolsa' marca a mensalidade de bolsa 100% (bloco H). */
  payment_method?: string | null;
}

interface ClassOption {
  id: string;
  name: string;
}

interface ReportFilters {
  startDate: string;
  endDate: string;
  classId: string;
  status: string;
}

interface ReportSummary {
  total: number;
  pending: number;
  paid: number;
  overdue: number;
  /** Mensalidades de bolsa 100% (bloco H): contadas à parte, fora de "pagos". */
  scholarship: number;
  totalAmount: number;
  pendingAmount: number;
  paidAmount: number;
  overdueAmount: number;
}

interface DefaulterRow {
  student_id: string;
  student_name: string;
  class_name: string | null;
  parcelas: number;
  valor_aberto: number;
  mais_antiga: string; // YYYY-MM-DD
}

interface RenegotiationTarget {
  studentId: string;
  studentName: string;
}

const Reports = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [data, setData] = useState<TuitionReport[]>([]);
  const [renegotiationTarget, setRenegotiationTarget] = useState<RenegotiationTarget | null>(null);
  const [filteredData, setFilteredData] = useState<TuitionReport[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(() => currentMonthSaoPaulo());
  const [incomplete, setIncomplete] = useState(false);
  const [sortField, setSortField] = useState<keyof TuitionReport>("due_date");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(20);
  const [defaultersPage, setDefaultersPage] = useState(1);
  const defaultersPerPage = 15;

  const [filters, setFilters] = useState<ReportFilters>({
    startDate: "",
    endDate: "",
    classId: "",
    status: ""
  });

  // Inadimplência (definição única, delinquency.ts): 3 meses móveis terminando no mês do seletor, data de hoje em São
  // Paulo, por getTuitionValue, sem canceladas e sem bolsa 100%. Lista, totais e taxa usam a MESMA janela.
  const delinquencyWindow = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    return rollingMonthsWindow(y, m - 1, ROLLING_DELINQUENCY_MONTHS);
  }, [selectedMonth]);
  const today = todaySaoPaulo();

  const defaulters = useMemo((): DefaulterRow[] => {
    const map = new Map<string, DefaulterRow>();
    for (const item of data) {
      if (!isDelinquent(item, delinquencyWindow, today)) continue;
      const value = getTuitionValue(item);
      const existing = map.get(item.student_id);
      if (existing) {
        existing.parcelas += 1;
        existing.valor_aberto += value;
        if (item.due_date < existing.mais_antiga) existing.mais_antiga = item.due_date;
        if (!existing.class_name && item.class_name) existing.class_name = item.class_name;
      } else {
        map.set(item.student_id, {
          student_id: item.student_id,
          student_name: item.student_name,
          class_name: item.class_name,
          parcelas: 1,
          valor_aberto: value,
          mais_antiga: item.due_date,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.valor_aberto - a.valor_aberto);
  }, [data, delinquencyWindow, today]);

  const inadimplenciaSummary = useMemo(() => {
    const result = computeDelinquency(data, delinquencyWindow, today);
    // Média de atraso (meses de calendário) das parcelas vencidas e não pagas da janela
    const [ty, tm] = today.split('-').map(Number);
    const overdueItems = data.filter((d) => isDelinquent(d, delinquencyWindow, today));
    let totalMonths = 0;
    for (const item of overdueItems) {
      const [y, m] = item.due_date.split('-').map(Number);
      totalMonths += Math.max(0, (ty - y) * 12 + (tm - m));
    }
    const mediaAtraso = overdueItems.length > 0 ? totalMonths / overdueItems.length : 0;
    return { totalOverdue: result.overdue, alunosCount: defaulters.length, mediaAtraso, rate: result.rate };
  }, [data, defaulters, delinquencyWindow, today]);

  useEffect(() => {
    if (schoolId) {
      fetchData();
      fetchClasses();
    }
  }, [schoolId]);

  useEffect(() => {
    applyFilters();
  }, [data, filters]);

  const fetchData = async () => {
    try {
      setLoading(true);

      setIncomplete(false);
      // Histórico inteiro (a aba de inadimplência usa todo ele), paginado com fetchAllRows: sem o corte de 1.000 linhas.
      const [tuitionRows, studentRows, contractRows] = await Promise.all([
        fetchAllRows(
          () =>
            supabase
              .from('tuitions')
              .select('id, amount, final_amount, status, due_date, paid_date, description, student_id, contract_id, payment_method')
              .eq('school_id', schoolId!),
          { label: 'mensalidades', order: [{ column: 'due_date', ascending: false }] },
        ),
        fetchAllRows(() => supabase.from('students').select('id, full_name').eq('school_id', schoolId!), { label: 'alunos' }),
        fetchAllRows(() => supabase.from('contracts').select('id, class_id, classes(name)').eq('school_id', schoolId!), {
          label: 'contratos',
        }),
      ]);
      const tuitionsRes = { data: tuitionRows };
      const studentsRes = { data: studentRows };
      const contractsRes = { data: contractRows };

      const studentMap = (studentsRes.data || []).reduce((acc: any, s: any) => {
        acc[s.id] = s.full_name;
        return acc;
      }, {});

      // Guarda id E nome — filtrar só pelo nome quebra se duas turmas tiverem
      // o mesmo nome (não há restrição de nome único em classes).
      const contractClassMap = (contractsRes.data || []).reduce((acc: any, c: any) => {
        acc[c.id] = { id: c.class_id ?? null, name: c.classes?.name ?? null };
        return acc;
      }, {});

      const formattedData: TuitionReport[] = (tuitionsRes.data || []).map((item: any) => {
        const isOverdue = isTuitionOverdue(item.due_date, item.status);
        const contractClass = contractClassMap[item.contract_id];
        return {
          id: item.id,
          student_id: item.student_id,
          student_name: studentMap[item.student_id] || 'N/A',
          class_id: contractClass?.id ?? null,
          class_name: contractClass?.name ?? null,
          amount: Number(item.amount),
          final_amount: item.final_amount === null || item.final_amount === undefined ? null : Number(item.final_amount),
          status: isOverdue ? "overdue" : item.status as "pending" | "paid" | "overdue",
          due_date: item.due_date,
          paid_date: item.paid_date,
          description: item.description || "",
          payment_method: item.payment_method ?? null,
        };
      });

      setData(formattedData);
    } catch (error) {
      console.error('Error fetching tuitions:', error);
      if (isIncompleteDataError(error)) {
        setIncomplete(true);
        setData([]);
      }
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar mensalidades"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchClasses = async () => {
    try {
      const { data: classesData, error } = await supabase
        .from('classes')
        .select('id, name')
        .eq('school_id', schoolId!)
        .order('name');

      if (error) throw error;
      setClasses(classesData || []);
    } catch (error) {
      console.error('Error fetching classes:', error);
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar turmas"),
        variant: "destructive",
      });
    }
  };

  const applyFilters = () => {
    let filtered = [...data];

    // Date range filter
    if (filters.startDate) {
      filtered = filtered.filter(item => item.due_date >= filters.startDate);
    }
    if (filters.endDate) {
      filtered = filtered.filter(item => item.due_date <= filters.endDate);
    }

    // Class filter
    if (filters.classId) {
      filtered = filtered.filter(item => item.class_id === filters.classId);
    }

    // Status filter
    if (filters.status) {
      filtered = filtered.filter(item => item.status === filters.status);
    }

    // Sort data
    filtered.sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];
      
      if (sortField === "amount") {
        aVal = Number(aVal);
        bVal = Number(bVal);
      }
      
      if (aVal < bVal) return sortDirection === "asc" ? -1 : 1;
      if (aVal > bVal) return sortDirection === "asc" ? 1 : -1;
      return 0;
    });

    setFilteredData(filtered);
    setCurrentPage(1);
  };

  const calculateSummary = (): ReportSummary => {
    const summary = filteredData.reduce(
      (acc, item) => {
        acc.total += 1;
        acc.totalAmount += item.amount;
        
        switch (item.status) {
          case "pending":
            acc.pending += 1;
            acc.pendingAmount += item.amount;
            break;
          case "paid":
            if (isScholarshipTuition(item)) {
              acc.scholarship += 1;
            } else {
              acc.paid += 1;
              acc.paidAmount += item.amount;
            }
            break;
          case "overdue":
            acc.overdue += 1;
            acc.overdueAmount += item.amount;
            break;
        }
        return acc;
      },
      {
        total: 0,
        pending: 0,
        paid: 0,
        overdue: 0,
        scholarship: 0,
        totalAmount: 0,
        pendingAmount: 0,
        paidAmount: 0,
        overdueAmount: 0
      }
    );
    return summary;
  };

  const handleSort = (field: keyof TuitionReport) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(Number.isFinite(Number(value)) ? value : 0);
  };

  const formatDate = (date: string) => {
    return format(parseLocalDate(date), "dd/MM/yyyy", { locale: ptBR });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <Badge className="bg-pending text-primary-foreground">Pendente</Badge>;
      case "paid":
        return <Badge className="bg-paid text-success-foreground">Pago</Badge>;
      case "overdue":
        return <Badge className="bg-overdue text-danger-foreground">Atrasado</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  interface ExpenseExportRow {
    description: string;
    category_name: string | null;
    class_name: string | null;
    amount: number;
    status: string;
    due_date: string;
    paid_date: string | null;
  }

  const expenseStatusLabel = (status: string) =>
    status === "pending" ? "Pendente" : status === "paid" ? "Paga" : status === "cancelled" ? "Cancelada" : "Atrasada";

  // Despesas seguem o mesmo range de datas, turma e status dos filtros de
  // mensalidade (quando definidos), pra todas as abas do export saírem com o
  // mesmo escopo em vez de cada uma respeitando um subconjunto dos filtros.
  const fetchExpensesForExport = async (): Promise<ExpenseExportRow[]> => {
    // Consulta nova a cada página (um builder do supabase-js não pode ser reaproveitado), paginada sem o corte de 1.000.
    const build = () => {
      let query = (supabase as any)
        .from("expenses")
        .select("description, amount, status, due_date, paid_date, expense_categories(name), classes(name)")
        .eq("school_id", schoolId!);
      if (filters.startDate) query = query.gte("due_date", filters.startDate);
      if (filters.endDate) query = query.lte("due_date", filters.endDate);
      if (filters.classId) query = query.eq("class_id", filters.classId);
      if (filters.status) query = query.eq("status", filters.status);
      return query;
    };
    const data = await fetchAllRows(build, { label: "despesas", order: [{ column: "due_date", ascending: false }] });

    return (data || []).map((item: any) => ({
      description: item.description,
      category_name: item.expense_categories?.name ?? null,
      class_name: item.classes?.name ?? null,
      amount: Number(item.amount),
      status: item.status,
      due_date: item.due_date,
      paid_date: item.paid_date,
    }));
  };

  interface ServiceExportRow {
    studentName: string;
    serviceName: string;
    amount: number;
    status: string;
    due_date: string;
    paid_date: string | null;
  }

  const fetchServiceChargesForExport = async (): Promise<ServiceExportRow[]> => {
    const build = () => {
      let query = (supabase as any)
        .from("service_charges")
        .select("amount, status, due_date, paid_date, students(full_name), school_services(name)")
        .eq("school_id", schoolId!);
      if (filters.startDate) query = query.gte("due_date", filters.startDate);
      if (filters.endDate) query = query.lte("due_date", filters.endDate);
      if (filters.status) query = query.eq("status", filters.status);
      // Sem filtro de turma aqui — service_charges não tem class_id direto (só
      // via student → enrollment), diferente de tuitions/expenses.
      return query;
    };
    const data = await fetchAllRows(build, { label: "serviços", order: [{ column: "due_date", ascending: false }] });

    return (data || []).map((item: any) => ({
      studentName: item.students?.full_name ?? "N/A",
      serviceName: item.school_services?.name ?? "N/A",
      amount: Number(item.amount),
      status: item.status,
      due_date: item.due_date,
      paid_date: item.paid_date,
    }));
  };

  const exportToCSV = async () => {
    let expenseRows: ExpenseExportRow[];
    try {
      expenseRows = await fetchExpensesForExport();
    } catch (error) {
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar despesas para o relatório"),
        variant: "destructive",
      });
      return;
    }
    const expensesTotal = expenseRows
      .filter((e) => e.status !== "cancelled")
      .reduce((sum, e) => sum + e.amount, 0);

    let serviceRows: ServiceExportRow[];
    try {
      serviceRows = await fetchServiceChargesForExport();
    } catch (error) {
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar serviços para o relatório"),
        variant: "destructive",
      });
      return;
    }
    const servicesTotal = serviceRows
      .filter((s) => s.status !== "cancelled")
      .reduce((sum, s) => sum + s.amount, 0);

    const summary = calculateSummary();
    const csvData = [
      ...filteredData.map(item => ({
        "Nome do Aluno": item.student_name,
        "Turma": item.class_name || "N/A",
        "Valor": item.amount,
        "Status": item.status === "pending" ? "Pendente" : item.status === "paid" ? "Pago" : "Atrasado",
        "Data de Vencimento": formatDate(item.due_date),
        "Data de Pagamento": item.paid_date ? formatDate(item.paid_date) : "N/A",
        "Descrição": item.description
      })),
      {},
      {
        "Nome do Aluno": "RESUMO",
        "Turma": "",
        "Valor": "",
        "Status": "",
        "Data de Vencimento": "",
        "Data de Pagamento": "",
        "Descrição": ""
      },
      {
        "Nome do Aluno": "Total Geral",
        "Turma": `${summary.total} registros`,
        "Valor": summary.totalAmount,
        "Status": "",
        "Data de Vencimento": "",
        "Data de Pagamento": "",
        "Descrição": ""
      },
      {
        "Nome do Aluno": "Pendentes",
        "Turma": `${summary.pending} registros`,
        "Valor": summary.pendingAmount,
        "Status": "",
        "Data de Vencimento": "",
        "Data de Pagamento": "",
        "Descrição": ""
      },
      {
        "Nome do Aluno": "Pagos",
        "Turma": `${summary.paid} registros`,
        "Valor": summary.paidAmount,
        "Status": "",
        "Data de Vencimento": "",
        "Data de Pagamento": "",
        "Descrição": ""
      },
      {
        "Nome do Aluno": "Atrasados",
        "Turma": `${summary.overdue} registros`,
        "Valor": summary.overdueAmount,
        "Status": "",
        "Data de Vencimento": "",
        "Data de Pagamento": "",
        "Descrição": ""
      }
    ];

    const expenseCsvData = [
      ...expenseRows.map((e) => ({
        "Descrição": e.description,
        "Categoria": e.category_name || "N/A",
        "Turma": e.class_name || "Escola toda",
        "Valor": e.amount,
        "Status": expenseStatusLabel(e.status),
        "Data de Vencimento": formatDate(e.due_date),
        "Data de Pagamento": e.paid_date ? formatDate(e.paid_date) : "N/A",
      })),
      {},
      { "Descrição": "Total de Despesas", "Categoria": "", "Turma": `${expenseRows.length} registros`, "Valor": expensesTotal, "Status": "", "Data de Vencimento": "", "Data de Pagamento": "" },
    ];

    const serviceCsvData = [
      ...serviceRows.map((s) => ({
        "Aluno": s.studentName,
        "Serviço": s.serviceName,
        "Valor": s.amount,
        "Status": expenseStatusLabel(s.status),
        "Data de Vencimento": formatDate(s.due_date),
        "Data de Pagamento": s.paid_date ? formatDate(s.paid_date) : "N/A",
      })),
      {},
      { "Aluno": "Total de Serviços", "Serviço": "", "Valor": servicesTotal, "Status": "", "Data de Vencimento": "", "Data de Pagamento": "" },
    ];

    const csv =
      Papa.unparse(csvData) +
      "\n\n\nDESPESAS\n\n" +
      Papa.unparse(expenseCsvData) +
      "\n\n\nSERVIÇOS\n\n" +
      Papa.unparse(serviceCsvData);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `relatorio-financeiro-${format(new Date(), "yyyy-MM-dd")}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportToExcel = async () => {
    let expenseRows: ExpenseExportRow[];
    try {
      expenseRows = await fetchExpensesForExport();
    } catch (error) {
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar despesas para o relatório"),
        variant: "destructive",
      });
      return;
    }
    const expensesTotal = expenseRows
      .filter((e) => e.status !== "cancelled")
      .reduce((sum, e) => sum + e.amount, 0);

    let serviceRows: ServiceExportRow[];
    try {
      serviceRows = await fetchServiceChargesForExport();
    } catch (error) {
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao carregar serviços para o relatório"),
        variant: "destructive",
      });
      return;
    }
    const servicesTotal = serviceRows
      .filter((s) => s.status !== "cancelled")
      .reduce((sum, s) => sum + s.amount, 0);

    const summary = calculateSummary();

    const worksheetData = [
      ["Nome do Aluno", "Turma", "Valor", "Status", "Data de Vencimento", "Data de Pagamento", "Descrição"],
      ...filteredData.map(item => [
        item.student_name,
        item.class_name || "N/A",
        item.amount,
        item.status === "pending" ? "Pendente" : item.status === "paid" ? "Pago" : "Atrasado",
        formatDate(item.due_date),
        item.paid_date ? formatDate(item.paid_date) : "N/A",
        item.description
      ]),
      [],
      ["RESUMO"],
      ["Total Geral", `${summary.total} registros`, summary.totalAmount],
      ["Pendentes", `${summary.pending} registros`, summary.pendingAmount],
      ["Pagos", `${summary.paid} registros`, summary.paidAmount],
      ["Atrasados", `${summary.overdue} registros`, summary.overdueAmount]
    ];

    const expensesWorksheetData = [
      ["Descrição", "Categoria", "Turma", "Valor", "Status", "Data de Vencimento", "Data de Pagamento"],
      ...expenseRows.map((e) => [
        e.description,
        e.category_name || "N/A",
        e.class_name || "Escola toda",
        e.amount,
        expenseStatusLabel(e.status),
        formatDate(e.due_date),
        e.paid_date ? formatDate(e.paid_date) : "N/A",
      ]),
      [],
      ["RESUMO"],
      ["Total de Despesas", `${expenseRows.length} registros`, expensesTotal],
    ];

    const servicesWorksheetData = [
      ["Aluno", "Serviço", "Valor", "Status", "Data de Vencimento", "Data de Pagamento"],
      ...serviceRows.map((s) => [
        s.studentName,
        s.serviceName,
        s.amount,
        expenseStatusLabel(s.status),
        formatDate(s.due_date),
        s.paid_date ? formatDate(s.paid_date) : "N/A",
      ]),
      [],
      ["RESUMO"],
      ["Total de Serviços", `${serviceRows.length} registros`, servicesTotal],
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(worksheetData), "Mensalidades");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(expensesWorksheetData), "Despesas");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(servicesWorksheetData), "Serviços");
    XLSX.writeFile(workbook, `relatorio-financeiro-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
  };

  // Pagination
  const totalPages = Math.ceil(filteredData.length / itemsPerPage);
  const paginatedData = filteredData.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const summary = calculateSummary();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Relatórios Financeiros</h1>
          <p className="text-muted-foreground">
            Visualize e exporte relatórios detalhados das mensalidades
          </p>
        </div>
        {/* Mês da Rentabilidade por Turma e da janela de Inadimplência */}
        <MonthSelect value={selectedMonth} onChange={setSelectedMonth} />
      </div>

      {/* Rentabilidade por turma */}
      <ClassProfitability selectedMonth={selectedMonth} />

      {incomplete ? (
        <IncompleteDataNotice area="Mensalidades e inadimplência" />
      ) : (
      <>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-medium text-sm text-muted-foreground">Total</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{summary.total}</div>
            <p className="text-muted-foreground text-sm">{formatCurrency(summary.totalAmount)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-medium text-sm text-muted-foreground flex items-center justify-between">
              Pendentes
              <Badge className="bg-pending text-primary-foreground text-xs">{summary.pending}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(summary.pendingAmount)}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-medium text-sm text-muted-foreground flex items-center justify-between">
              Pagos
              <Badge className="bg-paid text-success-foreground text-xs">{summary.paid}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(summary.paidAmount)}</div>
            <p className="text-xs text-muted-foreground mt-1">{SCHOLARSHIP_LABEL}: {summary.scholarship} (fora dos pagos)</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-medium text-sm text-muted-foreground flex items-center justify-between">
              Atrasados
              <Badge className="bg-overdue text-danger-foreground text-xs">{summary.overdue}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(summary.overdueAmount)}</div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>Filtros</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download className="h-4 w-4 mr-2" />
                  Exportar
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={exportToCSV}>
                  <FileText className="h-4 w-4 mr-2" />
                  Exportar CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportToExcel}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" />
                  Exportar Excel
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <Label htmlFor="startDate">Data Inicial</Label>
              <Input
                id="startDate"
                type="date"
                value={filters.startDate}
                onChange={(e) => setFilters(prev => ({ ...prev, startDate: e.target.value }))}
              />
            </div>
            
            <div>
              <Label htmlFor="endDate">Data Final</Label>
              <Input
                id="endDate"
                type="date"
                value={filters.endDate}
                onChange={(e) => setFilters(prev => ({ ...prev, endDate: e.target.value }))}
              />
            </div>
            
            <div>
              <Label>Turma</Label>
              <Select value={filters.classId} onValueChange={(value) => setFilters(prev => ({ ...prev, classId: value === "all" ? "" : value }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Todas as turmas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as turmas</SelectItem>
                  {classes.map((classItem) => (
                    <SelectItem key={classItem.id} value={classItem.id}>
                      {classItem.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            
            <div>
              <Label>Status</Label>
              <Select value={filters.status} onValueChange={(value) => setFilters(prev => ({ ...prev, status: value === "all" ? "" : value }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Todos os status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os status</SelectItem>
                  <SelectItem value="pending">Pendente</SelectItem>
                  <SelectItem value="paid">Pago</SelectItem>
                  <SelectItem value="overdue">Atrasado</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Inadimplência ─────────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <AlertTriangle className="h-5 w-5 text-red-500" />
          <h2 className="text-xl font-bold tracking-tight">Inadimplência</h2>
          <p className="text-sm text-muted-foreground">
            Últimos {ROLLING_DELINQUENCY_MONTHS} meses até o mês selecionado, pela data de vencimento
          </p>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Total inadimplente</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-red-600">{formatCurrency(inadimplenciaSummary.totalOverdue)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Alunos com parcelas em atraso</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{inadimplenciaSummary.alunosCount}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Média de atraso</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {inadimplenciaSummary.mediaAtraso.toFixed(1)} <span className="text-base font-normal text-muted-foreground">meses</span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Taxa de inadimplência</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold" data-testid="reports-delinquency-rate">{formatDelinquencyRate(inadimplenciaSummary.rate)}</div>
            </CardContent>
          </Card>
        </div>

        {/* Defaulters table */}
        <Card>
          <CardHeader>
            <CardTitle>
              Alunos em atraso ({defaulters.length} {defaulters.length === 1 ? 'aluno' : 'alunos'})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
              </div>
            ) : defaulters.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">Nenhum aluno inadimplente. 🎉</p>
            ) : (
              <>
              <div className="rounded-md border overflow-x-auto">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Aluno</TableHead>
                      <TableHead>Turma</TableHead>
                      <TableHead>Parcelas em atraso</TableHead>
                      <TableHead>Valor em aberto</TableHead>
                      <TableHead>Mês mais antigo</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {defaulters.slice((defaultersPage - 1) * defaultersPerPage, defaultersPage * defaultersPerPage).map((row) => {
                      const [y, m] = row.mais_antiga.split('-').map(Number);
                      const mesLabel = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
                      return (
                        <TableRow key={row.student_id}>
                          <TableCell className="font-medium">{row.student_name}</TableCell>
                          <TableCell>{row.class_name || '—'}</TableCell>
                          <TableCell>
                            <Badge className="bg-red-100 text-red-700 border-red-200">
                              {row.parcelas} {row.parcelas === 1 ? 'parcela' : 'parcelas'}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-semibold text-red-600">{formatCurrency(row.valor_aberto)}</TableCell>
                          <TableCell className="capitalize">{mesLabel}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => navigate(`/mensalidades?search=${encodeURIComponent(row.student_name)}`)}
                                className="gap-1"
                              >
                                <ExternalLink className="h-3 w-3" />
                                Ver mensalidades
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setRenegotiationTarget({ studentId: row.student_id, studentName: row.student_name })}
                                className="gap-1 text-purple-600 hover:text-purple-700"
                              >
                                <RefreshCw className="h-3 w-3" />
                                Renegociar
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <PaginationCompact
                currentPage={defaultersPage}
                totalPages={Math.max(1, Math.ceil(defaulters.length / defaultersPerPage))}
                onPageChange={setDefaultersPage}
                totalItems={defaulters.length}
                itemsPerPage={defaultersPerPage}
              />
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Data Table */}
      <Card>
        <CardHeader>
          <CardTitle>
            Mensalidades ({filteredData.length} {filteredData.length === 1 ? 'registro' : 'registros'})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          ) : (
            <>
              <div className="rounded-md border overflow-x-auto">
                <Table className="min-w-[700px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSort("student_name")}
                          className="h-auto p-0 font-semibold"
                        >
                          Aluno
                          <ArrowUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSort("class_name")}
                          className="h-auto p-0 font-semibold"
                        >
                          Turma
                          <ArrowUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSort("amount")}
                          className="h-auto p-0 font-semibold"
                        >
                          Valor
                          <ArrowUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSort("status")}
                          className="h-auto p-0 font-semibold"
                        >
                          Status
                          <ArrowUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSort("due_date")}
                          className="h-auto p-0 font-semibold"
                        >
                          Vencimento
                          <ArrowUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead>Data de Pagamento</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedData.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">{item.student_name}</TableCell>
                        <TableCell>{item.class_name || "N/A"}</TableCell>
                        <TableCell>{formatCurrency(item.amount)}</TableCell>
                        <TableCell>{getStatusBadge(item.status)}</TableCell>
                        <TableCell>{formatDate(item.due_date)}</TableCell>
                        <TableCell>
                          {item.paid_date ? formatDate(item.paid_date) : "-"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <PaginationCompact
                currentPage={currentPage}
                totalPages={Math.max(1, totalPages)}
                onPageChange={setCurrentPage}
                totalItems={filteredData.length}
                itemsPerPage={itemsPerPage}
              />
            </>
          )}
        </CardContent>
      </Card>
      {renegotiationTarget && schoolId && (
        <RenegotiationModal
          studentId={renegotiationTarget.studentId}
          studentName={renegotiationTarget.studentName}
          schoolId={schoolId}
          onSuccess={() => { setRenegotiationTarget(null); fetchData(); }}
          onClose={() => setRenegotiationTarget(null)}
        />
      )}
      </>
      )}
    </div>
  );
};

export default Reports;