// In-memory fake of the chrome.* APIs the extension uses. Install with installChromeFake(), remove with
// uninstallChromeFake(). Every method keeps the shape of the real promise-based API.

type Listener = (...args: unknown[]) => unknown;

export class FakeEvent {
  readonly listeners: Listener[] = [];
  addListener(fn: Listener): void {
    this.listeners.push(fn);
  }
  removeListener(fn: Listener): void {
    const i = this.listeners.indexOf(fn);
    if (i >= 0) this.listeners.splice(i, 1);
  }
  hasListener(fn: Listener): boolean {
    return this.listeners.includes(fn);
  }
  /** Calls every listener and waits for the ones that return a promise. */
  async fire(...args: unknown[]): Promise<void> {
    await Promise.all(this.listeners.map((fn) => fn(...args)));
  }
}

class FakeStorageArea {
  data: Record<string, unknown> = {};
  constructor(
    private readonly areaName: string,
    private readonly onChanged: FakeEvent,
  ) {}
  get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
    const list = keys == null ? Object.keys(this.data) : Array.isArray(keys) ? keys : [keys];
    const out: Record<string, unknown> = {};
    for (const k of list) if (k in this.data) out[k] = structuredClone(this.data[k]);
    return Promise.resolve(out);
  }
  set(items: Record<string, unknown>): Promise<void> {
    const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
    for (const [k, v] of Object.entries(items)) {
      changes[k] = { oldValue: this.data[k], newValue: structuredClone(v) };
      this.data[k] = structuredClone(v);
    }
    void this.onChanged.fire(changes, this.areaName);
    return Promise.resolve();
  }
  remove(keys: string | string[]): Promise<void> {
    const changes: Record<string, { oldValue?: unknown }> = {};
    for (const k of Array.isArray(keys) ? keys : [keys]) {
      if (!(k in this.data)) continue;
      changes[k] = { oldValue: this.data[k] };
      delete this.data[k];
    }
    if (Object.keys(changes).length) void this.onChanged.fire(changes, this.areaName);
    return Promise.resolve();
  }
}

export interface RegisteredScript {
  id: string;
  matches?: string[];
  js?: string[];
  css?: string[];
  runAt?: string;
  [key: string]: unknown;
}

export interface ChromeFake {
  storage: { sync: FakeStorageArea; local: FakeStorageArea; onChanged: FakeEvent };
  permissions: {
    /** Origins currently granted. */
    granted: Set<string>;
    /** Origins the browser treats as required (cannot be removed). */
    required: Set<string>;
    /** What the next request() answers. */
    answer: boolean;
    requests: string[][];
    removed: string[][];
    contains: (p: { origins?: string[] }) => Promise<boolean>;
    request: (p: { origins?: string[] }) => Promise<boolean>;
    remove: (p: { origins?: string[] }) => Promise<boolean>;
    onAdded: FakeEvent;
    onRemoved: FakeEvent;
  };
  scripting: {
    scripts: Map<string, RegisteredScript>;
    calls: string[];
    registerContentScripts: (s: RegisteredScript[]) => Promise<void>;
    updateContentScripts: (s: RegisteredScript[]) => Promise<void>;
    unregisterContentScripts: (f?: { ids?: string[] }) => Promise<void>;
    getRegisteredContentScripts: (f?: { ids?: string[] }) => Promise<RegisteredScript[]>;
  };
  runtime: {
    id: string;
    onInstalled: FakeEvent;
    onStartup: FakeEvent;
    onMessage: FakeEvent;
    getURL: (p: string) => string;
    /** Messages sent with sendMessage, in order. */
    sent: unknown[];
    sendMessage: (message: unknown) => Promise<unknown>;
    /** How many times openOptionsPage() was called. */
    optionsOpened: number;
    openOptionsPage: () => Promise<void>;
  };
  i18n: { getMessage: (key: string, subs?: string | string[]) => string };
}

/** Lets pending fake calls finish (each fake scripting call waits one macrotask). */
export async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

export function installChromeFake(): ChromeFake {
  const onChanged = new FakeEvent();
  const scripts = new Map<string, RegisteredScript>();
  const calls: string[] = [];
  const delay = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const fake: ChromeFake = {
    storage: {
      sync: new FakeStorageArea('sync', onChanged),
      local: new FakeStorageArea('local', onChanged),
      onChanged,
    },
    permissions: {
      granted: new Set(),
      required: new Set(),
      answer: true,
      requests: [],
      removed: [],
      contains: (p) => Promise.resolve((p.origins ?? []).every((o) => fake.permissions.granted.has(o))),
      request: (p) => {
        fake.permissions.requests.push(p.origins ?? []);
        if (!fake.permissions.answer) return Promise.resolve(false);
        const added = (p.origins ?? []).filter((o) => !fake.permissions.granted.has(o));
        for (const o of added) fake.permissions.granted.add(o);
        if (added.length) void fake.permissions.onAdded.fire({ origins: added });
        return Promise.resolve(true);
      },
      remove: (p) => {
        const origins = p.origins ?? [];
        if (origins.some((o) => fake.permissions.required.has(o))) {
          return Promise.reject(new Error('You cannot remove required permissions.'));
        }
        fake.permissions.removed.push(origins);
        const gone = origins.filter((o) => fake.permissions.granted.delete(o));
        if (gone.length) void fake.permissions.onRemoved.fire({ origins: gone });
        return Promise.resolve(gone.length > 0);
      },
      onAdded: new FakeEvent(),
      onRemoved: new FakeEvent(),
    },
    scripting: {
      scripts,
      calls,
      // Each call yields once, like the real async API, so racing callers interleave.
      registerContentScripts: async (list) => {
        await delay();
        for (const s of list) {
          if (scripts.has(s.id)) throw new Error(`Duplicate script ID '${s.id}'`);
        }
        for (const s of list) scripts.set(s.id, structuredClone(s));
        calls.push(`register:${list.map((s) => s.id).join(',')}`);
      },
      updateContentScripts: async (list) => {
        await delay();
        for (const s of list) {
          const old = scripts.get(s.id);
          if (!old) throw new Error(`No script with ID '${s.id}'`);
          scripts.set(s.id, { ...old, ...structuredClone(s) });
        }
        calls.push(`update:${list.map((s) => s.id).join(',')}`);
      },
      unregisterContentScripts: async (f) => {
        await delay();
        const ids = f?.ids ?? [...scripts.keys()];
        for (const id of ids) {
          if (!scripts.has(id)) throw new Error(`Nonexistent script ID '${id}'`);
        }
        for (const id of ids) scripts.delete(id);
        calls.push(`unregister:${ids.join(',')}`);
      },
      getRegisteredContentScripts: async (f) => {
        await delay();
        const all = [...scripts.values()].map((s) => structuredClone(s));
        return f?.ids ? all.filter((s) => f.ids?.includes(s.id)) : all;
      },
    },
    runtime: {
      id: 'fake',
      onInstalled: new FakeEvent(),
      onStartup: new FakeEvent(),
      onMessage: new FakeEvent(),
      getURL: (p) => `chrome-extension://fake/${p}`,
      sent: [],
      sendMessage: (message) => {
        fake.runtime.sent.push(structuredClone(message));
        return Promise.resolve(undefined);
      },
      optionsOpened: 0,
      openOptionsPage: () => {
        fake.runtime.optionsOpened += 1;
        return Promise.resolve();
      },
    },
    // Returns the key itself (then `:` and the substitutions, if any), so tests can assert which message was shown.
    i18n: {
      getMessage: (key, subs) => (subs === undefined ? key : `${key}:${[subs].flat().join(',')}`),
    },
  };
  Reflect.set(globalThis, 'chrome', fake);
  return fake;
}

export function uninstallChromeFake(): void {
  Reflect.deleteProperty(globalThis, 'chrome');
}
