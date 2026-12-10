import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useSchool } from '@/contexts/SchoolContext';
import { useMasterAdmin } from '@/contexts/MasterAdminContext';
import { useRole, type AppRole } from '@/hooks/use-role';
import { deniedTo } from '@/lib/roleHome';
import { needsPassword } from '@/lib/inviteEntry';
import { MfaGate } from '@/components/security/MfaGate';


interface ProtectedRouteProps {
  children: React.ReactNode;
  requireSchool?: boolean;
  requireMasterAdmin?: boolean;
  allowedRoles?: AppRole[];
}

const FullPageSpinner = () => (
  <div className="min-h-screen flex items-center justify-center">
    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
  </div>
);

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, requireSchool, requireMasterAdmin, allowedRoles }) => {
  const { user, loading: authLoading } = useAuth();
  const { schoolStatus, loading: schoolLoading } = useSchool();
  const { isMasterAdmin, viewingSchoolId } = useMasterAdmin();
  const { role, isOwner, roleLoading, roleResolved } = useRole();
  const location = useLocation();

  console.log('[ProtectedRoute]', location.pathname, { authLoading, schoolStatus, schoolLoading, isMasterAdmin, viewingSchoolId });

  // Always wait for auth to finish
  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user) return <Navigate to="/auth" replace />;

  // Conta convidada que ainda não criou a própria senha.
  if (needsPassword(user) && !isMasterAdmin) return <Navigate to="/definir-senha" replace />;

  // Master admin guard
  if (requireMasterAdmin && !isMasterAdmin) {
    if (!roleResolved) return <FullPageSpinner />;
    return <Navigate to={deniedTo(role)} replace />;
  }

  // Master admin with viewingSchoolId: wait for school to load, then let through
  if (requireSchool && isMasterAdmin && viewingSchoolId) {
    if (schoolLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
        </div>
      );
    }
    // School loaded or error — let through regardless (master always has access)
    return <MfaGate>{children}</MfaGate>;
  }

  // Master admin without viewingSchoolId: always redirect to /master
  // They only access school content when viewingSchoolId is set (handled above)
  if (requireSchool && isMasterAdmin && !viewingSchoolId) {
    return <Navigate to="/master" replace />;
  }

  // Regular user: wait for school lookup
  if (requireSchool && schoolLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }

  // Regular user: school not found → onboarding (é onde o convite é aceito). Vale também para rotas que não exigem
  // escola: quem está sem papel cai em /seguranca e não pode ficar parado ali.
  if (!isMasterAdmin && schoolStatus === 'not_found' && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  // Role guard — owner and master admin always bypass
  if (allowedRoles && !isOwner && !isMasterAdmin) {
    // Enquanto o papel não resolve, só o carregando: nada de redirecionar nem de montar a tela protegida.
    if (roleLoading || !roleResolved) return <FullPageSpinner />;
    // Deny by default: a user with no role assigned (role === null) is NOT
    // "unrestricted" — that was the bug. Only a role explicitly present in
    // allowedRoles gets through.
    if (!role || !allowedRoles.includes(role)) {
      return <Navigate to={deniedTo(role)} replace />;
    }
  }

  return <MfaGate>{children}</MfaGate>;
};

export default ProtectedRoute;
