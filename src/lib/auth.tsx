import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { AppRole, Profile } from '@/types/db';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  profileError: unknown;
  role: AppRole | null;
  canWrite: boolean;
  isOwner: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  reloadProfile: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => alive && setSession(data.session))
      .catch(() => alive && setSession(null))
      .finally(() => alive && setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => {
      if (alive) setSession(s);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!supabase || !userId) {
      setProfile(null);
      setLoadedFor(null);
      return;
    }
    let alive = true;
    setProfileError(null);
    supabase
      .from('profiles')
      .select('id, full_name, role, branch_id')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setProfileError(error);
        setProfile((data as Profile) ?? null);
        setLoadedFor(userId);
      }, (err: unknown) => {
        if (!alive) return;
        setProfileError(err);
        setLoadedFor(userId);
      });
    return () => {
      alive = false;
    };
  }, [userId, reloadTick]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase is not configured');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut().catch(() => undefined);
    setProfile(null);
  }, []);

  const value = useMemo<AuthState>(() => {
    const role = profile?.role ?? null;
    return {
      loading: loading || (Boolean(userId) && loadedFor !== userId),
      session,
      profile,
      profileError,
      role,
      canWrite: role === 'owner' || role === 'staff',
      isOwner: role === 'owner',
      signIn,
      signOut,
      reloadProfile: () => setReloadTick((t) => t + 1),
    };
  }, [loading, session, profile, profileError, userId, loadedFor, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
