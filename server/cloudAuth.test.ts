import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { loginOrRegisterCloudAccount, readMediaLedger, writeMediaLedger } from "./cloudAuth.ts";
import type { MediaEntry } from "../src/types.ts";

async function isolatedStorage(t: TestContext): Promise<string> {
  const originalCwd = process.cwd();
  const originalEnv = { ...process.env };
  const dir = await fs.mkdtemp(path.join(originalCwd, ".storage-test-"));
  process.chdir(dir);
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  t.after(async () => {
    process.chdir(originalCwd);
    for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY"]) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

function enableCloud(): void {
  process.env.SUPABASE_URL = "https://storage.example.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-key";
}

const unavailable = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  "status" in err &&
  "code" in err &&
  (err as { status?: number }).status === 503 &&
  (err as { code?: string }).code === "CLOUD_UNAVAILABLE";

test("configured cloud auth never registers locally when the lookup fails", async (t) => {
  const dir = await isolatedStorage(t);
  // Even a valid local account must not substitute for a cloud account.
  await loginOrRegisterCloudAccount("existing@example.test", "local-password");
  const before = await fs.readFile(path.join(dir, "data/accounts.json"), "utf8");
  enableCloud();
  for (const response of [new Response(null, { status: 503 }), Response.json({ error: "bad response" }), new Response("invalid json")]) {
    t.mock.method(globalThis, "fetch", async () => response);
    await assert.rejects(loginOrRegisterCloudAccount("existing@example.test", "local-password"), unavailable);
    await assert.rejects(loginOrRegisterCloudAccount("new@example.test", "new-password"), unavailable);
  }
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("network unavailable"); });
  await assert.rejects(loginOrRegisterCloudAccount("new@example.test", "new-password"), unavailable);
  assert.equal(await fs.readFile(path.join(dir, "data/accounts.json"), "utf8"), before);
});

test("cloud registration and login still work, and wrong passwords are rejected", async (t) => {
  await isolatedStorage(t);
  enableCloud();
  let row: Record<string, unknown> | undefined;
  t.mock.method(globalThis, "fetch", async (_url: string | URL | Request, options?: RequestInit) => {
    assert.ok(options?.signal);
    if (options.method === "POST") {
      row = JSON.parse(String(options.body)) as Record<string, unknown>;
      return new Response(null, { status: 201 });
    }
    return Response.json(row ? [row] : []);
  });
  const created = await loginOrRegisterCloudAccount("User@Example.test", "cloud-password");
  assert.equal(created.created, true);
  const signedIn = await loginOrRegisterCloudAccount("user@example.test", "cloud-password");
  assert.equal(signedIn.created, false);
  assert.equal(signedIn.user.sub, created.user.sub);
  await assert.rejects(loginOrRegisterCloudAccount("user@example.test", "wrong-password"));
});

test("cloud ledger outages cannot read stale local data or acknowledge a local write", async (t) => {
  const dir = await isolatedStorage(t);
  await writeMediaLedger([{ id: "local-old" } as MediaEntry], "2026-01-01", "user-1");
  const [file] = await fs.readdir(path.join(dir, "data/ledgers"));
  const localPath = path.join(dir, "data/ledgers", file);
  const before = await fs.readFile(localPath, "utf8");
  enableCloud();
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(readMediaLedger("user-1"), unavailable);
  await assert.rejects(writeMediaLedger([{ id: "new-edit" } as MediaEntry], "2026-02-01", "user-1"), unavailable);
  assert.equal(await fs.readFile(localPath, "utf8"), before);
  t.mock.method(globalThis, "fetch", async (_url: string | URL | Request, options?: RequestInit) => {
    if (options?.method === "POST") return new Response(null, { status: 204 });
    return Response.json([{ anime_list: [{ id: "cloud" }], updated_at: "2026-02-01" }]);
  });
  assert.equal((await readMediaLedger("user-1"))?.library[0].id, "cloud");
  assert.equal((await writeMediaLedger([{ id: "new-edit" } as MediaEntry], "2026-02-01", "user-1")).library[0].id, "new-edit");
});

test("missing cloud ledgers are empty, malformed cloud data is an error", async (t) => {
  await isolatedStorage(t);
  enableCloud();
  t.mock.method(globalThis, "fetch", async () => Response.json([]));
  assert.equal(await readMediaLedger("user-1"), null);
  t.mock.method(globalThis, "fetch", async () => Response.json([{ anime_list: null }]));
  await assert.rejects(readMediaLedger("user-1"), unavailable);
});

test("unconfigured cloud storage preserves local login and per-account libraries", async (t) => {
  await isolatedStorage(t);
  const account = await loginOrRegisterCloudAccount("local@example.test", "local-password");
  assert.equal((await loginOrRegisterCloudAccount("local@example.test", "local-password")).created, false);
  await assert.rejects(loginOrRegisterCloudAccount("local@example.test", "wrong-password"));
  await writeMediaLedger([{ id: "private" } as MediaEntry], "2026-01-01", account.user.sub);
  assert.deepEqual((await readMediaLedger(account.user.sub))?.library, [{ id: "private" }]);
  assert.equal(await readMediaLedger("other-account"), null);
});
