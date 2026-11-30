import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * Mostrado NO LUGAR dos números quando uma consulta pode ter vindo cortada (resposta no limite do servidor ou acima do
 * teto de segurança de fetchAllRows). Melhor nenhum número que um número errado.
 */
export function IncompleteDataNotice({ area }: { area?: string }) {
  return (
    <Alert variant="destructive" role="alert" data-testid="incomplete-data">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>Dados incompletos</AlertTitle>
      <AlertDescription>
        {area ? `${area}: n` : "N"}ão foi possível carregar todos os registros, então os números não são mostrados para não
        exibir valores errados. Recarregue a página; se o aviso continuar, fale com o suporte.
      </AlertDescription>
    </Alert>
  );
}
