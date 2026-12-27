import type { Request, Response, NextFunction, RequestHandler } from "express";

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createSecurityHeadersMiddleware({
  isProd = process.env.NODE_ENV === "production"
}: { isProd?: boolean } = {}): RequestHandler {
  const scriptSrc = isProd ? "'self'" : "'self' 'unsafe-inline' 'unsafe-eval'";
  const connectSrc = isProd ? "'self' https://api.strem.io" : "'self' https://api.strem.io ws: wss:";
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' https: data: blob:",
    `connect-src ${connectSrc}`
  ].join("; ");

  return function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
    res.removeHeader("X-Powered-By");
    res.setHeader("Content-Security-Policy", csp);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (isProd) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  };
}

export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return undefined;
  if (typeof value === "string") {
    return value.replace(CONTROL_CHARS_RE, "");
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 600).map((entry) => sanitizeValue(entry, depth + 1));
  }
  const src = value as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = sanitizeValue(src[key], depth + 1);
  }
  return clean;
}

export function sanitizeRequestMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === "object") {
    const cleanQuery = sanitizeValue(req.query);
    if (cleanQuery && typeof cleanQuery === "object") {
      req.query = cleanQuery as Request["query"];
    }
  }
  if (req.params && typeof req.params === "object") {
    const cleanParams = sanitizeValue(req.params);
    if (cleanParams && typeof cleanParams === "object") {
      req.params = cleanParams as Request["params"];
    }
  }
  next();
}

export function cleanInput(value: unknown, maxLen = 180): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).replace(CONTROL_CHARS_RE, "").trim().slice(0, maxLen);
}

function isPrivateOrLocalHostname(rawHost = ""): boolean {
  const host = String(rawHost || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1
  const v4Mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  const ipv4Candidate = v4Mapped ? v4Mapped[1] : host;

  const ipv4 = ipv4Candidate.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata SSRF
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  }

  // IPv6 unique local (fc00::/7) and link-local (fe80::/10)
  if (/^(?:fc|fd|fe8|fe9|fea|feb)/i.test(host) && host.includes(":")) {
    return true;
  }

  return false;
}

export function isSafeExternalHttpsUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string" && !(rawUrl instanceof URL)) return "";
  try {
    const url = new URL(String(rawUrl).trim());
    if (url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    if (isPrivateOrLocalHostname(url.hostname)) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function parseAllowedEmails(raw: string | undefined = process.env.ALLOWED_EMAILS): Set<string> {
  const set = new Set<string>();
  if (!raw || typeof raw !== "string") return set;
  for (const part of raw.split(",")) {
    const email = part.trim().toLowerCase();
    if (email && EMAIL_RE.test(email)) set.add(email);
  }
  return set;
}

export function isAdminConfigured(raw: string | undefined = process.env.ALLOWED_EMAILS): boolean {
  return parseAllowedEmails(raw).size > 0;
}

export function isAdminUser(
  user: { email?: string | null } | null | undefined,
  raw: string | undefined = process.env.ALLOWED_EMAILS
): boolean {
  const email = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  if (!email) return false;
  return parseAllowedEmails(raw).has(email);
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs?: number;
  max?: number;
  message?: string;
  maxTrackedIps?: number;
  now?: () => number;
  keyGenerator?: (req: Request) => string;
}

export function createRateLimiter({
  windowMs = 60_000,
  max = 30,
  message = "Too many requests. Please slow down and try again shortly.",
  maxTrackedIps = 5000,
  now = () => Date.now(),
  keyGenerator = (req: Request) => req.ip || req.socket?.remoteAddress || "unknown"
}: RateLimiterOptions = {}): RequestHandler {
  const hits = new Map<string, RateLimitEntry>();

  function prune(currentTime: number): void {
    for (const [key, entry] of hits) {
      if (entry.resetAt <= currentTime) hits.delete(key);
    }
    while (hits.size >= maxTrackedIps) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey === undefined) break;
      hits.delete(oldestKey);
    }
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const currentTime = now();
    if (hits.size > 1000 || hits.size >= maxTrackedIps) {
      prune(currentTime);
    }

    const key = String(keyGenerator(req) || "unknown");
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      entry = { count: 0, resetAt: currentTime + windowMs };
    }
    entry.count += 1;
    hits.set(key, entry);

    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000));
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(resetSeconds));
      res.status(429).json({
        error: message,
        retryAfterSeconds: resetSeconds
      });
      return;
    }
    next();
  };
}
