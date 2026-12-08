// src/pages/Renewal.tsx
// Rematrícula no padrão das telas internas (PR 8). Regras puras em src/lib/renewalList.ts. A renovação em lote, a
// prévia, o reajuste, o mapa de turmas e as decisões (RPCs) não mudam: só layout, contagens e valores.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useSchool } from '@/contexts/SchoolContext';
import { PageHeader } from '@/components/base/PageHeader';
import { KpiCard } from '@/components/base/KpiCard';
import { KpiGrid } from '@/components/base/KpiGrid';
import { FilterChips } from '@/components/base/FilterChips';
import { Pager } from '@/components/base/Pager';
import { LoadError } from '@/components/base/LoadError';
import { BatchRenewalDialog } from '@/components/renewal/BatchRenewalDialog';
import { DecisionDialog } from '@/components/renewal/DecisionDialog';
import { DecisionBar } from '@/components/renewal/DecisionBar';
import { RenewalTable } from '@/components/renewal/RenewalTable';
import { useUrlListState } from '@/hooks/use-url-list-state';
import { todaySaoPaulo } from '@/lib/dateUtils';
import { formatInteger, formatMoneyWhole } from '@/lib/format';
import { fetchRenewalData, type RenewalData } from '@/lib/renewalData';
import { setRenewalDecision } from '@/lib/renewalApi';
import { STATE_LABELS, renewalState, type DecisionReason, type RenewalContract, type RenewalState } from '@/lib/renewal';
import {
  CHIP_ORDER, FILTER_KEYS, NO_CLASS, RENEWAL_WINDOWS, SORT_VALUES, STATE_SLUG, canSelect, contractValue, deadline,
  deadlineLabel, defaultOrder, listRows, parseWindow, scopeRows, stateFromSlug, statePercents, summarize, type RenewalRow,
} from '@/lib/renewalList';
import { paginate, sortRows } from '@/lib/tableState';

const perMonth = (v: number) => `${formatMoneyWhole(v)}/mês`;
const contratos = (n: number) => `${formatInteger(n)} ${n === 1 ? 'contrato' : 'contratos'}`;

const Renewal = () => {
  const { schoolId } = useSchool();
  const { toast } = useToast();
  const list = useUrlListState({ filterKeys: FILTER_KEYS });
  const windowDays = parseWindow(list.filters.janela);
  const classFilter = list.filters.turma ?? '';
  const stateFilter = stateFromSlug(list.filters.estado);
  const search = list.filters.search ?? '';
  const today = todaySaoPaulo();

  const [data, setData] = useState<RenewalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [declining, setDeclining] = useState<RenewalContract | null>(null);
  const [saving, setSaving] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  // Contratos já carregados (todas as janelas vistas): a seleção sobrevive à troca de janela e o lote usa todos.
  const known = useRef(new Map<string, RenewalContract>());
  const requestId = useRef(0);

  const load = useCallback(async () => {
    if (!schoolId) return;
    const myId = ++requestId.current;
    setLoading(true);
    setError(false);
    try {
      const d = await fetchRenewalData(schoolId, windowDays);
      if (myId !== requestId.current) return; // resposta de uma chamada superada
      for (const c of d.contracts) known.current.set(c.id, c);
      setData(d);
      // A tela abre sem seleção (decisão do PM no #124). Ao recarregar, mantém a seleção e poda só quem, nos dados
      // novos, deixou de poder ser renovado; quem está fora da janela atual continua selecionado.
      setSelected((prev) => {
        const inData = new Set(d.contracts.map((c) => c.id));
        return new Set([...prev].filter((id) => !inData.has(id) || canSelect(renewalState(id, d.decisions, d.renewedIds))));
      });
    } catch {
      if (myId === requestId.current) setError(true);
    } finally {
      if (myId === requestId.current) setLoading(false);
    }
  }, [schoolId, windowDays]);

  useEffect(() => { load(); }, [load]);

  const rows = useMemo<RenewalRow[]>(
    () => (data ? data.contracts.map((c) => ({ contract: c, state: renewalState(c.id, data.decisions, data.renewedIds), value: contractValue(c) })) : []),
    [data],
  );
  // Conjunto da janela (+ turma): cartões, barra, chips e prazo. A busca e o chip filtram só a lista.
  const scope = useMemo(() => scopeRows(rows, classFilter), [rows, classFilter]);
  const summary = useMemo(() => summarize(scope), [scope]);
  const pct = statePercents(summary);
  const due = deadline(scope, today);
  const willRenewIds = scope.filter((r) => r.state === 'will_renew').map((r) => r.contract.id);

  const filtered = listRows(scope, stateFilter, search);
  const columns = Object.entries(SORT_VALUES).map(([key, sortValue]) => ({ key, sortValue }));
  const ordered = list.sort ? sortRows(filtered, columns, list.sort) : defaultOrder(filtered);
  const page = paginate(ordered, list.page);
  const selectedContracts = [...selected].map((id) => known.current.get(id)).filter((c): c is RenewalContract => !!c);
  // Selecionados que não estão na lista visível agora (chip, busca, turma, janela ou página).
  const visibleIds = new Set(page.rows.map((r) => r.contract.id));
  const outside = selectedContracts.filter((c) => !visibleIds.has(c.id)).length;

  const ready = !!data && !error;
  const failed = error;
  const hasFilters = Boolean(stateFilter || search || classFilter || list.filters.janela);

  const toggle = (id: string) =>
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togglePage = (ids: string[], checked: boolean) =>
    setSelected((prev) => { const n = new Set(prev); ids.forEach((id) => (checked ? n.add(id) : n.delete(id))); return n; });
  const selectAllWilling = () => setSelected(new Set(willRenewIds));
  const renewAllWilling = () => {
    setSelected(new Set(willRenewIds));
    setBatchOpen(true);
  };

  const changeState = async (c: RenewalContract, s: RenewalState) => {
    if (s === 'will_not_renew') { setDeclining(c); return; }
    try {
      await setRenewalDecision(c.id, s === 'none' ? 'none' : (s as 'contacted' | 'will_renew'));
      setSelected((prev) => { const n = new Set(prev); if (s === 'will_renew') n.add(c.id); else n.delete(c.id); return n; });
      await load();
    } catch (e) {
      toast({ title: 'Erro', description: (e as Error).message, variant: 'destructive' });
    }
  };

  const confirmDecline = async (reason: DecisionReason, note: string) => {
    if (!declining) return;
    setSaving(true);
    try {
      await setRenewalDecision(declining.id, 'will_not_renew', reason, note.trim() || null);
      setSelected((prev) => { const n = new Set(prev); n.delete(declining.id); return n; });
      setDeclining(null);
      await load();
    } catch (e) {
      toast({ title: 'Erro', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const pick = (s: RenewalState) => () => list.setFilters({ estado: stateFilter === s ? '' : STATE_SLUG[s] });
  const kpi = { error: failed, loading: !ready && !failed };
  const card = (s: RenewalState) => summary.byState[s];
  const noWilling = ready && willRenewIds.length === 0;

  const renewAllButton = (
    <div className="flex flex-col items-end gap-1">
      <Button className="h-11" onClick={renewAllWilling} disabled={!ready || noWilling} aria-describedby={noWilling ? 'renew-all-help' : undefined}>
        <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
        Renovar todos que vão renovar
      </Button>
      {noWilling && <p id="renew-all-help" className="text-xs text-muted-foreground">Nenhum contrato em "Vai renovar" nesta janela.</p>}
    </div>
  );

  const chips = [
    { value: 'todos', label: 'Todos', count: ready ? summary.total.count : undefined },
    ...CHIP_ORDER.map((s) => ({ value: STATE_SLUG[s], label: STATE_LABELS[s], count: ready ? card(s).count : undefined })),
  ];

  const emptyMessage = summary.total.count === 0
    ? `Nenhum contrato termina nos próximos ${windowDays} dias${classFilter ? ' nesta turma' : ''}.`
    : 'Nenhum contrato com esses filtros.';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rematrícula"
        description="Acompanhe a decisão das famílias e renove os contratos em lote"
        stateLabel={ready ? deadlineLabel(due) : undefined}
        stateTone={ready && due.kind !== 'none' && due.tone !== 'neutro' ? due.tone : undefined}
        actions={renewAllButton}
      />

      {failed && <LoadError onRetry={load} message="Não carregou a rematrícula. Verifique a conexão e tente de novo." />}

      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Renovado" value={perMonth(card('renewed').value)}
          hint={`${contratos(card('renewed').count)} · ${pct.renewed}% da janela`} onClick={pick('renewed')} pressed={stateFilter === 'renewed'} />
        <KpiCard {...kpi} accent="a-vencer" label="Vai renovar" value={perMonth(card('will_renew').value)}
          hint={`${contratos(card('will_renew').count)} · ${pct.will_renew}% da janela`} onClick={pick('will_renew')} pressed={stateFilter === 'will_renew'} />
        <KpiCard {...kpi} accent="atencao" label="Em conversa" value={perMonth(card('contacted').value)}
          hint={`${formatInteger(card('contacted').count)} ${card('contacted').count === 1 ? 'contatado' : 'contatados'} · ${pct.contacted}% da janela · ${formatInteger(card('none').count)} sem resposta (${formatMoneyWhole(card('none').value)})`}
          onClick={pick('contacted')} pressed={stateFilter === 'contacted'} />
        <KpiCard {...kpi} accent="atraso" label="Em risco" value={perMonth(card('will_not_renew').value)}
          hint={`${formatInteger(card('will_not_renew').count)} ${card('will_not_renew').count === 1 ? 'não vai renovar' : 'não vão renovar'} · ${pct.will_not_renew}% da janela`}
          onClick={pick('will_not_renew')} pressed={stateFilter === 'will_not_renew'} />
      </KpiGrid>

      {ready && <DecisionBar summary={summary} />}

      {!failed && (
        <>
          <FilterChips label="Estado da rematrícula" chips={chips} selected={stateFilter ? STATE_SLUG[stateFilter] : 'todos'}
            hasActiveFilters={hasFilters}
            onChange={(value) => list.setFilters({ estado: value === 'todos' ? '' : value })}
            onClear={() => list.clearFilters()} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar aluno" placeholder="Buscar aluno..." value={search}
                onChange={(e) => list.setFilters({ search: e.target.value })} />
            </div>
            <Select value={String(windowDays)} onValueChange={(v) => list.setFilters({ janela: Number(v) === 90 ? '' : v })}>
              <SelectTrigger className="h-11 sm:w-72" aria-label="Janela"><SelectValue /></SelectTrigger>
              <SelectContent>
                {RENEWAL_WINDOWS.map((w) => <SelectItem key={w} value={String(w)}>{`Término nos próximos ${w} dias`}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={classFilter || 'all'} onValueChange={(v) => list.setFilters({ turma: v === 'all' ? '' : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Turma"><SelectValue placeholder="Turma" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as turmas</SelectItem>
                <SelectItem value={NO_CLASS}>Sem turma</SelectItem>
                {(data?.classes ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {selectedContracts.length > 0 && (
            <div role="region" aria-label="Ações em lote" data-testid="batch-bar"
              className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 sm:flex-row sm:flex-wrap sm:items-center">
              <span className="text-sm font-medium" aria-live="polite">
                {`${formatInteger(selectedContracts.length)} ${selectedContracts.length === 1 ? 'selecionado' : 'selecionados'}`}
                {outside > 0 && ` (${formatInteger(outside)} fora da lista atual)`}
              </span>
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                <Button variant="ghost" className="h-11" onClick={() => setSelected(new Set())}>Limpar seleção</Button>
                <Button variant="outline" className="h-11" onClick={selectAllWilling} disabled={willRenewIds.length === 0}>
                  Selecionar todos que vão renovar
                </Button>
                <Button className="h-11" onClick={() => setBatchOpen(true)}>
                  {`Renovar selecionados (${formatInteger(selectedContracts.length)})`}
                </Button>
              </div>
            </div>
          )}

          <RenewalTable rows={page.rows} today={today} selected={selected} onToggle={toggle} onTogglePage={togglePage}
            onChangeState={changeState} sort={list.sort} onSortChange={list.setSort} loading={!ready} emptyMessage={emptyMessage} />
          {ready && <Pager page={page.page} total={ordered.length} onPageChange={list.setPage} />}
        </>
      )}

      <DecisionDialog contract={declining} saving={saving} onConfirm={confirmDecline} onCancel={() => setDeclining(null)} />

      {data && schoolId && (
        <BatchRenewalDialog
          open={batchOpen}
          onOpenChange={setBatchOpen}
          sources={selectedContracts}
          classes={data.classes}
          activeByClass={data.activeByClass}
          services={data.services}
          schoolId={schoolId}
          onDone={load}
        />
      )}
    </div>
  );
};

export default Renewal;
