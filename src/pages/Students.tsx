// Alunos no padrão das telas internas (PR 9a). Regras puras em src/lib/studentList.ts; sem mudança de regra de negócio,
// RPC ou schema. O cadastro (StudentForm + matrícula) grava como antes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { useSchool } from '@/contexts/SchoolContext';
import { useRole } from '@/hooks/use-role';
import { useMasterAdmin } from '@/contexts/MasterAdminContext';
import { useUrlListState } from '@/hooks/use-url-list-state';
import { PageHeader } from '@/components/base/PageHeader';
import { KpiCard } from '@/components/base/KpiCard';
import { KpiGrid } from '@/components/base/KpiGrid';
import { FilterChips } from '@/components/base/FilterChips';
import { Pager } from '@/components/base/Pager';
import { LoadError } from '@/components/base/LoadError';
import { StudentForm } from '@/components/students/StudentForm';
import { StudentTable } from '@/components/students/StudentTable';
import { RenegotiationModal } from '@/components/tuitions/RenegotiationModal';
import { PlanLimitBanner } from '@/components/PlanLimitBanner';
import { buildStudentPayload } from '@/lib/studentPayload';
import { getFriendlyErrorMessage } from '@/lib/friendlyError';
import { isOverPlanLimit, STARTER_LIMITS } from '@/lib/planLimits';
import { todaySaoPaulo } from '@/lib/dateUtils';
import { formatInteger, formatMoney, formatMoneyWhole } from '@/lib/format';
import { deleteStudentSafely, fetchLinkedStudentIds, inactivateStudent, reactivateStudent, type ActionResult } from '@/lib/studentLinks';
import {
  CHIPS, CONTRACT_CHIP, DEFAULT_CHIP, FILTER_KEYS, FINANCE_CHIPS, FINANCE_SORT_KEYS, NO_CLASS, SORT_VALUES, buildStudentRows, chipCounts, defaultOrder, listRows,
  parseChip, studentCards, type RawContract, type RawStudent, type StudentRow,
} from '@/lib/studentList';
import { paginate, sortRows } from '@/lib/tableState';

// Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type ClassRow = { id: string; name: string; monthly_fee?: number | null };
type RawRecord = RawStudent & Record<string, unknown>;

const Students = () => {
  const { schoolId, school } = useSchool();
  const { role, roleResolved } = useRole();
  const { isMasterAdmin } = useMasterAdmin();
  const { toast } = useToast();
  const navigate = useNavigate();
  // Finanças e edição só para quem está na lista: admin (inclui o dono), financeiro e o master vendo a escola. Os demais não
  // veem cartões em R$, colunas nem chips financeiros, a tela nem consulta contratos e mensalidades, e não há como editar.
  // A carga espera o papel resolver: `role` nulo no começo é "ainda não sei", não "sem papel".
  const canManage = isMasterAdmin || role === 'admin' || role === 'financial';
  const showFinance = canManage;
  const list = useUrlListState({ filterKeys: FILTER_KEYS });
  const visibleChips = showFinance ? CHIPS : CHIPS.filter((c) => !FINANCE_CHIPS.includes(c.value));
  const parsedChip = parseChip(list.filters.situacao);
  const chip = visibleChips.some((c) => c.value === parsedChip) ? parsedChip : DEFAULT_CHIP;
  const search = list.filters.search ?? '';
  const classFilter = list.filters.turma ?? '';
  const today = todaySaoPaulo();
  const [raw, setRaw] = useState<RawRecord[]>([]);
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [renegotiating, setRenegotiating] = useState<StudentRow | null>(null);
  const request = useRef(0);
  // A carga não depende da identidade do toast (evita recarregar a cada render se o hook devolver função nova).
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const load = useCallback(async () => {
    if (!schoolId || !roleResolved) return;
    const id = ++request.current;
    try {
      // Cada consulta numa função assíncrona: erro ao montar uma vira rejeição tratada aqui (sem Unhandled Rejection).
      const none = async () => [] as never[];
      const [students, enrollments, contracts, tuitions, cls] = await Promise.all([
        (async () => fetchAllRows<RawRecord>(() => db.from('students').select('*').eq('school_id', schoolId), { label: 'alunos', order: [{ column: 'full_name', ascending: true }] }))(),
        // enrollments não tem school_id: o RLS limita pelo aluno e aqui ficam só os alunos desta escola (abaixo).
        (async () => fetchAllRows<{ student_id: string; classes: { id: string; name: string } | null }>(() => db.from('enrollments').select('student_id, classes(id, name)'), { label: 'matrículas' }))(),
        (async () => !showFinance ? none() : fetchAllRows<RawContract>(() => db.from('contracts').select('id, student_id, status, start_date, end_date, final_amount, monthly_amount, discount').eq('school_id', schoolId), { label: 'contratos' }))(),
        // Só pendentes e vencidas mudam o Em atraso (overdueByStudent ignora pagas e canceladas).
        (async () => !showFinance ? none() : fetchAllRows<Record<string, unknown>>(() => db.from('tuitions').select('id, student_id, amount, final_amount, status, due_date, payment_method, renegotiation_id').eq('school_id', schoolId).in('status', ['pending', 'overdue']), { label: 'mensalidades' }))(),
        (async () => {
          const { data, error } = await db.from('classes').select('*').eq('school_id', schoolId).order('name');
          if (error) throw error;
          return (data ?? []) as ClassRow[];
        })(),
      ]);
      // Vínculos decidem entre Excluir e Inativar (e consultam contratos e mensalidades): só para quem gerencia.
      // Sem a resposta, ninguém fica liberado para excluir.
      let linkedIds: Set<string> | null = null;
      try {
        if (showFinance) linkedIds = await fetchLinkedStudentIds(supabase, schoolId);
      } catch {
        toastRef.current({ title: 'Erro', description: 'Não foi possível verificar o histórico dos alunos; a exclusão fica indisponível até recarregar.', variant: 'destructive' });
      }
      if (id !== request.current) return;
      const mine = new Set(students.map((s) => s.id));
      const classOf = new Map<string, { id: string; name: string }>();
      for (const e of enrollments) if (mine.has(e.student_id) && e.classes) classOf.set(e.student_id, e.classes);
      setRaw(students);
      setClasses(cls);
      setRows(buildStudentRows({ students, contracts, tuitions: tuitions as never, classOf, linkedIds, today: todaySaoPaulo() }));
      setStatus('ready');
    } catch (error) {
      console.error('Error fetching students:', error);
      if (id === request.current) setStatus('error');
    }
  }, [schoolId, roleResolved, showFinance]);

  useEffect(() => {
    setStatus('loading');
    load();
  }, [load]);

  const handleSubmit = async (formData: Record<string, unknown>) => {
    setSaving(true);
    try {
      // Item I: o aluno não grava valor (nem calcula final_tuition_value); ver studentPayload.ts.
      const { payload, classId } = buildStudentPayload(formData as never, schoolId!);
      if (editing) {
        const studentId = editing.id as string;
        const { error } = await db.from('students').update(payload).eq('id', studentId).eq('school_id', schoolId);
        if (error) throw error;
        if (classId) {
          const { data: existing } = await db.from('enrollments').select('id').eq('student_id', studentId).maybeSingle();
          const { error: e } = existing
            ? await db.from('enrollments').update({ class_id: classId }).eq('student_id', studentId)
            : await db.from('enrollments').insert({ student_id: studentId, class_id: classId });
          if (e) throw e;
        } else {
          // "Sem turma": a matrícula sai (students não tem class_id; a turma do aluno é a linha de enrollments).
          await db.from('enrollments').delete().eq('student_id', studentId);
        }
        toast({ title: 'Sucesso', description: 'Aluno atualizado com sucesso!' });
      } else {
        const { data: created, error } = await db.from('students').insert([payload]).select().single();
        if (error) throw error;
        if (classId && created) {
          const { error: e } = await db.from('enrollments').insert({ student_id: created.id, class_id: classId });
          if (e) throw e;
        }
        toast({ title: 'Sucesso', description: 'Aluno criado com sucesso!' });
      }
      load();
      setIsFormOpen(false);
      setEditing(null);
    } catch (error) {
      toast({ title: 'Erro', description: getFriendlyErrorMessage(error, 'Erro ao salvar aluno.'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const act = async (action: typeof deleteStudentSafely, row: StudentRow, texts: { success: string; failTitle: string }) => {
    let result: ActionResult;
    try {
      result = await action(supabase, schoolId!, row.id);
    } catch {
      result = { ok: false, message: 'Não foi possível concluir. Tente novamente.' };
    }
    if (result.ok === false) toast({ title: texts.failTitle, description: result.message, variant: 'destructive' });
    else toast({ title: 'Sucesso', description: texts.success });
    // Recarrega também na falha: o histórico pode ter mudado desde a última carga.
    load();
    return result.ok;
  };

  const openForm = (row: StudentRow | null) => {
    const record = row ? raw.find((s) => s.id === row.id) : null;
    setEditing(record ? { ...record, enrollment_class_id: row?.classId ?? null } : null);
    setIsFormOpen(true);
  };

  const ready = status === 'ready';
  const failed = status === 'error';
  const cards = studentCards(rows);
  const counts = chipCounts(rows);
  const filtered = listRows(rows, chip, search, classFilter);
  // Ordenar por coluna financeira revelaria a ordem dos valores: sem permissão essas colunas nem existem.
  const columns = Object.entries(SORT_VALUES).filter(([key]) => showFinance || !FINANCE_SORT_KEYS.includes(key)).map(([key, sortValue]) => ({ key, sortValue }));
  const sort = list.sort && columns.some((c) => c.key === list.sort!.column) ? list.sort : null;
  const ordered = sort ? sortRows(filtered, columns, sort) : defaultOrder(filtered, showFinance);
  const page = paginate(ordered, list.page);
  const hasFilters = Boolean(list.filters.situacao || search || classFilter);
  const pick = (value: string) => () => list.setFilters({ situacao: value === DEFAULT_CHIP ? '' : value });
  const kpi = { error: failed, loading: !ready && !failed };

  const newButton = (
    <Button className="h-11 gap-2" onClick={() => openForm(null)}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      Novo aluno
    </Button>
  );

  const emptyMessage = rows.length === 0
    ? canManage ? 'Nenhum aluno cadastrado ainda. Use "Novo aluno" para começar.' : 'Nenhum aluno cadastrado ainda.'
    : search || classFilter
      ? 'Nenhum aluno com esses filtros.'
      : { ativos: 'Nenhum aluno ativo.', 'em-atraso': 'Nenhum aluno ativo com mensalidade em atraso.', bolsa: 'Nenhum aluno ativo com bolsa 100%.',
        'sem-contrato': 'Todos os alunos ativos têm contrato vigente.', inativos: 'Nenhum aluno inativo.' }[chip];

  return (
    <div className="space-y-6">
      <PageHeader title="Alunos" description={showFinance ? "Cadastro, situação financeira e contrato de cada aluno" : "Cadastro e turma de cada aluno"} actions={canManage ? newButton : undefined} />

      {isOverPlanLimit(school?.plan, 'students', raw.length) && (
        <PlanLimitBanner message={`Você atingiu o limite de ${STARTER_LIMITS.students} alunos do plano Starter.`} />
      )}

      {failed && <LoadError onRetry={() => { setStatus('loading'); load(); }} message="Não carregou a lista de alunos. Verifique a conexão e tente de novo." />}

      <KpiGrid columns={showFinance ? 4 : 3} stacked>
        <KpiCard {...kpi} accent="previsto" label="Alunos ativos" value={formatInteger(cards.active)}
          hint={`em ${formatInteger(cards.classes)} ${cards.classes === 1 ? 'turma' : 'turmas'} com alunos · ${formatInteger(cards.inactive)} ${cards.inactive === 1 ? 'inativo' : 'inativos'}`}
          onClick={pick('ativos')} pressed={chip === 'ativos'} />
        {showFinance && <KpiCard {...kpi} accent="a-vencer" label="Mensalidade média" value={cards.averageMonthly === null ? '—' : formatMoney(cards.averageMonthly)}
          hint="valor final dos contratos vigentes, sem bolsa" />}
        {showFinance && <KpiCard {...kpi} accent={cards.overdueStudents > 0 ? 'atraso' : 'a-vencer'} label="Com mensalidade em atraso" value={formatInteger(cards.overdueStudents)}
          hint={`${cards.overduePct ?? 0}% dos alunos · ${formatMoneyWhole(cards.overdueValue)} · só mensalidades (serviços não entram)`}
          onClick={pick('em-atraso')} pressed={chip === 'em-atraso'} />}
        {showFinance && <KpiCard {...kpi} accent="atencao" label="Sem contrato vigente" value={formatInteger(cards.withoutContract)}
          hint="precisam de contrato para gerar mensalidade" onClick={pick('sem-contrato')} pressed={chip === 'sem-contrato'} />}
      </KpiGrid>

      {!failed && (
        <>
          <FilterChips label="Situação do aluno" chips={visibleChips.map((c) => ({ value: c.value, label: c.label, count: ready ? counts[c.value] : undefined }))}
            selected={chip} hasActiveFilters={hasFilters}
            onChange={(value) => list.setFilters({ situacao: !value || value === DEFAULT_CHIP ? '' : value })}
            onClear={() => list.clearFilters()} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar aluno" placeholder="Buscar aluno..." value={search}
                onChange={(e) => list.setFilters({ search: e.target.value })} />
            </div>
            <Select value={classFilter || 'all'} onValueChange={(v) => list.setFilters({ turma: v === 'all' ? '' : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Turma"><SelectValue placeholder="Turma" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as turmas</SelectItem>
                <SelectItem value={NO_CLASS}>Sem turma</SelectItem>
                {classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <StudentTable rows={page.rows} today={today} canManage={canManage} showFinance={showFinance}
            hasOpenContract={(r) => r.contract !== null || r.reason === 'agendado'}
            onEdit={openForm}
            onViewContract={(r) => {
              const params = new URLSearchParams({ search: r.name });
              const status = CONTRACT_CHIP[r.contract ? 'vigente' : r.reason ?? 'sem'];
              if (status) params.set('status', status);
              navigate(`/contratos?${params.toString()}`);
            }}
            onRenegotiate={setRenegotiating}
            onInactivate={(r) => act(inactivateStudent, r, { success: 'Aluno inativado. O histórico foi mantido.', failTitle: 'Aluno não inativado' })}
            onReactivate={(r) => act(reactivateStudent, r, { success: 'Aluno reativado.', failTitle: 'Aluno não reativado' })}
            onDelete={(r) => act(deleteStudentSafely, r, { success: 'Aluno excluído.', failTitle: 'Aluno não excluído' })}
            sort={sort} onSortChange={list.setSort} loading={!ready} emptyMessage={emptyMessage} />
          {ready && <Pager page={page.page} total={ordered.length} onPageChange={list.setPage} />}
          {canManage && ready && rows.length === 0 && <div className="flex justify-center">{newButton}</div>}
        </>
      )}

      <Dialog open={isFormOpen} onOpenChange={(open) => { setIsFormOpen(open); if (!open) setEditing(null); }}>
        {isFormOpen && (
          <StudentForm student={editing as never} showFinance={showFinance} onSubmit={handleSubmit as never} classes={classes as never} isLoading={saving}
            onCancel={() => { setIsFormOpen(false); setEditing(null); }} />
        )}
      </Dialog>

      {renegotiating && schoolId && (
        <RenegotiationModal studentId={renegotiating.id} studentName={renegotiating.name} schoolId={schoolId}
          onSuccess={() => { setRenegotiating(null); load(); }} onClose={() => setRenegotiating(null)} />
      )}
    </div>
  );
};

export default Students;
