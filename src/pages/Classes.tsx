// Turmas no padrão das telas (PR 9c): cartões, chips de saúde (os status do Dashboard), filtros na URL, tabela e Pager de 30.
// A saúde é a do Dashboard "Saúde das Turmas" para o mês corrente de São Paulo (classHealth.ts + classHealthData.ts); regras puras
// em src/lib/classList.ts. Sem mudança de regra de negócio, RPC ou schema.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { useSchool } from '@/contexts/SchoolContext';
import { useUrlListState } from '@/hooks/use-url-list-state';
import { PageHeader } from '@/components/base/PageHeader';
import { KpiCard } from '@/components/base/KpiCard';
import { KpiGrid } from '@/components/base/KpiGrid';
import { FilterChips } from '@/components/base/FilterChips';
import { Pager } from '@/components/base/Pager';
import { LoadError } from '@/components/base/LoadError';
import { ClassForm } from '@/components/classes/ClassForm';
import { ClassTable } from '@/components/classes/ClassTable';
import { PlanLimitBanner } from '@/components/PlanLimitBanner';
import { getFriendlyErrorMessage } from '@/lib/friendlyError';
import { type HealthEnrollment, type HealthStudent } from '@/lib/classHealth';
import { fetchClassDelinquencyRates, fetchClassOldOverdue } from '@/lib/classHealthData';
import { OLD_OVERDUE_DAYS } from '@/lib/classHealth';
import { HEALTH_VIEW } from '@/lib/classHealthView';
import { deleteClassSafely } from '@/lib/classDeletion';
import { currentMonthSaoPaulo } from '@/lib/dateUtils';
import { formatDecimal, formatInteger, formatMonthLong } from '@/lib/format';
import { delinquencyPeriod, ROLLING_DELINQUENCY_MONTHS } from '@/lib/delinquency';
import { isOverPlanLimit, STARTER_LIMITS } from '@/lib/planLimits';
import {
  FILTER_KEYS, NO_CAPACITY_FILTER, SORT_VALUES, buildClassRows, classCards, classChips, defaultOrder, listRows, parseStatusFilter,
  type ClassRow, type RawClass,
} from '@/lib/classList';
import { paginate, sortRows } from '@/lib/tableState';

// Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type RawRecord = RawClass & Record<string, unknown>;

const COLUMNS = Object.entries(SORT_VALUES).map(([key, sortValue]) => ({ key, sortValue }));

const Classes = () => {
  const { schoolId, school } = useSchool();
  const { toast } = useToast();
  const list = useUrlListState({ filterKeys: FILTER_KEYS });
  const statusFilter = parseStatusFilter(list.filters.situacao);
  const noCapacity = list.filters.capacidade === NO_CAPACITY_FILTER;
  const search = list.filters.search ?? '';
  const [raw, setRaw] = useState<RawRecord[]>([]);
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; full_name: string; status: string }[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<RawRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  // Mês de referência da saúde: o corrente de São Paulo (o Dashboard abre nele).
  const month = currentMonthSaoPaulo();

  const load = useCallback(async () => {
    if (!schoolId) return;
    const id = ++request.current;
    try {
      const [yearNum, monthNum] = month.split('-').map(Number);
      const [classes, students, enrollments, rates, oldOverdue] = await Promise.all([
        fetchAllRows<RawRecord>(
          () => db.from('classes').select('*, class_teachers(teacher_id, weekly_hours, teachers(id, full_name, email, status))').eq('school_id', schoolId),
          { label: 'turmas', order: [{ column: 'name', ascending: true }] },
        ),
        fetchAllRows<HealthStudent>(() => db.from('students').select('id, status').eq('school_id', schoolId), { label: 'alunos' }),
        // enrollments não tem school_id: o cálculo só considera alunos da lista acima (da escola).
        fetchAllRows<HealthEnrollment>(() => db.from('enrollments').select('student_id, class_id'), { label: 'matrículas' }),
        fetchClassDelinquencyRates(db, schoolId, yearNum, monthNum - 1),
        fetchClassOldOverdue(db, schoolId),
      ]);
      if (id !== request.current) return;
      setRaw(classes);
      setRows(buildClassRows({ classes, students, enrollments, defaultRateByClass: rates, oldOverdueStudentsByClass: oldOverdue, year: yearNum, month: monthNum - 1 }));
      setStatus('ready');
    } catch (error) {
      console.error('Error fetching classes:', error);
      if (id === request.current) setStatus('error');
    }
  }, [schoolId, month]);

  useEffect(() => {
    setStatus('loading');
    load();
  }, [load]);

  useEffect(() => {
    if (!schoolId) return;
    (async () => {
      try {
        // Turmas é acessível a qualquer papel e teachers.salary é restrito a admin/financeiro: a view sem salário basta ao formulário.
        const { data, error } = await db.from('teachers_directory').select('id, full_name, status').eq('school_id', schoolId).eq('status', 'active').order('full_name');
        if (error) throw error;
        setTeachers(data || []);
      } catch (error) {
        toast({ title: 'Erro', description: getFriendlyErrorMessage(error, 'Não foi possível carregar os professores. Tente de novo.'), variant: 'destructive' });
      }
    })();
    // toast fica fora das dependências: só o erro de carga o usa, e recarregar a cada troca dele repetiria a busca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  const handleSubmit = async (formData: Record<string, unknown>) => {
    setSaving(true);
    try {
      const { teacher_ids, teacher_hours, ...classFields } = formData as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      // Criar/editar a turma e sincronizar os professores acontece numa só função do Postgres: ou grava os dois ou nenhum (QA #9).
      const { error } = await db.rpc('save_class_with_teachers', {
        p_class_id: editing?.id ?? null,
        p_school_id: schoolId,
        p_name: classFields.name,
        p_grade: classFields.grade ?? null,
        p_description: classFields.description ?? null,
        p_max_capacity: classFields.max_capacity,
        p_monthly_fee: classFields.monthly_fee ?? null,
        p_monthly_fee_integral: classFields.monthly_fee_integral ?? null,
        p_color: classFields.color,
        p_teacher_ids: teacher_ids ?? [],
        // Array paralelo a p_teacher_ids (mesma ordem/índice): a RPC faz unnest dos dois.
        p_teacher_hours: (teacher_ids ?? []).map((tid: string) => teacher_hours?.[tid] ?? null),
      });
      if (error) throw error;
      toast({ title: 'Sucesso', description: editing ? 'Turma atualizada com sucesso!' : 'Turma criada com sucesso!' });
      load();
      setIsFormOpen(false);
      setEditing(null);
    } catch (error) {
      toast({ title: 'Erro', description: getFriendlyErrorMessage(error, 'Não foi possível salvar a turma. Tente de novo.'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: ClassRow) => {
    let ok = false;
    try {
      const result = await deleteClassSafely(supabase, schoolId!, row.id);
      if (result.ok === false) toast({ title: 'Turma não excluída', description: result.message, variant: 'destructive' });
      else {
        ok = true;
        toast({ title: 'Sucesso', description: 'Turma excluída com sucesso!' });
      }
    } catch {
      toast({ title: 'Erro', description: 'Não foi possível excluir a turma. Tente novamente.', variant: 'destructive' });
    }
    // Recarrega também na falha: o vínculo pode ter mudado desde a última carga.
    load();
    return ok;
  };

  const openForm = (row: ClassRow | null) => {
    setEditing(row ? raw.find((c) => c.id === row.id) ?? null : null);
    setIsFormOpen(true);
  };

  const ready = status === 'ready';
  const failed = status === 'error';
  const cards = classCards(rows);
  const chips = classChips(rows);
  const filtered = listRows(rows, { status: statusFilter, noCapacity, search });
  const sort = list.sort && COLUMNS.some((c) => c.key === list.sort!.column) ? list.sort : null;
  const ordered = sort ? sortRows(filtered, COLUMNS, sort) : defaultOrder(filtered);
  const page = paginate(ordered, list.page);
  const hasFilters = Boolean(list.filters.situacao || noCapacity || search);
  const kpi = { error: failed, loading: !ready && !failed };
  const chipValue = statusFilter === 'all' ? '' : statusFilter;
  const toggleNoCapacity = () => list.setFilters({ capacidade: noCapacity ? '' : NO_CAPACITY_FILTER });
  const monthLabel = formatMonthLong(month);

  const newButton = (
    <Button className="h-11 gap-2" onClick={() => openForm(null)}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      Nova turma
    </Button>
  );

  const emptyMessage = rows.length === 0 ? 'Nenhuma turma cadastrada' : 'Nenhuma turma com esses filtros.';

  return (
    <div className="space-y-6">
      <PageHeader title="Turmas" description={`Turmas, professores e saúde · referência: ${monthLabel} · inadimplência: ${ROLLING_DELINQUENCY_MONTHS} últimos meses fechados (${delinquencyPeriod(month).label}) · atraso de mais de ${OLD_OVERDUE_DAYS} dias limita a saúde a Atenção`} actions={newButton} />

      {failed && <LoadError onRetry={() => { setStatus('loading'); load(); }} message="Não carregou a lista de turmas. Verifique a conexão e tente de novo." />}

      {isOverPlanLimit(school?.plan, 'classes', rows.length) && (
        <PlanLimitBanner message={`Você atingiu o limite de ${STARTER_LIMITS.classes} turmas do plano Starter.`} />
      )}

      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Turmas" value={formatInteger(cards.total)} hint="turmas cadastradas" />
        <KpiCard {...kpi} accent="a-vencer" label="Ocupação média"
          value={cards.averageOccupancy === null ? '—' : `${formatDecimal(cards.averageOccupancy)}%`}
          hint={cards.withCapacity === 0 ? 'nenhuma turma com capacidade' : `${formatInteger(cards.withCapacity)} ${cards.withCapacity === 1 ? 'turma com capacidade' : 'turmas com capacidade'}`} />
        <KpiCard {...kpi} accent={cards.critical > 0 ? 'atraso' : 'pago'} label="Turmas críticas" value={formatInteger(cards.critical)}
          hint={`saúde Crítico em ${monthLabel}`}
          onClick={() => list.setFilters({ situacao: statusFilter === 'critical' ? '' : 'critical' })} pressed={statusFilter === 'critical'} />
        <KpiCard {...kpi} accent={cards.noCapacity > 0 ? 'atencao' : 'pago'} label="Sem capacidade definida" value={formatInteger(cards.noCapacity)}
          hint="fora da ocupação média" onClick={toggleNoCapacity} pressed={noCapacity} />
      </KpiGrid>

      {!failed && (
        <>
          <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
            <FilterChips label="Saúde da turma"
              chips={chips.map((c) => ({ value: c.value, label: c.value === 'all' ? 'Todas' : HEALTH_VIEW[c.value].chipLabel, count: ready ? c.count : undefined }))}
              selected={chipValue === '' ? 'all' : chipValue} hasActiveFilters={hasFilters}
              onChange={(value) => list.setFilters({ situacao: !value || value === 'all' ? '' : value })}
              onClear={() => list.clearFilters()} />
            {/* Filtro à parte: cruza com a saúde e não entra na soma dos chips (Todas = soma dos status). */}
            <span className="hidden h-8 w-px bg-border lg:block" aria-hidden="true" />
            <Button type="button" variant={noCapacity ? 'default' : 'outline'} className="h-11 w-fit rounded-full" aria-pressed={noCapacity} onClick={toggleNoCapacity}>
              {`Sem capacidade definida${ready ? ` (${formatInteger(cards.noCapacity)})` : ''}`}
            </Button>
          </div>

          <div className="relative min-w-0 sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input className="h-11 pl-9" aria-label="Buscar turma" placeholder="Buscar turma ou professor..." value={search}
              onChange={(e) => list.setFilters({ search: e.target.value })} />
          </div>

          <ClassTable rows={page.rows} onEdit={openForm} onDelete={handleDelete}
            sort={sort} onSortChange={list.setSort} loading={!ready} emptyMessage={emptyMessage} />
          {ready && <Pager page={page.page} total={ordered.length} onPageChange={list.setPage} />}
          {ready && rows.length === 0 && <div className="flex justify-center">{newButton}</div>}
        </>
      )}

      <Dialog open={isFormOpen} onOpenChange={(open) => { setIsFormOpen(open); if (!open) setEditing(null); }}>
        {/* Só monta o formulário com o diálogo aberto: o Radix mantinha o estado do react-hook-form entre duas aberturas (QA #8). */}
        {isFormOpen && (
          <ClassForm classData={editing} onSubmit={handleSubmit} isLoading={saving} teachers={teachers}
            onCancel={() => { setIsFormOpen(false); setEditing(null); }} />
        )}
      </Dialog>
    </div>
  );
};

export default Classes;
