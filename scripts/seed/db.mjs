// Execução via `npx supabase db query --linked -f <arquivo>`. O arquivo SQL fica numa pasta temporária fora do repositório.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = ["supabase@2.117.0", "db", "query", "--linked"];

/** Extrai a mensagem de erro do Postgres da saída do CLI (o erro vem como JSON dentro de JSON). */
export function extractPgError(output) {
  const line = output.split("\n").find((l) => l.trim().startsWith('{"_tag":"Error"'));
  if (!line) return null;
  const outer = JSON.parse(line).error?.message ?? "";
  const i = outer.indexOf("{");
  try {
    return JSON.parse(outer.slice(i)).message ?? outer;
  } catch {
    return outer;
  }
}

/** Relatório do dry-run: vem no RAISE final (que também desfaz a transação). */
export function extractDryRunReport(pgMessage) {
  const m = /SEED_DRYRUN_REPORT (\{[\s\S]*\})\s*(\nCONTEXT|$)/.exec(pgMessage ?? "");
  return m ? JSON.parse(m[1]) : null;
}

export function runSql(sql, { label = "seed" } = {}) {
  const dir = join(tmpdir(), "class-cash-seed");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${label}-${process.pid}-${Date.now()}.sql`);
  writeFileSync(file, sql, { mode: 0o600 });
  const started = Date.now();
  try {
    const r = spawnSync("npx", [...CLI, "-f", file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
    const ms = Date.now() - started;
    if (r.status === 0) {
      const start = out.indexOf("{");
      const end = out.lastIndexOf("}");
      const parsed = JSON.parse(out.slice(start, end + 1));
      return { ok: true, rows: parsed.rows ?? parsed, ms };
    }
    return { ok: false, error: extractPgError(out) ?? out.trim().slice(0, 4000), ms };
  } finally {
    rmSync(file, { force: true });
  }
}
