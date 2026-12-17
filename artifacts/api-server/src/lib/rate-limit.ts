import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createClient } from "redis";
import { Counter } from "prom-client";
import { logger } from "./logger";
import { registry } from "./telemetry";

/**
 * Fixed-window rate limiting shared by every API instance through Redis (REDIS_URL).
 * Without REDIS_URL, or while Redis is unreachable, counters fall back to this
 * process's memory: limits still apply, just per instance. Requests are never
 * failed because Redis is down.
 */

export interface Hit {
  count: number;
  resetMs: number;
}

interface Store {
  hit(key: string, windowMs: number): Promise<Hit>;
  peek(key: string): Promise<Hit>;
  clear(key: string): Promise<void>;
}

class MemoryStore implements Store {
  private readonly windows = new Map<string, { count: number; expires: number }>();

  async hit(key: string, windowMs: number): Promise<Hit> {
    const now = Date.now();
    let w = this.windows.get(key);
    if (!w || w.expires <= now) {
      w = { count: 0, expires: now + windowMs };
      this.windows.set(key, w);
    }
    w.count += 1;
    if (this.windows.size > 50_000) this.sweep(now);
    return { count: w.count, resetMs: w.expires - now };
  }

  async peek(key: string): Promise<Hit> {
    const w = this.windows.get(key);
    const now = Date.now();
    return !w || w.expires <= now ? { count: 0, resetMs: 0 } : { count: w.count, resetMs: w.expires - now };
  }

  async clear(key: string) {
    this.windows.delete(key);
  }

  private sweep(now: number) {
    for (const [k, w] of this.windows) if (w.expires <= now) this.windows.delete(k);
  }
}

// INCR and set the expiry on the first hit, atomically, returning [count, ttl ms].
const HIT_SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local t = redis.call('PTTL', KEYS[1])
if t < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); t = tonumber(ARGV[1]) end
return {c, t}`;

type RedisClient = ReturnType<typeof createClient>;

class RedisStore implements Store {
  constructor(private readonly client: RedisClient, private readonly prefix = "drivevault:rl:") {}

  async hit(key: string, windowMs: number): Promise<Hit> {
    const [count, ttl] = (await this.client.eval(HIT_SCRIPT, { keys: [this.prefix + key], arguments: [String(windowMs)] })) as [number, number];
    return { count, resetMs: ttl };
  }

  async peek(key: string): Promise<Hit> {
    const [count, ttl] = await Promise.all([this.client.get(this.prefix + key), this.client.pTTL(this.prefix + key)]);
    return { count: Number(count ?? 0), resetMs: Math.max(0, ttl) };
  }

  async clear(key: string) {
    await this.client.del(this.prefix + key);
  }
}

const memory = new MemoryStore();
let redisStore: RedisStore | null = null;
let client: RedisClient | null = null;

const fallbacks = new Counter({
  name: "rate_limit_store_fallbacks_total",
  help: "Rate-limit checks answered from process memory because Redis was unavailable",
  registers: [registry],
});
const rejected = new Counter({
  name: "rate_limit_rejections_total",
  help: "Requests refused with 429, by limiter",
  labelNames: ["limiter"] as const,
  registers: [registry],
});

/** Connects to Redis when REDIS_URL is set. Safe to call once at startup. */
export async function startRateLimitStore() {
  const url = process.env["REDIS_URL"];
  if (!url) {
    logger.info("rate limiting uses process memory (REDIS_URL not set)");
    return;
  }
  client = createClient({
    url,
    socket: { reconnectStrategy: (retries) => Math.min(retries * 200, 5_000), connectTimeout: 3_000 },
    // Fail fast instead of queueing commands while disconnected; callers fall back to memory.
    disableOfflineQueue: true,
  });
  let lastError = 0;
  client.on("error", (err: Error) => {
    if (Date.now() - lastError > 30_000) logger.warn({ category: err.name }, "redis unavailable; rate limits fall back to process memory");
    lastError = Date.now();
  });
  client.on("ready", () => logger.info("rate limiting uses redis"));
  redisStore = new RedisStore(client);
  try {
    await client.connect();
  } catch {
    // The client keeps reconnecting in the background.
  }
}

export async function stopRateLimitStore() {
  await client?.close().catch(() => undefined);
  client = null;
  redisStore = null;
}

async function withStore<T>(op: (s: Store) => Promise<T>): Promise<T> {
  if (redisStore && client?.isReady) {
    try {
      return await op(redisStore);
    } catch {
      // fall through to memory
    }
  }
  if (redisStore) fallbacks.inc();
  return op(memory);
}

export const limiterStore = {
  hit: (key: string, windowMs: number) => withStore((s) => s.hit(key, windowMs)),
  peek: (key: string) => withStore((s) => s.peek(key)),
  clear: (key: string) => withStore((s) => s.clear(key)),
};

export interface LimitOptions {
  /** Short name, used in the Redis key and the metric label. */
  name: string;
  limit: number;
  windowMs: number;
  /** What to count against. Defaults to the client address. */
  key?: (req: Request) => string;
  /**
   * Which responses use up the allowance: every request (default), only successes
   * (e.g. M-Pesa prompts actually sent) or only failures (e.g. wrong passwords).
   */
  count?: "all" | "success" | "failure";
  message: string;
}

/** Express middleware: 429 with Retry-After once the window's limit is reached. */
export function rateLimit(opts: LimitOptions): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = `${opts.name}:${opts.key ? opts.key(req) : (req.ip ?? "unknown")}`;
    try {
      const mode = opts.count ?? "all";
      const h = mode === "all" ? await limiterStore.hit(key, opts.windowMs) : await limiterStore.peek(key);
      const used = mode === "all" ? h.count : h.count + 1;
      const resetSeconds = Math.max(1, Math.ceil(h.resetMs / 1000));
      res.setHeader("RateLimit-Limit", String(opts.limit));
      res.setHeader("RateLimit-Remaining", String(Math.max(0, opts.limit - used)));
      if (used > opts.limit) {
        rejected.inc({ limiter: opts.name });
        res.setHeader("Retry-After", String(resetSeconds));
        res.status(429).json({ error: opts.message });
        return;
      }
      if (mode !== "all") {
        res.on("finish", () => {
          const failed = res.statusCode >= 400;
          if (failed === (mode === "failure")) void limiterStore.hit(key, opts.windowMs).catch(() => undefined);
        });
      }
    } catch (err) {
      // Never refuse a request because the limiter itself failed.
      logger.warn({ category: (err as Error).name, limiter: opts.name }, "rate limiter check failed; allowing request");
    }
    next();
  };
}
