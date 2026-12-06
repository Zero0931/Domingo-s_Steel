// Turns any thrown thing (Supabase/PostgREST error, network error, JS error)
// into a short message a non-technical user can act on.

interface PgLikeError {
  message?: string;
  details?: string | null;
  detail?: string | null;
  hint?: string | null;
  code?: string;
  status?: number;
}

const CODE_MESSAGES: Record<string, string> = {
  INSUFFICIENT_STOCK: 'Not enough stock',
  STOCK_RESERVED: 'Stock is reserved for orders',
  NOT_ALLOWED: "You don't have access to do that",
  NOT_FOUND: 'Not found',
  INVALID_INPUT: 'Check your entries',
  BAD_STATUS: 'That step is not allowed',
  LEDGER_IMMUTABLE: 'Stock history cannot be edited',
  LAST_OWNER: 'At least one owner is required',
};

export class AppError extends Error {
  constructor(
    message: string,
    public detail?: string,
    public code?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function isNetworkError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? '');
  return /Failed to fetch|NetworkError|Network request failed|Load failed|fetch failed|ERR_INTERNET/i.test(msg);
}

export function isAuthError(err: unknown): boolean {
  const e = err as PgLikeError;
  return e?.code === 'PGRST301' || e?.code === 'PGRST303' || /JWT expired|invalid JWT|refresh token/i.test(e?.message ?? '');
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (isNetworkError(err)) return new AppError("Can't reach the server", 'Check your internet and try again.', 'NETWORK');
  if (isAuthError(err)) return new AppError('Session expired', 'Please sign in again.', 'AUTH');

  const e = (err ?? {}) as PgLikeError;
  const msg = (e.message ?? '').trim();
  const detail = (e.details ?? e.detail ?? undefined) || undefined;

  if (CODE_MESSAGES[msg]) return new AppError(CODE_MESSAGES[msg], detail, msg);

  switch (e.code) {
    case '42501':
      return new AppError("You don't have access to do that", undefined, e.code);
    case '23505':
      return new AppError('Already exists', /sku/i.test(msg) ? 'That SKU is already used.' : /code/i.test(msg) ? 'That code is already used.' : undefined, e.code);
    case '23514':
      return new AppError('Value not allowed', /reserved/.test(msg) ? 'Stock is reserved for orders.' : undefined, e.code);
    case '23503':
      return new AppError('Still in use', 'It has stock history. Deactivate it instead.', e.code);
    case '22P02':
    case '22003':
      return new AppError('Check your entries', undefined, e.code);
    case 'PGRST116':
      return new AppError('Not found', undefined, e.code);
  }

  if (/Invalid login credentials/i.test(msg)) return new AppError('Wrong email or password');
  if (/Email not confirmed/i.test(msg)) return new AppError('Email not confirmed yet');
  if (/rate limit|too many/i.test(msg)) return new AppError('Too many tries. Wait a moment.');

  return new AppError('Something went wrong', msg && msg.length < 140 ? msg : undefined, e.code);
}

/** "Not enough stock — PVC Partition 40-PT005: 2 available" */
export function errorText(err: unknown): string {
  const a = toAppError(err);
  return a.detail ? `${a.message} — ${a.detail}` : a.message;
}
