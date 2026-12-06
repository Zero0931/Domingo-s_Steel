import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock, MapPinOff, Wrench } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { errorText } from '@/lib/errors';

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-steel-50 p-4">
      <div className="card w-full max-w-md animate-fade-in p-6 text-center">{children}</div>
    </div>
  );
}

export function SplashScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-steel-50 p-6" aria-busy="true">
      <img src="/logo.png" alt="Doming's Steel Trading" className="w-full max-w-xs animate-fade-in rounded" width={936} height={270} />
      <div className="mt-6 h-1 w-40 overflow-hidden rounded-full bg-steel-200">
        <div className="skeleton h-full w-full" />
      </div>
    </div>
  );
}

export function SetupPage() {
  return (
    <Centered>
      <Wrench className="mx-auto h-10 w-10 text-brand-700" aria-hidden />
      <h1 className="mt-3 text-lg font-bold">Database not connected</h1>
      <p className="mt-1 text-sm text-steel-600">
        Set <code className="rounded bg-steel-100 px-1">VITE_SUPABASE_URL</code> and{' '}
        <code className="rounded bg-steel-100 px-1">VITE_SUPABASE_ANON_KEY</code>, then reload.
      </p>
    </Centered>
  );
}

export function NoAccessPage() {
  const { profileError, signOut, reloadProfile, session } = useAuth();
  return (
    <Centered>
      <Lock className="mx-auto h-10 w-10 text-brand-700" aria-hidden />
      <h1 className="mt-3 text-lg font-bold">{profileError ? "Couldn't load your account" : 'No access yet'}</h1>
      <p className="mt-1 break-words text-sm text-steel-600">
        {profileError ? errorText(profileError) : `${session?.user.email ?? 'This account'} has no role. Ask the owner.`}
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <button className="btn-secondary" onClick={() => void signOut()}>
          Sign out
        </button>
        <button className="btn-primary" onClick={reloadProfile}>
          Retry
        </button>
      </div>
    </Centered>
  );
}

export function NotFoundPage() {
  return (
    <div className="card mx-auto max-w-md p-6 text-center">
      <MapPinOff className="mx-auto h-10 w-10 text-steel-400" aria-hidden />
      <h1 className="mt-3 text-lg font-bold">Page not found</h1>
      <Link to="/" className="btn-primary mt-4">
        Go home
      </Link>
    </div>
  );
}
