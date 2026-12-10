import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './AuthContext';
import { useMasterAdmin } from './MasterAdminContext';

export interface School {
  id: string;
  name: string;
  segments: string[];
  logo_url: string | null;
  owner_user_id: string;
  plan: string;
  require_2fa: boolean;
}

type SchoolStatus = 'loading' | 'found' | 'not_found' | 'error';

interface SchoolContextType {
  school: School | null;
  schoolId: string | null;
  schoolStatus: SchoolStatus;
  loading: boolean;
  refetch: () => Promise<void>;
}

const SchoolContext = createContext<SchoolContextType | undefined>(undefined);

export const useSchool = () => {
  const context = useContext(SchoolContext);
  if (context === undefined) throw new Error('useSchool must be used within a SchoolProvider');
  return context;
};

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();
  const { isMasterAdmin, viewingSchoolId } = useMasterAdmin();
  const [school, setSchool]           = useState<School | null>(null);
  const [fetchedStatus, setSchoolStatus] = useState<SchoolStatus>('loading');
  // De quem é o status guardado. Enquanto a busca da conta atual não começou, vale 'loading': o 'not_found' do estado
  // deslogado não pode ser lido como "esta conta não tem escola".
  const [statusUserId, setStatusUserId] = useState<string | null>(null);
  const schoolStatus: SchoolStatus = statusUserId === (user?.id ?? null) ? fetchedStatus : 'loading';

  const fetchSchool = async () => {
    // Master admin viewing a specific school — bypass normal lookup
    if (isMasterAdmin && viewingSchoolId) {
      const { data: schoolData, error: schoolError } = await (supabase as any)
        .from('schools')
        .select('id, name, segments, logo_url, owner_user_id, plan, require_2fa')
        .eq('id', viewingSchoolId)
        .maybeSingle();

      if (schoolError || !schoolData) {
        console.error('[SchoolContext] master viewing school error:', schoolError?.message);
        setSchoolStatus('error');
        return;
      }
      setSchool({ ...schoolData, segments: schoolData.segments ?? [], require_2fa: schoolData.require_2fa ?? false });
      setSchoolStatus('found');
      return;
    }

    if (!user) {
      setSchool(null);
      setSchoolStatus('not_found');
      return;
    }

    console.log('[SchoolContext] fetchSchool — user.id:', user.id);

    try {
      // 1. Try via profiles.school_id (staff invited to a school, or owner after onboarding)
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('school_id')
        .eq('user_id', user.id)
        .maybeSingle();

      console.log('[SchoolContext] profiles query —', { profile, profileError });

      let schoolId: string | null = profile?.school_id ?? null;

      // 2. Fallback: owner lookup via schools.owner_user_id
      if (!schoolId) {
        console.log('[SchoolContext] school_id not in profile, trying owner_user_id fallback');
        const { data: owned, error: ownedError } = await (supabase as any)
          .from('schools')
          .select('id')
          .eq('owner_user_id', user.id)
          .maybeSingle();

        console.log('[SchoolContext] owner lookup —', { owned, ownedError });

        if (ownedError) {
          console.error('[SchoolContext] owner lookup error:', ownedError.message);
          setSchoolStatus('error');
          return;
        }

        schoolId = owned?.id ?? null;
      }

      console.log('[SchoolContext] resolved schoolId:', schoolId);

      if (!schoolId) {
        setSchool(null);
        setSchoolStatus('not_found');
        return;
      }

      // 3. Fetch full school data
      const { data: schoolData, error: schoolError } = await (supabase as any)
        .from('schools')
        .select('id, name, segments, logo_url, owner_user_id, plan, require_2fa')
        .eq('id', schoolId)
        .maybeSingle();

      console.log('[SchoolContext] school data —', { schoolData, schoolError });

      if (schoolError) {
        console.error('[SchoolContext] school data error:', schoolError.message);
        setSchoolStatus('error');
        return;
      }

      if (!schoolData) {
        console.error('[SchoolContext] school not accessible — RLS may be blocking SELECT on schools for this user');
        setSchoolStatus('error');
        return;
      }

      setSchool({ ...schoolData, segments: schoolData.segments ?? [], require_2fa: schoolData.require_2fa ?? false });
      setSchoolStatus('found');
    } catch (err) {
      console.error('[SchoolContext] exception:', err);
      setSchoolStatus('error');
    }
  };

  // Depend on user?.id (a stable primitive), not the `user` object itself.
  // Supabase re-emits onAuthStateChange with a brand-new `user` object on
  // every session revalidation (e.g. when the tab regains focus), even when
  // it's the exact same logged-in user. Depending on the object reference
  // re-ran this effect on every tab switch, which flashed schoolStatus to
  // 'loading' and made ProtectedRoute swap the whole page tree for a
  // spinner — silently wiping any form the user had open (QA item #1).
  useEffect(() => {
    if (authLoading) return;
    setStatusUserId(user?.id ?? null);
    setSchoolStatus('loading');
    fetchSchool();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authLoading, viewingSchoolId, isMasterAdmin]);

  const loading = authLoading || schoolStatus === 'loading';

  return (
    <SchoolContext.Provider value={{
      school,
      schoolId: school?.id ?? null,
      schoolStatus,
      loading,
      refetch: fetchSchool,
    }}>
      {children}
    </SchoolContext.Provider>
  );
};
