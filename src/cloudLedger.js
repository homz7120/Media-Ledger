import { useCallback, useEffect, useRef, useState } from "react";

async function ledgerRequest(method, library, signal) {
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
  return response.json();
}

// One account session: loading must succeed before edits, and writes stay ordered.
export function createLedgerSync({ onChange, request = ledgerRequest, delay = 650 }) {
  let state = { library: [], hydrated: false, status: "loading" };
  let disposed = false;
  let loading = false;
  let saving = false;
  let revision = 0;
  let savedRevision = 0;
  let timer;
  const controller = new AbortController();
  const emit = (patch) => {
    if (disposed) return;
    state = { ...state, ...patch };
    onChange(state);
  };
  const scheduleSave = () => {
    clearTimeout(timer);
    timer = setTimeout(save, delay);
  };
  async function load() {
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
  async function save() {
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
    update(value) {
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

export function useCloudLedger(user) {
  const owner = user?.sub || null;
  const sync = useRef(null);
  const [snapshot, setSnapshot] = useState({ owner: null, library: [], hydrated: false, status: "loading" });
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
  const setLibrary = useCallback((value) => {
    if (sync.current?.owner === owner) sync.current.session.update(value);
  }, [owner]);
  const retry = useCallback(() => {
    if (sync.current?.owner === owner) return sync.current.session.retry();
  }, [owner]);
  const current = owner && snapshot.owner === owner;
  return {
    library: current ? snapshot.library : [],
    hydrated: Boolean(current && snapshot.hydrated),
    status: current ? snapshot.status : "loading",
    setLibrary,
    retry
  };
}
