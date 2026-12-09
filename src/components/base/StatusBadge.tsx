import type { HTMLAttributes, ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Tom pelo significado. Cores nos tokens selo-* (index.css), todas acima de 4,5:1 nos dois temas.
const TONE = {
  perigo: "bg-selo-atrasada text-selo-atrasada-texto",
  informativo: "bg-selo-a-vencer text-selo-a-vencer-texto",
  sucesso: "bg-selo-paga text-selo-paga-texto",
  atencao: "bg-selo-atencao text-selo-atencao-texto",
  renegociado: "bg-selo-renegociada text-selo-renegociada-texto",
  bolsa: "bg-selo-bolsa text-selo-bolsa-texto",
  neutro: "bg-selo-neutro text-selo-neutro-texto",
  // Excelente (saúde da turma): sem tom próprio na paleta, usa as cores do selo bolsa (o verde-azulado mais próximo do "previsto").
  excelente: "bg-selo-bolsa text-selo-bolsa-texto",
} as const;

export type StatusTone = keyof typeof TONE;

/** Selo de situação (pill, 12px/600). Etiqueta que não é situação continua no Badge. */
export function StatusBadge({ tone, className, children, ...rest }: { tone: StatusTone; className?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children">) {
  // A variante outline não pinta o hover; a borda fica transparente.
  return (
    <Badge variant="outline" {...rest} data-tone={tone} className={cn("border-transparent", TONE[tone], className)}>
      {children}
    </Badge>
  );
}
