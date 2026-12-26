import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const SESSION_COOKIE_NAME = "media_ledger_session";
const SESSION_MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // سنة كاملة (البيانات لا تُحذف أبداً)

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString("hex");
let warnedEphemeralSecret = false;

function getSessionSecret() {
  const configured =
    process.env.SESSION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (!configured) {
    if (process.env.NODE_ENV === "production" && !warnedEphemeralSecret) {
      warnedEphemeralSecret = true;
      console.warn("[Media Ledger Auth] SESSION_SECRET is not set; using an ephemeral secret (sessions reset on restart).");
    }
    return crypto.createHash("sha256").update(`media-session:${EPHEMERAL_SESSION_SECRET}`).digest("hex");
  }
  return crypto.createHash("sha256").update(`media-session:${configured}`).digest("hex");
}

export function getSupabaseConfig() {
  let url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "") || "";
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || "").trim();
  if (!url || !key) return null;
  const dashMatch = url.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dashMatch?.[1]) url = `https://${dashMatch[1]}.supabase.co`;
  url = url.replace(/\/rest\/v1\/?$/i, "");
  return { url, key };
}

export function hashUserId(sub) {
  return crypto.createHash("sha256").update(`media:${sub}`).digest("hex").slice(0, 24);
}

function signPayload(payloadB64) {
  return crypto.createHmac("sha256", getSessionSecret()).update(payloadB64).digest("base64url");
}

export function createSessionToken(user) {
  const payload = {
    sub: user.sub,
    email: user.email,
    name: user.name,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${payloadB64}.${signPayload(payloadB64)}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.sub !== "string" || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      sub: parsed.sub,
      email: typeof parsed.email === "string" ? parsed.email : "",
      name: typeof parsed.name === "string" ? parsed.name : parsed.email || "User"
    };
  } catch {
    return null;
  }
}

export function getSessionUser(req) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === SESSION_COOKIE_NAME) {
      return verifySessionToken(decodeURIComponent(val));
    }
  }
  return null;
}

export function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`
  ];
  if (isProd) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(res) {
  const isProd = process.env.NODE_ENV === "production";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0"
  ];
  if (isProd) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString("hex") };
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function getDataDir() {
  return path.join(process.cwd(), "data");
}

async function readLocalAccounts() {
  try {
    const raw = await fs.readFile(path.join(getDataDir(), "accounts.json"), "utf-8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    if (err?.code === "ENOENT") return {};
    throw err;
  }
}

async function writeLocalAccounts(accounts) {
  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, "accounts.json");
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, JSON.stringify(accounts, null, 2), "utf-8");
  await fs.rename(tmp, filePath);
}

function cloudUnavailable() {
  const error = new Error("تعذر الاتصال بالحفظ السحابي. حاول مرة أخرى. / Cloud storage unavailable. Please retry.");
  error.status = 503;
  error.code = "CLOUD_UNAVAILABLE";
  return error;
}

async function cloudRequest(url, options) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw cloudUnavailable();
    return response;
  } catch {
    throw cloudUnavailable();
  }
}

async function cloudRows(response) {
  try {
    const rows = await response.json();
    if (!Array.isArray(rows)) throw cloudUnavailable();
    return rows;
  } catch {
    throw cloudUnavailable();
  }
}

export async function loginOrRegisterCloudAccount(rawEmail, password) {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("يرجى إدخال بريد إلكتروني صحيح (مثل name@gmail.com).");
  }
  if (!password || password.length < 6 || password.length > 128) {
    throw new Error("كلمة المرور يجب أن تكون 6 أحرف على الأقل.");
  }

  const sb = getSupabaseConfig();
  if (sb) {
    const findRes = await cloudRequest(
      `${sb.url}/rest/v1/anime_accounts?email=eq.${encodeURIComponent(email)}&select=*&limit=1`,
      { headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}`, Accept: "application/json" } }
    );
    const rows = await cloudRows(findRes);
    if (rows.length > 0) {
      const row = rows[0];
      if (!verifyPassword(password, row.salt, row.password_hash)) {
        throw new Error("كلمة المرور غير صحيحة لهذا الحساب.");
      }
      return {
        created: false,
        user: { sub: row.id, email: row.email, name: row.name || row.email.split("@")[0] }
      };
    }
    const { salt, hash } = hashPassword(password);
    const id = `email_${crypto.createHash("sha256").update(email).digest("hex").slice(0, 20)}`;
    const name = email.split("@")[0].slice(0, 60);
    await cloudRequest(`${sb.url}/rest/v1/anime_accounts`, {
      method: "POST",
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        id,
        email,
        name,
        salt,
        password_hash: hash,
        created_at: new Date().toISOString()
      })
    });
    return { created: true, user: { sub: id, email, name } };
  }

  const accounts = await readLocalAccounts();
  const existing = accounts[email];
  if (existing) {
    if (!verifyPassword(password, existing.salt, existing.passwordHash)) {
      throw new Error("كلمة المرور غير صحيحة لهذا الحساب.");
    }
    return { created: false, user: { sub: existing.id, email: existing.email, name: existing.name } };
  }

  const { salt, hash } = hashPassword(password);
  const id = `email_${crypto.createHash("sha256").update(email).digest("hex").slice(0, 20)}`;
  const name = email.split("@")[0].slice(0, 60);
  accounts[email] = { id, email, name, salt, passwordHash: hash, createdAt: new Date().toISOString() };
  await writeLocalAccounts(accounts);
  return { created: true, user: { sub: id, email, name } };
}

export async function readMediaLedger(userId) {
  const sb = getSupabaseConfig();
  if (sb && userId) {
    const key = `media_u_${hashUserId(userId)}`;
    const res = await cloudRequest(
      `${sb.url}/rest/v1/anime_ledgers?user_key=eq.${encodeURIComponent(key)}&select=anime_list,updated_at&limit=1`,
      { headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}`, Accept: "application/json" } }
    );
    const rows = await cloudRows(res);
    if (!rows.length) return null;
    if (!Array.isArray(rows[0]?.anime_list)) throw cloudUnavailable();
    return {
      library: rows[0].anime_list,
      updatedAt: typeof rows[0].updated_at === "string" ? rows[0].updated_at : new Date().toISOString()
    };
  }

  const filePath = userId
    ? path.join(getDataDir(), "ledgers", `media_u_${hashUserId(userId)}.json`)
    : path.join(getDataDir(), "media-ledger.json");
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.library)) return null;
    return {
      library: parsed.library,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString()
    };
  } catch (err) {
    if (err?.code === "ENOENT") return null;
    throw err;
  }
}

export async function writeMediaLedger(library, updatedAt = new Date().toISOString(), userId = null) {
  const sb = getSupabaseConfig();
  if (sb && userId) {
    const key = `media_u_${hashUserId(userId)}`;
    await cloudRequest(`${sb.url}/rest/v1/anime_ledgers?on_conflict=user_key`, {
      method: "POST",
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify({ user_key: key, anime_list: library, updated_at: updatedAt })
    });
    return { library, updatedAt };
  }

  const filePath = userId
    ? path.join(getDataDir(), "ledgers", `media_u_${hashUserId(userId)}.json`)
    : path.join(getDataDir(), "media-ledger.json");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const payload = { library, updatedAt };
  const tmp = `${filePath}.tmp-${crypto.randomUUID()}`;
  await fs.writeFile(tmp, JSON.stringify(payload, null, 2), "utf-8");
  await fs.rename(tmp, filePath);
  return payload;
}
