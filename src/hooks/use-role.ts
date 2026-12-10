import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useSchool } from '@/contexts/SchoolContext';
import { supabase } from '@/integrations/supabase/client';

export type AppRole = 'admin' | 'financial';

/** Papéis que o app conhece; qualquer outro valor vindo do banco vale como "sem papel". */
export const parseRole = (value: unknown): AppRole | null => (value === 'admin' || value === 'financial' ? value : null);

export const useRole = () => {
  const { user } = useAuth();
  const { school } = useSchool();
  const [fetchedRole, setFetchedRole] = useState<AppRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(false);
  // Só vira true depois que a busca do papel terminou (ou o usuário é dono). Antes disso `role` é null por falta de
  // resposta, não por ausência de papel: telas que consultam dados financeiros conforme o papel esperam este sinal.
  const [roleResolved, setRoleResolved] = useState(false);

  // Owner of the school is always admin — no user_roles entry required
  const isOwner = !!(user && school && school.owner_user_id === user.id);

  useEffect(() => {
    if (!user || isOwner) {
      setFetchedRole(null);
      setRoleLoading(false);
      setRoleResolved(!!user);
      return;
    }
    setRoleLoading(true);
    setRoleResolved(false);
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        setFetchedRole(parseRole(data?.role));
        setRoleLoading(false);
        setRoleResolved(true);
      });
  }, [user?.id, isOwner]);

  const role: AppRole | null = isOwner ? 'admin' : fetchedRole;

  const isAdmin     = role === 'admin';
  const isFinancial = role === 'financial';

  // Sem papel nega. Quem precisa tratar "ainda carregando" olha roleResolved.
  const hasRole = (...roles: AppRole[]): boolean =>
    role !== null && (role === 'admin' || roles.includes(role));

  return { role, isOwner, isAdmin, isFinancial, hasRole, roleLoading, roleResolved };
};
