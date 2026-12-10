-- Só leitura: por escola (sem nomes), vínculos sem escola ou com escola diferente da turma. Tudo deve dar zero.
select 'escola ' || dense_rank() over (order by s.created_at, s.id) as escola,
       count(ct.id) as vinculos,
       count(ct.id) filter (where ct.school_id is null) as sem_escola,
       count(ct.id) filter (where ct.school_id <> c.school_id) as diferente_da_turma,
       count(ct.id) filter (where t.school_id is distinct from c.school_id) as professor_de_outra_escola
  from public.schools s
  left join public.classes c on c.school_id = s.id
  left join public.class_teachers ct on ct.class_id = c.id
  left join public.teachers t on t.id = ct.teacher_id
 group by s.id, s.created_at
 order by 1;
