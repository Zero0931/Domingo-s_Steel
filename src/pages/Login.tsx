import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Eye as ViewIcon, HardHat, UserCog } from 'lucide-react';
import { isDemo } from '@/lib/supabase';
import { signInAsRole } from '@/demo/client';
import type { AppRole } from '@/types/db';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/errors';
import { Field } from '@/components/ui';

export function LoginPage() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email');
    if (!password) return setError('Enter your password');
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-900 via-brand-700 to-steel-900 p-4">
      <div className="w-full max-w-sm animate-slide-up">
        <img src="/logo.png" alt="Doming's Steel Trading" className="mb-6 w-full rounded-lg shadow-lg" width={936} height={270} />
        {isDemo ? (
          <DemoLogin />
        ) : (
        <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
          <h1 className="text-lg font-bold">Inventory sign in</h1>
          <Field label="Email">
            {(id) => (
              <input id={id} className="input" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            )}
          </Field>
          <Field label="Password">
            {(id) => (
              <div className="relative">
                <input
                  id={id}
                  className="input pr-12"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-steel-500"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                >
                  {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            )}
          </Field>
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700" role="alert">
              {error}
            </p>
          )}
          <button className="btn-primary w-full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        )}
      </div>
    </div>
  );
}

const ROLES: { role: AppRole; label: string; sub: string; icon: typeof UserCog }[] = [
  { role: 'owner', label: 'Owner', sub: 'Everything, all branches', icon: UserCog },
  { role: 'staff', label: 'Staff', sub: 'Main Branch only', icon: HardHat },
  { role: 'viewer', label: 'Viewer', sub: 'Read only', icon: ViewIcon },
];

function DemoLogin() {
  return (
    <div className="card p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">Sign in as</h1>
        <span className="chip bg-accent-300 text-steel-900">Demo</span>
      </div>
      <div className="mt-4 space-y-2">
        {ROLES.map((r) => (
          <button key={r.role} className="btn-secondary w-full justify-start py-3 text-left" onClick={() => signInAsRole(r.role)}>
            <r.icon className="h-5 w-5 flex-none text-brand-700" aria-hidden />
            <span className="min-w-0">
              <span className="block font-bold">{r.label}</span>
              <span className="block truncate text-xs font-normal text-steel-500">{r.sub}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-center text-xs text-steel-500">Sample data · saved on this device only</p>
    </div>
  );
}
