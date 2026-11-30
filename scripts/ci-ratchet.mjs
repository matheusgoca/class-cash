// Catraca de qualidade para o CI (S6, bloco 3, fase 1; testes desde 30/11/2026).
// O projeto tem dívida antiga em tipos e lint (ver ci-baseline.json). O CI não bloqueia pela dívida que já existe, mas FALHA se
// qualquer PR a aumentar. Quando alguém reduz a dívida, o PR deve baixar o número no ci-baseline.json (o script avisa).
// Testes: o número de testes executados não pode cair abaixo de "tests"; baixar "tests" num PR exige a linha
// "Justificativa da linha de base de testes: ..." no corpo do PR (modo baseline-guard).
// Uso:
//   node scripts/ci-ratchet.mjs tsc | eslint
//   node scripts/ci-ratchet.mjs tests [relatorio-vitest.json]   (sem arquivo, roda o vitest)
//   node scripts/ci-ratchet.mjs baseline-guard <ci-baseline.json da branch de destino>   (corpo do PR em PR_BODY)
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countExecutedTests, checkTestCount, checkBaselineChange } from './ci-ratchet-lib.mjs';

const kind = process.argv[2];
const baseline = JSON.parse(readFileSync(new URL('../ci-baseline.json', import.meta.url), 'utf8'));
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(args) {
  const r = spawnSync(npx, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, shell: process.platform === 'win32' });
  return { out: (r.stdout ?? '') + (r.stderr ?? ''), status: r.status };
}

function finish({ ok, message }) {
  (ok ? console.log : console.error)(message);
  process.exit(ok ? 0 : 1);
}

if (kind === 'tests') {
  let reportPath = process.argv[3];
  if (!reportPath) {
    reportPath = join(mkdtempSync(join(tmpdir(), 'vitest-')), 'report.json');
    run(['vitest', 'run', '--reporter=json', `--outputFile=${reportPath}`]);
  }
  let current;
  try {
    current = countExecutedTests(JSON.parse(readFileSync(reportPath, 'utf8')));
  } catch (e) {
    console.error(`Não foi possível ler o relatório do vitest (${reportPath}): ${e.message}`);
    process.exit(2);
  }
  finish(checkTestCount(current, baseline.tests));
}

if (kind === 'baseline-guard') {
  const basePath = process.argv[3];
  let base = {};
  try {
    base = JSON.parse(readFileSync(basePath, 'utf8'));
  } catch {
    console.log('ci-baseline.json da branch de destino não encontrado: nada a comparar.');
    process.exit(0);
  }
  finish(checkBaselineChange(base, baseline, process.env.PR_BODY));
}

let current;
if (kind === 'tsc') {
  const { out } = run(['tsc', '--noEmit', '-p', 'tsconfig.app.json']);
  current = (out.match(/error TS\d+/g) ?? []).length;
} else if (kind === 'eslint') {
  const { out } = run(['eslint', '.', '--format', 'json']);
  try {
    current = JSON.parse(out.slice(out.indexOf('['))).reduce((n, f) => n + f.errorCount, 0);
  } catch {
    console.error('Não foi possível ler a saída do eslint:\n' + out.slice(0, 2000));
    process.exit(2);
  }
} else {
  console.error('Uso: node scripts/ci-ratchet.mjs tsc | eslint | tests [relatorio.json] | baseline-guard <ci-baseline-base.json>');
  process.exit(2);
}

const allowed = baseline[kind];
console.log(`${kind}: ${current} erro(s); linha de base: ${allowed}`);
if (current > allowed) {
  console.error(`FALHOU: ${kind} piorou (${current} > ${allowed}). Corrija os erros novos; a dívida antiga não bloqueia, mas não pode crescer.`);
  process.exit(1);
}
if (current < allowed) {
  console.log(`Melhorou! Baixe "${kind}" para ${current} em ci-baseline.json neste PR para travar o ganho.`);
}
