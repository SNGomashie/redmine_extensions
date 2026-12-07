// The one REST client for Redmine: base-URL aware, API key in a header, pagination, typed errors.
// Responses stay `unknown` here; endpoint modules check their shape with type guards.

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export type RedmineErrorKind =
  | 'unauthorized' // 401: unknown or revoked key
  | 'forbidden' // 403: no permission, or "Enable REST web service" is off
  | 'not_found' // 404
  | 'unprocessable' // 422: validation failed, `messages` has Redmine's reasons
  | 'server' // 5xx
  | 'http' // any other non-2xx status
  | 'network' // fetch threw: offline, DNS, CORS
  | 'invalid_response'; // not JSON, or not the expected shape

export class RedmineError extends Error {
  readonly kind: RedmineErrorKind;
  /** HTTP status; 0 for `network`. */
  readonly status: number;
  /** Redmine's validation messages (422); empty otherwise. */
  readonly messages: readonly string[];

  constructor(kind: RedmineErrorKind, status: number, message: string, messages: readonly string[] = []) {
    super(message);
    this.name = 'RedmineError';
    this.kind = kind;
    this.status = status;
    this.messages = messages;
  }
}

export type ParamValue = string | number | boolean | undefined;
export type Params = Readonly<Record<string, ParamValue>>;

export interface ClientOptions {
  /** Normalized base URL: `scheme://host[:port][/sub/path]`, no trailing slash. */
  baseUrl: string;
  apiKey: string;
  fetch?: FetchFn;
}

export interface RedmineClient {
  readonly baseUrl: string;
  get(path: string, params?: Params): Promise<unknown>;
  /** Every item of `collectionKey` over all pages (`limit=100`, `offset`, until `total_count`). */
  getAll(path: string, collectionKey: string, params?: Params): Promise<unknown[]>;
  put(path: string, body: unknown): Promise<unknown>;
}

export const PAGE_SIZE = 100;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function statusKind(status: number): RedmineErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 422) return 'unprocessable';
  if (status >= 500 && status <= 599) return 'server';
  return 'http';
}

function errorMessages(body: unknown): string[] {
  const errors = isRecord(body) ? body['errors'] : undefined;
  return Array.isArray(errors) ? errors.filter((e): e is string => typeof e === 'string') : [];
}

/** Parses a body as JSON; an empty body (204, or 200 with nothing) is `undefined`. */
function parseBody(text: string): { ok: true; value: unknown } | { ok: false } {
  if (text.trim() === '') return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

export function createClient(options: ClientOptions): RedmineClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchFn: FetchFn = options.fetch ?? ((url, init) => fetch(url, init));

  function buildUrl(path: string, params: Params = {}): string {
    // Only paths under the base URL: never an absolute or protocol-relative URL the key could be sent to.
    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new TypeError('A Redmine path starts with a single "/"');
    }
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) query.append(name, String(value));
    }
    const search = query.toString();
    return `${baseUrl}${path}${search ? `?${search}` : ''}`;
  }

  async function send(
    method: 'GET' | 'PUT',
    path: string,
    params?: Params,
    body?: unknown,
  ): Promise<{ status: number; value: unknown }> {
    const url = buildUrl(path, params);
    const headers: Record<string, string> = { 'X-Redmine-API-Key': options.apiKey, Accept: 'application/json' };
    const init: RequestInit = {
      method,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      // Browsers re-send custom headers on a redirect: never let the key follow one (SSO, proxy, https → http).
      redirect: 'error',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    // Error messages name the method and path only: never the key, never the query.
    const what = `${method} ${path}`;
    let response: Response;
    try {
      response = await fetchFn(url, init);
    } catch {
      throw new RedmineError('network', 0, `${what}: network error`);
    }
    let text: string;
    try {
      text = response.status === 204 ? '' : await response.text();
    } catch {
      throw new RedmineError('network', 0, `${what}: network error`);
    }
    const parsed = parseBody(text);
    if (!response.ok) {
      const kind = statusKind(response.status);
      const messages = kind === 'unprocessable' && parsed.ok ? errorMessages(parsed.value) : [];
      throw new RedmineError(kind, response.status, `${what}: HTTP ${response.status}`, messages);
    }
    if (!parsed.ok) throw new RedmineError('invalid_response', response.status, `${what}: not JSON`);
    return { status: response.status, value: parsed.value };
  }

  const request = async (method: 'GET' | 'PUT', path: string, params?: Params, body?: unknown): Promise<unknown> =>
    (await send(method, path, params, body)).value;

  async function getAll(path: string, collectionKey: string, params: Params = {}): Promise<unknown[]> {
    const items: unknown[] = [];
    for (;;) {
      const { status, value: page } = await send('GET', path, { ...params, limit: PAGE_SIZE, offset: items.length });
      const collection = isRecord(page) ? page[collectionKey] : undefined;
      if (!isRecord(page) || !Array.isArray(collection)) {
        throw new RedmineError('invalid_response', status, `GET ${path}: no ${collectionKey} list`);
      }
      items.push(...(collection as unknown[]));
      const total = page['total_count'];
      // Lists without total_count are not paginated. An empty page ends the loop whatever the count says.
      if (typeof total !== 'number' || collection.length === 0 || items.length >= total) return items;
    }
  }

  return {
    baseUrl,
    get: (path, params) => request('GET', path, params),
    getAll,
    put: (path, body) => request('PUT', path, undefined, body),
  };
}
