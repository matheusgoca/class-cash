-- Preenche class_teachers.school_id vazio com a escola da turma. Rodar DEPOIS da migration 20261211120000.
-- Trava: só grava se forem exatamente os 3 vínculos esperados; caso contrário aborta sem alterar nada.
-- Conferir antes e depois com docs/db/checagem_vinculos_professor_turma.sql.
do $$
declare n integer;
begin
  perform set_config('app.audit_source', 'generated', true);
  update public.class_teachers ct
     set school_id = c.school_id
    from public.classes c
   where c.id = ct.class_id and ct.school_id is null and c.school_id is not null;
  get diagnostics n = row_count;
  if n <> 3 then
    raise exception 'Esperados 3 vínculos sem escola, encontrados %. Nada foi alterado.', n;
  end if;
end $$;
