import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/hooks/use-role";
import { TEACHER_HOME } from "@/lib/roleHome";
import NotFound from "@/pages/NotFound";

/**
 * Rota inexistente. Quem está logado como professor vai para a tela inicial dele (e não vê o 404 nem passa pelo Dashboard);
 * os demais continuam vendo o 404. Espera o papel resolver antes de decidir.
 */
export function NotFoundRoute() {
  const { user, loading } = useAuth();
  const { role, roleResolved } = useRole();
  if (loading) return null;
  if (!user) return <NotFound />;
  if (!roleResolved) return null;
  if (role === "teacher") return <Navigate to={TEACHER_HOME} replace />;
  return <NotFound />;
}
