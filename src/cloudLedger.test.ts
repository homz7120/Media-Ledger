import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { createLedgerSync, type LedgerRequestFn, type LedgerSyncState } from "./cloudLedger.ts";
import type { MediaEntry } from "./types.ts";

function setup(t: TestContext, request?: LedgerRequestFn) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let latest: LedgerSyncState | undefined;
  const sync = createLedgerSync({
    onChange: (state) => {
      latest = state;
    },
    ...(request ? { request } : {})
  });
  t.after(() => sync.dispose());
  return {
    sync,
    state: () => {
      assert.ok(latest, "Expected ledger state to have been emitted");
      return latest;
    },
    flush: async () => {
      t.mock.timers.tick(650);
      await setImmediate();
    }
  };
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const entry = (id: string): MediaEntry => ({ id, title: id, mediaType: "tv" });

test("failed loads cannot upload cached data; retry hydrates without writing", async (t) => {
  const calls: string[] = [];
  let offline = true;
  const { sync, state, flush } = setup(t, async (method) => {
    calls.push(method);
    if (offline) throw new Error("offline");
    return { library: [entry("account-library")] };
  });
  await sync.load();
  assert.equal(state().status, "load-error");
  assert.equal(state().hydrated, false);
  sync.update([entry("stale-cached-entry")]);
  await flush();
  assert.deepEqual(calls, ["GET"]);
  offline = false;
  await sync.retry();
  await flush();
  assert.equal(state().hydrated, true);
  assert.equal(state().library[0].id, "account-library");
  assert.deepEqual(calls, ["GET", "GET"]);
});

test("HTTP failures and malformed successful loads remain unhydrated", async (t) => {
  for (const response of [new Response(null, { status: 503 }), Response.json({}), new Response("broken")]) {
    t.mock.method(globalThis, "fetch", async () => response);
    let latest: LedgerSyncState | undefined;
    const sync = createLedgerSync({ onChange: (state) => { latest = state; } });
    await sync.load();
    assert.ok(latest);
    assert.equal(latest.hydrated, false);
    assert.equal(latest.status, "load-error");
    sync.dispose();
  }
});

test("failed saves retain edits and retry reports success only after an HTTP success", async (t) => {
  let failSave = true;
  const puts: MediaEntry[][] = [];
  t.mock.method(globalThis, "fetch", async (_url: Parameters<typeof globalThis.fetch>[0], options?: RequestInit) => {
    if (options?.method === "GET") return Response.json({ library: [] });
    const parsed = JSON.parse(String(options?.body || "{}")) as { library: MediaEntry[] };
    puts.push(parsed.library);
    assert.equal(options?.credentials, "same-origin");
    return failSave ? new Response(null, { status: 503 }) : Response.json({ ok: true });
  });
  const { sync, state, flush } = setup(t);
  await sync.load();
  sync.update([entry("new-edit")]);
  await flush();
  assert.equal(state().status, "save-error");
  assert.deepEqual(state().library, [entry("new-edit")]);
  failSave = false;
  await sync.retry();
  assert.equal(state().status, "saved");
  assert.deepEqual(puts, [[entry("new-edit")], [entry("new-edit")]]);
});

test("a slow earlier save cannot overwrite a newer edit", async (t) => {
  const first = deferred<void>();
  const writes: Array<MediaEntry[] | undefined> = [];
  const { sync, state, flush } = setup(t, async (method, library) => {
    if (method === "GET") return { library: [] };
    writes.push(library);
    if (writes.length === 1) await first.promise;
    return { ok: true };
  });
  await sync.load();
  sync.update([entry("first")]);
  await flush();
  sync.update([entry("second")]);
  sync.update((previous) => [...previous, entry("third")]);
  await flush();
  assert.equal(writes.length, 1);
  first.resolve();
  await setImmediate();
  await flush();
  assert.deepEqual(writes, [[entry("first")], [entry("second"), entry("third")]]);
  assert.equal(state().status, "saved");
});

test("signing out cancels pending saves and ignores a late load from the old account", async (t) => {
  const oldLoad = deferred<{ library: MediaEntry[] }>();
  const oldStates: LedgerSyncState[] = [];
  let signal: AbortSignal | undefined;
  const old = createLedgerSync({
    onChange: (state) => oldStates.push(state),
    request: (_method, _library, s) => {
      signal = s;
      return oldLoad.promise;
    }
  });
  const pending = old.load();
  old.dispose();
  assert.equal(signal?.aborted, true);
  const { sync, state, flush } = setup(t, async (method) => {
    assert.equal(method, "GET");
    return { library: [entry("new-account")] };
  });
  await sync.load();
  oldLoad.resolve({ library: [entry("old-account")] });
  await pending;
  old.update([entry("must-not-save")]);
  await flush();
  assert.equal(oldStates.length, 1);
  assert.equal(state().library[0].id, "new-account");
  sync.update([entry("unsaved-before-logout")]);
  sync.dispose();
  await flush(); // A PUT would fail the request assertion above.
});
