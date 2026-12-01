import { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react';
import type { Session, User, SupabaseClient } from '@supabase/supabase-js';
import type { AdminAccessDatabase } from '@/lib/admin/module-grants.types';
import { supabase } from '@/integrations/supabase/client';
import { loadOperationalProfile } from '@/lib/admin/operational-profile-recovery';

export type AuthAppUser = {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  avatar_url: string | null;
  is_active: boolean;
  auth_user_id: string | null;
  access_model: "legacy" | "scoped";
};

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  appUser: AuthAppUser | null;
  loading: boolean;
  profileLoading: boolean;
  profileUnavailable: boolean;
  retryProfile: () => void;
  isProductionOperator: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function normalizeRole(role?: string | null) {
  return (role || '').trim().toLocaleUpperCase('pt-BR');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [appUser, setAppUser] = useState<AuthAppUser | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const retryProfile = useCallback(() => {
    setAppUser(null);
    setProfileUnavailable(false);
    setProfileLoading(true);
    setProfileAttempt(n => n + 1);
  }, []);
  const currentUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const applySession = (nextSession: Session | null) => {
      const nextUserId = nextSession?.user?.id ?? null;
      const userChanged = currentUserIdRef.current !== nextUserId;

      currentUserIdRef.current = nextUserId;

      // Token/session refreshes for the same user must not invalidate an already
      // loaded operational profile. Only an actual identity change reloads it.
      if (userChanged) {
        setAppUser(null);
        setProfileLoading(!!nextUserId);
        setProfileUnavailable(false);
      } else if (!nextUserId) {
        setAppUser(null);
        setProfileLoading(false);
        setProfileUnavailable(false);
      }

      setSession(nextSession);
      setLoading(false);
    };

    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      applySession(newSession);
    });

    supabase.auth.getSession().then(({ data }) => {
      applySession(data.session);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  const profileUserId = session?.user?.id;
  useEffect(() => {
    const controller = new AbortController();
    if (!profileUserId) {
      setAppUser(null);
      setProfileLoading(false);
      setProfileUnavailable(false);
      return () => controller.abort();
    }

    setAppUser(null);
    setProfileLoading(true);
    setProfileUnavailable(false);
    const scoped = supabase as unknown as SupabaseClient<AdminAccessDatabase>;
    void loadOperationalProfile<AuthAppUser>(
      signal => scoped.from('app_users')
        .select('id,name,role,email,avatar_url,is_active,auth_user_id,access_model')
        .eq('auth_user_id', profileUserId)
        .eq('is_active', true)
        .abortSignal(signal)
        .maybeSingle(),
      profileUserId,
      controller.signal,
    ).then(result => {
      if (controller.signal.aborted || currentUserIdRef.current !== profileUserId) return;
      setAppUser(result.profile);
      setProfileUnavailable(result.state === 'unavailable');
      setProfileLoading(false);
    }).catch(() => {
      if (controller.signal.aborted || currentUserIdRef.current !== profileUserId) return;
      setAppUser(null);
      setProfileUnavailable(true);
      setProfileLoading(false);
    });
    return () => controller.abort();
  }, [profileUserId, profileAttempt]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    currentUserIdRef.current = null;
    setSession(null);
    setAppUser(null);
    setProfileLoading(false);
    setProfileUnavailable(false);
  }, []);

  const isProductionOperator = normalizeRole(appUser?.role) === 'PRODUÇÃO';

  return (
    <AuthContext.Provider value={{
      session,
      user: session?.user ?? null,
      appUser,
      loading,
      profileLoading,
      profileUnavailable,
      retryProfile,
      isProductionOperator,
      signIn,
      signOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
