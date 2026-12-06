import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { PhoneInput } from '@/components/ui/phone-input';
import { inactiveSinceFormError } from '@/lib/payroll';
import { todaySaoPaulo } from '@/lib/dateUtils';

const teacherSchema = z.object({
  full_name: z.string().min(2, 'Nome deve ter pelo menos 2 caracteres'),
  email: z.string().email('Email inválido'),
  phone: z.string().optional(),
  salary: z.number().min(0, 'Salário deve ser maior ou igual a 0'),
  status: z.enum(['active', 'inactive']),
  // Data de saída (D6). Vazia é permitida: o banco grava a de hoje. Futura ou inexistente, não.
  inactive_since: z.string().nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.status !== 'inactive') return;
  const message = inactiveSinceFormError(data.inactive_since, todaySaoPaulo());
  if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['inactive_since'], message });
});

type TeacherFormData = z.infer<typeof teacherSchema>;

interface TeacherFormProps {
  teacher?: any;
  onSubmit: (data: TeacherFormData) => Promise<void>;
  onCancel: () => void;
  isLoading?: boolean;
}


export const TeacherForm: React.FC<TeacherFormProps> = ({
  teacher,
  onSubmit,
  onCancel,
  isLoading
}) => {
  const form = useForm<TeacherFormData>({
    resolver: zodResolver(teacherSchema),
    defaultValues: {
      full_name: teacher?.full_name || '',
      email: teacher?.email || '',
      phone: teacher?.phone || '',
      salary: teacher?.salary ?? undefined,
      status: teacher?.status || 'active',
      inactive_since: teacher?.inactive_since ?? '',
    },
  });
  const status = form.watch('status');

  // Ativo nunca leva data de saída; inativo sem data manda nulo (o banco preenche hoje).
  const submit = (data: TeacherFormData) =>
    onSubmit({ ...data, inactive_since: data.status === 'inactive' && data.inactive_since ? data.inactive_since : null });

  // Bug 2: reset form when teacher changes (editing different record)
  useEffect(() => {
    if (teacher) {
      form.reset({
        full_name: teacher.full_name ?? '',
        email:     teacher.email ?? '',
        phone:     teacher.phone ?? '',
        salary:    teacher.salary ?? undefined,
        status:    teacher.status ?? 'active',
        inactive_since: teacher.inactive_since ?? '',
      });
    }
  }, [teacher?.id]);

  return (
    <DialogContent className="sm:max-w-[560px]">
      <DialogHeader>
        <DialogTitle>
          {teacher ? 'Editar Professor' : 'Novo Professor'}
        </DialogTitle>
      </DialogHeader>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
          <FormField
            control={form.control}
            name="full_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Nome Completo</FormLabel>
                <FormControl>
                  <Input placeholder="Ex: João Silva" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email</FormLabel>
                <FormControl>
                  <Input 
                    type="email" 
                    placeholder="professor@escola.com" 
                    {...field} 
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Telefone</FormLabel>
                <FormControl>
                  <PhoneInput value={field.value} onChange={field.onChange} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="salary"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Salário (R$)</FormLabel>
                <FormControl>
                  <CurrencyInput value={field.value} onChange={field.onChange} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Status</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="active">Ativo</SelectItem>
                    <SelectItem value="inactive">Inativo</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          {status === 'inactive' && (
            <FormField
              control={form.control}
              name="inactive_since"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Inativo desde</FormLabel>
                  <FormControl>
                    <Input
                      type="date"
                      max={todaySaoPaulo()}
                      {...field}
                      value={field.value ?? ''}
                    />
                  </FormControl>
                  <FormDescription>
                    Se ficar vazio, vale a data de hoje. Define até que mês o salário entra na folha.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? 'Salvando...' : teacher ? 'Atualizar' : 'Criar'}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
};