import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { useSchool } from "@/contexts/SchoolContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { CalendarIcon, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { ContractAmountsDialog } from "@/components/contracts/ContractAmountsDialog";
import { amountsChanged, type AmountsResult } from "@/lib/contractAmounts";
import { fetchOverlappingContract, needsOverlapCheck, overlapMessage } from "@/lib/contractOverlap";
import { generateTuitions } from "@/lib/generateTuitions";
import { CONTRACT_AMOUNTS_ERRORS, getFriendlyErrorMessage } from "@/lib/friendlyError";
import { toDateStr } from "@/lib/dateUtils";
import { nextTerm } from "@/lib/renewal";

const STATUS_LABELS = { active: "Ativo", suspended: "Suspenso", cancelled: "Cancelado" } as const;

const contractSchema = z
  .object({
    student_id:     z.string().min(1, "Aluno é obrigatório"),
    class_id:       z.string().optional(),
    period:         z.enum(["meio_periodo", "integral"]),
    start_date:     z.date({ message: "Data de início é obrigatória" }),
    end_date:       z.date({ message: "Data de término é obrigatória" }),
    // Bolsa se faz por desconto de 100%, nunca por valor 0 (bloco C2/H).
    monthly_amount: z.number({ message: "Informe o valor da mensalidade" }).gt(0, "Valor deve ser maior que zero (para bolsa, use desconto de 100%)"),
    discount:       z.number().min(0, "Desconto deve ser entre 0 e 100%").max(100, "Desconto deve ser entre 0 e 100%"),
    due_day:        z.number().int("Dia de vencimento inválido").min(1, "O dia de vencimento deve ser de 1 a 28").max(28, "O dia de vencimento deve ser de 1 a 28"),
    status:         z.enum(["active", "suspended", "cancelled"]),
  })
  .refine((d) => d.end_date >= d.start_date, { message: "A data de término não pode ser anterior à de início", path: ["end_date"] });

type ContractFormData = z.infer<typeof contractSchema>;

interface ContractFormProps {
  contract?: any;
  onSubmit: () => void;
  onCancel: () => void;
}

interface Student {
  id: string;
  name: string;
}

interface Class {
  id: string;
  name: string;
  monthly_fee: number | null;
  monthly_fee_integral: number | null;
}

export function ContractForm({ contract, onSubmit, onCancel }: ContractFormProps) {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [loading, setLoading] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingClasses, setLoadingClasses] = useState(true);
  // Taxa de rematrícula (opcional) — cobrança avulsa via o módulo de Serviços
  const [avulsoServices, setAvulsoServices] = useState<{ id: string; name: string; price: number }[]>([]);
  const [chargeRenewalFee, setChargeRenewalFee] = useState(false);
  const [renewalFeeServiceId, setRenewalFeeServiceId] = useState("");
  // Edição de valor/desconto (bloco B): aviso do que será propagado às mensalidades, antes de gravar
  const [pendingAmounts, setPendingAmounts] = useState<{ data: ContractFormData; result: AmountsResult } | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
    setValue,
    watch,
    getValues,
    reset,
  } = useForm<ContractFormData>({
    resolver: zodResolver(contractSchema),
    defaultValues: {
      status:  "active",
      period:  "meio_periodo",
      due_day: 10,
    },
  });

  const watchStartDate    = watch("start_date");
  // Campo vazio ou inválido chega como NaN (valueAsNumber): trata como 0 para a prévia nunca mostrar "R$ NaN".
  const finiteOrZero      = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
  const watchMonthly      = finiteOrZero(watch("monthly_amount"));
  const watchDiscount     = finiteOrZero(watch("discount"));
  const previewFinalValue = watchMonthly * (1 - watchDiscount / 100);

  const fmt = (v: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number.isFinite(Number(v)) ? v : 0);

  useEffect(() => {
    fetchStudents();
    fetchClasses();
    if (contract) fetchAvulsoServices();
  }, []);

  const fetchAvulsoServices = async () => {
    const { data, error } = await (supabase as any)
      .from('school_services')
      .select('id, name, price')
      .eq('school_id', schoolId)
      .eq('active', true)
      .eq('type', 'avulso')
      .order('name');
    if (!error) setAvulsoServices(data || []);
  };

  useEffect(() => {
    if (contract) {
      reset({
        student_id:     contract.student_id,
        class_id:       contract.class_id || "",
        period:         contract.period || "meio_periodo",
        start_date:     new Date(contract.start_date),
        end_date:       new Date(contract.end_date),
        monthly_amount: Number(contract.monthly_amount),
        discount:       Number(contract.discount),
        due_day:        Number(contract.due_day ?? 10),
        status:         contract.status,
      });
    }
  }, [contract, reset]);

  useEffect(() => {
    // Auto-calculate end_date as 1 year after start_date
    if (watchStartDate && !contract) {
      // Last day of the 12th month after start (e.g. Apr 2026 → Mar 31 2027)
      const endDate = new Date(watchStartDate.getFullYear(), watchStartDate.getMonth() + 12, 0);
      setValue("end_date", endDate);
    }
  }, [watchStartDate, setValue, contract]);

  const watchClassId = watch("class_id");
  const watchPeriod  = watch("period");

  useEffect(() => {
    // Suggest the monthly amount from the class's price for the chosen
    // period — only for new contracts, so editing never silently overwrites
    // an already-customized value.
    if (contract || !watchClassId) return;
    const cls = classes.find((c) => c.id === watchClassId);
    if (!cls) return;
    const suggested = watchPeriod === "integral" ? cls.monthly_fee_integral : cls.monthly_fee;
    if (suggested != null) {
      setValue("monthly_amount", Number(suggested));
    }
  }, [watchClassId, watchPeriod, classes, contract, setValue]);

  const fetchStudents = async () => {
    try {
      const buildStudents = () =>
        (supabase as any)
        .from('students')
        .select('id, name, full_name')
        .eq('school_id', schoolId)
        .eq('status', 'active');
      // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API.
      const data = await fetchAllRows<NonNullable<Awaited<ReturnType<typeof buildStudents>>['data']>[number]>(buildStudents, { label: 'alunos ativos', order: [{ column: 'full_name', ascending: true }] });
      setStudents((data || []).map((s: any) => ({ id: s.id, name: s.full_name })));
    } catch (error) {
      console.error('Error fetching students:', error);
      toast({
        title: "Erro",
        description: "Erro ao carregar alunos",
        variant: "destructive",
      });
    } finally {
      setLoadingStudents(false);
    }
  };

  const fetchClasses = async () => {
    try {
      const { data, error } = await supabase
        .from('classes')
        .select('id, name, monthly_fee, monthly_fee_integral')
        .eq('school_id', schoolId)
        .order('name');

      if (error) throw error;
      setClasses(data || []);
    } catch (error) {
      console.error('Error fetching classes:', error);
      toast({
        title: "Erro",
        description: "Erro ao carregar turmas",
        variant: "destructive",
      });
    } finally {
      setLoadingClasses(false);
    }
  };

  const onFormSubmit = async (data: ContractFormData, amountsConfirmed = false) => {
    try {
      setLoading(true);

      const contractData = {
        student_id:     data.student_id,
        class_id:       data.class_id || null,
        period:         data.period,
        start_date:     toDateStr(data.start_date),
        end_date:       toDateStr(data.end_date),
        monthly_amount: data.monthly_amount,
        discount:       data.discount,
        due_day:        data.due_day,
        status:         data.status,
        school_id:      schoolId,
      };

      // Bloco C2: contrato ativo sobreposto a outro ativo do mesmo aluno geraria cobrança em dobro.
      // Criação ativa, reativação e mudança de datas validam; editar outro campo não (não trava o ajuste de um cadastro legado).
      if (!amountsConfirmed) {
        const before = contract ? { status: contract.status, start_date: contract.start_date, end_date: contract.end_date } : null;
        const after = { status: data.status, start_date: contractData.start_date, end_date: contractData.end_date };
        if (needsOverlapCheck(before, after)) {
          const clash = await fetchOverlappingContract(supabase, schoolId, { student_id: data.student_id, start_date: after.start_date, end_date: after.end_date, excludeId: contract?.id });
          if (clash) {
            toast({ title: "Contrato sobreposto", description: overlapMessage(clash), variant: "destructive" });
            return;
          }
        }
      }

      if (contract) {
        // Valor/desconto mudaram: o RPC propaga para as mensalidades abertas. Primeiro o dry-run (aviso e confirmação).
        const amountsEdited = amountsChanged(contract, data);
        if (amountsEdited && !amountsConfirmed) {
          const { data: preview, error: previewError } = await (supabase as any).rpc('update_contract_amounts', {
            p_school_id: schoolId, p_contract_id: contract.id, p_monthly_amount: data.monthly_amount, p_discount: data.discount, p_dry_run: true,
          });
          if (previewError) throw previewError;
          setPendingAmounts({ data, result: preview as AmountsResult });
          return;
        }
        if (amountsEdited) {
          // O RPC grava o valor/desconto e atualiza as mensalidades elegíveis na mesma transação.
          const { error: amountsError } = await (supabase as any).rpc('update_contract_amounts', {
            p_school_id: schoolId, p_contract_id: contract.id, p_monthly_amount: data.monthly_amount, p_discount: data.discount, p_dry_run: false,
          });
          if (amountsError) throw amountsError;
        }
        // Demais campos pelo update direto (valor e desconto já foram pelo RPC; não regravar para não confundir o final_amount antigo).
        // O status só vai quando muda (reativação): cancelar e suspender são do menu "…", e um formulário aberto antes
        // dessas ações não pode desfazê-las.
        const { monthly_amount: _monthly, discount: _discount, status, ...unchangedStatusFields } = contractData;
        const otherFields = status === contract.status ? unchangedStatusFields : { ...unchangedStatusFields, status };
        const { error } = await supabase
          .from('contracts')
          .update(otherFields)
          .eq('id', contract.id);

        if (error) throw error;
        setPendingAmounts(null);

        // Contrato ativo: gera as mensalidades que faltam. O contrato já foi salvo; se esta etapa falhar, o usuário
        // precisa saber (antes o erro era ignorado e a tela dizia "sucesso").
        if (data.status === 'active') {
          const { error: genError } = await generateTuitions(contract.id);
          if (genError) {
            setPendingAmounts(null);
            toast({
              title: "Contrato salvo, mensalidades não geradas",
              description: `${getFriendlyErrorMessage(new Error(genError), "Erro ao gerar mensalidades")} Use "Gerar mensalidades" no menu do contrato para tentar de novo.`,
              variant: "destructive",
            });
            onSubmit();
            return;
          }
        }

        toast({ title: "Sucesso", description: "Contrato atualizado com sucesso" });
      } else {
        const { data: created, error } = await supabase
          .from('contracts')
          .insert([contractData])
          .select('id')
          .single();

        if (error) throw error;

        // Generate tuitions for active contracts
        if (data.status === 'active' && created?.id) {
          const { inserted, error: genError } = await generateTuitions(created.id);
          if (genError) {
            console.error('generateTuitions error:', genError);
            toast({
              title: "Contrato criado",
              description: `Contrato salvo, mas houve um erro ao gerar mensalidades: ${genError}`,
              variant: "destructive",
            });
          } else {
            toast({
              title: "Contrato criado!",
              description: `${inserted} mensalidade${inserted !== 1 ? 's' : ''} gerada${inserted !== 1 ? 's' : ''} automaticamente.`,
            });
          }
        } else {
          toast({ title: "Contrato criado!", description: "Contrato salvo com sucesso." });
        }
      }

      onSubmit();
    } catch (error: any) {
      console.error('Error saving contract:', error);
      // NOT_ALLOWED aqui vem do update_contract_amounts (valor/desconto): mensagem de contrato, não a das preferências.
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao salvar contrato", CONTRACT_AMOUNTS_ERRORS), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleRenew = async () => {
    if (!contract) return;

    try {
      setLoading(true);

      // Encadeia a partir do término real do contrato atual — não de "hoje" —
      // pra rematrícula processada com antecedência (ex: em novembro para um
      // contrato que só termina em fevereiro) não abrir um contrato torto.
      const { start: newStartStr, end: newEndStr } = nextTerm(contract.end_date);

      // Usa os valores atuais do formulário (não os originais do contrato) —
      // assim reajuste de valor e troca de turma na tela antes de clicar em
      // "Renovar" são respeitados em vez de ignorados.
      const formValues = getValues();

      // Bloco C2: o sucessor começa depois do fim da origem; só conflita se o aluno tiver OUTRO contrato ativo nesse período.
      const clash = await fetchOverlappingContract(supabase, schoolId, { student_id: contract.student_id, start_date: newStartStr, end_date: newEndStr, excludeId: contract.id });
      if (clash) {
        toast({ title: "Contrato sobreposto", description: overlapMessage(clash), variant: "destructive" });
        return;
      }

      const renewalData = {
        student_id:      contract.student_id,
        class_id:        formValues.class_id || null,
        period:          formValues.period,
        start_date:      newStartStr,
        end_date:        newEndStr,
        monthly_amount:  formValues.monthly_amount,
        discount:        formValues.discount,
        due_day:         formValues.due_day,
        status:          'active' as const,
        school_id:       schoolId,
        renewed_from_id: contract.id,
      };

      const { data: created, error } = await supabase
        .from('contracts')
        .insert([renewalData])
        .select('id')
        .single();

      if (error) throw error;

      const { inserted, error: genError } = await generateTuitions(created.id);

      let feeMessage = "";
      if (chargeRenewalFee && renewalFeeServiceId) {
        const service = avulsoServices.find((s) => s.id === renewalFeeServiceId);
        if (service) {
          const { error: feeError } = await (supabase as any).from('service_charges').insert({
            school_id:   schoolId,
            student_id:  contract.student_id,
            service_id:  service.id,
            description: service.name,
            amount:      service.price,
            due_date:    newStartStr,
            status:      'pending',
          });
          feeMessage = feeError
            ? ` Erro ao criar a cobrança de "${service.name}": ${getFriendlyErrorMessage(feeError)}.`
            : ` Cobrança de "${service.name}" criada.`;
        }
      }

      if (genError) {
        toast({
          title: "Contrato renovado",
          description: `Contrato criado, mas houve um erro ao gerar mensalidades: ${genError}.${feeMessage}`,
          variant: "destructive",
        });
      } else {
        toast({
          title: "Sucesso",
          description: `Contrato renovado com sucesso. ${inserted} mensalidade${inserted !== 1 ? 's' : ''} gerada${inserted !== 1 ? 's' : ''}.${feeMessage}`,
        });
      }

      onSubmit();
    } catch (error) {
      console.error('Error renewing contract:', error);
      toast({
        title: "Erro",
        description: "Erro ao renovar contrato",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <form onSubmit={handleSubmit((d) => onFormSubmit(d))} className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="student_id">Aluno *</Label>
        <Select
          onValueChange={(value) => setValue("student_id", value)}
          defaultValue={contract?.student_id}
        >
          <SelectTrigger>
            <SelectValue placeholder={loadingStudents ? "Carregando..." : "Selecione um aluno"} />
          </SelectTrigger>
          <SelectContent>
            {students.map((student) => (
              <SelectItem key={student.id} value={student.id}>
                {student.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.student_id && (
          <p className="text-sm text-destructive">{errors.student_id.message}</p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="class_id">Turma</Label>
          <Select
            onValueChange={(value) => setValue("class_id", value === "none" ? "" : value)}
            defaultValue={contract?.class_id || "none"}
          >
            <SelectTrigger>
              <SelectValue placeholder={loadingClasses ? "Carregando..." : "Selecione uma turma"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem turma</SelectItem>
              {classes.map((classItem) => (
                <SelectItem key={classItem.id} value={classItem.id}>
                  {classItem.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="period">Período *</Label>
          <Select
            onValueChange={(value) => setValue("period", value as "meio_periodo" | "integral")}
            defaultValue={contract?.period || "meio_periodo"}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="meio_periodo">Meio período</SelectItem>
              <SelectItem value="integral">Integral</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Data de Início *</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-left font-normal",
                  !watchStartDate && "text-muted-foreground"
                )}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {watchStartDate ? format(watchStartDate, "dd/MM/yyyy") : "Selecione a data"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={watchStartDate}
                onSelect={(date) => setValue("start_date", date!)}
                initialFocus
                className={cn("p-3 pointer-events-auto")}
              />
            </PopoverContent>
          </Popover>
          {errors.start_date && (
            <p className="text-sm text-destructive">{errors.start_date.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label>Data de Término *</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-left font-normal",
                  !watch("end_date") && "text-muted-foreground"
                )}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {watch("end_date") ? format(watch("end_date"), "dd/MM/yyyy") : "Selecione a data"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={watch("end_date")}
                onSelect={(date) => setValue("end_date", date!)}
                initialFocus
                className={cn("p-3 pointer-events-auto")}
              />
            </PopoverContent>
          </Popover>
          {errors.end_date && (
            <p className="text-sm text-destructive">{errors.end_date.message}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label htmlFor="monthly_amount">Valor Mensal (R$) *</Label>
          <Input
            id="monthly_amount"
            type="number"
            step="0.01"
            placeholder="500.00"
            {...register("monthly_amount", { valueAsNumber: true })}
          />
          {errors.monthly_amount && (
            <p className="text-sm text-destructive">{errors.monthly_amount.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="discount">Desconto (%)</Label>
          <Input
            id="discount"
            type="number"
            step="0.01"
            min="0"
            max="100"
            placeholder="0"
            {...register("discount", { setValueAs: (v) => v === '' || v === undefined ? 0 : Number(v) })}
          />
          {errors.discount && (
            <p className="text-sm text-destructive">{errors.discount.message}</p>
          )}
          {watchDiscount >= 100 && (
            <p className="text-sm text-muted-foreground">
              Bolsa 100%: o valor de tabela fica registrado e as mensalidades nascem quitadas como bolsa (não entram em atrasos, avisos nem na inadimplência).
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="due_day">Dia de vencimento</Label>
          <Input
            id="due_day"
            type="number"
            min="1"
            max="28"
            placeholder="10"
            {...register("due_day", { valueAsNumber: true })}
          />
          <p className="text-xs text-muted-foreground">Dia do mês (1–28)</p>
          {errors.due_day && (
            <p className="text-sm text-destructive">{errors.due_day.message}</p>
          )}
        </div>
      </div>

      {/* Valor final calculado */}
      <div className="flex items-center justify-between rounded-lg bg-muted px-4 py-3">
        <div>
          <p className="text-sm font-medium">Valor final da mensalidade</p>
          <p className="text-xs text-muted-foreground">Após {watchDiscount}% de desconto</p>
        </div>
        <p className="text-2xl font-bold">{fmt(previewFinalValue)}</p>
      </div>

      {/* Cancelar e suspender ficam só no menu "…" da lista (com confirmação). Aqui, no máximo, reativar um suspenso. */}
      <div className="space-y-2" data-testid="contract-status">
        <Label htmlFor="status">Status</Label>
        {contract?.status === "suspended" ? (
          <Select
            onValueChange={(value) => setValue("status", value as "active" | "suspended")}
            defaultValue="suspended"
          >
            <SelectTrigger id="status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="suspended">Suspenso</SelectItem>
              <SelectItem value="active">Ativo</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <>
            <p className="text-sm font-medium">{STATUS_LABELS[(contract?.status ?? "active") as keyof typeof STATUS_LABELS]}</p>
            {contract?.status !== "cancelled" && (
              <p className="text-xs text-muted-foreground">Para suspender ou cancelar, use o menu “…” na lista de contratos.</p>
            )}
          </>
        )}
        {errors.status && (
          <p className="text-sm text-destructive">{errors.status.message}</p>
        )}
      </div>

      {contract && avulsoServices.length > 0 && (
        <div className="rounded-lg border p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id="charge-renewal-fee"
              checked={chargeRenewalFee}
              onCheckedChange={(v) => setChargeRenewalFee(v === true)}
            />
            <Label htmlFor="charge-renewal-fee" className="font-normal cursor-pointer">
              Cobrar taxa de rematrícula ao renovar
            </Label>
          </div>
          {chargeRenewalFee && (
            <Select value={renewalFeeServiceId} onValueChange={setRenewalFeeServiceId}>
              <SelectTrigger><SelectValue placeholder="Selecione o serviço" /></SelectTrigger>
              <SelectContent>
                {avulsoServices.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} — {fmt(s.price)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      <div className="flex justify-between pt-6">
        <div className="space-x-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          {contract && (
            <Button type="button" variant="secondary" onClick={handleRenew} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Renovar"}
            </Button>
          )}
        </div>
        <Button type="submit" disabled={loading}>
          {loading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          {contract ? "Atualizar" : "Criar"} Contrato
        </Button>
      </div>
    </form>

    {pendingAmounts && (
      <ContractAmountsDialog
        result={pendingAmounts.result}
        loading={loading}
        onConfirm={() => onFormSubmit(pendingAmounts.data, true)}
        onCancel={() => setPendingAmounts(null)}
      />
    )}
    </>
  );
}