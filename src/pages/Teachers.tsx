// Professores no padrão das telas internas (PR 9b): cadastro e custo, só admin e financeiro acessam (rota e menu). Regras puras
// em src/lib/teacherList.ts; sem mudança de regra de negócio, RPC ou schema. Professor não tem login.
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
import { TeacherForm } from '@/components/teachers/TeacherForm';
import { TeacherTable } from '@/components/teachers/TeacherTable';
import { getFriendlyErrorMessage } from '@/lib/friendlyError';
import { formatInteger, formatMoney } from '@/lib/format';
import { deleteTeacherSafely, inactivateTeacher, reactivateTeacher, type ActionResult } from '@/lib/teacherActions';
import {
  CHIPS, DEFAULT_CHIP, FILTER_KEYS, SORT_VALUES, buildTeacherRows, chipCounts, defaultOrder, listRows, parseChip, teacherCards,
  type RawTeacher, type TeacherClassLink, type TeacherRow,
} from '@/lib/teacherList';
import { paginate, sortRows } from '@/lib/tableState';

// Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type RawRecord = RawTeacher & Record<string, unknown>;

const COLUMNS = Object.entries(SORT_VALUES).map(([key, sortValue]) => ({ key, sortValue }));

const Teachers = () => {
  const { schoolId } = useSchool();
  const { toast } = useToast();
  const list = useUrlListState({ filterKeys: FILTER_KEYS });
  const chip = parseChip(list.filters.situacao);
  const search = list.filters.search ?? '';
  const [raw, setRaw] = useState<RawRecord[]>([]);
  const [rows, setRows] = useState<TeacherRow[]>([]);
  // null = a contagem de alunos ativos não carregou: só o cartão de custo por aluno mostra "Não carregou".
  const [activeStudents, setActiveStudents] = useState<number | null>(null);
  const [studentsFailed, setStudentsFailed] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<RawRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!schoolId) return;
    const id = ++request.current;
    try {
      const [teachers, links, students] = await Promise.all([
        (async () => fetchAllRows<RawRecord>(() => db.from('teachers').select('*').eq('school_id', schoolId), { label: 'professores', order: [{ column: 'full_name', ascending: true }] }))(),
        (async () => fetchAllRows<TeacherClassLink>(() => db.from('class_teachers').select('teacher_id, classes(id, name)').eq('school_id', schoolId), { label: 'turmas dos professores' }))(),
        // Alunos ativos: a mesma definição do Dashboard e da tela Alunos (students.status = 'active').
        (async () => db.from('students').select('id', { count: 'exact', head: true }).eq('school_id', schoolId).eq('status', 'active'))(),
      ]);
      if (id !== request.current) return;
      setRaw(teachers);
      setRows(buildTeacherRows({ teachers, links }));
      setStudentsFailed(Boolean(students.error) || students.count === null);
      setActiveStudents(students.error ? null : students.count ?? null);
      setStatus('ready');
    } catch (error) {
      console.error('Error fetching teachers:', error);
      if (id === request.current) setStatus('error');
    }
  }, [schoolId]);

  useEffect(() => {
    setStatus('loading');
    load();
  }, [load]);

  const handleSubmit = async (formData: Record<string, unknown>) => {
    setSaving(true);
    try {
      const dataToSubmit = { ...formData, school_id: schoolId };
      if (editing) {
        const { data, error } = await db.from('teachers').update(dataToSubmit).eq('id', editing.id).eq('school_id', schoolId).select('id');
        if (error) throw error;
        if (!data?.length) throw new Error('Nada foi alterado: o professor não existe mais ou seu perfil não tem permissão.');
        toast({ title: 'Sucesso', description: 'Professor atualizado com sucesso!' });
      } else {
        const { error } = await db.from('teachers').insert([dataToSubmit]);
        if (error) throw error;
        toast({ title: 'Sucesso', description: 'Professor criado com sucesso!' });
      }
      load();
      setIsFormOpen(false);
      setEditing(null);
    } catch (error) {
      // O e-mail repetido (teachers_email_unique) vira mensagem em português pelo getFriendlyErrorMessage (QA #6).
      toast({ title: 'Erro', description: getFriendlyErrorMessage(error, 'Erro ao salvar professor.'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const act = async (action: typeof deleteTeacherSafely, row: TeacherRow, texts: { success: string; failTitle: string }) => {
    let result: ActionResult;
    try {
      result = await action(supabase, schoolId!, row.id);
    } catch {
      result = { ok: false, message: 'Não foi possível concluir. Tente novamente.' };
    }
    if (result.ok === false) toast({ title: texts.failTitle, description: result.message, variant: 'destructive' });
    else toast({ title: 'Sucesso', description: texts.success });
    // Recarrega também na falha: o vínculo pode ter mudado desde a última carga.
    load();
    return result.ok;
  };

  const openForm = (row: TeacherRow | null) => {
    setEditing(row ? raw.find((t) => t.id === row.id) ?? null : null);
    setIsFormOpen(true);
  };

  const ready = status === 'ready';
  const failed = status === 'error';
  const cards = teacherCards(rows, activeStudents);
  const counts = chipCounts(rows);
  const filtered = listRows(rows, chip, search);
  const sort = list.sort && COLUMNS.some((c) => c.key === list.sort!.column) ? list.sort : null;
  const ordered = sort ? sortRows(filtered, COLUMNS, sort) : defaultOrder(filtered);
  const page = paginate(ordered, list.page);
  const hasFilters = Boolean(list.filters.situacao || search);
  const pick = (value: string) => () => list.setFilters({ situacao: value === DEFAULT_CHIP ? '' : value });
  const kpi = { error: failed, loading: !ready && !failed };

  const newButton = (
    <Button className="h-11 gap-2" onClick={() => openForm(null)}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      Novo professor
    </Button>
  );

  const emptyMessage = rows.length === 0
    ? 'Nenhum professor cadastrado'
    : search
      ? 'Nenhum professor com esses filtros.'
      : { todos: 'Nenhum professor cadastrado', ativos: 'Nenhum professor ativo.', inativos: 'Nenhum professor inativo.', 'sem-turma': 'Todos os professores ativos têm turma.' }[chip];

  const top = cards.top;
  const topValue = top.kind === 'single' ? top.name : top.kind === 'tie' ? `Empate: ${formatInteger(top.teachers)} professores` : '—';
  const topHint = top.kind === 'none' ? 'nenhuma turma com professor' : `com ${formatInteger(top.classes)} ${top.classes === 1 ? 'turma' : 'turmas'}`;

  return (
    <div className="space-y-6">
      <PageHeader title="Professores" description="Cadastro, turmas e custo da folha dos professores" actions={newButton} />

      {failed && <LoadError onRetry={() => { setStatus('loading'); load(); }} message="Não carregou a lista de professores. Verifique a conexão e tente de novo." />}

      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Folha mensal" value={formatMoney(cards.payroll)}
          hint={`${formatInteger(cards.active)} ${cards.active === 1 ? 'ativo' : 'ativos'} · salário atual`}
          onClick={pick('ativos')} pressed={chip === 'ativos'} />
        <KpiCard {...kpi} error={kpi.error || (ready && studentsFailed)} accent="a-vencer" label="Custo por aluno"
          value={cards.costPerStudent === null ? '—' : formatMoney(cards.costPerStudent)}
          hint={`folha ÷ ${formatInteger(activeStudents ?? 0)} ${activeStudents === 1 ? 'aluno ativo' : 'alunos ativos'}`} />
        <KpiCard {...kpi} accent="pago" label="Professor com mais turmas" value={topValue} hint={topHint} />
        <KpiCard {...kpi} accent={cards.noClass > 0 ? 'atencao' : 'pago'} label="Sem turma" value={formatInteger(cards.noClass)}
          hint="professores ativos sem nenhuma turma" onClick={pick('sem-turma')} pressed={chip === 'sem-turma'} />
      </KpiGrid>

      {!failed && (
        <>
          <FilterChips label="Situação do professor" chips={CHIPS.map((c) => ({ value: c.value, label: c.label, count: ready ? counts[c.value] : undefined }))}
            selected={chip} hasActiveFilters={hasFilters}
            onChange={(value) => list.setFilters({ situacao: !value || value === DEFAULT_CHIP ? '' : value })}
            onClear={() => list.clearFilters()} />

          <div className="relative min-w-0 sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input className="h-11 pl-9" aria-label="Buscar professor" placeholder="Buscar professor..." value={search}
              onChange={(e) => list.setFilters({ search: e.target.value })} />
          </div>

          <TeacherTable rows={page.rows} onEdit={openForm}
            onInactivate={(r) => act(inactivateTeacher, r, { success: 'Professor inativado.', failTitle: 'Professor não inativado' })}
            onReactivate={(r) => act(reactivateTeacher, r, { success: 'Professor reativado.', failTitle: 'Professor não reativado' })}
            onDelete={(r) => act(deleteTeacherSafely, r, { success: 'Professor excluído.', failTitle: 'Professor não excluído' })}
            sort={sort} onSortChange={list.setSort} loading={!ready} emptyMessage={emptyMessage} />
          {ready && <Pager page={page.page} total={ordered.length} onPageChange={list.setPage} />}
          {ready && rows.length === 0 && <div className="flex justify-center">{newButton}</div>}
        </>
      )}

      <Dialog open={isFormOpen} onOpenChange={(open) => { setIsFormOpen(open); if (!open) setEditing(null); }}>
        {isFormOpen && (
          <TeacherForm teacher={editing} onSubmit={handleSubmit as never} isLoading={saving}
            onCancel={() => { setIsFormOpen(false); setEditing(null); }} />
        )}
      </Dialog>
    </div>
  );
};

export default Teachers;
