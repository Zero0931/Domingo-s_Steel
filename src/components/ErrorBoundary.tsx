import { Component, type ErrorInfo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { toAppError } from '@/lib/errors';

interface Props {
  children: ReactNode;
  /** Changing this value clears the error (e.g. route path). */
  resetKey?: string;
  /** Full-screen variant for the root boundary. */
  root?: boolean;
}

interface State {
  error: unknown;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[ui-error]', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const err = toAppError(this.state.error);
    const isChunk = /Loading chunk|dynamically imported module|Importing a module script failed/i.test(
      String((this.state.error as Error)?.message ?? ''),
    );
    return (
      <div className={this.props.root ? 'flex min-h-screen items-center justify-center p-4' : 'p-4'}>
        <div className="card mx-auto w-full max-w-md animate-fade-in p-6 text-center" role="alert">
          <TriangleAlert className="mx-auto h-10 w-10 text-brand-600" aria-hidden />
          <h2 className="mt-3 text-lg font-bold">{isChunk ? 'App was updated' : 'This screen hit a problem'}</h2>
          <p className="mt-1 text-sm text-steel-600">{isChunk ? 'Reload to get the latest version.' : err.detail ?? err.message}</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={() => (window.location.href = '/')}>
              Home
            </button>
            <button
              className="btn-primary"
              onClick={() => (isChunk || this.props.root ? window.location.reload() : this.setState({ error: null }))}
            >
              {isChunk ? 'Reload' : 'Try again'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
