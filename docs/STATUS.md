# Status do projeto — passagem de bastão

**Atualizado em:** 2026-12-11 (`main` com os PRs #92 a #99, o #101, o #102, o #104, o #106, o #108, o #110, o #112, o #118, o #121, o #122, o #124 (PR 8), o #125 (PR 9a), o #127 e o #128 mergeados; `ci-baseline.json` é a fonte da linha de base: tsc 5, eslint 146, 1739 testes).

## 11/12: segundo fator para poderes de master e escritas de cadastro (PR aberta, sem merge)

- Migration `20261211130000`, **já aplicada em produção em 11/12**; teste manual do PM passou (janela master, entrada com código, admin da escola de testes).
- Matriz em `supabase/tests/segundo_fator_cadastro_matrix.sql` (antes, depois e reversão, só na escola de testes); reversão em `docs/db/reversao_segundo_fator_suporte_e_cadastro.sql`, pela CLI (`db query --linked -f`), seguida de `migration repair --status reverted 20261211130000 --linked`.
- Matrizes antigas rodadas de novo: só a `mfa_rls_matrix.sql` (G6b) mudou de expectativa. Na escola de testes não há mais conta financeira; as matrizes que escolhem personagens por consulta precisam de uma (nos ensaios, um admin vira financeiro dentro da transação, que é desfeita).
- PR separada de front, sem merge: o master sem segundo fator vai direto à ativação (sem carência).
- Não começar a PR de Contratos.

## 10/12: segundo fator nas ações administrativas sensíveis (#145, mergeada em 8ff719f, sem migration)

- Funções **já publicadas em produção em 10/12**: `reset-user-mfa` v15, `remove-user` v22, `invite-school-owner` v22, `invite-user` v27.
- A regra vive em `supabase/functions/_shared/secondFactor.ts`; matriz em `_shared/secondFactorMatrix.test.ts`.
- Teste manual do PM passou (convite e remoção na escola de testes, com o segundo fator).
- Reversão: publicar de novo as quatro funções a partir de `30420a4`.

## 10/12: vínculo professor–turma grava a escola (#144, mergeada em 7f363a6)

- Migration `20261211120000`, **já aplicada em produção em 10/12**; vínculos antigos preenchidos e checagem zerada em todas as escolas.
- Scripts em `docs/db/` (preenchimento, checagem, reversão), matriz em `supabase/tests/vinculo_professor_turma_matrix.sql` e teste de regressão.

## 10/12: atraso antigo limita a saúde da turma (#143, mergeada em 30420a4, sem migration)

- **Regra:** aluno com mensalidade vencida há mais de 90 dias (`OLD_OVERDUE_DAYS`) limita a turma a Atenção; Crítico continua Crítico; "Sem dados" vira Atenção. Um aluno basta. Situação de hoje, qualquer que seja o mês escolhido.
- **Onde aparece:** selo "Atraso antigo: N alunos" no Dashboard (primeira etiqueta do card e linha no detalhe), em Turmas e em Relatórios (Inadimplência e Rentabilidade). Os arquivos exportados ganharam no fim a coluna "Alunos com atraso antigo".
- **Na aba Inadimplência** a "Situação" continua sendo pela taxa (sem ocupação), agora com o mesmo teto; por isso ela pode diferir da saúde do Dashboard quando a ocupação é quem decide.
- **Dívida:** as telas de saúde baixam todo o vencido em aberto para atribuir o aluno à turma; se o volume crescer, vale uma RPC de agregação.

## 10/12: janela única de inadimplência (#142, mergeada em e29b313, sem migration)

- **Regra:** a taxa usa os **3 últimos meses fechados até o mês escolhido** (`delinquencyPeriod` em `delinquency.ts`). Mês em andamento fica fora; mês futuro é tratado como em andamento. Vale para o cartão do Dashboard ("Inadimplência 3 meses"), Saúde das Turmas, Turmas e Relatórios (inclusive a saúde na Rentabilidade).
- **Efeito aceito:** o atraso do mês em andamento só entra na taxa quando o mês fecha. Ele continua na faixa de Cobrança e em Mensalidades, aba Em atraso.
- **Notificações ficaram fora** (sem migration): mostram quantidade e valor, não taxa. A dívida da data local continua registrada.

- **#92** definições únicas de mensalidades (Total e Pagos em `tuitionSummary.ts`).
- **#93** contrato "em vigor hoje" e "Agendado" com uma definição só (`contractVigency.ts`).
- **#94** cancelar e suspender contrato com segurança (migration `20261202190000`, aplicada).
- **#95** renegociação validada no servidor e multa explícita (migration `20261202200000`, aplicada). Baseline após o #95: 861.
- **#96** exclusões seguras de aluno e turma, e status de lotação igual ao do Dashboard (sem migration). Baseline: 903.
- **#98** base do padrão das telas (sem migration): formatadores pt-BR (`format.ts`), `PageHeader`, `KpiCard`, `FilterChips`, `DataTable` com modo cartão em largura estreita, `Pager`, hook de filtros na URL (`useUrlListState`) e função única de mensalidade atrasada (`isTuitionLate`). Nenhuma tela usa os componentes ainda; exemplo local em `/dev/base.html`. Baseline: 987.
- **#99** capacidade vazia: o formulário de turma deixa o campo vazio e grava sem valor (sem migration). Mergeado antes do #98.
- **#101** Rentabilidade (sem migration): linha "Salários sem turma" (RPC `get_active_teachers_salary_sum` menos o salário rateado; `unassignedSalary` em `classCost.ts`), professor que não está `active` fora do custo por turma, cartões do topo um por linha abaixo de 640 px e margem em pt-BR. Baseline: 1005.
- **#102** Mensalidades no padrão (sem migration): abas "Mensalidades" e "Em atraso"; a renegociação saiu de Relatórios para a aba Em atraso, que lista **todo o vencido**; Relatórios ficou com um resumo somente leitura; o botão de cobrança do Dashboard abre a aba. Parcela gerada por acordo tem a etiqueta "Parcela renegociada i/n". Primeira tela sobre a base do #98. Baseline: 1057.
- **#104** acabamento visual de Mensalidades (sem migration): cartões com borda de destaque, texto relativo sob o Vencimento, Renegociar em roxo, chip do mês, selos de situação claros e um cartão por linha no celular nas duas abas. Baseline: 1103.
- **#106** `StatusBadge` compartilhado (sem migration): um componente para os selos de situação de todas as telas, com tom pelo significado e contraste conferido por teste. Baseline: 1155.
- **#108** Turmas: lotação alinhada ao Dashboard (sem migration, visual). Decisão: **corte de lotação único, compartilhado entre Dashboard e Turmas**: `OCCUPANCY_CUTS.good` (60%) em `src/lib/classHealth.ts` separa "Disponível" de "Moderada" em Turmas e é o "Bom" do Dashboard; não criar número próprio em tela nenhuma. Faixas de Turmas: abaixo de 60% Disponível (atenção); de 60% a menos de 90% Moderada (sucesso); de 90% até a capacidade Quase Lotada (informativo); acima da capacidade "Acima da capacidade" (perigo); sem capacidade "Capacidade não definida" (neutro). Os 90% de "Quase Lotada" (`FULL_OCCUPANCY_PCT`) existem só em Turmas: o Dashboard tem ainda 80% (Ótimo) e 40% (Atenção/Crítico), que Turmas não replica. Baseline: 1160.

- **#127** leitura por papel endurecida e rota inicial do professor (migration `20261209160000`, **aplicada em produção em 09/12**; reversão em `docs/db/reversao_endurece_leitura_por_papel.sql`). O Dashboard é de admin e financeiro; a tela inicial do professor e o destino de rota negada é `/alunos`. Baseline: 1440 testes, tsc 5, eslint 179.
- **#128** infra: o `test:dates` também roda em push para `main` (informativo); a sonda de agendamento foi removida.
- **#125** Alunos no padrão (PR 9a, sem migration).
- **#124** Rematrícula no padrão (PR 8, sem migration): conjunto único da janela, cartões em R$/mês, barra de decisão, chips, prazo, tela sem pré-seleção. Baseline: 1347 testes, tsc 5, eslint 199.
- **#122** Serviços: corrigir cobrança (PR 7b, migration `20261208120000`, **aplicada em produção em 08/12**): editar, cancelar, estornar e cancelar assinatura por RPC atômica. Baseline: 1324 testes, tsc 5, eslint 199.
- **#121** Serviços no padrão (sem migration): cobranças do mês pelo vencimento, cartões Em aberto, Recebido no mês, Vencidas e Serviço com mais receita, faixa por serviço, abas Cobranças e Catálogo.
- **#118** Despesas no padrão (sem migration): mês pelo vencimento, cartões Lançado no mês, Pagas, A pagar e Atrasadas, aviso das atrasadas de meses anteriores, abas Lista, Recorrentes e Categorias, maiores categorias do mês. Baseline: 1287 testes, eslint 204 (saiu o `ExpenseTable` antigo).
- **#112** Contratos no padrão (sem migration): status derivado, cabeçalho com "Hoje", quatro cartões, faixa de Rematrícula, chips e filtros na URL, tabela de 30 por página, menu "…" só com ações válidas e confirmação que abre depois que o menu fecha; mensagem de permissão certa na edição do valor. Baseline: 1260.
- **#110** Professor "inativo desde" e folha mensal (D6, migration `20261206120000`, **aplicada em produção em 06/12**). Smoke pós-migration em leitura: coluna criada e vazia nos inativos existentes, trigger e funções (`teacher_in_payroll`, `get_payroll_by_month`) presentes, RPC responde para todas as escolas e a folha dos 6 últimos meses ficou igual à de antes (efeito zero, sem backfill). Baseline: 1222.

## 10/12: exportar em Despesas e Serviços, sem migration, mergeada (3cd1ee6, #140)

- `ExportMenu` nas abas Lista (Despesas) e Cobranças (Serviços): o que está na tela (filtro e ordem), todas as páginas, inclusive atrasadas anteriores e canceladas. Tabelas montadas em `expenseExport.ts` e `serviceExport.ts`; nenhuma consulta nova.

## 10/12: sai o papel de professor do front (#139, mergeada em 10/12), sem migration

- `test:dates noturno` do push da #139: passou em 26m46s (limite de 45 min).
- O app passa a conhecer só os papéis admin e financeiro; outro valor vale como "sem papel". `/alunos` e `/turmas`, o menu, a Equipe e a tela de Alunos seguem a mesma lista. O cadastro de professores não muda.
- O diálogo "Remover acesso" da Equipe passa a dizer que a conta de login é excluída, sem volta, e que para voltar é preciso um novo convite.
- **Fase 2 (banco), não iniciada.**

## 10/12: aviso de link inválido (#138), **em produção em 10/12**, sem migration

- Link de convite ou de recuperação expirado ou substituído volta para `/auth` com o erro no hash; a tela passa a mostrar um aviso em português (sem o texto da URL) e limpa o hash.

## 10/12: aceite de convite, telas de entrada e reenvio (#137), **aplicado em produção e testado em 10/12**

- Quem está logado sem escola passa por uma tela de entrada: convite de equipe é aceito pela RPC `claim_my_invite`; dono convidado vê "Criar escola"; os demais são orientados a falar com o administrador. Convite vale 30 dias a partir do último envio, equipe e dono. Reenvio só renova o convite se o envio der certo. Matriz: `supabase/tests/aceite_convite_matrix.sql` (33/33 em `BEGIN…ROLLBACK`). Reversão: `docs/db/reversao_aceite_de_convite.sql`.
- **Aplicado em 10/12:** migration `20261210140000`, `invite-user`, `invite-school-owner` e `remove-user` publicadas e merge do #137. Matrizes pós-aplicação em `BEGIN…ROLLBACK`: aceite 28/28 e criação de escola 27/27. Testes manuais aprovados pelo PM.
- **`accept-invite` removida do Supabase em 10/12**, depois de conferir que o front publicado, o código e o banco não a chamam.

## 10/12: auditoria na exclusão de escola (#136), **aplicada em produção em 10/12**

- No `DELETE` de `schools` o gatilho de auditoria grava `school_id` nulo, mantendo `record_id` e `old_data`. Escolas de teste vazias foram excluídas. Limite conhecido: escola com registros auditados apagados em cascata ainda não pode ser excluída.

## 10/12: criação de escola no servidor (#135), **aplicada em produção em 10/12**

- A escola passa a ser criada só pela RPC `create_school_from_invite` (escola, vínculo do perfil, papel e aceite do convite numa transação); o `accept-invite` deixa o convite de dono pendente. Matriz: `supabase/tests/criar_escola_matrix.sql` (32/32 em `BEGIN…ROLLBACK`). Reversão: `docs/db/reversao_criar_escola_no_servidor.sql`.
- **Aplicado em 10/12, nesta ordem:** `accept-invite` (versão 18), `supabase db push` da migration `20261210120000` e merge do #135. Pós-aplicação: matriz 27/27 em `BEGIN…ROLLBACK` (sem o bloco "antes" e sem a reversão). Falta testar de ponta a ponta com um convite de dono real. Telas e aceite do convite ficam para outro PR.

## 09/12: PR 10b (aba Mensalidades como lista exportável), sem migration

- **PR 10b (mergeada em 10/12, #134, aprovada pelo PM; `test:dates` 17/17 com 1637 testes):** a aba Mensalidades de `/relatorios` fica **só com a lista exportável**: saem os 4 cartões (Total/Pendentes/Pagos/Atrasados). Sem migration, RPC nova ou mudança de regra de negócio.
  - **Lista:** Aluno, Turma, Vencimento, Valor base, Valor final, Status, Data de pagamento (`DataTable`, vira cartão abaixo de 640 px como todo o app). Valor final = `getTuitionValue`; Status = `tuitionStatusLabel` (cancelada é "Cancelada", nunca "Atrasada"). Filtros: mês global ou de/até, turma global e status (chips, `?status=`). Paginação `Pager` de 30; ordenação na URL (padrão: vencimento do mais novo ao mais antigo). Regras puras em `src/lib/tuitionReportList.ts`.
  - **Exportação (CSV e Excel)** pelo `exportFile.ts`, as mesmas 7 colunas da lista, TODAS as linhas do filtro (não só a página; a busca já é por período com `fetchAllRows`). Uma tabela por arquivo: o CSV não leva mais o resumo nem as tabelas de Despesas e Serviços (a exportação antiga trazia três tabelas no mesmo arquivo).
  - **Removido:** a exportação antiga, os cartões, `formatCurrency` e rótulos locais, `PaginationCompact` (sem uso) e a dependência `papaparse`.
  - **Ajustes da 10a:** o cartão "Inadimplência 3 meses" usa a mesma classificação (`statusOfRate` → `defaultRateLevel`, cortes 5/15/30) das barras e da tabela (`HEALTH_ACCENT`); "Ver alunos em atraso" some (mostra "—") na turma sem aluno em atraso.
  - **CI:** `timeout-minutes` do `test:dates noturno` de 25 para 45 (commit separado).

## 09/12: PR 10a (Relatórios em abas: Rentabilidade e Inadimplência), sem migration

- **PR 10a (mergeada, #133):** `/relatorios` vira três abas (Rentabilidade, Inadimplência, Mensalidades). Sem migration, RPC nova ou mudança de regra de negócio. A 10b (aba Mensalidades como lista exportável) vem logo abaixo.
  - **Filtros globais na URL:** `?aba`, `?mes`, `?turma`, `?exibir` (previsto/realizado), `?saude`; "Limpar filtros" e chip "Turma: X". Sem `?aba` abre a Rentabilidade (o link "Ver relatório da turma" do Dashboard, `/relatorios?turma=<id>`, continua valendo). Mês em andamento mostra "Em andamento · dia X de N"; mês fechado, "Mês anterior fechado: <mês>".
  - **Rentabilidade, dois regimes que fecham com o Saldo do Dashboard** (`calculateMonthlyBalance`): Previsto por vencimento (competência) e Realizado por pagamento (caixa); folha INTEIRA nos dois ("Folha considerada integral no mês", não há histórico de pagamento de salário); linhas "Receita sem turma", "Salários sem turma" e "Custos gerais". Realizado do mês em andamento é parcial (aviso, sem vermelho); negativo em vermelho só no Previsto e no Realizado de mês fechado. Regras em `src/lib/profitability.ts` (e `computeClassRevenueSplit` em `classRevenue.ts`); o realizado por turma é o mesmo de `computeClassReceivedRevenue`.
  - **Filtro de turma é global e recorta depois:** o rateio (por turma, por aluno, custos gerais) é SEMPRE da escola inteira; com `?turma=` a linha da turma é idêntica à dela sem filtro (teste obrigatório) e as linhas "sem turma" somem. O 4º cartão vira "Saúde da turma".
  - **Saúde** pela função única (`classHealthStatus`: ocupação 80/60/40 + inadimplência 5/15/30); a ocupação usa as matrículas de HOJE (aviso na tela).
  - **Inadimplência (somente leitura):** taxa de 3 meses = `delinquency.ts` (mesma do Dashboard e de Turmas), "Em atraso hoje" e "Maior atraso" = todo o vencido (`overdueByStudent`), 6 barras de meses FECHADOS (a janela termina no mês do filtro se fechado, senão no último fechado; o mês em andamento nunca entra) coloridas pelos cortes de `classHealth` (sem corte novo), "Sem histórico" nunca 0%. Regras em `src/lib/delinquencyReport.ts`. "Ver alunos em atraso" abre `/mensalidades?aba=atraso&turma=<id>`.
  - **Dados:** `src/lib/reportData.ts`, tudo por período no servidor e com `fetchAllRows` (nada de baixar o histórico). Falha de carga = um aviso com "Tentar de novo" no lugar dos números.
  - **Exportação:** `src/lib/exportFile.ts` (CSV com `;`, vírgula decimal, BOM e CRLF, datas dd/mm/aaaa, uma tabela por arquivo; Excel com números e datas de verdade; proteção contra injeção de fórmula: texto que começa com `=`, `+`, `-` ou `@` ganha apóstrofo). Usada pela Rentabilidade e pela Inadimplência; a aba Mensalidades mantém a exportação antiga até a 10b.
  - **Aba Mensalidades = a lista antiga, movida sem mudança de comportamento,** agora pelo mês do filtro global e a turma global; o intervalo livre (de/até) fica só nela, com o chip "Intervalo personalizado". Mudou: não baixa mais o histórico inteiro (só o período) e a tabela some o bloco "Inadimplência" antigo (a aba nova o substitui; saiu a "média de atraso").
  - `/relatorios` continua restrito a admin e financeiro (rota e menu); professor não tem login.
- **Dívidas:** o realizado não tem histórico de pagamento de salário (folha integral); a saúde usa matrícula de hoje; `tuitionKind` conta como atrasada uma mensalidade `overdue` de bolsa (situação que não nasce no sistema, bolsa nasce `paid`).
- **CI:** o `test:dates noturno` do push do #132 (a243cb9) foi **cancelado por tempo** (`timeout-minutes: 25`; a suíte já passa de 1.500 testes e levava ~22 min com 1.440). Não foi falha de teste; o limite sobe para 45 min na 10b (commit separado).

## 09/12: PR 9c (Turmas no padrão), sem migration

- **PR 9c (aberta, aguardando OK do PM):** tela `/turmas` no padrão, regras puras em `src/lib/classList.ts`; sem mudança de regra de negócio, RPC ou schema. A 9b (Professores) já está mergeada (#131).
  - Quatro cartões: Turmas, Ocupação média, Turmas críticas e Sem capacidade definida (os dois últimos aplicam o filtro ao clicar). **Ocupação média = alunos ativos ÷ capacidade somando só as turmas COM capacidade** (não é a média das porcentagens por turma); turma sem capacidade fica fora.
  - **Saúde da tela Turmas = a do Dashboard**, para o **mês corrente de São Paulo**: `computeClassHealthMetrics` (`classHealth.ts`), ocupação 80/60/40 e inadimplência 5/15/30 em 3 meses móveis. A busca da inadimplência por turma foi extraída para `src/lib/classHealthData.ts` (`fetchClassDelinquencyRates`) e é a mesma nas duas telas.
  - **Chips = status do Dashboard:** Todas = Críticas + Atenção + Bom + Excelente + Sem dados (Excelente e Sem dados só aparecem quando há turma). "Sem capacidade definida" é um filtro à parte, fora da soma, que cruza com o chip (uma turma sem capacidade ainda tem saúde pela inadimplência). Chip, filtro, busca (turma ou professor), página e ordenação na URL.
  - Tabela (cartões abaixo de 640 px): Turma, Professores (chips; "Sem professor"), Alunos/vagas (barra e "N/M"; capacidade vazia ou 0 = "Sem capacidade", nunca "15/—"; acima de 100% = barra em tom de alerta e "Acima da capacidade"), Inadimplência 3 meses, Saúde e Ações (Ver saúde, Editar e "…" com Excluir; exclusão só por `deleteClassSafely`). Pager de 30. Erros de gravação e carga em português (`getFriendlyErrorMessage`).
  - **Ver saúde:** abre o Dashboard com `?turma=<id>`, que abre o modal da turma (no mês corrente, o mesmo da tela Turmas, para o selo bater). Ao fechar, o parâmetro sai da URL.
- **Dashboard "Saúde das Turmas" (mesma PR):** apresentação única da saúde em `src/lib/classHealthView.ts` (rótulo, tom do `StatusBadge`, borda e ordem), usada pelo Dashboard e por Turmas. Saíram o selo, as etiquetas e os botões de filtro locais e `classHealthColors.ts` (o `contrastRatio` foi para `src/lib/contrast.ts`). Cores só por tokens: Excelente = previsto, Bom = pago, Atenção = atenção, Crítico = atraso, Sem dados = neutro. O modal passou a usar as cores do tema (antes era claro fixo) e é único por grade (abre também turma escondida atrás de "Ver as N turmas").
  - **Mudou no Dashboard:** o chip "Crítico" agora diz "Críticas" (mesmo rótulo de Turmas); os chips são o `FilterChips` do padrão ("Todas (8)") e as etiquetas do card viraram `StatusBadge` sem a bolinha; a barra de composição usa tokens.
  - Removido: `classOccupancyLabel` e os selos de lotação de Turmas (Disponível, Moderada, Quase Lotada); o selo da tela é o de saúde. `OCCUPANCY_CUTS` segue sendo o único corte de ocupação.
- **Pendência de decisão do PM (selo sem tom óbvio):** o selo **Excelente** usa o tom `excelente` do `StatusBadge`, que reaproveita as cores do selo `bolsa` (o verde-azulado mais próximo do "previsto"); não há tom próprio na paleta e Bom e Excelente ficam parecidos no selo (a borda do card os distingue).
- **Dívida:** a tela Turmas e o Dashboard leem os mesmos dados em consultas separadas (sem cache compartilhado).

## 09/12: test:dates fora do CI, agendamento do Actions e push em main (#128)

- O agendamento (`schedule`) do GitHub Actions não disparou neste repositório em 09/12: o noturno (cron diário às 06:17 UTC) nunca teve execução agendada, e uma sonda de 30 em 30 minutos, na branch padrão desde 14:06Z, não teve nenhuma em 4 janelas seguidas (até 16:15Z). Só existe a execução manual de 07/12.
- **Decisão:** o workflow `test:dates noturno` passou a rodar também em **push para `main`**, com filtro de caminhos (código, testes, dependências e o próprio workflow), além de execução manual e do cron (mantido como tentativa extra). Continua informativo: não é check obrigatório e não roda em PR. A sonda foi removida.
- **Dívida "test:dates fora do CI": resolvida em 09/12.** A execução disparada pelo push do merge do #128 terminou verde: 17/17 datas, 1440 testes em cada, cerca de 22 min no runner. O agendamento em si (`schedule`) continua sem disparar; o gatilho que vale é o push em `main`.

## 06/12: decisão do PM, folha mensal com regra única no banco (#110)

- O mês M é identificado pelo dia 1 de M. Professor ativo entra em todos os meses; inativo com `inactive_since` entra em M só se `inactive_since` > dia 1 de M (inativado em 01/12 não entra em dezembro; em 15/12 entra em dezembro e não em janeiro); inativo sem data não entra em mês nenhum. **Sem rateio por dias.** "Hoje" é o de São Paulo.
- A regra vive em `public.teacher_in_payroll`; o total por mês vem da RPC `get_payroll_by_month` (`fetchPayrollByMonth`). O cliente só espelha a regra no rateio por turma (`classCost.ts`), com teste de paridade contra a matriz SQL (`supabase/tests/payroll_inactive_since_matrix.sql`): mudar a regra exige mudar as duas.
- Dashboard: o card "Professores" da "Base da escola" é a situação de **hoje** (ativos e "Folha dos ativos", pela RPC antiga `get_active_teachers_salary_sum`). A folha do mês, que inclui quem saiu no mês, fica só nos blocos do mês selecionado e nos gráficos.
- **Preencher a data de professores já inativados altera retroativamente a folha de meses fechados.** Tratar como correção de dados, com decisão do PM, e não como rotina. O preenchimento é feito pelo formulário de Professores, nunca por script.
- Ordem de deploy: migration antes do front. A RPC `get_active_teachers_salary_sum` continua em uso (Base da escola e "Salários sem turma").

### Dívidas da folha mensal (#110)

- Sem data de admissão: o professor ativo conta em meses anteriores à contratação.
- Sem histórico de períodos de atividade (reativar apaga a data e o período inativo some).
- Sem rateio por dias no mês da saída.

## 05/12: decisões do PM nos selos de situação (#106)

- Tom pelo significado, não pela cor: perigo, informativo, sucesso, atenção, renegociado, bolsa e neutro.
- "Suspenso" e "Suspensa" são sempre atenção.
- "Cancelada", "Cancelado", "Pausada" e "Inativo" são neutro.
- Relatos de erro: "Aberto" é atenção e "Resolvido" é sucesso.
- Lotação de turma: acima da capacidade é perigo; lotada ou quase lotada, informativo; boa ocupação, sucesso; baixa ou vazia, atenção. Os cortes e o texto foram refeitos no #108 (ver acima).
- O Dashboard mantém a escala própria de saúde das turmas.

## Dívidas abertas em 05/12 (#106, registradas, não implementar sem decisão do PM)

- Dashboard: "Saúde das Turmas" e as etiquetas de alerta têm selos locais. Resolver no PR do Dashboard.
- ~~A cobrança vencida aparece como "Pendente" no cadastro do aluno e como "Atrasada" em Serviços.~~ Resolvido no #122 (PR 7b).
- ~~Equipe: as etiquetas "Financeiro" e "Professor" têm contraste de cerca de 3,8:1 e 2,8:1.~~ Resolvido na PR 9a (tokens `selo-*`).
- Relatórios: valores grandes em verde e laranja claros com contraste baixo, e selo vazio na coluna "Nível" da Rentabilidade. Resolver no PR 10.

## 04/12: decisões do PM no acabamento visual de Mensalidades (#104)

- Bolsa 100% fica fora das contagens dos cartões de Mensalidades; a lista "Todas (N)" continua mostrando essas parcelas.
- Aba "Em atraso" só com "Renegociar" e "Ver mensalidades" (sem "Receber").
- A aba ativa é um bloco branco, sem sublinhado.
- As variações do "Previsto" e do "A vencer" são sempre em tom neutro.
- A etiqueta "Parcela renegociada i/n" vem da descrição da parcela.

## Dívidas abertas em 04/12 (#104, registradas, não implementar sem decisão do PM)

- O "Total" de Relatórios e a exportação ainda contam bolsa 100% na quantidade, então diferem do "Previsto" de Mensalidades onde há bolsa (o valor em R$ é igual). Resolver na PR 10, de Relatórios.

## 04/12: decisões do PM na tela Mensalidades (#102)

- "Pagas" é por **vencimento** (não por data de pagamento, que é o "Recebido" da home); a tela não usa a palavra "Recebido".
- O cartão da aba Mensalidades chama-se "Em atraso (vencidas no mês)"; a aba "Em atraso" é de todos os meses.
- "Mês em andamento": "Pagas" e "Em atraso" sem comparação com o mês anterior. "Mês futuro": nenhum dos quatro cartões compara.
- Lista, chips e cartões seguem o mês; o seletor aceita meses futuros e "Todos os meses".

## Dívidas abertas em 04/12 (#102, registradas, não implementar sem decisão do PM)

- O título "Mensalidades" aparece duplicado: no topo do app e na página.
- Relatórios: quando a carga falha, os outros cartões mostram zeros (só o resumo de alunos em atraso diz "Não carregou"). Fica para o PR 10.
- As tabelas de Mensalidades rolam dentro da própria caixa em 640 e 1024 px.
- A aba "Em atraso" passou a listar dívida antiga que o bloco de 3 meses de Relatórios escondia.
- Depois de "Ver mensalidades", o botão voltar do navegador pula a aba "Em atraso" (os filtros na URL substituem o histórico).
- O modal de renegociação não tem rolagem interna.


## 09/12: PR 9a mergeada (Alunos no padrão, #125), sem migration

- **PR 9a (mergeada):** tela `/alunos` no padrão. Regras puras em `src/lib/studentList.ts`; sem mudança de regra de negócio, RPC ou schema.
  - Quatro cartões globais (não mudam com filtro): Alunos ativos ("em M turmas com alunos · K inativos"; M = turmas com pelo menos um aluno ativo), Mensalidade média (valor final dos contratos vigentes de alunos ativos, sem bolsa 100%), Com mensalidade em atraso (alunos ativos; % dos ativos e R$; serviços não entram) e Sem contrato vigente. Três deles aplicam o chip ao clicar.
  - Chips: Ativos (padrão), Em atraso, Bolsa 100%, Sem contrato vigente e Inativos, com contagem. Chip, busca, turma (com "Sem turma"), página e ordenação na URL; mudar filtro volta à página 1.
  - Definições reaproveitadas: ativo = `students.status = 'active'` (igual ao Dashboard); contrato vigente = `isContractInForceToday`; mensalidade = `finalAmount()` do vigente; atraso = `overdueByStudent` (o mesmo da aba Em atraso de Mensalidades). O total em atraso de Alunos é o de Mensalidades **menos o atraso de alunos inativos**.
  - Sem contrato vigente mostra o motivo: agendado, suspenso, encerrado ou nenhum (contrato só cancelado conta como nenhum). A coluna Mensalidade **não mostra mais a referência da turma** (entrou no #29): sem vigente, mostra o motivo.
  - Ações: Ver contrato (abre Contratos com a busca pelo nome e o chip do motivo; Contratos não filtra por aluno), Renegociar (só com atraso, mesmo `RenegotiationModal`), Editar e menu "…" com Inativar/Reativar e Excluir. Professor vê só Editar.
  - Inativar com contrato vigente ou agendado avisa que o contrato continua e as mensalidades continuam sendo geradas. Excluir só sem vínculo (D1, `deleteStudentSafely`); com vínculo fica desabilitado com "Aluno com histórico: use Inativar". Reativar novo em `studentLinks.ts` (`reactivateStudent`, zero linhas é erro).
  - Formulário do aluno ganhou "Sem turma" (grava nulo; a matrícula sai, como já acontecia no código).
  - Corrigido: "hoje" da tela era a data do navegador; agora é São Paulo.
  - Equipe: etiquetas "Financeiro" e "Professor" passaram aos tokens `selo-paga` e `selo-atencao` (`src/lib/roleBadge.ts`), com contraste conferido por teste nos dois temas. Resolve a dívida de 05/12.
- **Ajustes de 09/12 (PM):**
  - Linha da tabela: Ações numa linha só (`w-px` + `whitespace-nowrap`), cabem Ver contrato, Renegociar, editar e "…" em 1280, 1440 e 1920 px sem rolagem horizontal. Para isso o `DataTable` ganhou `dense` (padding lateral de 8 px; o título do botão de ordenar pode quebrar em 2 linhas) e `DataColumn.className`. Aluno e Turma cedem com 2 linhas e `title`; todas as linhas têm a mesma altura, com ou sem Renegociar. E-mail trunca com reticências (valor inteiro no `title`); telefone em linha própria. O `title` não aparece no foco do teclado: não existe padrão de tooltip no projeto.
  - Contato: valor real (e-mail, telefone ou os dois) usa o texto principal; só "Sem contato" é secundário. Contraste do texto secundário (Sem contato, Sem turma, Sem contrato, Contrato encerrado/agendado/suspenso) ≥ 4,5:1 nos dois temas sobre card, página, linha em hover e menu, em `alunosTabela.contrast.test.ts`.
  - Excluir desabilitado: o item continua desabilitado, mas o motivo ("Aluno com histórico: use Inativar") é um texto de apoio fora do item (com `aria-describedby`), no texto secundário legível, sem o esmaecido de desabilitado.
  - **Professor não vê dado financeiro de aluno.** Vê só o cartão Alunos ativos (sem R$), os chips Ativos e Inativos e as colunas Aluno, Turma, Contato, Status e Ações (Editar). Não dispara consulta de contratos, mensalidades nem dos vínculos (`fetchLinkedStudentIds`), e o formulário de edição dele não mostra o valor do contrato nem os serviços cobrados. Link antigo com filtro ou ordem financeira cai na lista normal. A carga espera o papel resolver (`useRole` ganhou `roleResolved`; antes disso `role` nulo é "ainda não sei"). Falha de qualquer consulta mostra "Não carregou", nunca zeros.
- **Segurança:** item aberto, tratado fora do repositório.
- **Movido para a PR "Contratos: operações atômicas":** o botão "Inativar e cancelar contrato" (inativar o aluno e cancelar o contrato numa transação só). A PR 9a não oferece esse botão.
- **Próximas:** PR 9b (Professores no padrão) e PR 9c (Turmas no padrão). Não iniciar sem instrução do PM. 9a mergeada; 9b (Professores) é a próxima, depois da auditoria de segurança.

## 08/12: PR 8 mergeada (#124, Rematrícula no padrão), sem migration; PR 9 (Alunos, Professores, Turmas) é a próxima

- **#124 mergeada.** Tela `/rematricula` no padrão: cabeçalho com chip de prazo e "Renovar todos que vão renovar"; quatro cartões (Renovado, Vai renovar, Em conversa = Contatado, Em risco = Não vai renovar) em R$/mês com contagem e % da janela; barra de decisão; chips com contagem; filtros, página e ordenação na URL; barra de lote só com seleção; `DataTable` com cartão no celular. Regras em `src/lib/renewalList.ts`. A renovação em lote, a prévia, o reajuste, o mapa de turmas, as decisões e as RPCs não mudaram.
- **Conjunto da janela (uma definição):** contratos `active` com término até hoje + janela (São Paulo), filtrados pela turma; já vencidos e ainda ativos entram; suspensos e cancelados não. Igual à faixa de Rematrícula de Contratos (`renewalPanel`). Cartões, barra, chips e prazo usam esse conjunto; a busca e o chip só filtram a lista. Identidade testada: Renovado + Vai renovar + Contatado + Não vai renovar + Sem resposta = Todos, em quantidade e em R$.
- **Valor:** valor mensal atual = `finalAmount()` de Contratos (`contracts.final_amount`); bolsa 100% conta na quantidade e vale R$ 0. Antes a tabela mostrava `monthly_amount` (valor de tabela, sem desconto).
- **Prazo:** término mais próximo entre os que pedem ação (Sem resposta, Contatado, Vai renovar). Vencido sem renovação: "N contratos já venceram", vermelho. Até 30 dias vermelho, 31 a 60 atenção, mais de 60 neutro.
- **Corrigido:** o corte da janela usava a data do navegador; agora usa "hoje" de São Paulo.
- **Seleção (decisão do PM no #124):** a tela abre **sem** seleção (saiu a pré-seleção dos Vai renovar). "Renovar todos que vão renovar" (cabeçalho) e "Selecionar todos que vão renovar" (barra de lote) selecionam todos os Vai renovar da janela e turma, não só a página. A seleção sobrevive a chip, busca, turma, página e janela; a barra mostra "N selecionados (M fora da lista atual)" e "Renovar selecionados (N)" e o diálogo usam todos os N. "Limpar filtros" não limpa a seleção; "Limpar seleção" sim. Ao recarregar, só sai da seleção quem deixou de poder ser renovado.
- **Dívida conhecida, sem piora:** mapa de turmas do diálogo de lote a 375 px.
- **PR 9:** dividida em 9a (Alunos, aberta), 9b (Professores) e 9c (Turmas); ver acima.
- **test:dates com falha por tempo sob carga em 3 PRs seguidas (7b, 8 e ajustes do #124):** a cada vez um teste diferente, que passa isolado na mesma data. Decidir um timeout global depois do nightly de 09/12.

## 08/12: PR 7b mergeada (#122, Serviços: corrigir cobrança), migration aplicada; PR 8 Rematrícula é a próxima

- **#122 mergeada.** Ações na linha da cobrança: "Receber" (botão) e menu "…" com Editar e Cancelar cobrança (não paga; Cancelar assinatura quando a assinatura está ativa) ou Estornar (paga). Cancelada: sem ações, aparece só em "Todas" com selo neutro, como nas Mensalidades; nunca entra em Em aberto, Vencidas, A vencer, previsto nem Recebido.
- **Migration `20261208120000_service_charge_actions.sql` aplicada em produção em 08/12** (só ela, após `--dry-run`): RPCs `update_service_charge`, `cancel_service_charge`, `reverse_service_charge_payment` e `cancel_student_service` (com `p_dry_run` para a prévia). Todas `SECURITY DEFINER` com `search_path` vazio, `assert_mfa_gate()` primeiro, admin/financeiro da escola ou master, trava da linha, validação do estado, auditoria pela trigger genérica e número de linhas devolvido (zero linhas levanta `SVC_NOTHING_CHANGED`). EXECUTE só para `authenticated` (e `service_role`), sem `anon` nem `PUBLIC`: conferido no catálogo depois do push.
- **Matriz `supabase/tests/service_charge_actions_matrix.sql`: 37/37** em `BEGIN … ROLLBACK`, com usuários, escolas e dados 100% sintéticos criados na transação (não altera nenhum dado existente). Contagens de cobranças de serviço, assinaturas e `audit_logs` idênticas antes e depois.
- **Cadastro do aluno** (`StudentServicesSection.tsx`): mesma classificação de Serviços (A vencer, Atrasada, Paga pela função única) e consulta filtrada por `school_id`. Resolve a dívida de 05/12.
- **Catálogo:** excluir serviço conta o uso antes ("em uso por N assinaturas e M cobranças"), bloqueia com mensagem e confere linhas apagadas.
- **Nova cobrança:** valor > 0 validado no formulário; "hoje" de São Paulo (antes UTC).
- **PR 8:** Rematrícula no padrão, mergeada no #124 (ver acima).

### Dívidas da PR 7b (registradas, não implementar sem decisão do PM)

- **Cancelar contrato x cancelar assinatura:** `cancel_contract` cancela só mensalidades com vencimento **depois** de hoje; `cancel_student_service` inclui as que vencem **hoje** (regra do PM). Alinhar na PR "Contratos: operações atômicas".
- **Cancelamento de cobrança sem motivo:** `service_charges` não tem coluna para o motivo; não é gravado. A "observação" da edição é a `description` da cobrança.
- **Cobrança de serviço paga sem proteção no banco:** uma gravação direta (fora das RPCs) ainda consegue alterar cobrança paga. Mesma dívida das mensalidades.
- **Assinatura que ainda não começou** fica só inativa, sem data de fim (o CHECK `end_date > start_date` impede fechar antes do início).

## 08/12: Serviços no padrão (#121, mergeada) e PR 7b (próxima)

- **#121 mergeada.** Cobranças do mês pelo **vencimento**; canceladas fora. Cartões: **Em aberto** (não pagas no mês, a vencer + vencidas), **Recebido no mês** (por **data de pagamento**, o mesmo número dos "Serviços recebidos" do Dashboard; comparação neutra só em mês encerrado; "mês em andamento" sem % e sem barra), **Vencidas** (função única `isTuitionLate`; destaque verde-claro com zero, vermelho acima de zero) e **Serviço com mais receita** (maior **total cobrado** no mês, pago + em aberto; empate pelo nome; apoio "R$ X cobrados · R$ Y em aberto · N alunos"). A faixa por serviço mostra todos os serviços com cobrança no mês, mesmo com R$ 0 em aberto, na mesma ordem. Identidade **Em aberto = A vencer + Vencidas** (teste); Em aberto + pagas pelo vencimento = previsto de serviços do Dashboard (teste). Regras em `src/lib/serviceList.ts`. Abas Cobranças | Catálogo na URL; selo "A vencer" para cobrança a receber.
- **Termo único para mês fechado: "Encerrado"** (chip do `PageHeader`, igual em Mensalidades, Despesas e Serviços). O "Fechado" do mockup não será usado.
- **Diagnóstico da #121:** antes, "Cobranças em aberto" contava todo o histórico, sem mês; `Services.tsx` e `ServiceChargeTable.tsx` usavam `isTuitionOverdue` (trocado pela função única). **Inconsistência a corrigir na PR 7b:** o cadastro do aluno (`StudentServicesSection.tsx`) mostra o status **gravado**: pendente já vencida aparece como "Pendente" ali e "Atrasada" em Serviços.
- **Excluir serviço do Catálogo (lixeira), insumo da PR 7b:** o banco **bloqueia** quando o serviço tem assinatura ou cobrança (`student_services.service_id` e `service_charges.service_id` com `ON DELETE RESTRICT`): não há cascata nem órfão.
  A tela mostra a mesma frase ("já tem alunos assinados ou cobranças lançadas") para qualquer erro, sem contar o uso antes, e a exclusão não confere linhas apagadas (recusa do RLS apareceria como "Serviço removido").
  Já excluir uma **assinatura** (`student_services`) deixa as cobranças dela com `student_service_id` nulo (`ON DELETE SET NULL`): elas continuam, sem vínculo com a assinatura.
- **PR 7b:** mergeada no #122 (ver acima).

## 08/12: Despesas no padrão (#118), decisões do PM e dívidas

- **Cartões** (mês pelo **vencimento**, São Paulo; canceladas fora): **Lançado no mês**, **Pagas**, **A pagar** (não pagas, de hoje em diante) e **Atrasadas (vencidas no mês)**, com a identidade **Lançado = Pagas + A pagar + Atrasadas** em valor e quantidade (teste). Regras em `src/lib/expenseList.ts`; "atrasada" pela função única `isTuitionLate` (#98).
- **"Pagas" é por vencimento** e não mostra % no mês em andamento ("mês em andamento"; barra só em mês encerrado). É diferente do "Despesas do mês" do Dashboard, que é por **data de pagamento**.
- **"Lançado no mês" não é "Previsto":** o Dashboard tem projeção própria (a maior entre as lançadas no mês e as pagas do mês anterior fechado).
- **Atrasadas de meses anteriores** aparecem num aviso abaixo dos cartões, com link para o chip Atrasadas; na lista do mês elas ficam no topo.
- **Abas Lista | Recorrentes | Categorias** só reorganizaram o que existia (sem comportamento novo).
- **Categoria em uso** bloqueia a exclusão com mensagem ("em uso por N despesas"); o banco já recusa (`ON DELETE RESTRICT`).
- **Selos:** "A pagar" para despesa; "A vencer" para mensalidade (e para serviço a receber, na PR 7).
- Reconciliação de 07/12 com o Dashboard: nas escolas com despesas, o Lançado bateu com a base do previsto e não houve divergência fora das duas diferenças acima.
- **Dívidas do #118:**
  - Despesas **canceladas não aparecem em nenhuma tela** (hoje não há nenhuma); não há como ver ou reabrir uma cancelada.
  - O `KpiCard` ganhou a opção `progressLabel` para o texto do percentual da barra ("do lançado"); só Despesas usa. Revisar se outras telas precisam quando ganharem barra.
  - **"Pagar"** marca paga com a data de hoje (São Paulo) e a forma de pagamento já gravada, sem diálogo de data e forma como nas Mensalidades (fluxo mantido).
  - **Categorias:** salvar nome, cor, tipo e custo fixo mostra o erro cru (`error.message`) e não confere linhas alteradas.
  - **Recorrentes:** pausar, ativar e excluir não conferem linhas alteradas (`.select("id")`).

## 07/12: test:dates no CI (decisão do PM, #114 e #116)

- **Decisão:** `test:dates` em **job noturno, informativo, com `TZ=UTC`** (`.github/workflows/test-dates-nightly.yml`): cron diário às 06:17 UTC (03:17 em São Paulo; era 06:00, mudado em 08/12) e disparo manual (`workflow_dispatch`), timeout de 25 min. Não é check obrigatório e não roda em PR; a proteção da `main` e os checks existentes não mudaram.
- **Medição no runner** (ubuntu-latest, 4 vCPU, 2 processos de teste pelo #114), sem carga: suíte normal **40 s**; `test:dates` completo (17 datas) **11 min 36 s**. Acima dos 10 min combinados para PR, por isso noturno.
- **Achado do fuso:** no runner (fuso UTC), 2 testes de `DashboardCharts.trend.test.tsx` falhavam nas 6 datas de virada de UTC. O teste montava o mês pelo fuso da máquina; o app usa o de São Paulo (o app estava certo). **Corrigido no #116:** o teste usa `currentMonthSaoPaulo()` e `shiftMonth()`. Verde nos dois fusos; `TZ=UTC npm run test:dates` passou nas 17 datas.
- **Mesmo padrão (mês ou dia pelo fuso da máquina) em outros testes:** `Reports.delinquency.test.tsx` corrigido em 07/12 (relógio fixado e mês por `currentMonthSaoPaulo()`/`shiftMonth()`; passa em UTC e em São Paulo). Ficam como dívida:
  - **Baixa:** `FinancialMetrics.paging.test.tsx` monta o mês pelo fuso da máquina, mas fixa o relógio em 20/11 às 15:00 UTC (mesmo dia em UTC e em São Paulo): sem risco hoje. Trocar pelas funções de São Paulo se o horário fixado mudar.
  - **De produto, baixa prioridade:** `AttentionCard.tsx` (e os testes `AttentionCard.test.tsx` e `Notifications.test.tsx`, que espelham o app) comparam o aviso com a **data local do navegador**. Decidir se passam a usar São Paulo quando houver usuário fora do fuso; mudar só o teste quebraria.
- **Alertas e histórico:** falha do job noturno vira e-mail do GitHub para quem fez o último commit que alterou o cron do workflow (hoje, a conta dona do repositório); execução manual avisa quem disparou. Histórico em GitHub › Actions › "test:dates noturno", ou `gh run list --workflow test-dates-nightly.yml`. O GitHub desativa agendamentos de repositório público sem atividade por 60 dias: reativar na mesma página.
- **Dívida "test:dates fora do CI": aguardando 1ª execução agendada.** Só fecha depois da primeira execução **agendada** verde (a manual de 07/12 não conta). Em 08/12 a execução das 06:00 UTC não rodou: o workflow estava ativo e na `main`, sem nenhuma execução do tipo `schedule`. Hipótese: 06:00 em ponto é horário de pico, em que o GitHub atrasa ou descarta agendamentos. O cron foi para **06:17 UTC**. Conferir em Actions › "test:dates noturno" ou `gh run list --workflow test-dates-nightly.yml --event schedule`.

## 07/12: decisões do PM, Contratos (#112)

- **Status derivado do contrato** pela função de vigência do #93 (`contractVigency.ts`), com "hoje" de São Paulo: **Vigente** (ativo e hoje dentro do período), **Agendado** (ativo com início depois de hoje), **Encerrado** (ativo com fim antes de hoje). **Suspenso** e **Cancelado** são os status gravados. Regra em `contractKind` (`src/lib/contractList.ts`); não criar outra.
- **"Encerrado" existe só derivado**: o status gravado continua `active` depois do fim.
- Selos: Vigente sucesso, Agendado informativo, Encerrado neutro, Suspenso atenção, **Cancelado neutro**, Bolsa 100% bolsa.
- **D2 aplicada**: o formulário não oferece "Cancelado"; cancelar e suspender só pelo menu "…", com confirmação que diz o que acontece com as mensalidades (reativar também confirma). Cancelar só pela RPC `cancel_contract`.
- **Agendado não oferece Suspender**: no menu, só Editar e Cancelar. Vigente: Editar, Gerar mensalidades, Suspender, Cancelar; Suspenso: Editar, Reativar, Cancelar; Encerrado e Cancelado: Editar (`actionsFor`).

## 07/12: dívidas abertas no #112 (Contratos), não implementar sem decisão do PM

- **Edição de contrato não é atômica.** Valor/desconto vão pelo RPC `update_contract_amounts`; os demais campos por `update` direto; depois `generateTuitions`. Se a 2ª ou a 3ª etapa falhar, o valor já mudou. Desde o PR 5 o erro de cada etapa aparece ao usuário (antes o de `generateTuitions` era ignorado). Fechar pede uma RPC única (migration).
- **Suspender e reativar pelo menu não conferem linhas afetadas.** Sem permissão, o RLS devolve zero linhas sem erro e a tela diria "sucesso". Hoje só admin e financeiro abrem a tela (mesma regra do RLS), então não ocorre na prática.
- **Reativar pelo menu não gera as mensalidades que faltam** (o formulário gera). Avaliar se reativar deve gerar.
- **`NOT_ALLOWED` é código genérico** de vários RPCs e o mapa padrão traduz como preferências de notificação. Tela nova que chame RPC com `NOT_ALLOWED` deve passar `overrides` em `getFriendlyErrorMessage`.
- **"Encerrado" é só derivado na tela**: o status gravado continua `active` depois do fim (dívida de 02/12, "Status do contrato não muda quando ele termina").
- ✅ **Tratada (P1): `npm run test:dates` instável sob carga.** Causa: concorrência demais (o Vitest abria núcleos − 1 processos com jsdom e `userEvent`; com a máquina ocupada os testes pesados estouravam o `waitFor` de 1 s ou o limite de 5 s) e folga curta em `Renewal.test.tsx` (teste mais longo ~2,7 s sem carga). Correção: o `test:dates` usa metade dos núcleos (`datesWorkers` em `scripts/test-dates-lib.mjs`; `TEST_DATES_WORKERS` sobrescreve) e `Renewal.test.tsx` tem `testTimeout` de 15 s só nele. Prova: 3 execuções completas (uma sem carga, duas com 8 processos de carga) passaram nas 17 datas. Resíduo: com carga muito acima da máquina (3 vezes os núcleos) ainda pode falhar um teste pesado; teste novo de tela pesada com `userEvent` deve medir a própria folga.
- A faixa de Rematrícula manteve a definição do painel anterior (ativos com fim até hoje + 90 dias, inclusive os que já terminaram; renovação cancelada não conta), agora com a data de São Paulo em vez da do navegador.

## Dívidas abertas em 02/12 (registradas, não implementar sem decisão do PM)

- Status do contrato não muda quando ele termina.
- Mudar o valor do contrato não propaga para o `final_amount` de renovação ou renegociação.
- Não há como desfazer uma renegociação.
- Falta restrição no banco para mensalidade paga.
- O servidor da renegociação aceita qualquer mensalidade aberta do aluno, não só "todas as atrasadas" que a tela envia.
- Aviso de multa na renegociação sem verificação visual (só teste automatizado).
- `rodada3_matrix.sql` teve os valores ajustados e não foi reexecutada.
- ✅ Resolvida no PR 5 (Contratos no padrão): a edição do valor mostra "Seu perfil não tem permissão para alterar o valor de contratos desta escola" (`CONTRACT_AMOUNTS_ERRORS` em `friendlyError.ts`, passado como `overrides`); antes a tela mostrava o código cru. O servidor já validava o papel (admin/financeiro da escola ou master), igual à rota e ao RLS de `contracts`.
- Achado no #96: `service_charges` e `student_services` seguem com exclusão em cascata a partir do aluno; a barreira é só do app (`studentLinks.ts`). Fechar pede migration.
- A importação de turmas sem capacidade e o valor padrão da coluna `classes.max_capacity` ainda gravam capacidade 30 (mudar o padrão da coluna pede migration).
- O formulário de turma mantém o limite de 50 de capacidade.
- O chip cortado na borda da linha rolável, em tela estreita, é intencional (indica que há mais para o lado).
- A largura de celular da base do padrão só foi conferida por emulação no navegador, não em aparelho.
- Rentabilidade (#101): só soma receita atribuída a turma, e despesa rateada por turma sem turma (ou por aluno sem aluno ativo) fica fora do total; o resultado pode não bater com o saldo do Dashboard.
- Rentabilidade: a tabela rola na horizontal em tela estreita; entre 640 px e telas médias os três cartões ficam apertados, e valores muito grandes passam da borda do cartão.

## 02/12 (tarde): renegociação validada no servidor

- Migration `20261202200000_renegotiate_validation.sql`, aplicada antes do merge. Matriz `renegotiation_matrix.sql` em `BEGIN … ROLLBACK`.

## 02/12 (tarde): cancelar e suspender contrato com segurança

- Cancelar contrato passa pela RPC `cancel_contract` (migration `20261202190000`, aplicada antes do merge). Parcelas de renegociação permanecem abertas (decisão do PM).
- Matriz `supabase/tests/cancel_contract_matrix.sql` em `BEGIN … ROLLBACK`.
- As matrizes que escolhem um usuário financeiro por consulta dependem de ele existir; a de cancelamento prepara o papel dentro da própria transação.

## 02/12: SEO da landing e noindex do app (em produção)

**PR #88 mergeado** (merge `08c5739`, aprovado pelo PM com ajustes). Sem migration, função, secrets ou DNS; `hostRouting.ts` não mudou.
- **App** (`app.classcash.com.br` e `class-cash-tan.vercel.app`): `X-Robots-Tag: noindex, nofollow, noarchive` em toda resposta (`vercel.json`) e meta robots noindex (`main.tsx`). O `/robots.txt` do app PERMITE rastrear, para o noindex ser lido. `public/robots.txt` não pode voltar: arquivo estático vence o rewrite por host.
- **Landing:** título "Class Cash | Gestão financeira para escolas" e descrição "Saiba quanto sua escola ganha, turma por turma: mensalidades, inadimplência, salários e despesas num só lugar." (HTML, Open Graph e Twitter); canonical e título por rota (`src/lib/seo.ts`); JSON-LD sem oferta nem nota; `sitemap.xml` só com `/`.
- **`/termos` e `/privacidade` em noindex até haver conteúdo** (`NOINDEX_LANDING_PATHS` em `src/lib/seo.ts`; meta posta pelo hook, no navegador, então `curl` não a mostra). **O conteúdo dessas duas páginas é pré-requisito para Analytics e para o cadastro de responsáveis.** Quando existir: tirar da lista, devolver ao sitemap e ajustar `seoConfig.test.ts`.
- **Verificado depois do deploy:** os 7 `curl` (raiz, www, app, os dois `robots.txt`, sitemap e `class-cash-tan.vercel.app`) como esperado; landing, `/termos` e `/privacidade` conferidas no navegador. O app foi conferido só por HTTP (página e bundle 200): falta abrir no navegador.

**Proposta, aguarda o PM: PR de desempenho da landing** (Lighthouse local 41, medido na sessão do PR #88)
1. Separar o carregamento por rota (`React.lazy`), para a landing não baixar o bundle do app (maior ganho).
2. Contraste dos selos da tela ilustrativa e de um `muted-foreground` da landing.
3. `Button asChild` no lugar de botão dentro de link.

**Obs.:** os previews da Vercel exigem login (Vercel Authentication), então `curl` no preview só mostra o redirecionamento.
**Windows:** `npm run test:dates` roda também no Windows (02/12); falha de execução da suíte aparece separada de teste que depende da data.

## 01/12 (fim do dia): novo Dashboard

**Em produção (PRs #85 e #86, aprovados pelo PM no preview):** a página segue a ordem **valores → turmas → análise → cobrança** (o card "Precisa da sua atenção" fica no fim).
- **Cabeçalho** (`DashboardHeader.tsx`): título, escola, chip "Mês fechado" / "Mês em andamento", seletor com anterior/próximo (24 meses até o corrente, sem mês futuro; abre no mês corrente).
- **Estado de mês em andamento:** quando o seletor está no mês corrente (São Paulo), faixa "<Mês> acabou de começar: dia X de N" (a partir do dia 8, "está em andamento"), barra de progresso e atalho "Ver o fechamento de <mês anterior>". O destaque vira "Resultado previsto do mês" (previsto recebido − salários − a maior entre despesas lançadas no mês e despesas do mês anterior fechado) com "Até agora"; a tabela mostra "Até agora / Previsto no mês / <mês anterior> fechado". Mês fechado: "Saldo do mês", variação vs mês anterior e tabela "<mês> / <mês anterior> / Variação".
- **Valores do mês** (`FinancialMetrics.tsx`): destaque, Recebido, Inadimplência do mês (e de 3 meses no mês em andamento), Despesas, tabela "Resumo financeiro do mês" e "Base da escola" (situação de hoje).
- **Turmas** (`ClassHealthCards.tsx`, desenho do card inalterado): da mais crítica para a melhor, chips de status com contagem, 6 cartões e "Ver as N turmas".
- **Análise** (`DashboardCharts.tsx`): 6 meses fechados (mês fechado no seletor: terminando nele; em andamento: os anteriores), "Receita × custo", "Resultado líquido por mês" e "Ocupação por turma"; cores neutras, valores em texto. Saiu o gráfico de alunos por turma.
- **Cobrança** (`BillingStrip.tsx`): vencidas, vencem hoje, próximos 7 dias e pagas no mês; o botão "Abrir quadro de cobrança" leva à tela de Mensalidades (o quadro antigo saiu do Dashboard em setembro; não há rota nova).

**Módulos de cálculo novos (sem fórmula paralela, todos com testes):**
| Módulo | O que faz | Reaproveita |
|---|---|---|
| `src/lib/dashboardMonth.ts` | estado do mês, progresso, opções do seletor, variação, resumo por linha, resultado previsto, base da escola | `calculateMonthlyBalance` |
| `src/lib/classHealthOrder.ts` | ordem e filtros das turmas | status de `classHealth.ts` |
| `src/lib/dashboardAnalysis.ts` | janela de 6 meses fechados, barras de ocupação, eixo em milhares | `buildCashTrend` |
| `src/lib/billingStrip.ts` | os quatro totais da cobrança | `isDelinquent` de `delinquency.ts`, `getTuitionValue` |

**Dívida nova:**
- **Subiu para P1 em 07/12 (ver dívidas do #112). Era: P2 — testes instáveis sob carga em `Renewal.test.tsx` e `BatchRenewalDialog.test.tsx`.** No `npm run test:dates` (a suíte roda 13 vezes em paralelo) falham de vez em quando em datas diferentes; isolados, passam sempre nas mesmas datas. Indício de timeout ou espera de `userEvent` apertada sob CPU alta, não de dependência da data. Investigar (tempo dos `findBy`/`waitFor`, timers) antes que apareça no CI.

## 01/12: o que ficou para a próxima sessão

**Em produção (todos mergeados):**
- **#75** card "Saúde das Turmas" conforme o mockup aprovado, com modal de detalhe: cor do status só na borda e no selo; professores em uma linha; barra de composição com legenda em 3 colunas; etiquetas no fim do card em ordem fixa (`src/lib/classHealthChips.ts`, cortes de `classHealthAlerts`); card é `<button>`; modal com Esc, clique fora, foco preso e devolvido, scroll travado e link para a Rentabilidade da turma.
- **#76** (fase 2a) corte de 1.000 linhas do Supabase: `fetchAllRows`, filtro de data no servidor, guarda "Dados incompletos".
- **#77** (fase 2b) definições unificadas: inadimplência única (`delinquency.ts`), "Sem histórico de cobrança", capacidade não definida, datas em São Paulo.
- **#78** restaura testes apagados por engano no #77; **#79** catraca de contagem de testes no CI.
- Acabamento pós-#75: fundo do selo "Crítico" escurecido para contraste AA (a borda do topo segue o mockup), cores centralizadas em `src/lib/classHealthColors.ts` com teste de contraste; testes que dependiam da data real com relógio fixo (o paging do `FinancialMetrics` quebrava todo dia 1º).

**Pendências:**
1. Conferência visual do #75 em produção (Estrela e Colegio Teste, mês de novembro): modal, Esc, foco, legenda numa linha a 375 px, etiquetas no fim. Feita só por testes e SQL agregado até agora.
2. Dados de seed das escolas de teste pararam em meados de novembro; decidir com o PM se o seed avança.
3. Escola real sem contratos em vigor: o card mostra "alunos sem contrato ativo" e "Sem histórico de cobrança" até os contratos entrarem.

**Dívidas:**
- Agregação dos indicadores em RPC (menos linhas trafegadas), com revisão de segurança (`assert_mfa_gate`, `school_id` do perfil, sem porta lateral).
- Limiares do status (ocupação 80/60/40, inadimplência 5/15/30) a revisar com dados reais do Pensar quando os contratos entrarem.
- ✅ Resolvida pelo novo Dashboard (#85): Dashboard nos primeiros dias do mês parecia vazio; agora há o estado "Mês em andamento" com valores parciais, previsto e atalho para o fechamento do mês anterior.
- Aviso de matrícula × contrato em turmas diferentes (proposta feita, não implementada); conferir "Max rows" no painel do Supabase.
- Catraca de testes: `tests` em `ci-baseline.json` não pode cair; baixar exige "Justificativa da linha de base de testes: ..." no corpo do PR.

## Fim de 27/11: o que ficou para a próxima sessão

- ✅ PR #69 mergeado: valores monetários sem "R$ NaN", login só por convite (aba Cadastrar removida) e linha do próprio usuário na Equipe com selo "Você". Suíte 551, tsc 6, eslint 264.
- ✅ **Card "Saúde das Turmas"** com a definição de produto (30/11, **PR #71 mergeado**, merge `e9f2d73`; sem migration nem deploy de função): alunos ativos sobre a capacidade, receita contratada (contratos em vigor no mês do seletor), possível (capacidade × ticket médio real; sem contrato, a mensalidade base), potencial das vagas ociosas em R$ e %, recebida no mês (`classRevenue.ts`, mesmo critério do Saldo Realizado e do Relatórios), inadimplência "(12 meses)" sem mudar a regra e "N alunos sem contrato ativo". O mês do seletor subiu para o `Index`. Na escola de teste nenhuma turma mudou de status. eslint baixou para 256.
- ✅ **Card "Saúde das Turmas": barra de composição e selo de ocupação** (30/11, PR #74): a barra vale o potencial da turma (capacidade × ticket médio; sem contrato, mensalidade base) e tem três segmentos que sempre somam o potencial: recebido no mês limitado ao contratado (cor da marca), a receber = contratado − recebido (verde-claro) e vagas = potencial − contratado (cinza, fundo). Cores fixas; a cor da saúde fica só na faixa do topo e no selo. Abaixo: "X% do potencial da turma (R$ Y)" com X = recebido limitado ÷ potencial (o segmento escuro) e legenda Recebido · A receber · Vagas. Saiu o bloco "vagas ociosas". Selo "Ocupação baixa · N%" quando a ocupação é fator do status (limiares 80/60/40 de ocupação contra 5/15/30 de inadimplência, `isOccupancyStatusFactor`). Dívidas ligadas (seção de dívidas): limiares do badge a revisar com dados reais do Pensar; janela de inadimplência a unificar.
- ✅ **Fase 2a: corte de 1.000 linhas do Supabase** (30/11): a API devolvia no máximo 1.000 linhas por resposta, sem erro, e os KPIs do Dashboard, o gráfico de 6 meses, a inadimplência do card, os Relatórios e listas (Mensalidades, Serviços, Despesas, Contratos, Alunos, painel master, importação, rematrícula) ficavam com dados cortados (numa escola de teste a inadimplência de 12 meses e o Recebido do mês saíam bem distorcidos). Correção: `fetchAllRows` (paginação estável, erro propagado, teto explícito), filtro de data no servidor nos KPIs do mês (`dueOrPaidBetween`) e na inadimplência do card, contagens no servidor, guarda "Dados incompletos". Sem migration. **O PR #75 deve ser reavaliado com os números corrigidos antes do merge.**
- ✅ **Fase 2b: definições unificadas** (30/11): inadimplência única (`delinquency.ts`; Dashboard no mês, card e Relatórios em 3 meses móveis até o mês do seletor; "Sem histórico de cobrança" quando não há nada vencido; hoje em São Paulo); Rentabilidade segue o seletor de mês (novo seletor nos Relatórios); alunos só ativos no gráfico, na Rentabilidade e no rateio `per_student`; turma sem capacidade = "capacidade não definida" (sem 30, sem alerta, sem vagas), status "Sem dados" quando não há capacidade nem histórico; datas em America/Sao_Paulo; rótulo "salário atual" na comparação mensal e nos gráficos de 6 meses. A inadimplência alta de novembro numa escola de teste é efeito do dado (seed parado em meados de novembro, nenhuma paga num vencimento posterior), não da regra.
- ✅ **Catraca de contagem de testes no CI** (30/11): `tests` em `ci-baseline.json` (664); o CI falha se o número de testes executados cair, e baixar a linha num PR exige "Justificativa da linha de base de testes: ..." no corpo. Motivo: o PR #77 apagou sem querer os testes de `composeRevenueBar` e `isOccupancyStatusFactor` (restaurados no PR #78).
- **Card "Saúde das Turmas" no formato do mockup aprovado** (PR #75, mergeado em 01/12): borda de 5px na cor do status; cabeçalho só com nome, selo e professores; bloco principal "Recebido no mês" (R$ sem centavos) + barra + "X% do potencial da turma (R$ Y)" + legenda; linha "Alunos ativos N/capacidade"; etiquetas "Inadimplência X% · 3 meses" (>= 15%; janela única da fase 2b), "Ocupação baixa · N%" (< 60%), cada uma na cor do patamar que causa (âmbar Atenção, vermelho Crítico), "N alunos sem contrato ativo" (cinza) e "Sem histórico de cobrança" (cinza) quando não há nada vencido na janela e "Sem alertas" (verde-claro) quando nenhuma se aplica; turma sem capacidade mostra "capacidade não definida" (sem etiqueta de ocupação e sem vagas). Atualizado sobre a main da fase 2b em 30/11. Cortes numa fonte única (`OCCUPANCY_CUTS`, `DEFAULT_RATE_CUTS`, `classHealthAlerts` em `classHealth.ts`). Clique ou Enter/Espaço no card abre modal (foco preso, Esc, fechar de 44px) com contratada, recebida, potencial, vagas ociosas, inadimplência e link para `/relatorios?turma=<id>` (a Rentabilidade destaca e rola até a turma). Saíram do card: barra de ocupação, bloco "Alunos ativos / Receita contratada" com "possível", linha "Recebida no mês" e aviso de inadimplência com ícone.
- Item A (redirecionamento do domínio raiz com sessão): **corrigido em 30/11** (**PR #73 mergeado**, merge `f2f9c09`). Causa: o `HostGate` só via a URL da carga inicial e o `RootRoute` navegava para `/dashboard` do lado do cliente, deixando o app em `classcash.com.br/dashboard`. Agora o `RootRoute` com sessão em `classcash.com.br`/`www` faz redirect absoluto para `https://app.classcash.com.br/` (o app decide `/dashboard`, `/master` ou `/auth`; a sessão do domínio da LP não vale no do app, então pode pedir login) e o `HostRouteWatcher`, dentro do `BrowserRouter`, repete a regra do `HostGate` a cada mudança de rota. Pendentes: teste real do convite pelo PM; SMTP próprio no Auth; template do convite com `{{ .Data.school_name }}`.

## Onde estamos

| Frente | Situação | Produção |
|---|---|---|
| S1: auditoria financeira, `audit_logs`, LP | ✅ concluída | ✅ |
| S2: histórico, segmentos, segurança (senha + 2FA) | ✅ concluída (PRs #1–#5); QA da Fase 3 parcial | ✅ |
| S3: preferências de notificação (tela + dados) | ✅ concluída (PR #6) | ✅ migration `20261118120000` |
| S3, etapa 1: gerador diário de notificações | ✅ concluída (PR #7) | ✅ migrations `20261118150000` e `20261118160000`; job `generate-daily-notifications` ativo às 08:00 UTC (05:00 Brasília) |
| S3, etapa 2: sino, central preenchida, card "Precisa da sua atenção" | ✅ mergeada (PR #9, 2026-11-19); **QA visual no navegador pendente**; migration `20261119120000` (`renewed_count`) | ✅ |
| S4a: e-mail por evento (Resend, fila, job horário) | ✅ mergeada (PR #11); **envio desligado**; falta conta no Resend, segredo no Vault e domínio (Task 7) | ✅ migrations `20261119130000`–`130300` aplicadas; Edge Function `send-notification-emails` implantada; job horário ativo (sem o segredo do Vault a função responde 401: inofensivo) |
| S4c, etapa 1 (banco): rematrícula (`renewal_decisions`, `set_renewal_decision`, `renew_contracts`, `declined_count`) | ✅ mergeada (PR #13); matrizes contra o schema aplicado: renovação 68/68 e notificações 45/45 (2026-11-19) | ✅ 5 migrations aplicadas (`20261119135900` e `20261119140000`–`140300`); `types.ts` regenerado; `renewal_decisions` vazia (a interface é a Etapa 2) |
| S4c, etapa 2 (interface): página `/rematricula`, lote com prévia, texto do aviso | ✅ **mergeada** (PR #17, 2026-11-24, merge `d36efd8`; 225 testes, build verde); **QA no navegador feito em 24/11** na escola de teste (resultados em `QA_CHECKLIST.md`; dados do QA removidos, contagens de volta a 87/965/197/0). Transbordo a 375 px (página e prévia do lote) **corrigido** com `min-w-0` no layout e no diálogo e reverificado pelo usuário em claro e escuro (24/11). Financeiro testado pelo usuário (OK). Não testados na UI: aviso no sino, erro parcial do lote e renovar como master em outra escola (lacuna de matriz abaixo); professor não tem acesso ao produto; `supabase functions deploy send-notification-emails` **feito em 25/11** | ✅ front em produção (deploy da Vercel confirmado em 24/11); Edge Function com o texto novo implantada em 25/11 (envio continua desligado) |
| Dívida: revogar `TRUNCATE` de `anon`/`authenticated` | ✅ **mergeada** (PR #18, 24/11, merge `7cfdc6b`, depois do teste rápido do usuário no app); migration `20261123130000` **aplicada em 24/11** (`db push` com aval, dry-run antes mostrou só ela). Conferido em produção: 0 relações do `public` com TRUNCATE para `anon`/`authenticated` (antes 26 tabelas cada); SELECT/INSERT/UPDATE/DELETE iguais a antes (`anon` 26 tabelas em cada; `authenticated` SELECT 27, demais 26); default privileges do `postgres` sem TRUNCATE. | ✅ aplicada |
| Proteção de branch na `main` | ✅ **feita em 25/11** (regra do GitHub): PR obrigatório + check "Vercel" obrigatório; bypass list vazia. Testado: push direto recusado com GH013 ("Changes must be made through a pull request" e "Required status check Vercel is expected"); force push também recusado. Todo commit, inclusive de documentação, passa por PR. | ✅ |
| LP: blur no saldo do hero, sem selo do topo, sem depoimento | ✅ mergeada na `main` (commit `606257f`, branch `fix/lp-ajustes`) | deploy após o push da `main` |
| S4b: resumo diário por e-mail | ⬜ não iniciada (depende da S4a funcionando) | — |

Documentos de referência:
- Plano das sprints: `docs/PLANO_SPRINTS_NOV2026.md` (§3 tem as regras herdadas para o gerador e a S4).
- Spec do gerador e da etapa 2 (inclui o contrato dos RPCs que a UI vai consumir): `docs/superpowers/specs/2026-11-18-gerador-notificacoes-design.md`.
- Spec das preferências: `docs/superpowers/specs/2026-11-18-preferencias-notificacao-design.md`.
- Mockups: `docs/mockups/` (README explica cada tela).
- Histórico do que foi entregue: `CHANGELOG.md`. Roteiros de QA: `QA_CHECKLIST.md`.

## O que fazer em seguida (em ordem)

1. ✅ **S4c fechada em 25/11:** `functions deploy send-notification-emails` feito (texto novo do aviso de rematrícula) e caso do master em escola alheia na `renewal_matrix.sql` (seção 3, 82/82 verificações). Próximo da S4c: aprovar o desenho do endurecimento (`docs/superpowers/specs/2026-11-25-renew-contracts-endurecimento-design.md`) e implementar (casos na matriz primeiro, depois migration).
2. **QA pendente:** S3 etapa 2 (sino, central e card "Precisa da sua atenção"; roteiro em `QA_CHECKLIST.md`; o PR #9 foi mergeado sem esse QA); S2 Fase 3 (troca de senha, carência do admin, financeiro sem 2FA); S3 preferências (tela a 375 px; professor não entra mais: o papel não tem acesso ao produto).
   A 1ª execução real do gerador já foi conferida em 2026-11-19: `succeeded`, avisos `tuition_overdue` gerados na escola de teste.
3. **Dívidas e endurecimento** (detalhes na seção S4c abaixo): ~~`final_amount` do contrato sem arredondar~~ (resolvido no item I) e deadlock real do H4 sem teste; achados diferidos da S4c etapa 1; `enrollments` não atualizada pelo lote; remover o papel `teacher` (limpeza futura); monitorar falhas do job do gerador; erros antigos do `tsc` (`StudentForm.tsx`, `generate*.ts`; o build passa).
4. **Ligar a S4a** (Task 7 do plano `docs/superpowers/plans/2026-11-19-s4a-email-notificacoes.md`; o banco, a função e o job já estão em produção, falta só configuração). Passos do usuário:
   - ✅ Conta no Resend criada (25/11). **Pendentes:** domínio de envio e DNS. **As chaves (`RESEND_API_KEY`, `service_role_key`) nunca passam por chat nem por commit:** o usuário as cadastra direto no painel do Supabase (secrets da função e Vault).
   - Registrar o domínio de envio (DNS) e, depois de verificado, trocar `EMAIL_FROM`.
   - Secrets da Edge Function: `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_SENDING_ENABLED` (interruptor), `EMAIL_ALLOWLIST` (opcional, para a fase de teste) e `APP_URL` (opcional; padrão `https://class-cash-tan.vercel.app`).
   - ✅ Deploy de `send-notification-emails` com o texto novo da rematrícula feito em 25/11 (antes dele, conferido que a escola real não tinha preferências confirmadas, e-mail ligado nem fila de e-mail).
   - Gravar no Vault o segredo `service_role_key` com o **JWT legado service_role** (Supabase → Settings → API), **idêntico** ao `SUPABASE_SERVICE_ROLE_KEY` que a função recebe. A função compara o Bearer com essa variável; um valor diferente (por exemplo uma chave nova `sb_secret_…`) faz a função responder 401 em toda chamada.
   - Situação atual: a função e o job **já estão em produção**; falta o segredo do Vault (`service_role_key`) e os secrets da função. Ordem que resta: criar o segredo no Vault (a partir da próxima hora cheia o `net._http_response` deve mostrar a função respondendo `skipped: disabled` em vez de 401), definir `RESEND_API_KEY` e `EMAIL_FROM`, e só então ligar o interruptor (testar antes com `EMAIL_ALLOWLIST`).
   Consultas de monitoramento depois do lançamento:
   ```bash
   npx supabase@2.117.0 db query --linked "select status, count(*), max(updated_at) from public.email_outbox where reference_date >= current_date - 1 group by 1"
   npx supabase@2.117.0 db query --linked "select event, last_error, updated_at from public.email_outbox where status = 'failed' order by updated_at desc limit 10"
   npx supabase@2.117.0 db query --linked "select status, start_time from cron.job_run_details where jobid = (select jobid from cron.job where jobname='send-notification-emails') order by start_time desc limit 3"
   npx supabase@2.117.0 db query --linked "select status_code, content, created from net._http_response order by created desc limit 3"
   ```
   Atenção: `cron.job_run_details` só prova que a chamada HTTP foi disparada (`net.http_post` é assíncrono). Um 401 (chave errada) ou 404 (função não implantada) só aparece em `net._http_response`, a quarta consulta.
   - **Limitação da S4a resolvida (PR #16, 23/11):** a decisão foi a opção (b): o e-mail de um evento só liga se o aviso "no sistema" do mesmo evento estiver ligado (a tela amarra os interruptores e `save_notification_preferences` rejeita `email=true` com `in_app=false`).

## Plano de 25/11 (tudo via PR; escrita em produção só com autorização)

1. ✅ **Deploy da função** (25/11): `functions deploy send-notification-emails`.
2. ✅ **Caso novo na `renewal_matrix.sql`** (25/11): seção 3, master renovando/decidindo em escola de outro dono (dono = `u_admin`, perfil em outra escola), master sempre com `aal2`, nada vazando para a escola do perfil dele, e contraprova de auditoria na escola alheia. 82/82 contra o schema aplicado, `BEGIN … ROLLBACK`, nada persistiu.
3. ✅ **Bloco 3(b) fechado como seed** para Colegio Teste e Colégio Estrela (decisão do dono, 25/11). Evidência: a auditoria só começou em 13/11 e não tem nenhum `insert` dessas mensalidades; elas foram criadas em rajadas (abr–out) com vencimentos uniformes de fev a nov; os `update` registrados são do job das 03:00 UTC.
4. ✅ **Endurecimento de `renew_contracts` concluído e em produção (25/11):** desenho aprovado (`docs/superpowers/specs/2026-11-25-renew-contracts-endurecimento-design.md`: H1 teto de 25 mensalidades, confirmado nos dados de produção; H2 `overdue` não pode ser futuro, vencidas preservadas; H3 JSON malformado vira `INVALID_ITEM` com mensagem em português; H4 itens ordenados por `source_contract_id`; H5 teto de R$ 30.000 validado na prévia). PR #21 mergeado (`94b47f0`, deploy de produção `success`); migration `20261125120000_renew_contracts_hardening.sql` **aplicada** (`db push` com `--dry-run` antes e autorização; `migration list` alinhado). Matriz contra o schema aplicado, sem marcador: **111/111**; nenhuma escola de teste ficou no banco (contagens de escolas, contratos e auditoria iguais às de antes). Tela: `MAX_MONTHLY_AMOUNT` na prévia do lote e `INVALID_ITEM(S)` em `friendlyError.ts`.

## S5 (25/11): diagnósticos, sem código de produto

Regras desta rodada: Pensar só leitura; matrizes em `BEGIN … ROLLBACK`; migrations e deploys só com `--dry-run` e autorização; sem Co-Authored-By; merge só quando o PM pedir. **Nada foi escrito em produção nesta rodada.**

**Bloco 0.** PR #22 (STATUS) já estava mergeado (`faf923e`).

**Bloco 1 — sino e central com o master (decisão D4, documentada).** Diagnóstico pelo código e pelo banco:
- `NotificationBell`, o item **Notificações** da barra lateral e o card "Precisa da sua atenção" usam a mesma regra (`useShowNotifications` → `showNotificationsItem`): **somem** quando o master está sem escola (painel `/master`) **ou visualizando outra escola**; aparecem só na escola de casa. Escondido, o sino nem consulta o banco (o `useEffect` não dispara).
- **Não há vazamento de avisos entre escolas.** `list_notifications` e `mark_notifications_read` filtram por `n.user_id = auth.uid()` **e** `n.school_id = get_user_school_id()` (a escola do perfil); `school_id` nunca vem do cliente. Hoje os 3 avisos existentes são da Colegio Teste.
- **Inconsistência menor, não vazamento:** a rota `/notificacoes` **não tem o guard** que a página de preferências já tem (`isMasterViewingOtherSchool`). Quem digita a URL com o master visualizando outra escola vê os avisos **da escola de casa** sob o banner da escola visualizada. **Corrigido em 25/11** (PR do branch `fix/notificacoes-guard-master-outra-escola`): `Notifications.tsx` ganhou o mesmo guard das preferências (`profileReady` + `isMasterViewingOtherSchool`); com o master em outra escola mostra um aviso e **não consulta nada**; 4 testes novos (243 no total).
- Comportamento registrado no `CLAUDE.md` (convenções).

**Bloco 2 — item I (valor da mensalidade em três lugares), Fase 0.** Documento: `docs/DIAGNOSTICO_ITEM_I_VALOR_MENSALIDADE.md`. **Aguarda a decisão do PM (A, B ou C) antes de qualquer spec ou migration.** Números:
- Contrato diverge da base da turma ou do valor-base do aluno só em poucos contratos da escola de teste; **a escola real não tinha contratos**.
- **Escola real: alunos sem valor no cadastro, turmas com `monthly_fee`, sem contratos nem mensalidades.**
- Mensalidades com `amount` diferente do contrato: **todas são parcelas de renegociação** (esperado); nenhuma por arredondamento de 1 centavo; nenhum contrato com fração de centavo no `final_amount` (o caso de 3 casas decimais era latente).
- `contracts.final_amount` é lido em `generateTuitions.ts`, `Students.tsx`, `renew_contracts` e `auditFormat.ts`; sem views.
- **Correção de premissa:** a turma **já sugere** a mensalidade no `ContractForm` em contrato novo (commit `60d4ea2`).
- ✅ **Item I, opção A: CONCLUÍDO e em produção (25/11; PRs #27 a #32; `main` em `347b1c5`).** Contrato é a fonte única do valor. Spec: `docs/superpowers/specs/2026-11-25-item-i-contrato-fonte-unica-design.md`; plano: `docs/superpowers/plans/2026-11-25-item-i-contrato-fonte-unica.md`. **#27** spec aprovada (rótulos "Valor do contrato" x "Referência da turma (meio período)"; fallback restrito da importação). **#28 (banco):** `contracts.final_amount` passou a `round(monthly_amount * (1 - coalesce(discount,0)/100), 2)` via `ALTER COLUMN ... SET EXPRESSION`, migration `20261125130000` com guarda atômica (contagem, soma e hash linha a linha); **`db push` aplicado e conferido em produção em 25/11** (só ela, após `--dry-run`): antes e depois idênticos (contagem, soma e hash por escola iguais antes e depois; nenhuma com fração de centavo; nenhuma linha mudou de valor); `migration list` alinhado; matriz `renewal_matrix.sql` **118/118** sem o marcador e sem escola residual. **#29 (tela):** formulário do aluno sem campo de valor, bloco somente leitura (contrato vigente ou referência da turma), payload sem os campos legados, lista com contrato ou referência. **#30 e #32 (importação):** `valor_mensalidade` opcional; o fallback para o valor da turma só vale quando a turma tem **apenas** o valor de meio período; turma só integral, com dois valores, sem valor ou sem turma = erro de linha ("informe o valor"); a linha com erro não é importada e as válidas seguem; a prévia destaca "N linhas ignoradas" com o motivo de cada uma e o resultado final repete importados, ignorados e falhas de gravação. **#31:** docs e QA. As colunas `students.full_tuition_value/discount/final_tuition_value` **continuam no banco** (nunca gravadas nem exibidas; remoção fica para limpeza futura). **QA:** servidor em `BEGIN…ROLLBACK` (importação 11/11, sem resíduo) e QA no navegador feito pelo usuário; conferido em 25/11 que as contagens da escola de teste não mudaram e que `audit_logs` não tem eventos de importação, ou seja, nada a limpar. Sem escrita no Pensar.

**Bloco 3 — go-live do e-mail (sem enviar nada).** Documento: `docs/EMAIL_GO_LIVE.md` (secrets, job, freios, 9 consultas de monitoramento validadas, roteiro do primeiro teste, pendências do Pensar). Pontos-chave:
- Secrets da função (só nomes): `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_SENDING_ENABLED` (só `true` liga), `EMAIL_ALLOWLIST` (opcional, recomendada), `APP_URL` (opcional); automáticos: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. Vault: `service_role_key` (JWT legado, igual ao `SUPABASE_SERVICE_ROLE_KEY`). `reply-to`: secret opcional `EMAIL_REPLY_TO` (PR do branch `feature/email-reply-to`, **deploy da função pendente de autorização**); o rodapé já tem "Ajustar preferências"; **sem `List-Unsubscribe`** por decisão do PM.
- Job `send-notification-emails` ativo de hora em hora e **respondendo 401** até hoje (falta o segredo do Vault): esperado e inofensivo.
- Freios: interruptor global, allowlist, `confirmed_at` + e-mail ligado por evento (padrão desligado) + aviso do dia + a partir das 08:00 locais. **Não há freio por escola** (decisão pendente). Hoje, com o interruptor ligado e sem allowlist, sairia 1 e-mail, da Colegio Teste; nada do Pensar.
- **Escola real:** sem preferências confirmadas, sem avisos e **nenhum dado a notificar** (sem mensalidades, despesas nem contratos).
- **DECISÃO pendente:** só depois de o PM confirmar domínio verificado e secrets configurados, propor o dia e a ordem do primeiro envio.

**PORTÃO OBRIGATÓRIO do e-mail (decisão de 25/11).** Sem interruptor por escola agora. **Antes de remover a `EMAIL_ALLOWLIST` e de abrir o e-mail para todas as escolas** é obrigatório ter um freio por escola (por exemplo `schools.email_enabled` + condição no `claim_notification_emails` + caso na `notifications_matrix.sql`) ou equivalente aprovado pelo PM. Até lá a allowlist fica definida em todas as fases (detalhe em `docs/EMAIL_GO_LIVE.md`).

**Ensaio geral (25/11), relatório em `docs/ENSAIO_GERAL_2026-11-25.md`; matrizes `supabase/tests/ensaio_matrix.sql` (35/35) e `supabase/tests/reversao_matrix.sql` (18/18).** Reconciliação do dashboard: nenhuma divergência nas duas escolas de teste. Bloqueios antes do cadastro real do Pensar: categorias de despesa (a escola real não tinha nenhuma e só o admin cria), estornar baixa, propagar edição de valor do contrato e trava de contrato ativo sobreposto (blocos B, C e D do S6b). O campo `primary_segment` **não existe mais** (removido em 17/11 pela migration `20261117123000`); a nota antiga de "ajustar em Configurações" estava errada.

**ATUALIZAÇÃO 26/11 (fim do dia): migrations `20261126100000` a `20261126130000` APLICADAS em produção** (estorno, bolsista, propagar valor, sobreposição), conferidas; PRs #33 a #37, #39 a #44 mergeados; #38 fechado (descartado). **Abertos:** #45 (lacunas do ensaio), #46 (script de `final_amount` da Estrela: só dry-run, **aguarda autorização**), #47 (diagnóstico S6 blocos 0 a 3, aguarda DECISÕES: interruptor de e-mail por escola, Vault `service_role_key` criado pelo PM no painel, QA automatizável começando por GitHub Actions). O texto "Em PR, migrations NÃO aplicadas" abaixo está superado.

**S6b (26/11), correções do ensaio geral antes do cadastro real do Pensar.** **Em produção:** migration `20261126100000` (estorno de baixa + trava de baixa dupla) aplicada e conferida (matriz 38/38; `renewal_matrix` 118/118); blocos A, D (front), E e F1 mergeados; **limpeza da Colegio Teste executada** (script `supabase/scripts/limpeza_colegio_teste_2026-11-25.sql`: duplicatas canceladas, contratos encerrados, mensalidades abertas de contratos cancelados canceladas, `paid_date` limpo numa cancelada, pagas com `final_amount = 0` corrigidas, fixtures removidas; dashboard reconciliado, sem divergências). **Em PR, migrations NÃO aplicadas (cada uma exige dry-run + autorização):** #40 H bolsista (`20261126110000`), #41 B propagar valor (`20261126120000`, sobre o #40), #42 C2 sobreposição (`20261126130000`, sobre o #41); #43 F2 gráfico com serviços (sem migration). Ordem de aplicação: 110000, 120000, 130000, depois mergear #40, #41, #42, #43. **Descartado (decisão do PM, 26/11):** importação de pagamentos por planilha (#38 fechado sem merge); o histórico de 2026 do Pensar entra depois por carga assistida (script único com dry-run), em standby até o PM ter a planilha. **Regra:** nada é escrito no Colégio Pensar; a base dele é preenchida pelo PM com o owner e o financeiro (categorias de despesa e vínculo de professores são deles). Os Blocos 1 a 3 do S6 (interruptor de e-mail por escola, Vault, QA automatizável) seguem na fila.

**S6 (26/11, tarde).** Mergeados: #45 (lacunas do ensaio), #46 (script da Estrela, **executado**) e #47 (diagnóstico S6). **Em PR:** #49 interruptor de e-mail por escola (**migration `20261126140000` e Edge Function NÃO aplicadas/implantadas; aguardam autorização**; matriz 43/43; `EMAIL_SENDING_ENABLED` e secrets intocados), #50 checklist do go-live do e-mail (Vault adiado para o dia do go-live, feito pelo PM no painel), #51 CI Fase 1. Ordem do go-live do e-mail: `docs/EMAIL_GO_LIVE.md`, seção 6.

**ATUALIZAÇÃO 26/11 (noite): e-mail em produção na Colegio Teste e domínio novo.** **E-mail:** primeiro envio real às 20:00 UTC (200, `claimed:1, sent:1`, 0 falhas, 0 duplicidades; usuário de teste certo; só a Teste ligada; Estrela e Pensar desligadas). Job com segredo dedicado (`EMAIL_JOB_SECRET` e `email_job_secret`), modo saúde OK, `service_role_key` apagado do Vault. **Entregabilidade:** o primeiro e-mail caiu no spam na conta corporativa (SPF NONE, DKIM `amazonses.com`, DMARC FAIL); causa provável: Resend Forge ainda não roteia o domínio (só após reputação); reavaliar em alguns dias com os cabeçalhos de um e-mail novo e, se em 1 a 2 semanas não mudar, perguntar ao suporte do Resend; tracking do Resend desligado de propósito. **Domínio:** DNS de `classcash.com.br` na Vercel (`ns1/ns2.vercel-dns.com`); os registros do Resend (`CNAME send.avisos` e `rsend.avisos`, `TXT resend._domainkey.avisos`) e o DMARC (`_dmarc`, `p=none`) vivem na zona da **Vercel, não mais no Registro.br**: quem mexer em DNS usa a Vercel. App oficial: `https://app.classcash.com.br`; landing na raiz e no `www`; roteamento por host (#57) e CORS das 5 funções (#56) em produção; `APP_URL` e Site URL do Supabase no domínio novo. **Antes de ligar o Pensar:** decidir o tratamento da `EMAIL_ALLOWLIST` de 1 endereço (hoje bloqueia qualquer outro destinatário) e pedir ao financeiro e ao owner que adicionem `avisos@avisos.classcash.com.br` aos contatos. **Pendências do PM:** tornar "CI / checks" obrigatório na `main`; confirmar o redirecionamento do `www` para a raiz; conferir no Resend o valor do TXT `resend._domainkey.avisos`. Detalhes em `docs/EMAIL_GO_LIVE.md`, seção 8.

**Pendências abertas da S5:** (1) ~~item I: escolher A/B/C~~ (decidido: A; **concluído**, ver acima); (2) ~~guard de `/notificacoes`~~ (feito); freio por escola do e-mail: **decidido em 25/11 que não haverá agora**, ver o portão acima; (3) PM confirma domínio verificado e secrets do Resend; (4) `reply-to`/`List-Unsubscribe`, se desejados.

## Escolas em produção e regras de QA (25/11)

| Escola | O que é | Uso |
|---|---|---|
| **Colégio Pensar** | **Escola real da família: produção de verdade** e **piloto previsto do e-mail** | **Nenhuma escrita de QA** (lote, usuários de teste, edições). Só leitura de diagnóstico. |
| Colegio Teste | Escola de teste (seed; contém o usuário master e os de teste) | QA e matrizes |
| Colégio Estrela | Escola de teste (seed) | QA |

- **Matrizes SQL** escolhem personagens por consulta, mas sempre dentro de `BEGIN … ROLLBACK`, e **nunca** com `COMMIT` no Pensar. A `renewal_matrix.sql` usa o master, o admin e o financeiro da escola do perfil do master (hoje a Colegio Teste), então não toca usuários do Pensar.
- **Ordem do piloto de e-mail** (quando ligar a S4a): usuário do dono na Colegio Teste → Colégio Pensar → demais escolas. Antes de cada passo: conferir `notification_settings.confirmed_at` e as preferências de e-mail da escola (consulta acima), e usar `EMAIL_ALLOWLIST` na fase de teste.

## Decisões do PM de 19/11 (ordem de execução; parar entre os blocos para confirmação)

Regras gerais: **não ligar o envio de e-mail** (sem data; o checklist de go-live é o item 4 acima), **não fazer push sem avisar**, nada grava em produção sem autorização (`db push` só depois do `--dry-run`).

| Bloco | O que | Estado |
|---|---|---|
| 1. Git | Mergear o plano da etapa 2 e `fix/lp-ajustes` na `main`; listar o conteúdo dos arquivos soltos e propor destino (não decidir sozinho) | **Merges feitos.** Arquivos soltos **aguardando decisão** (abaixo) |
| 2. Preferências de notificação | O e-mail só liga se "No sistema" estiver ligado no mesmo evento: front desabilita o switch de e-mail e o desliga ao desligar o sistema (texto "o e-mail acompanha o aviso no sistema"); `save_notification_preferences` rejeita `email=true` com `in_app=false` (errcode mapeado em `friendlyError.ts`); caso novo na matriz SQL (`BEGIN…ROLLBACK`); Vitest da regra no catálogo; o gerador não muda; migration em arquivo, `db push` só com autorização | ✅ mergeado (PR #16; migration `20261123120000` aplicada). Resolveu a "limitação conhecida" da S4a |
| 3. Dívidas | (a) migration revogando `TRUNCATE` de `anon` e `authenticated` nas tabelas do `public`: listar antes os grants existentes e confirmar que nenhuma função `security definer` nem o PostgREST depende deles; (b) queries de `created_at`/`source` em `audit_logs` e do padrão de `due_date` para saber se as mensalidades vencidas da escola de teste são seed ou reais | (a) ✅ aplicada e mergeada (PR #18, 24/11); (b) ✅ fechado como seed (25/11) |
| 4. S4c etapa 2 | Executar as 7 tarefas do plano (subagentes com revisão por tarefa, se independentes); a Task 4 resolve o texto do aviso com `declined_count`. Ao final: CHANGELOG, resumo da etapa no formato dos anteriores e roteiro de QA manual com renovação em lote **só na Escola C**, incluindo financeiro, professor, master visualizando outra escola e 375 px | ✅ mergeada e em produção (PR #17, 24/11); deploy da função feito em 25/11 |

**Arquivos soltos da outra máquina (decidido em 23/11):** `docs/backups/` e `docs/designs/` estão no `.gitignore`; `RUBRICA_AVALIACAO.md` e `docs/RESUMO_SPRINT_S1_CLAUDE_PROJECT.md` não são commitados; os documentos de `docs/designs/` não entram no repositório (público).

## S4c — rematrícula

**Etapas 1 e 2 concluídas** (etapa 2 mergeada no PR #17 e em produção em 24/11, QA em `QA_CHECKLIST.md`); o `functions deploy send-notification-emails` foi feito em 25/11 (o texto novo do aviso já está na função). Spec em `docs/superpowers/`. Notas para a Etapa 2 (contrato do cliente com `renew_contracts`, `declined_count` no texto da notificação): seção "Notas para a Etapa 2" da spec.

Bug pré-existente achado na revisão final: `audit_trigger_fn` quebrava (23514) a primeira escrita manual numa conexão que antes tinha usado `set_config('app.audit_source', ..., true)`, porque o Postgres deixa `''` na configuração. Vale para TODAS as tabelas auditadas (inclui a falha latente depois de `insert_generated_tuitions` e dos RPCs de importação). Corrigido na migration `20261119135900_audit_source_nullif.sql` (um `nullif`).

Endurecimento (achados diferidos da etapa 1): **resolvido e aplicado em produção em 25/11 (PR #21)** (teto de 25 mensalidades, `overdue` futuro, JSON não numérico, ordenação contra deadlock, teto de `monthly_amount`, e os casos `class_id` nulo, tolerância de R$ 0,01 e arredondamento com desconto na matriz). Continuam abertos: `p_items` não-array já é tratado (`INVALID_ITEMS`) e testado; **prova de deadlock entre duas sessões não coberta** (não cabe numa transação com ROLLBACK). Lista original:
- Sem teto para o número de mensalidades por contrato em `renew_contracts` (cliente hostil poderia mandar centenas de linhas; sugestão: limitar a 25).
- `overdue` é aceito com vencimento futuro.
- Valores JSON não numéricos dão erro cru 22P02 em vez de `INVALID_ITEM`.
- Possível deadlock raro com dois lotes em ordem inversa (ordenar itens por `source_contract_id`).
- `monthly_amount` sem teto.
- A matriz não cobre: master admin em outra escola, `p_items` não-array, `class_id` nulo, borda da tolerância de R$ 0,01 e arredondamento com desconto.
- ✅ **Lacuna fechada (25/11): master renovando em escola alheia.** `renewal_matrix.sql`, seção 3 (casos 3a–3m): o master (sempre `aal2`) decide e renova em escola de outro dono; a gravação cai na escola do contrato, nada vaza para a escola do perfil dele (inclusive auditoria), `aal1` é bloqueado com `MFA_REQUIRED`, e o dono de outra escola sem ser master não ganha acesso. Os demais itens da lista acima continuam abertos e estão no documento de desenho.
- ✅ **Dívida resolvida em 25/11 (item I): `contracts.final_amount` agora é arredondado em 2 casas** (migration `20261125130000`, aplicada e conferida em produção; nenhuma linha mudou). Texto original da dívida, mantido como histórico: a coluna era `monthly_amount * (1 - discount/100)` sem `round` (333,33 com 10% = 299,997 no contrato contra 300,00 na mensalidade `numeric(10,2)`).
- **Dívida: o deadlock real do H4 não tem cobertura de teste.** A matriz (`BEGIN … ROLLBACK`, uma transação) prova só a ordenação determinística (casos 4k-4m): dois lotes simultâneos sobre os mesmos contratos precisam de **duas sessões commitando** para exercitar o travamento de linhas, e commitar dados de teste em produção está fora de questão. Para cobrir: Supabase local (Docker) com dois `psql` em paralelo, ou um teste de integração com duas conexões; o resultado esperado é que as duas terminem sem `40P01` (deadlock detected).
- **Dívida (não fazer agora): papel `teacher`.** Professor não tem acesso ao produto, e nenhum usuário tem esse papel em produção (`user_roles`, 24/11). Numa limpeza futura, avaliar remover o valor `teacher` do enum `app_role` (exige recriar o enum ou trocar o tipo da coluna; conferir antes funções, policies e o `types.ts` que o referenciam) e os ramos de rota e menu de professor: `allowedRoles` em `src/App.tsx`, `roles` em `src/components/layout/AppSidebar.tsx` e `AppRole`/`isTeacher` em `src/hooks/use-role.ts`.

Achado sobre `enrollments`: a S4c não a toca (só a importação a escreve). Promover aluno de turma no lote não a atualiza, e a contagem por turma do Dashboard usa `enrollments`.

## Dívidas técnicas abertas (registradas no S6b, 25/11; origem: ensaio geral)
Nada disso bloqueia o cadastro real do Pensar (os bloqueios viraram os blocos B, C, D e H do S6b); ficam para depois, em ordem aproximada de valor.
- **Categorias de despesa padrão para escolas novas.** Hoje a escola nasce com 0 categorias e só o admin cria; `category_id` é obrigatório em despesas e moldes. Propor um conjunto padrão (água, luz, internet, IPTU, aluguel, coordenação, manutenção, marketing, material didático, outros), criado na criação da escola e, por script com autorização, nas escolas existentes que estiverem sem categorias (o Pensar está).
- **Contrato de origem continua `active` depois de renovar.** Desenho atual (o sucessor é identificado por `renewed_from_id`), mas superconta a ocupação por turma na prévia do lote seguinte (`activeByClass` soma origem e sucessor) e deixa aluno com 2 contratos ativos. Opções: encerrar a origem ao renovar (novo estado ou `cancelled` sem cancelar mensalidades) ou excluir origens já renovadas da contagem de capacidade.
- **`enrollments` não é atualizada pelo lote de rematrícula.** O gráfico "alunos por turma" lê `enrollments` e já diverge dos contratos ativos em algumas turmas da escola de teste. Atualizar no `renew_contracts` (troca de turma) ou migrar o gráfico para contratos.
- **CHECKs no banco.** `contracts`: `discount` entre 0 e 100, `monthly_amount > 0` (bolsa é desconto de 100%, nunca valor 0), `end_date >= start_date`, `due_day` entre 1 e 28. O ensaio provou que o banco aceita desconto 120% (`final_amount` −200), valor 0 ou negativo, fim antes do início e vencimento 0 ou 45; o formulário trava só desconto e dia. Aplicar com backfill/dry-run (os dados atuais das 3 escolas passam).
- **Baixa dupla no banco.** Resolvida pelo bloco D (trigger `tuitions_guard_payment`) quando a migration `20261126100000` for aplicada; até lá o banco sobrescreve `paid_date`.
- **Gráfico de 6 meses x cartão "Receita Recebida".** O cartão soma serviços, o gráfico não. Decisão do PM (bloco F2).
- **Baixa em lote** (selecionar várias mensalidades e confirmar) fica como item pequeno futuro, só se a baixa individual virar dor real.
- **Cobrança, boleto, cartão e conciliação** ficam para uma versão avançada; a visão está guardada no Claude Project (`claude/ROADMAP_FUTURO_PAGAMENTOS.md`, não copiado para este repositório). A importação de pagamentos por planilha foi **descartada** (decisão do PM em 26/11); o histórico de 2026 do Pensar entrará depois por carga assistida (script único com dry-run), em standby até o PM ter a planilha.
- **Criação direta de contratos pela API sem barreira de sobreposição** (e sem CHECKs): aceito por ora; trigger/constraint depois da limpeza de dados (bloco C2 valida só formulário, importação e RPCs).
- **Revogar EXECUTE de `anon` nas funções `import_*` e `insert_generated_*`** (`import_contract`, `import_student`, `import_enrollment`, `import_teacher`, `insert_generated_tuitions`, `insert_generated_expenses`). Hoje têm `PUBLIC/anon/authenticated` por padrão (herdado do default do Supabase); cada uma já valida papel e 2FA por dentro, então não é brecha explorável, mas o `anon` não precisa de EXECUTE. Migration futura com dry-run e a `grants_matrix` estendida. Observado em 26/11 ao aplicar a C2.
- **`payment_method` nulo nas mensalidades pagas de seed da Estrela** (dado de seed; sem ação). O `final_amount` delas foi preenchido em 26/11 (script `estrela_final_amount_pagas_2026-11-26.sql`, executado só na Estrela: todas corrigidas, dashboard sem divergências, demais escolas intactas).
- **QA automatizável:** Fase 1 (GitHub Actions: vitest, tsc, eslint com catraca e build) em PR; **Fase 2** (Playwright de fumaça na Colegio Teste, com usuário de QA criado pelo PM e senha nos secrets do GitHub) e **Fase 3** (projeto Supabase de homologação para rodar as matrizes SQL em CI) ficam como próximos passos, não implementados. Marcar o check de CI como obrigatório na `main` é configuração do repositório (feita pelo PM).
- **Domínios (26/11, roteamento por host):** (1) **metadados da LP**: `index.html` ainda cita `class-cash-tan.vercel.app` em `og:url` e `og:image`, e a LP mostra o e-mail pessoal do PM como contato (`Landing.tsx`); trocar por domínio e contato do produto. (2) **Links de convite fixos na Vercel**: `invite-user` e `invite-school-owner` usam `redirectTo: https://class-cash-tan.vercel.app/auth` fixo (e o padrão de `APP_URL` do e-mail é o mesmo); funcionam, mas deveriam apontar para `app.classcash.com.br` quando o PM decidir. (3) **`www.classcash.com.br` sem resposta** (DNS ou certificado; diagnóstico de 26/11). Ver também: Supabase Auth, URL Configuration (Redirect URLs e Site URL precisam incluir `https://app.classcash.com.br`; conferência do PM no painel).
- **Revisar os limiares do badge de status do card "Saúde das Turmas" com dados reais do Pensar** (registrada em 30/11, não implementar sem decisão do PM). Os limiares (Excelente: ocupação >= 80% e inadimplência < 5%; Bom: >= 60% e < 15%; Atenção: >= 40% e < 30%; senão Crítico, em `classHealthStatus`, `src/lib/classHealth.ts`) vieram do código antigo e não foram calibrados: na escola de teste todas as turmas ficam Crítico (inadimplência muito alta, dado de seed). Quando a escola real tiver alguns meses de mensalidades, olhar a distribuição de ocupação e inadimplência por turma e ajustar os cortes (e decidir se a inadimplência usa a mesma janela da dívida abaixo).
- **Agregação dos indicadores em RPC (com revisão de segurança)** (registrada em 30/11, não implementar sem decisão do PM). A fase 2a resolveu o corte de 1.000 linhas no navegador com paginação (`fetchAllRows`) e filtro de data no servidor; o passo seguinte é calcular os agregados (Saldo, recebido, inadimplência, por turma) no banco e devolver só os números. Exigências: `SECURITY INVOKER` com RLS valendo (ou `SECURITY DEFINER` só com `assert_mfa_gate()` e checagem explícita de escola), **sem EXECUTE para `anon`**, `search_path` fixo (`set search_path = public, pg_temp`), testes por papel (owner, admin, financeiro, master em outra escola, `anon`) numa matriz SQL, e conferência de que o número da RPC é igual ao do código atual antes de trocar a tela.
- ✅ **Resolvida na fase 2b (30/11): janela de inadimplência unificada.** Definição única em `src/lib/delinquency.ts`; Dashboard no mês do seletor, card e Relatórios em 3 meses móveis até o mês do seletor. Texto original: **Unificar a janela de inadimplência entre Dashboard, card e Relatórios** (registrada em 30/11, não implementar sem decisão do PM). Hoje: o cartão "Inadimplência do Mês" do Dashboard usa as mensalidades com vencimento no mês do seletor e exclui canceladas e bolsas 100% (`calculateMonthlyDelinquency`); o card "Saúde das Turmas" usa os últimos 12 meses a partir de hoje, sem acompanhar o seletor (`computeClassDefaultRates`, rótulo "(12 meses)"); a Rentabilidade por Turma não mostra inadimplência. Decidir uma janela (mês do seletor, 12 meses até o fim do mês do seletor ou outra) e aplicar nas três telas por uma função única.
- **Backlog (não implementar agora): cabeçalho `List-Unsubscribe` nos e-mails de aviso** (decisão do PM, 27/11). Opção 1 (só o cabeçalho com o link de preferências, que exige login; ~meio dia): **pouco ganho** agora. Opção 2 (one-click, RFC 8058: endpoint público só POST com token assinado por usuário e escola, RPC que desliga o e-mail sem login, secret novo; ~2 a 3 dias): **só se o Gmail passar a exigir ou o volume crescer**. O spam atual é **reputação e alinhamento do domínio** (SPF NONE, DKIM `amazonses.com`, DMARC FAIL), não a falta do cabeçalho.
- **Convites derivados de `APP_URL` (PR de 27/11, ver o PR):** `invite-user` e `invite-school-owner` passam a usar `authRedirectUrl(APP_URL)` (lista de origens permitidas = a do CORS; fallback na Vercel; sempre `/auth`), e o padrão de `APP_URL` em `send-notification-emails/handler.ts` passou a ser `https://app.classcash.com.br`. Antes do deploy, o PM confirma que `https://app.classcash.com.br/auth` está nas Redirect URLs do Supabase Auth (mantendo a da Vercel).
- **Mensalidades da Teste pagas com `final_amount = 0` e `amount > 0`** (de abril/maio): contam R$ 0 no Realizado. Dado de teste antigo; corrigir com o escape `app.allow_paid_edit` depois do bloco D.

## Estado ao fim de 26/11 e identidade visual (para desenhar os e-mails)
- **Em produção:** e-mail de aviso ligado só na Colegio Teste (Pensar e Estrela com `email_enabled=false`); função `send-notification-emails` com o layout centralizado (#59); job horário respondendo 200 (disparo das 20:00 UTC: `claimed:1, sent:1, failed:0`, 17:00 locais, sem duplicidade).
- **PR aberto:** #60 (convites derivados de `APP_URL`), **sem merge e sem deploy**. Antes do deploy, o PM confere no Supabase Auth as Redirect URLs (`https://app.classcash.com.br/auth`, mantendo a da Vercel). Roteiro de teste na descrição do PR.
- **Identidade visual (levantamento somente leitura):**
  - Primária teal `173 64% 26%` (hex **#186E64**, o do favicon); destaque terracota `21 66% 40%` (moderação); texto `222.2 84% 4.9%`; muted `215.4 16.3% 46.9%`; borda `214.3 31.8% 91.4%`; sucesso `142 71% 45%`, atenção `38 92% 50%`, atraso `0 73% 57%`, pendente `210 100% 56%`. Fonte: pilha padrão do Tailwind (nada carregado); logo e og-image em Arial. Raio base 12px (`--radius: 0.75rem`), cartão `shadow-sm`, botão `rounded-md`.
  - Logo: quadrado arredondado teal com "$" branco (`public/favicon.svg`), só ícone, sem versão escura.
  - Tom: direto, "sua escola", frases curtas (ex.: "Saiba quanto sua escola realmente ganha, turma por turma."; botões "Conversar com a gente", "Ver cobranças").
  - O e-mail atual é todo cinza zinc (`#18181b` no botão, `#f4f4f5` de fundo, Arial) e **não usa a marca**.
- **Dívidas novas:** `public/og-image.png` **não existe** (o `index.html` o referencia; o SVG não serve de preview social); falta um **PNG do logo** em URL pública para o cabeçalho dos e-mails (Gmail/Outlook não renderizam SVG com segurança). `List-Unsubscribe` segue em backlog (ver acima).

## Domínio único do app e convites (27/11)
- **Causa do convite travado em "Enviando":** o app foi aberto em `classcash.com.br/equipe`; essa origem não está no CORS das Edge Functions (de propósito), o navegador bloqueou o POST e o front, sem `catch`, ficou parado.
- **Regra:** em `classcash.com.br` e `www.classcash.com.br`, só `/`, `/privacidade` e `/termos` ficam na LP; qualquer outra rota vai para `https://app.classcash.com.br` com o mesmo caminho, query e hash (`HostGate`, `appRedirectTarget` em `src/lib/hostRouting.ts`). Previews, localhost e os hosts do app não mudam. `classcash.com.br` **não** entra no CORS.
- **Chamadas às funções:** `src/lib/edgeFunctionCall.ts` (timeout de 30 s e erro de rede com mensagem em português); `invite-user` e `invite-school-owner` registram a chegada (método e origem), o início e o resultado do `inviteUserByEmail` (status, duração, só o domínio do e-mail), esperam no máximo 20 s e respondem 504 `invite_timeout`.
- **Ainda aberto:** o SMTP padrão do Auth (limite baixo e só para membros da organização): configurar SMTP próprio (Resend) em Authentication, SMTP Settings.

## Setup em outra máquina

```bash
git clone https://github.com/matheusgoca/class-cash.git   # ou git pull, se já tiver
cd class-cash
npm install
```

1. **`.env`** (fora do git de propósito; copiar da outra máquina ou do painel do Supabase → Settings → API):
   ```
   VITE_SUPABASE_URL=https://rzkguvbdyaukfzgolpqi.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=<chave anon/publishable do projeto>
   ```
2. **Supabase CLI** (não precisa instalar globalmente; o projeto usa a versão fixa via `npx`):
   ```bash
   npx supabase@2.117.0 login
   npx supabase@2.117.0 link --project-ref rzkguvbdyaukfzgolpqi
   npx supabase@2.117.0 migration list --linked   # deve mostrar todas aplicadas até 20261118160000
   ```
3. `npm run dev` (porta 8080), `npx vitest run` (112 testes), `npm run build`.

## Armadilhas já conhecidas (produção)

- **Drift de schema:** `update_updated_at_column()` **não existe** em produção — triggers usam `public.set_updated_at()`. `uuid_generate_v4()` **não está no search_path do `db push`** — usar `gen_random_uuid()` (padrão de todas as tabelas).
- **Matrizes SQL** (`supabase/tests/*.sql`) rodam contra produção dentro de `BEGIN … ROLLBACK` — nunca remover o `rollback;`. Não rodar `notifications_matrix.sql` perto das 08:00 UTC (travaria o job real).
- Saída do `db query --linked` é JSON precedido de linhas de log; parsear a partir do primeiro `{`.
- Escrita em produção (`db push`, DML, deploy de Edge Function) só com autorização explícita, mostrando o `--dry-run` antes.
- Recarregar a página perde a escola que o master está visualizando (volta ao `/master`) — comportamento antigo; navegar pela interface.
- Master admin precisa de 2FA sempre (Fase 3). Recuperação do master: remover o fator no painel do Supabase (ver `CLAUDE.md`).

## Endurecimento de RLS e remoção de membros (27/11)

- Migration `20261127200000`: triggers em `profiles` e `user_roles` (o cliente não altera `is_master_admin`, `user_id` nem `school_id` já definido; o owner não perde o admin; a escola não fica sem admin). Não afetam service role, funções `SECURITY DEFINER` nem cascatas. Reversão: `docs/db/reversao_endurecimento_rls_profiles_user_roles.sql`.
- Migration `20261127210000`: o admin vê perfis e papéis dos colegas da própria escola (tela Equipe), sem o perfil master e respeitando o gate de 2FA. Reversão: `docs/db/reversao_equipe_rls_admin_ve_colegas.sql`.
- `remove-user`: a autorização usa a escola do perfil do alvo (`supabase/functions/remove-user/authz.ts`), nega alvo master, owner, o próprio usuário e o último admin, e exige aal2 quando a escola exige 2FA.
- Matrizes: `supabase/tests/hardening_profiles_roles_matrix.sql` e `supabase/tests/equipe_rls_matrix.sql`; snapshot das políticas anteriores em `docs/db/`. Dívida: o histórico de migrations não reflete as políticas RLS das demais tabelas (drift).

## Endurecimento de grants, validações de escola e auditoria (27/11, rodada 3)

- Migration `20261128100000`: permissões de EXECUTE das funções `SECURITY DEFINER` do schema `public` (anon/public só onde as políticas de RLS precisam), validação de escola em `import_enrollment`, `created_by` da renegociação derivado de `auth.uid()`, auditoria de `profiles` em `audit_logs` e políticas de `invitations` restritas ao admin da escola (ou master). Reversão: `docs/db/reversao_rodada3.sql`.
- Migration `20261128110000`: permissões padrão de funções novas criadas pelo `postgres` (sem EXECUTE para public/anon; authenticated e service_role mantidos). Reversão: `docs/db/reversao_default_privileges_funcoes.sql`. **Função nova que precise ser chamada sem login deve receber o `grant` explícito na migration que a cria.**
- Matrizes: `supabase/tests/rodada3_matrix.sql` e `supabase/tests/default_privileges_matrix.sql` (BEGIN/ROLLBACK).
