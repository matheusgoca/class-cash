import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useSchool } from '@/contexts/SchoolContext';
import { getGradeGroupsForSegments } from '@/lib/segments';

const CAPACITY_LIMIT = 50;

// Texto no formulário; vazio = capacidade não definida (grava null, sem valor inventado).
const capacityField = z.string().superRefine((raw, ctx) => {
  const v = raw.trim();
  if (v === '') return;
  if (!/^[0-9]+$/.test(v) || Number(v) === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A capacidade precisa ser um número inteiro maior que zero.' });
  } else if (Number(v) > CAPACITY_LIMIT) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `A capacidade máxima é ${CAPACITY_LIMIT}. Deixe em branco se não houver limite definido.` });
  }
});

const classSchema = z.object({
  name:                 z.string().min(2, 'Nome da turma deve ter pelo menos 2 caracteres'),
  grade:                z.string().nullable(),
  description:          z.string().optional(),
  max_capacity:         capacityField,
  monthly_fee:          z.number().min(0).optional(),
  monthly_fee_integral: z.number().min(0).optional(),
  color:                z.string().min(1, 'Cor é obrigatória'),
  teacher_ids:          z.array(z.string()),
  teacher_hours:        z.record(z.string(), z.number().nullable()),
});

type ClassFormData = z.infer<typeof classSchema>;
export type ClassSubmitData = Omit<ClassFormData, 'max_capacity'> & { max_capacity: number | null };

interface ClassFormProps {
  classData?: any;
  onSubmit: (data: ClassSubmitData) => Promise<void>;
  onCancel: () => void;
  teachers: any[];
  isLoading?: boolean;
}

const OTHER_GRADE = '__other__';

const CLASS_COLORS = [
  { value: '#3B82F6', label: 'Azul' },
  { value: '#10B981', label: 'Verde' },
  { value: '#F59E0B', label: 'Amarelo' },
  { value: '#EF4444', label: 'Vermelho' },
  { value: '#8B5CF6', label: 'Roxo' },
  { value: '#F97316', label: 'Laranja' },
  { value: '#06B6D4', label: 'Ciano' },
  { value: '#84CC16', label: 'Lima' },
];

export const ClassForm: React.FC<ClassFormProps> = ({
  classData, onSubmit, onCancel, teachers, isLoading,
}) => {
  // Pre-populate teacher_ids/teacher_hours from class_teachers join
  const existingTeacherIds: string[] = (classData?.class_teachers ?? [])
    .map((ct: any) => ct.teacher_id ?? ct.teachers?.id)
    .filter(Boolean);
  const existingTeacherHours: Record<string, number | null> = Object.fromEntries(
    (classData?.class_teachers ?? [])
      .map((ct: any) => [ct.teacher_id ?? ct.teachers?.id, ct.weekly_hours ?? null])
      .filter(([id]: [string | undefined]) => Boolean(id))
  );

  const form = useForm<ClassFormData>({
    resolver: zodResolver(classSchema),
    defaultValues: {
      name:         classData?.name        ?? '',
      grade:        classData?.grade       ?? null,
      description:  classData?.description ?? '',
      max_capacity: String(classData?.max_capacity ?? ''),
      monthly_fee:  classData?.monthly_fee  ?? undefined,
      monthly_fee_integral: classData?.monthly_fee_integral ?? undefined,
      color:        classData?.color        ?? '#3B82F6',
      teacher_ids:  existingTeacherIds,
      teacher_hours: existingTeacherHours,
    },
  });

  // Bug 2: reset form when classData changes (editing different record)
  useEffect(() => {
    if (classData) {
      const teacherIds: string[] = (classData.class_teachers ?? [])
        .map((ct: any) => ct.teacher_id ?? ct.teachers?.id)
        .filter(Boolean);
      const teacherHours: Record<string, number | null> = Object.fromEntries(
        (classData.class_teachers ?? [])
          .map((ct: any) => [ct.teacher_id ?? ct.teachers?.id, ct.weekly_hours ?? null])
          .filter(([id]: [string | undefined]) => Boolean(id))
      );
      form.reset({
        name:         classData.name        ?? '',
        grade:        classData.grade       ?? null,
        description:  classData.description ?? '',
        max_capacity: String(classData.max_capacity ?? ''),
        monthly_fee:  classData.monthly_fee  ?? undefined,
        monthly_fee_integral: classData.monthly_fee_integral ?? undefined,
        color:        classData.color        ?? '#3B82F6',
        teacher_ids:  teacherIds,
        teacher_hours: teacherHours,
      });
    }
  }, [classData?.id]);

  const selectedTeachers = form.watch('teacher_ids');

  const toggleTeacher = (id: string) => {
    const current = form.getValues('teacher_ids');
    form.setValue(
      'teacher_ids',
      current.includes(id) ? current.filter(t => t !== id) : [...current, id],
    );
  };

  const { school } = useSchool();
  const gradeGroups = getGradeGroupsForSegments(school?.segments);
  const knownGrades = new Set(gradeGroups.flatMap(g => g.grades));
  // Turma existente com série fora dos grupos atuais (segmento removido
  // depois, ou editada manualmente antes desta sprint) continua mostrando o
  // valor salvo, sem forçar o usuário a trocar.
  const [customGradeMode, setCustomGradeMode] = useState(
    () => !!classData?.grade && !knownGrades.has(classData.grade),
  );

  return (
    <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{classData ? 'Editar Turma' : 'Nova Turma'}</DialogTitle>
      </DialogHeader>

      <Form {...form}>
        <form onSubmit={form.handleSubmit((data) => onSubmit({ ...data, max_capacity: data.max_capacity.trim() === '' ? null : Number(data.max_capacity) }))} className="space-y-4">

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem className="sm:col-span-2">
                <FormLabel>Nome da Turma <span className="text-destructive">*</span></FormLabel>
                <FormControl><Input placeholder="Ex: 1º Ano A" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="grade" render={({ field }) => (
              <FormItem>
                <FormLabel>Série/Ano</FormLabel>
                {customGradeMode ? (
                  <div className="flex gap-2">
                    <FormControl>
                      <Input
                        placeholder="Digite a série"
                        value={field.value ?? ''}
                        onChange={e => field.onChange(e.target.value)}
                      />
                    </FormControl>
                    <Button type="button" variant="outline" size="sm" onClick={() => { setCustomGradeMode(false); field.onChange(null); }}>
                      Escolher da lista
                    </Button>
                  </div>
                ) : (
                  <Select
                    onValueChange={(v) => {
                      if (v === OTHER_GRADE) {
                        setCustomGradeMode(true);
                        field.onChange('');
                      } else {
                        field.onChange(v);
                      }
                    }}
                    value={field.value ?? undefined}
                  >
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {field.value && !knownGrades.has(field.value) && (
                        <SelectGroup>
                          <SelectLabel>Série atual</SelectLabel>
                          <SelectItem value={field.value}>{field.value}</SelectItem>
                        </SelectGroup>
                      )}
                      {gradeGroups.map(group => (
                        <SelectGroup key={group.label}>
                          <SelectLabel>{group.label}</SelectLabel>
                          {group.grades.map(g => (
                            <SelectItem key={g} value={g}>{g}</SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                      <SelectItem value={OTHER_GRADE}>Outra série (digitar)</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="color" render={({ field }) => (
              <FormItem>
                <FormLabel>Cor <span className="text-destructive">*</span></FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue>
                        {field.value && (
                          <div className="flex items-center gap-2">
                            <div className="w-4 h-4 rounded-full" style={{ backgroundColor: field.value }} />
                            {CLASS_COLORS.find(c => c.value === field.value)?.label}
                          </div>
                        )}
                      </SelectValue>
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {CLASS_COLORS.map(c => (
                      <SelectItem key={c.value} value={c.value}>
                        <div className="flex items-center gap-2">
                          <div className="w-4 h-4 rounded-full" style={{ backgroundColor: c.value }} />
                          {c.label}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="max_capacity" render={({ field }) => (
              <FormItem>
                <FormLabel>Capacidade máxima</FormLabel>
                <FormControl>
                  {/* Texto, não number: o campo number devolve vazio para entrada inválida, que viraria null em silêncio. */}
                  <Input type="text" inputMode="numeric" placeholder="Não definida" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="monthly_fee" render={({ field }) => (
              <FormItem>
                <FormLabel>Mensalidade base (R$)</FormLabel>
                <FormControl>
                  <Input type="number" min="0" step="0.01" placeholder="0.00"
                    value={field.value ?? ''}
                    onChange={e => {
                      const val = e.target.value;
                      field.onChange(val === '' ? undefined : parseFloat(val));
                    }} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="monthly_fee_integral" render={({ field }) => (
              <FormItem>
                <FormLabel>Mensalidade integral (R$)</FormLabel>
                <FormControl>
                  <Input type="number" min="0" step="0.01" placeholder="0.00"
                    value={field.value ?? ''}
                    onChange={e => {
                      const val = e.target.value;
                      field.onChange(val === '' ? undefined : parseFloat(val));
                    }} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="description" render={({ field }) => (
              <FormItem className="sm:col-span-2">
                <FormLabel>Descrição</FormLabel>
                <FormControl><Input placeholder="Opcional" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </div>

          {/* Professores */}
          <FormField control={form.control} name="teacher_ids" render={() => (
            <FormItem>
              <FormLabel>Professores</FormLabel>
              {teachers.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum professor cadastrado.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 rounded-md border p-3">
                  {teachers.map(t => {
                    const isSelected = selectedTeachers.includes(t.id);
                    const hours = form.watch(`teacher_hours.${t.id}`);
                    return (
                      <div key={t.id} className="flex items-center gap-2">
                        <Checkbox
                          id={`teacher-${t.id}`}
                          checked={isSelected}
                          onCheckedChange={() => toggleTeacher(t.id)}
                        />
                        <label htmlFor={`teacher-${t.id}`} className="text-sm cursor-pointer flex-1">
                          {t.full_name}
                        </label>
                        {isSelected && (
                          <div className="flex items-center gap-1">
                            <Input
                              type="number" min="0" step="0.5" placeholder="Horas/semana"
                              className="w-28 h-8 text-sm"
                              value={hours ?? ''}
                              onChange={e => {
                                const val = e.target.value;
                                form.setValue(`teacher_hours.${t.id}`, val === '' ? null : parseFloat(val));
                              }}
                            />
                            <span className="text-xs text-muted-foreground whitespace-nowrap">h/semana</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Carga horária semanal é opcional. Se preenchida para todas as turmas de um
                professor, o custo dele é rateado proporcional às horas em vez de dividido
                igualmente entre as turmas.
              </p>
              <FormMessage />
            </FormItem>
          )} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? 'Salvando...' : classData ? 'Atualizar' : 'Criar Turma'}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
};
