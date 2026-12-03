import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Falha de carga: aviso e "Tentar de novo". Vai NO LUGAR dos números; nunca mostrar zeros. */
export function LoadError({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
      <AlertTitle>Não foi possível carregar</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>{message ?? "Verifique a conexão e tente de novo."}</p>
        {onRetry && (
          <Button type="button" variant="outline" className="h-11" onClick={onRetry}>
            Tentar de novo
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
