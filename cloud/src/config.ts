/**
 * Configuration from environment variables. Read once at startup; invalid values stop the
 * process with a list of problems (names only, never values).
 */

export type Plan = "founding" | "growth";

export interface Config {
  port: number;
  /** Public base URL of cloud control itself, for one-time setup links. */
  publicUrl: string;
  dryRun: boolean;
  /** Postgres for cloud control's own state. Unset: in-memory (only allowed with DRY_RUN). */
  databaseUrl?: string;
  dbSchema: string;

  polarWebhookSecret: string;
  /** Polar product id -> plan. */
  products: Map<string, Plan>;
  /** Extra variables per plan, set on the instance next to OPENMARGIN_PLAN (PLAN_ENV_FOUNDING / PLAN_ENV_GROWTH, JSON). */
  planEnv: Record<Plan, Record<string, string>>;
  polarPortalUrl?: string;

  railway: {
    endpoint: string;
    /** Project token (Project-Access-Token header): preferred, scoped to one environment. */
    projectToken?: string;
    /** Workspace or account token (Bearer): only if the project token is refused. */
    apiToken?: string;
    projectId?: string;
    environmentId?: string;
    region: string;
    repo: string;
    branch: string;
    postgresImage: string;
    appPort: number;
    /**
     * Services one Railway project may hold (RAILWAY_MAX_SERVICES, default 50). Every customer takes
     * two (app + Postgres); a provision that would go over it fails with a clear error instead of a
     * half-built instance. Set it to your plan's limit.
     */
    maxServices: number;
    /** "railway": ${{secret()}} generators, verified after write. "local": node:crypto. */
    secretSource: "railway" | "local";
  };

  /** Days between revocation and deletion (1-30). */
  graceDays: number;
  /** App accepts BOOTSTRAP_TOKEN (see docs/cloud.md). Otherwise the one-time password link is used. */
  appBootstrap: boolean;
  setupLinkTtlHours: number;
  /** Cloud control triggers each instance's /api/cron/sync hourly. */
  runCron: boolean;
  sweepIntervalMs: number;
  workerIntervalMs: number;
  healthTimeoutMs: number;

  admin: { user: string; password: string };
  /** HMAC key for derived per-customer secrets and CSRF tokens. */
  controlSecret: string;
  /** Bearer token for the read-only GET /status.json (owner's monitoring). Unset = the endpoint answers 404. */
  statusToken?: string;

  mail: {
    smtpUrl?: string;
    /** Resend HTTPS API key; preferred over SMTP_URL when both are set. */
    resendApiKey?: string;
    /** Brevo HTTPS API key (sends from a verified single address, no domain needed). */
    brevoApiKey?: string;
    from: string;
    ownerEmail?: string;
    supportEmail?: string;
  };
  trustProxy: boolean;
}

/** Instance variables cloud control owns; plan extras may not override them. */
export const RESERVED_VARS = new Set(["APP_SECRET", "ADMIN_PASSWORD", "CRON_SECRET", "DATABASE_URL", "HOSTED", "TRUST_PROXY", "NODE_ENV", "OPENMARGIN_PLAN", "BOOTSTRAP_TOKEN", "DEMO"]);

const truthy = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

function ids(v: string | undefined): string[] {
  return (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function int(v: string | undefined, fallback: number): number {
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isInteger(n) ? n : Number.NaN;
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid configuration:\n- ${problems.join("\n- ")}`);
  }
}

export function loadConfig(e: Record<string, string | undefined> = process.env): Config {
  const problems: string[] = [];
  const dryRun = truthy(e.DRY_RUN);
  const need = (name: string, minLength = 1): string => {
    const v = e[name];
    if (!v || v.length < minLength) {
      problems.push(minLength > 1 ? `${name} must be set (at least ${minLength} characters)` : `${name} must be set`);
      return "";
    }
    return v;
  };

  const products = new Map<string, Plan>();
  for (const id of ids(e.POLAR_PRODUCTS_FOUNDING)) products.set(id, "founding");
  for (const id of ids(e.POLAR_PRODUCTS_GROWTH)) {
    if (products.has(id)) problems.push(`Product id ${id} is in both POLAR_PRODUCTS_FOUNDING and POLAR_PRODUCTS_GROWTH`);
    products.set(id, "growth");
  }
  if (products.size === 0) problems.push("POLAR_PRODUCTS_FOUNDING and/or POLAR_PRODUCTS_GROWTH must list Polar product ids");

  const planEnv = (name: string): Record<string, string> => {
    const raw = e[name];
    if (!raw) return {};
    try {
      const v = JSON.parse(raw) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, x]) => /^[A-Z][A-Z0-9_]*$/.test(k) && typeof x === "string")) {
        const reserved = Object.keys(v).filter((k) => RESERVED_VARS.has(k));
        if (reserved.length) problems.push(`${name} may not set ${reserved.join(", ")}`);
        return v as Record<string, string>;
      }
    } catch {
      /* reported below */
    }
    problems.push(`${name} must be a JSON object of UPPER_CASE names to string values`);
    return {};
  };

  const graceDays = int(e.DELETION_GRACE_DAYS, 14);
  if (!(graceDays >= 1 && graceDays <= 30)) problems.push("DELETION_GRACE_DAYS must be a whole number from 1 to 30 (the DPA promises deletion within 30 days)");

  const projectToken = e.RAILWAY_PROJECT_TOKEN || undefined;
  const apiToken = e.RAILWAY_API_TOKEN || undefined;
  if (!dryRun && !projectToken && !apiToken) problems.push("RAILWAY_PROJECT_TOKEN (preferred) or RAILWAY_API_TOKEN must be set");
  if ((e.RESEND_API_KEY || e.BREVO_API_KEY) && !e.MAIL_FROM) problems.push("MAIL_FROM must be set (a verified sender) when RESEND_API_KEY or BREVO_API_KEY is set");
  if (!dryRun && apiToken && !projectToken && (!(e.RAILWAY_TARGET_PROJECT_ID || e.RAILWAY_PROJECT_ID) || !(e.RAILWAY_TARGET_ENVIRONMENT_ID || e.RAILWAY_ENVIRONMENT_ID))) {
    problems.push("With RAILWAY_API_TOKEN, set RAILWAY_TARGET_PROJECT_ID and RAILWAY_TARGET_ENVIRONMENT_ID");
  }

  const secretSource = (e.SECRET_SOURCE ?? "railway").toLowerCase();
  if (secretSource !== "railway" && secretSource !== "local") problems.push('SECRET_SOURCE must be "railway" or "local"');

  if (e.CONTROL_STATUS_TOKEN && e.CONTROL_STATUS_TOKEN.length < 32) problems.push("CONTROL_STATUS_TOKEN must be at least 32 characters when set");

  const databaseUrl = e.CONTROL_DATABASE_URL || undefined;
  if (!dryRun && !databaseUrl) problems.push("CONTROL_DATABASE_URL must be set (cloud control's own state)");

  const dbSchema = e.CONTROL_DB_SCHEMA || "cloud_control";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(dbSchema)) problems.push("CONTROL_DB_SCHEMA must be a lowercase SQL identifier");

  const publicUrl = (e.PUBLIC_URL || (e.RAILWAY_PUBLIC_DOMAIN ? `https://${e.RAILWAY_PUBLIC_DOMAIN}` : "")).replace(/\/+$/, "");
  if (!publicUrl) problems.push("PUBLIC_URL must be set (or run on Railway with a public domain)");
  else if (!dryRun && !publicUrl.startsWith("https://")) problems.push("PUBLIC_URL must start with https://");

  const smtpUrl = e.SMTP_URL || undefined;
  const resendApiKey = e.RESEND_API_KEY || undefined;
  const brevoApiKey = e.BREVO_API_KEY || undefined;
  if (!dryRun && !smtpUrl && !resendApiKey && !brevoApiKey)
    problems.push("BREVO_API_KEY, RESEND_API_KEY or SMTP_URL must be set (customers get their URL and setup link by email; Railway Hobby blocks SMTP, so use an API key there)");
  if (resendApiKey && !resendApiKey.startsWith("re_")) problems.push("RESEND_API_KEY must start with re_");

  const config: Config = {
    port: int(e.PORT, 8080),
    publicUrl,
    dryRun,
    databaseUrl,
    dbSchema,
    polarWebhookSecret: need("POLAR_WEBHOOK_SECRET", 16),
    products,
    planEnv: { founding: planEnv("PLAN_ENV_FOUNDING"), growth: planEnv("PLAN_ENV_GROWTH") },
    polarPortalUrl: e.POLAR_PORTAL_URL || undefined,
    railway: {
      endpoint: e.RAILWAY_API_URL || "https://backboard.railway.com/graphql/v2",
      projectToken,
      apiToken,
      // Default to the project/environment cloud control itself runs in (Railway sets these on every service).
      projectId: e.RAILWAY_TARGET_PROJECT_ID || e.RAILWAY_PROJECT_ID || undefined,
      environmentId: e.RAILWAY_TARGET_ENVIRONMENT_ID || e.RAILWAY_ENVIRONMENT_ID || undefined,
      region: e.RAILWAY_REGION || "europe-west4-drams3a",
      repo: e.APP_REPO || "Insipid5/openmargin",
      branch: e.APP_BRANCH || "main",
      postgresImage: e.POSTGRES_IMAGE || "ghcr.io/railwayapp-templates/postgres-ssl:18",
      appPort: int(e.APP_PORT, 8080),
      maxServices: int(e.RAILWAY_MAX_SERVICES, 50),
      secretSource: secretSource === "local" ? "local" : "railway",
    },
    graceDays,
    appBootstrap: truthy(e.APP_SUPPORTS_BOOTSTRAP),
    setupLinkTtlHours: int(e.SETUP_LINK_TTL_HOURS, 168),
    runCron: e.RUN_INSTANCE_CRON === undefined ? true : truthy(e.RUN_INSTANCE_CRON),
    sweepIntervalMs: int(e.SWEEP_INTERVAL_MINUTES, 60) * 60_000,
    workerIntervalMs: int(e.WORKER_INTERVAL_SECONDS, 5) * 1000,
    healthTimeoutMs: int(e.HEALTH_TIMEOUT_MINUTES, 30) * 60_000,
    admin: { user: e.CONTROL_ADMIN_USER || "owner", password: need("CONTROL_ADMIN_PASSWORD", 16) },
    controlSecret: need("CONTROL_SECRET", 32),
    statusToken: e.CONTROL_STATUS_TOKEN || undefined,
    mail: {
      smtpUrl,
      resendApiKey,
      brevoApiKey,
      // Brevo and Resend refuse cloud@localhost: with a mail key MAIL_FROM is required (checked below).
      from: e.MAIL_FROM || "OpenMargin Cloud <cloud@localhost>",
      ownerEmail: e.OWNER_EMAIL || undefined,
      supportEmail: e.SUPPORT_EMAIL || undefined,
    },
    trustProxy: e.TRUST_PROXY === undefined ? true : truthy(e.TRUST_PROXY),
  };
  for (const [name, v] of [
    ["PORT", config.port],
    ["APP_PORT", config.railway.appPort],
    ["RAILWAY_MAX_SERVICES", config.railway.maxServices],
    ["SETUP_LINK_TTL_HOURS", config.setupLinkTtlHours],
    ["SWEEP_INTERVAL_MINUTES", config.sweepIntervalMs],
    ["WORKER_INTERVAL_SECONDS", config.workerIntervalMs],
    ["HEALTH_TIMEOUT_MINUTES", config.healthTimeoutMs],
  ] as const) {
    if (!(v > 0)) problems.push(`${name} must be a positive whole number`);
  }
  if (problems.length) throw new ConfigError(problems);
  return config;
}
