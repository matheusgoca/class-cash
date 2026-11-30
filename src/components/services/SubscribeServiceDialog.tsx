import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllRows } from "@/lib/fetchAllRows";
import { subscribeStudentToService } from '@/lib/studentServices';
import { getFriendlyErrorMessage } from '@/lib/friendlyError';

interface SubscribeServiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schoolId: string;
  fixedStudentId?: string;
  onSuccess: () => void;
}

interface ServiceOption {
  id: string;
  name: string;
  price: number;
  type: 'avulso' | 'mensal' | 'anual_parcelado';
  default_installments: number | null;
}

interface StudentOption {
  id: string;
  name: string;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export function SubscribeServiceDialog({
  open, onOpenChange, schoolId, fixedStudentId, onSuccess,
}: SubscribeServiceDialogProps) {
  const { toast } = useToast();
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentId, setStudentId] = useState(fixedStudentId ?? '');
  const [serviceId, setServiceId] = useState('');
  const [dueDay, setDueDay] = useState('10');
  const [startDate, setStartDate] = useState(todayStr());
  const [installments, setInstallments] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStudentId(fixedStudentId ?? '');
    setServiceId('');
    setDueDay('10');
    setStartDate(todayStr());
    setInstallments('');

    (supabase as any)
      .from('school_services')
      .select('id, name, price, type, default_installments')
      .eq('school_id', schoolId)
      .eq('active', true)
      .order('name')
      .then(({ data }: any) => setServices(data || []));

    if (!fixedStudentId) {
      // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API.
      fetchAllRows<{ id: string; full_name: string }>(
        () => (supabase as any).from('students').select('id, full_name').eq('school_id', schoolId).eq('status', 'active'),
        { label: 'alunos ativos', order: [{ column: 'full_name', ascending: true }] },
      )
        .then((rows) => setStudents(rows.map((s) => ({ id: s.id, name: s.full_name }))))
        // Antes o erro era ignorado em silêncio; agora fica registrado (a lista segue vazia, como antes).
        .catch((e: unknown) => console.error('Erro ao carregar alunos:', e));
    }
  }, [open, schoolId, fixedStudentId]);

  const selectedService = services.find((s) => s.id === serviceId);
  const isAnnualInstallments = selectedService?.type === 'anual_parcelado';

  useEffect(() => {
    if (selectedService?.type === 'anual_parcelado') {
      setInstallments(String(selectedService.default_installments ?? ''));
    }
  }, [selectedService?.id]);

  const handleSubmit = async () => {
    if (!studentId || !serviceId || !selectedService) {
      toast({ title: 'Preencha aluno e serviço', variant: 'destructive' });
      return;
    }
    const installmentsNum = isAnnualInstallments ? Number(installments) : null;
    if (isAnnualInstallments && (!installmentsNum || Number.isNaN(installmentsNum) || installmentsNum <= 0)) {
      toast({ title: 'Informe o número de parcelas', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const { inserted } = await subscribeStudentToService({
        schoolId,
        studentId,
        serviceId,
        price: selectedService.price,
        dueDay: Number(dueDay),
        startDate,
        installments: installmentsNum,
      });
      toast({
        title: 'Assinatura criada!',
        description: `${inserted} cobrança${inserted !== 1 ? 's' : ''} gerada${inserted !== 1 ? 's' : ''}.`,
      });
      onOpenChange(false);
      onSuccess();
    } catch (error) {
      toast({
        title: 'Erro',
        description: getFriendlyErrorMessage(error, 'Erro ao assinar serviço'),
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assinar serviço</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {!fixedStudentId && (
              <div className="space-y-2">
                <Label>Aluno</Label>
                <Select value={studentId} onValueChange={setStudentId}>
                  <SelectTrigger><SelectValue placeholder="Selecione um aluno" /></SelectTrigger>
                  <SelectContent>
                    {students.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label>Serviço</Label>
              <Select value={serviceId} onValueChange={setServiceId}>
                <SelectTrigger><SelectValue placeholder="Selecione um serviço" /></SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} — {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(s.price)}
                      {s.type === 'anual_parcelado' && s.default_installments ? ` (${s.default_installments}x)` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Dia de vencimento</Label>
                <Input type="number" min="1" max="28" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Início</Label>
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
            </div>
            {isAnnualInstallments && (
              <div className="space-y-2">
                <Label>Nº de parcelas</Label>
                <Input
                  type="number" min="1" step="1"
                  value={installments}
                  onChange={(e) => setInstallments(e.target.value)}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="button" onClick={handleSubmit} disabled={submitting}>
              {submitting ? 'Assinando...' : 'Assinar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
