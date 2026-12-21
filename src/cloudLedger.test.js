import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { createLedgerSync } from "./cloudLedger.js";

function setup(t, request) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let latest;
  const sync = createLedgerSync({ onChange: (state) => { latest = state; }, ...(request ? { request } : {}) });
  t.after(() => sync.dispose());
  return { sync, state: () => latest, flush: async () => { t.mock.timers.tick(650); await setImmediate(); } };
}
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("failed loads cannot upload cached data; retry hydrates without writing", async (t) => {
  const calls = [];
  let offline = true;
  const { sync, state, flush } = setup(t, async (method) => {
    calls.push(method);
    if (offline) throw new Error("offline");
    return { library: [{ id: "account-library" }] };
  });
  await sync.load();
  assert.equal(state().status, "load-error");
  assert.equal(state().hydrated, false);
  sync.update([{ id: "stale-cached-entry" }]);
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
    let latest;
    const sync = createLedgerSync({ onChange: (state) => { latest = state; } });
    await sync.load();
    assert.equal(latest.hydrated, false);
    assert.equal(latest.status, "load-error");
    sync.dispose();
  }
});

test("failed saves retain edits and retry reports success only after an HTTP success", async (t) => {
  let failSave = true;
  const puts = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    if (options.method === "GET") return Response.json({ library: [] });
    puts.push(JSON.parse(options.body).library);
    assert.equal(options.credentials, "same-origin");
    return failSave ? new Response(null, { status: 503 }) : Response.json({ ok: true });
  });
  const { sync, state, flush } = setup(t);
  await sync.load();
  sync.update([{ id: "new-edit" }]);
  await flush();
  assert.equal(state().status, "save-error");
  assert.deepEqual(state().library, [{ id: "new-edit" }]);
  failSave = false;
  await sync.retry();
  assert.equal(state().status, "saved");
  assert.deepEqual(puts, [[{ id: "new-edit" }], [{ id: "new-edit" }]]);
});

test("a slow earlier save cannot overwrite a newer edit", async (t) => {
  const first = deferred();
  const writes = [];
  const { sync, state, flush } = setup(t, async (method, library) => {
    if (method === "GET") return { library: [] };
    writes.push(library);
    if (writes.length === 1) await first.promise;
    return { ok: true };
  });
  await sync.load();
  sync.update([{ id: "first" }]);
  await flush();
  sync.update([{ id: "second" }]);
  sync.update((previous) => [...previous, { id: "third" }]);
  await flush();
  assert.equal(writes.length, 1);
  first.resolve();
  await setImmediate();
  await flush();
  assert.deepEqual(writes, [[{ id: "first" }], [{ id: "second" }, { id: "third" }]]);
  assert.equal(state().status, "saved");
});

test("signing out cancels pending saves and ignores a late load from the old account", async (t) => {
  const oldLoad = deferred();
  const oldStates = [];
  let signal;
  const old = createLedgerSync({ onChange: (state) => oldStates.push(state), request: (_method, _library, s) => { signal = s; return oldLoad.promise; } });
  const pending = old.load();
  old.dispose();
  assert.equal(signal.aborted, true);
  const { sync, state, flush } = setup(t, async (method) => {
    assert.equal(method, "GET");
    return { library: [{ id: "new-account" }] };
  });
  await sync.load();
  oldLoad.resolve({ library: [{ id: "old-account" }] });
  await pending;
  old.update([{ id: "must-not-save" }]);
  await flush();
  assert.equal(oldStates.length, 1);
  assert.equal(state().library[0].id, "new-account");
  sync.update([{ id: "unsaved-before-logout" }]);
  sync.dispose();
  await flush(); // A PUT would fail the request assertion above.
});
