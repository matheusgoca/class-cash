# Seed das escolas de teste

Gerador determinístico de dados operacionais **só para as duas escolas de teste** (Colégio Estrela e Colegio Teste).
A trava (`schools.mjs`) recusa qualquer outro id antes de ler o perfil ou montar SQL, e o SQL confere de novo id e
nome no início da transação. A escola real nunca é tocada.

**O perfil de volumes de cada escola não fica no repositório.** Ele é um JSON local, fora do Git
(sugestão: `~/class-cash-local/seed/<escola>.json`). Os formatos estão nos testes (`seed.test.mjs`, perfil sintético).
Nos cenários de atraso, `rotatingPerMonth` aceita um número (devedores novos em cada mês da janela de 3 meses) ou uma
lista por mês, do mais antigo ao mais recente (ex.: `[3, 2, 3]`). No modo `update`, o pagamento de cada linha é sorteado
a partir do id dela: mudar o cenário de uma turma não altera as outras.

## Modos

| Modo do perfil | O que faz |
|---|---|
| `rebuild` | Apaga os dados operacionais da escola (alunos, turmas, professores, vínculos, matrículas, contratos, mensalidades, renegociações, serviços, despesas e moldes, avisos, fila de e-mail, decisões de rematrícula) e recria tudo a partir do perfil. Preserva a escola, usuários, convites, categorias de despesa e `audit_logs`. |
| `update` | Mantém turmas, alunos, contratos e ids; só resolve mensalidades, despesas e cobranças de serviço vencidas em aberto, conforme o cenário de cada turma. O futuro fica pendente. |

## Como rodar

```bash
# 1. backup local (fora do Git), só leitura
node scripts/seed/backup.mjs --school <id>

# 2. dry-run: roda tudo no banco e desfaz no fim; imprime turmas, status, indicadores, auditoria e tamanho do SQL
node scripts/seed/seed.mjs --school <id> --profile ~/class-cash-local/seed/<escola>.json

# 3. aplicar (só depois de conferir o dry-run)
node scripts/seed/seed.mjs --school <id> --profile ~/class-cash-local/seed/<escola>.json --apply

# restauração do backup: dry-run por padrão, --apply para efetivar
node scripts/seed/restore.mjs --file ~/class-cash-local/backups/<arquivo>.json
```

Antes de `--apply`: o e-mail da escola precisa estar **desligado** no painel master (o SQL aborta se estiver ligado;
o seed nunca mexe no interruptor). Rode fora da janela dos jobs (03:00 e 08:00 UTC).

Toda execução roda numa transação só. Qualquer verificação que falhar desfaz tudo: `final_amount` do contrato,
contratos ativos sobrepostos (`contract_overlaps`), bolsista paga com `bolsa`, nenhuma pendente vencida, contagens e
somas por turma, status de cada turma (regras do card) igual ao do perfil, e checksums das linhas de todas as outras
escolas iguais antes e depois. A auditoria das linhas fica com origem `import`.

## Avançar o tempo

Os dados envelhecem: a cada dia que passa, mensalidades pendentes vencem e o job da madrugada as marca como vencidas,
e os indicadores do Dashboard se afastam do cenário planejado. Para "avançar o tempo":

1. Desligue o e-mail da escola no painel master.
2. Faça um backup (`backup.mjs`).
3. Rode o seed de novo com a data de hoje: `--today AAAA-MM-DD` (padrão: hoje em São Paulo; data futura é recusada).
   - `rebuild` zera e refaz a escola: a janela de 3 meses do cenário anda junto com a data, então o status de cada
     turma continua o do perfil, os meses que passaram ficam resolvidos e o mês corrente fica pendente.
   - `update` resolve o que venceu desde a última execução, conforme o cenário de cada turma.
4. Confira o dry-run, aplique com `--apply` e religue o e-mail.

**Recomendação:** repetir a cada duas semanas, para o Dashboard das escolas de teste continuar realista.
Se o ano letivo do perfil acabar (`year.end`), atualize as datas do perfil antes de rodar.
