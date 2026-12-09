import { useState, useEffect, useMemo, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/base/StatusBadge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Download, FileText, FileSpreadsheet, ArrowUpDown } from "lucide-react";
import { format } from "date-fns";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { PaginationCompact } from "@/components/ui/pagination-compact";
import { SCHOLARSHIP_LABEL } from "@/lib/scholarship";
import { summarizeTuitions } from "@/lib/tuitionSummary";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { isTuitionLate } from "@/lib/delinquency";
import { fetchAllRows, isIncompleteDataError } from "@/lib/fetchAllRows";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import { LoadError } from "@/components/base/LoadError";
import { formatDate, formatMoney, tuitionStatusLabel } from "@/lib/format";
import { fetchTuitionList } from "@/lib/reportData";
import { monthBounds } from "@/lib/classRevenue";
import { parseMonthKey } from "@/lib/dashboardMonth";
import { useToast } from "@/hooks/use-toast";

interface TuitionReport {
  id: string;
  student_id: string;
  student_name: string;
  class_id: string | null;
  class_name: string | null;
  amount: number;
  final_amount: number | null;
  status: "pending" | "paid" | "overdue" | "cancelled";
  due_date: string;
  paid_date: string | null;
  description: string;
  /** Forma de pagamento; 'bolsa' marca a mensalidade de bolsa 100% (bloco H). */
  payment_method?: string | null;
}

interface ReportFilters {
  startDate: string;
  endDate: string;
  classId: string;
  status: string;
}

/**
 * Aba Mensalidades dos Relatórios: a lista, os cartões e a exportação de antes, sem mudança de comportamento (a aba nova é a 10b).
 * O período é o mês do filtro global ou, se houver, o intervalo livre (de/até) desta aba; a turma é a do filtro global.
 */
export function TuitionsTab({ schoolId, month, classId, de, ate, onRangeChange }: {
  schoolId: string;
  month: string;
  classId: string;
  de: string;
  ate: string;
  onRangeChange: (de: string, ate: string) => void;
}) {
  const { toast } = useToast();
  const [data, setData] = useState<TuitionReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sortField, setSortField] = useState<keyof TuitionReport>("due_date");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(20);
  const [status, setStatus] = useState("");

  const custom = !!(de || ate);
  const range = useMemo(() => {
    if (custom) return { start: de || "1900-01-01", end: ate || "9999-12-31" };
    const p = parseMonthKey(month);
    return monthBounds(p.year, p.month);
  }, [custom, de, ate, month]);
  const filters: ReportFilters = { startDate: custom ? de : range.start, endDate: custom ? ate : range.end, classId, status };

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setIncomplete(false);
      setLoadFailed(false);
      const rows = await fetchTuitionList(supabase, schoolId, range);
      setData(rows.map((t) => ({ ...t, amount: Number(t.amount), final_amount: t.final_amount === null || t.final_amount === undefined ? null : Number(t.final_amount),
        status: (isTuitionLate(t) ? "overdue" : t.status) as TuitionReport["status"] })));
    } catch (error) {
      console.error("Error fetching tuitions:", error);
      setData([]);
      if (isIncompleteDataError(error)) setIncomplete(true);
      else setLoadFailed(true);
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao carregar mensalidades"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, range.start, range.end]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const filteredData = useMemo(() => {
    let filtered = data.filter((item) => (!classId || item.class_id === classId) && (!status || item.status === status));
    filtered = [...filtered].sort((a, b) => {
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
    return filtered;
  }, [data, classId, status, sortField, sortDirection]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filteredData]);

  const handleSort = (field: keyof TuitionReport) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const formatCurrency = formatMoney;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <StatusBadge tone="atencao">Pendente</StatusBadge>;
      case "paid":
        return <StatusBadge tone="sucesso">Pago</StatusBadge>;
      case "overdue":
        return <StatusBadge tone="perigo">Atrasado</StatusBadge>;
      case "cancelled":
        return <StatusBadge tone="neutro">Cancelada</StatusBadge>;
      default:
        return <StatusBadge tone="neutro">{status}</StatusBadge>;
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

    const summary = summarizeTuitions(filteredData);
    const csvData = [
      ...filteredData.map(item => ({
        "Nome do Aluno": item.student_name,
        "Turma": item.class_name || "N/A",
        "Valor": item.amount,
        "Status": tuitionStatusLabel(item.status),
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

    const summary = summarizeTuitions(filteredData);

    const worksheetData = [
      ["Nome do Aluno", "Turma", "Valor", "Status", "Data de Vencimento", "Data de Pagamento", "Descrição"],
      ...filteredData.map(item => [
        item.student_name,
        item.class_name || "N/A",
        item.amount,
        tuitionStatusLabel(item.status),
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

  const summary = summarizeTuitions(filteredData);

  if (incomplete) return <IncompleteDataNotice area="Mensalidades" />;
  if (loadFailed) return <LoadError onRetry={fetchData} />;

  return (
    <div className="space-y-6">
      {custom && (
        <div className="flex flex-wrap items-center gap-2" data-testid="custom-range-chip">
          <span className="inline-flex items-center rounded-full bg-chip-neutro px-2.5 py-0.5 text-xs font-medium text-kpi-label">Intervalo personalizado</span>
          <Button type="button" variant="ghost" className="h-11" onClick={() => onRangeChange("", "")}>Voltar ao mês</Button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card data-testid="reports-card-total">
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
              <StatusBadge tone="atencao">{summary.pending}</StatusBadge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(summary.pendingAmount)}</div>
          </CardContent>
        </Card>

        <Card data-testid="reports-card-paid">
          <CardHeader className="pb-3">
            <CardTitle className="font-medium text-sm text-muted-foreground flex items-center justify-between">
              Pagos
              <StatusBadge tone="sucesso">{summary.paid}</StatusBadge>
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
              <StatusBadge tone="perigo">{summary.overdue}</StatusBadge>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="startDate">Data Inicial</Label>
              <Input
                id="startDate"
                type="date"
                value={de}
                onChange={(e) => onRangeChange(e.target.value, ate)}
              />
            </div>
            
            <div>
              <Label htmlFor="endDate">Data Final</Label>
              <Input
                id="endDate"
                type="date"
                value={ate}
                onChange={(e) => onRangeChange(de, e.target.value)}
              />
            </div>
            
            <div>
              <Label>Status</Label>
              <Select value={status} onValueChange={(value) => setStatus(value === "all" ? "" : value)}>
                <SelectTrigger>
                  <SelectValue placeholder="Todos os status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os status</SelectItem>
                  <SelectItem value="pending">Pendente</SelectItem>
                  <SelectItem value="paid">Pago</SelectItem>
                  <SelectItem value="overdue">Atrasado</SelectItem>
                  <SelectItem value="cancelled">Cancelada</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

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
    </div>
  );
}
