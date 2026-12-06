import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { useBranches, useLocations } from './queries';
import type { Branch, Location } from '@/types/db';

/** Which branch the user is looking at. null = all branches (owner/viewer only). */
interface ScopeState {
  branchId: string | null;
  setBranchId: (id: string | null) => void;
  branches: Branch[];
  /** Active locations within scope. */
  locations: Location[];
  /** All locations, any branch (for transfers). */
  allLocations: Location[];
  locationIds: string[] | null;
  locationName: (id: string) => string;
  /** Locations the current user can record activity at. */
  writableLocations: Location[];
}

const ScopeContext = createContext<ScopeState | null>(null);
const KEY = 'dst.branch';

export function ScopeProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const branchesQ = useBranches();
  const locationsQ = useLocations();
  const [branchId, setBranchIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(KEY) || null;
    } catch {
      return null;
    }
  });

  // Staff default to their own branch the first time.
  useEffect(() => {
    if (profile?.role === 'staff' && profile.branch_id && branchId === null) {
      setBranchIdState(profile.branch_id);
    }
  }, [profile, branchId]);

  // Drop a stale stored branch that no longer exists.
  useEffect(() => {
    if (branchId && branchesQ.data && !branchesQ.data.some((b) => b.id === branchId)) setBranchIdState(null);
  }, [branchId, branchesQ.data]);

  const value = useMemo<ScopeState>(() => {
    const branches = (branchesQ.data ?? []).filter((b) => b.is_active);
    const allLocations = (locationsQ.data ?? []).filter((l) => l.is_active);
    const locations = branchId ? allLocations.filter((l) => l.branch_id === branchId) : allLocations;
    const names = new Map((locationsQ.data ?? []).map((l) => [l.id, l.name]));
    const writableLocations =
      profile?.role === 'owner'
        ? // Selected branch (or, in "All branches", the owner's own branch) first, then the rest.
          (() => {
            const home = branchId ?? profile.branch_id;
            const first = allLocations.filter((l) => l.branch_id === home);
            return [...first, ...allLocations.filter((l) => l.branch_id !== home)];
          })()
        : profile?.role === 'staff'
          ? allLocations.filter((l) => l.branch_id === profile.branch_id)
          : [];
    return {
      branchId,
      setBranchId: (id) => {
        setBranchIdState(id);
        try {
          if (id) localStorage.setItem(KEY, id);
          else localStorage.removeItem(KEY);
        } catch {
          /* private mode: ignore */
        }
      },
      branches,
      locations,
      allLocations,
      locationIds: branchId ? locations.map((l) => l.id) : null,
      locationName: (id) => names.get(id) ?? '—',
      writableLocations,
    };
  }, [branchesQ.data, locationsQ.data, branchId, profile]);

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope() {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error('useScope must be used inside ScopeProvider');
  return ctx;
}

/** A location picker value that defaults to the first writable location once locations load. */
export function useDefaultLocation(prefer?: Location['type'], initial?: string | null) {
  const { writableLocations } = useScope();
  const [value, setValue] = useState(initial ?? '');
  useEffect(() => {
    if (value && writableLocations.some((l) => l.id === value)) return;
    const pick = (prefer && writableLocations.find((l) => l.type === prefer)) || writableLocations[0];
    if (pick) setValue(pick.id);
  }, [writableLocations, value, prefer]);
  return [value, setValue] as const;
}
