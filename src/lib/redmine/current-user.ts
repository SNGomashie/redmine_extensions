// "Test connection": who does this API key belong to? `GET <base>/users/current.json` through the client.
import { isRecord, RedmineError, type RedmineClient } from './client';

export type ConnectionResult =
  | { kind: 'ok'; name: string; login: string }
  | { kind: 'rejected' } // 401: unknown or revoked key
  | { kind: 'disabled' } // 403: "Enable REST web service" is off
  | { kind: 'unreachable' } // network error, CORS, DNS
  | { kind: 'error'; status: number };

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export async function checkConnection(client: RedmineClient): Promise<ConnectionResult> {
  let body: unknown;
  try {
    body = await client.get('/users/current.json');
  } catch (error) {
    if (!(error instanceof RedmineError)) throw error;
    if (error.kind === 'unauthorized') return { kind: 'rejected' };
    if (error.kind === 'forbidden') return { kind: 'disabled' };
    if (error.kind === 'network') return { kind: 'unreachable' };
    return { kind: 'error', status: error.status };
  }
  const user = isRecord(body) ? body['user'] : undefined;
  const login = isRecord(user) ? str(user['login']) : '';
  // A 2xx answer that is not Redmine's user JSON (the client already rejected non-JSON and non-2xx).
  if (!isRecord(user) || !login) return { kind: 'error', status: 200 };
  const name = [str(user['firstname']), str(user['lastname'])].filter(Boolean).join(' ') || login;
  return { kind: 'ok', name, login };
}
