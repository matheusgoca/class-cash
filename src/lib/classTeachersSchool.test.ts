import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";

// O vínculo professor–turma é gravado com a escola da turma. Estes testes quebram se a última definição de
// save_class_with_teachers deixar de gravá-la, ou se o app passar a escrever na tabela por fora da função. O comportamento em si é conferido em
// supabase/tests/vinculo_professor_turma_matrix.sql.

const root = resolve(__dirname, "../..");
const clean = (sql: string) => sql.replace(/\r\n/g, "\n").replace(/--[^\n]*/g, "").toLowerCase();
const migrations = readdirSync(join(root, "supabase/migrations"))
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => ({ file: f, sql: clean(readFileSync(join(root, "supabase/migrations", f), "utf-8")) }));

/** Corpo da última definição de save_class_with_teachers nas migrations. */
function latestDefinition(): string {
  const start = /create or replace function (public\.)?save_class_with_teachers\s*\(/;
  const last = [...migrations].reverse().find((m) => start.test(m.sql));
  if (!last) throw new Error("save_class_with_teachers não encontrada nas migrations");
  const from = last.sql.slice(last.sql.search(start));
  const [, tag] = /as (\$\w*\$)/.exec(from) ?? [];
  const open = from.indexOf(tag) + tag.length;
  return from.slice(open, from.indexOf(tag, open));
}

describe("save_class_with_teachers grava a escola do vínculo", () => {
  const body = latestDefinition();
  const insert = /insert into (public\.)?class_teachers\s*\(([^)]*)\)([\s\S]*?);/.exec(body);

  it("o insert inclui school_id", () => {
    expect(insert?.[2]).toContain("school_id");
  });

  it("a escola vem da turma gravada, não do parâmetro do cliente", () => {
    expect(body.match(/returning id, school_id into v_class_id, v_school_id/g)).toHaveLength(2); // criar e editar
    expect(insert?.[3]).toContain("v_school_id");
    expect(insert?.[3]).not.toContain("p_school_id");
  });

  it("mantém a conferência de escola e papel e o gate de 2FA", () => {
    expect(body).toContain("perform public.assert_mfa_gate()");
    expect(body).toContain("p_school_id = public.get_user_school_id()");
    expect(body).toContain("in ('admin', 'financial')");
    expect(body).toContain("where id = p_class_id and school_id = p_school_id");
  });
});

describe("nenhum outro caminho grava class_teachers sem escola", () => {
  it("o app só escreve pela função (nenhum insert, upsert ou update direto)", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : [],
      );
    const writers = [...walk(join(root, "src")), ...walk(join(root, "supabase/functions"))].filter((f) =>
      /from\(\s*['"`]class_teachers['"`]\s*\)\s*\.\s*(insert|upsert|update)/.test(readFileSync(f, "utf-8")),
    );
    expect(writers).toEqual([]);
  });
});
