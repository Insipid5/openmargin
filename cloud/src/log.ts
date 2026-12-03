/**
 * Structured JSON logs, one object per line. Any field whose name looks like a secret is
 * replaced by "[redacted]", at any depth, so a careless log call cannot leak a token.
 */

type Level = "debug" | "info" | "warn" | "error";
export type Fields = Record<string, unknown>;

const SECRET_KEY = /secret|password|passwd|token|authorization|cookie|database_url|dsn|smtp|api[_-]?key|signature|variables/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[deep]";
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: scrub(value.message) };
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
    return out;
  }
  if (typeof value === "string") return scrub(value);
  return value;
}

/** Remove credentials that may hide inside free text (URLs with passwords, bearer tokens). */
export function scrub(s: string): string {
  return s
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, "$1 [redacted]")
    .replace(/whsec_[A-Za-z0-9+/=_-]+/g, "whsec_[redacted]");
}

/** One line of error text for a log message: message plus GraphQL code and trace id when known. */
export function errorText(e: unknown): string | undefined {
  if (e === undefined || e === null || e === "") return undefined;
  if (e instanceof Error) {
    const x = e as Error & { code?: unknown; traceId?: unknown };
    const extra = [x.code ? `code=${String(x.code)}` : "", x.traceId ? `trace=${String(x.traceId)}` : ""].filter(Boolean).join(" ");
    const text = x.message.includes("code=") || !extra ? x.message : `${x.message} [${extra}]`;
    return scrub(text).slice(0, 500);
  }
  return scrub(typeof e === "string" ? e : JSON.stringify(e)).slice(0, 500);
}

export interface Logger {
  debug(msg: string, fields?: Fields): void;
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
  child(fields: Fields): Logger;
}

export function createLogger(base: Fields = {}, sink: (line: string) => void = (l) => process.stdout.write(l + "\n")): Logger {
  const minLevel = (process.env.LOG_LEVEL ?? "info") as Level;
  const order: Level[] = ["debug", "info", "warn", "error"];
  const write = (level: Level, msg: string, fields?: Fields) => {
    if (order.indexOf(level) < order.indexOf(minLevel)) return;
    // Railway's log view shows the message but drops most attributes, so the error text (already
    // scrubbed of credentials) goes into the message as well as into its own attribute.
    const detail = errorText(fields?.error ?? fields?.err);
    if (detail) msg = `${msg}: ${detail}`;
    const entry = redact({ ts: new Date().toISOString(), level, msg, ...base, ...fields }) as Fields;
    sink(JSON.stringify(entry));
  };
  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
    child: (f) => createLogger({ ...base, ...f }, sink),
  };
}

/** A logger that keeps lines in memory (tests). */
export function memoryLogger(): Logger & { lines: Fields[] } {
  const lines: Fields[] = [];
  const logger = createLogger({}, (l) => lines.push(JSON.parse(l) as Fields));
  return Object.assign(logger, { lines });
}
