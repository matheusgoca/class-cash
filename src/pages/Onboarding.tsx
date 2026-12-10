import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { School } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useSchool } from '@/contexts/SchoolContext';
import { supabase } from '@/integrations/supabase/client';
import { getFriendlyErrorMessage } from '@/lib/friendlyError';
import { SegmentPicker } from '@/components/settings/SegmentPicker';
import { normalizeSegments } from '@/lib/segments';

// A escola é criada só no servidor (RPC create_school_from_invite): exige convite de dono pendente e faz escola,
// vínculo do perfil, papel e aceite do convite numa transação só. O plano vem do convite.
async function createSchoolFromInvite(name: string, segments: string[]) {
  const { error } = await supabase.rpc('create_school_from_invite', { p_name: name, p_segments: segments });
  if (error) throw error;
}

const schema = z.object({
  name:            z.string().min(2, 'Nome deve ter pelo menos 2 caracteres'),
  segments:        z.array(z.string()).min(1, 'Selecione pelo menos um segmento'),
});

type FormData = z.infer<typeof schema>;

export default function Onboarding() {
  const navigate    = useNavigate();
  const { toast }   = useToast();
  const { user } = useAuth();
  const { refetch: refreshSchool, schoolStatus } = useSchool();
  const [isLoading, setIsLoading] = useState(false);
  const [autoCreating, setAutoCreating] = useState(false);

  // If master invited this user with school metadata, auto-create the school on first login.
  // Guarded by schoolStatus === 'not_found' so revisiting /onboarding (back button, a stale
  // tab, or a reload right after this ran) never inserts a second school for the same owner —
  // user_metadata.pending_school_* is never cleared by Supabase itself, only by us below.
  useEffect(() => {
    const meta = user?.user_metadata;
    if (!meta?.pending_school_name || !user || schoolStatus !== 'not_found') return;
    setAutoCreating(true);
    (async () => {
      try {
        // user_metadata antigo pode trazer o valor 'fundamental': normaliza antes de enviar.
        await createSchoolFromInvite(meta.pending_school_name, normalizeSegments(meta.pending_school_segments));

        // Limpa o metadado para o efeito não disparar de novo para esta conta.
        await supabase.auth.updateUser({
          data: { pending_school_name: null, pending_school_segments: null, pending_school_plan: null },
        });

        await refreshSchool();
        toast({ title: 'Escola criada!', description: `Bem-vindo ao ${meta.pending_school_name}` });
        navigate('/dashboard');
      } catch (error: any) {
        toast({ title: 'Erro ao configurar escola', description: getFriendlyErrorMessage(error, error.message), variant: 'destructive' });
        setAutoCreating(false);
      }
    })();
  }, [user?.id, schoolStatus]);

  const form = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', segments: [] },
  });

  const selectedSegments = form.watch('segments');

  const handleSubmit = async (data: FormData) => {
    if (!user) return;
    setIsLoading(true);
    try {
      await createSchoolFromInvite(data.name, data.segments);

      await refreshSchool();
      toast({ title: 'Escola criada!', description: `Bem-vindo ao ${data.name}` });
      navigate('/dashboard');
    } catch (error: any) {
      toast({ title: 'Erro', description: getFriendlyErrorMessage(error, error.message), variant: 'destructive' });
    } finally {
      setIsLoading(false);
    }
  };

  if (autoCreating) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
        <p className="text-muted-foreground text-sm">Configurando sua escola...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-8">

        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
              <School className="h-7 w-7" />
            </div>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Bem-vindo ao Class Cash</h1>
          <p className="text-muted-foreground">
            Vamos configurar sua escola para começar.
          </p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-base font-medium">Nome da escola</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Ex: Colégio São Paulo"
                      className="h-11 text-base"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="segments"
              render={() => (
                <FormItem>
                  <FormLabel className="text-base font-medium">Segmentos atendidos</FormLabel>
                  <p className="text-xs text-muted-foreground -mt-1">
                    Marque todos os que se aplicam.
                  </p>
                  <div className="mt-1">
                    <SegmentPicker
                      selected={selectedSegments}
                      onChange={(next) => form.setValue('segments', next, { shouldValidate: true })}
                    />
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button type="submit" className="w-full h-11 text-base" disabled={isLoading}>
              {isLoading ? 'Criando...' : 'Entrar no painel'}
            </Button>
          </form>
        </Form>

        <p className="text-center text-xs text-muted-foreground">
          Você pode editar essas informações depois em Configurações.
        </p>

        <div className="rounded-xl border bg-muted/40 p-4">
          <p className="text-sm font-medium mb-2">Depois de entrar, o caminho é:</p>
          <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
            <li>Cadastre as turmas</li>
            <li>Cadastre os professores e vincule às turmas</li>
            <li>Cadastre os alunos e matricule numa turma</li>
            <li>Crie o contrato de cada aluno</li>
            <li>Gere as mensalidades a partir do contrato (em Contratos ou em Configurações → gerador em lote)</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
