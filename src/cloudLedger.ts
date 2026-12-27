import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthUser, MediaEntry } from "./types.ts";

export type LedgerSyncStatus = "loading" | "saved" | "saving" | "load-error" | "save-error";

export interface LedgerSyncState {
  library: MediaEntry[];
  hydrated: boolean;
  status: LedgerSyncStatus;
}

export type LibraryUpdater = MediaEntry[] | ((prev: MediaEntry[]) => MediaEntry[]);

export interface LedgerRequestResponse {
  library?: MediaEntry[];
  ok?: boolean;
}

export type LedgerRequestFn = (
  method: "GET" | "PUT",
  library: MediaEntry[] | undefined,
  signal: AbortSignal
) => Promise<LedgerRequestResponse>;

export interface LedgerSyncSession {
  load: () => Promise<void>;
  update: (value: LibraryUpdater) => void;
  retry: () => Promise<void>;
  dispose: () => void;
}

async function ledgerRequest(
  method: "GET" | "PUT",
  library: MediaEntry[] | undefined,
  signal: AbortSignal
): Promise<LedgerRequestResponse> {
  const response = await fetch("/api/ledger", {
    method,
    credentials: "same-origin",
    signal,
    ...(method === "PUT" ? {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ library, updatedAt: new Date().toISOString() })
    } : {})
  });
  if (!response.ok) throw new Error("Library request failed");
  return (await response.json()) as LedgerRequestResponse;
}

// One account session: loading must succeed before edits, and writes stay ordered.
export function createLedgerSync({
  onChange,
  request = ledgerRequest,
  delay = 650
}: {
  onChange: (state: LedgerSyncState) => void;
  request?: LedgerRequestFn;
  delay?: number;
}): LedgerSyncSession {
  let state: LedgerSyncState = { library: [], hydrated: false, status: "loading" };
  let disposed = false;
  let loading = false;
  let saving = false;
  let revision = 0;
  let savedRevision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const emit = (patch: Partial<LedgerSyncState>) => {
    if (disposed) return;
    state = { ...state, ...patch };
    onChange(state);
  };
  const scheduleSave = () => {
    clearTimeout(timer);
    timer = setTimeout(save, delay);
  };
  async function load(): Promise<void> {
    if (disposed || loading || state.hydrated) return;
    loading = true;
    emit({ status: "loading" });
    try {
      const data = await request("GET", undefined, controller.signal);
      if (!Array.isArray(data?.library)) throw new Error("Invalid library response");
      emit({ library: data.library, hydrated: true, status: "saved" });
    } catch {
      emit({ status: "load-error" });
    } finally {
      loading = false;
    }
  }
  async function save(): Promise<void> {
    if (disposed || saving || !state.hydrated || revision === savedRevision) return;
    saving = true;
    const writingRevision = revision;
    emit({ status: "saving" });
    try {
      await request("PUT", state.library, controller.signal);
      savedRevision = writingRevision;
      emit({ status: revision === savedRevision ? "saved" : "saving" });
    } catch {
      emit({ status: "save-error" });
    } finally {
      saving = false;
      // A newer edit made during this request still needs its own write.
      if (!disposed && revision !== writingRevision) scheduleSave();
    }
  }
  return {
    load,
    update(value: LibraryUpdater) {
      if (disposed || !state.hydrated) return;
      const library = typeof value === "function" ? value(state.library) : value;
      revision++;
      emit({ library, status: "saving" });
      scheduleSave();
    },
    retry() {
      if (!state.hydrated) return load();
      clearTimeout(timer);
      return save();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
    }
  };
}

interface CloudLedgerSnapshot extends LedgerSyncState {
  owner: string | null;
}

export function useCloudLedger(user: AuthUser | null | undefined) {
  const owner = user?.sub || null;
  const sync = useRef<{ owner: string; session: LedgerSyncSession } | null>(null);
  const [snapshot, setSnapshot] = useState<CloudLedgerSnapshot>({
    owner: null,
    library: [],
    hydrated: false,
    status: "loading"
  });
  useEffect(() => {
    if (!owner) {
      setSnapshot({ owner: null, library: [], hydrated: false, status: "loading" });
      return;
    }
    const session = createLedgerSync({ onChange: (state) => setSnapshot({ owner, ...state }) });
    sync.current = { owner, session };
    session.load();
    return () => {
      session.dispose();
      sync.current = null;
    };
  }, [owner]);
  const setLibrary = useCallback((value: LibraryUpdater) => {
    if (sync.current?.owner === owner) sync.current.session.update(value);
  }, [owner]);
  const retry = useCallback(() => {
    if (sync.current?.owner === owner) return sync.current.session.retry();
    return undefined;
  }, [owner]);
  const current = Boolean(owner && snapshot.owner === owner);
  return {
    library: current ? snapshot.library : [],
    hydrated: Boolean(current && snapshot.hydrated),
    status: current ? snapshot.status : ("loading" as LedgerSyncStatus),
    setLibrary,
    retry
  };
}
