/**
 * Railway public GraphQL API (https://backboard.railway.com/graphql/v2), only the calls cloud
 * control needs. Every request shape is recorded in test/fixtures/railway-calls.json and checked
 * against test/fixtures/railway-schema.json, an extract of the live schema (introspection of
 * backboard.railway.com/graphql/v2 on 2026-12-03).
 *
 * Auth: a project token goes in the Project-Access-Token header and is pinned to ONE environment,
 * so every call here is environment-scoped (takes environmentId). In particular a source is set
 * with serviceInstanceUpdate(environmentId, input.source) plus a deployment trigger for the
 * branch, not with serviceConnect, which has no environmentId and acts on the service in every
 * environment. (Production 2026-12-03: every provision attempt failed after the volume step and
 * the database service never got a source, while the environment-scoped serviceInstanceUpdate on
 * the same service had applied.) serviceConnect is only a fallback, for workspace/account tokens.
 */
import type { Logger } from "./log.js";

export interface Target {
  projectId: string;
  environmentId: string;
}

export interface RailwayApi {
  /** Project and environment the token works in. */
  target(): Promise<Target>;
  findServiceByName(name: string): Promise<string | undefined>;
  /** Number of services in the project (Railway limits services per project). */
  serviceCount(): Promise<number>;
  /** Creates a service with no source (nothing deploys until connectService). */
  createService(name: string, variables: Record<string, string>): Promise<string>;
  updateInstance(serviceId: string, input: Record<string, unknown>): Promise<void>;
  /** Sets the service's source in the target environment (idempotent). Does not deploy. */
  connectService(serviceId: string, source: { repo: string; branch: string } | { image: string }): Promise<void>;
  createVolume(serviceId: string, mountPath: string, region: string): Promise<string>;
  deploy(serviceId: string): Promise<void>;
  serviceDomains(serviceId: string): Promise<{ id: string; domain: string }[]>;
  createDomain(serviceId: string, targetPort: number): Promise<{ id: string; domain: string }>;
  upsertVariables(serviceId: string, variables: Record<string, string>, skipDeploys: boolean): Promise<void>;
  /** Rendered values (or stored values with unrendered). Callers must never log the result. */
  getVariables(serviceId: string, opts?: { unrendered?: boolean }): Promise<Record<string, string>>;
  deleteService(serviceId: string): Promise<void>;
  deleteVolume(volumeId: string): Promise<void>;
}

export class RailwayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly traceId?: string,
  ) {
    super(message);
    this.name = "RailwayError";
  }
  get notFound(): boolean {
    return /not found|does not exist/i.test(this.message);
  }
  /** No answer or throttled: worth the same call again later. Anything else is Railway refusing the request. */
  get transient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface Transport {
  (body: string, headers: Record<string, string>): Promise<{ status: number; headers: Headers; text: string }>;
}

export const fetchTransport =
  (endpoint: string, timeoutMs = 30_000): Transport =>
  async (body, headers) => {
    const res = await fetch(endpoint, { method: "POST", body, headers, signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };

export interface ClientOptions {
  projectToken?: string;
  apiToken?: string;
  projectId?: string;
  environmentId?: string;
  transport: Transport;
  log: Logger;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class RailwayClient implements RailwayApi {
  private cachedTarget?: Target;
  constructor(private readonly o: ClientOptions) {}

  /** One GraphQL call with retries: 429 always (honours Retry-After); network errors always; 5xx only for queries. */
  async gql<T>(operation: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const isMutation = query.trimStart().startsWith("mutation");
    const headers: Record<string, string> = { "content-type": "application/json" };
    // An account/workspace token wins when both are set: a project token cannot attach a GitHub repo to a new
    // service (deploymentTriggerCreate: "Bad Access"), an account token whose GitHub app sees the repo can.
    if (this.o.apiToken && this.o.projectId && this.o.environmentId) headers.authorization = `Bearer ${this.o.apiToken}`;
    else if (this.o.projectToken) headers["project-access-token"] = this.o.projectToken;
    else if (this.o.apiToken) headers.authorization = `Bearer ${this.o.apiToken}`;
    const body = JSON.stringify({ query, variables, operationName: operation });
    const max = this.o.maxAttempts ?? 5;
    const sleep = this.o.sleep ?? wait;

    for (let attempt = 1; ; attempt++) {
      const backoff = Math.min(30_000, 500 * 2 ** (attempt - 1)) * (0.5 + Math.random() / 2);
      let res: Awaited<ReturnType<Transport>>;
      try {
        res = await this.o.transport(body, headers);
      } catch (err) {
        // No response: the request may not have reached Railway. Retrying converges because every step looks up existing resources first.
        if (attempt >= max) throw new RailwayError(`${operation}: network error (${(err as Error).message})`, 0);
        this.o.log.warn("railway network error, retrying", { operation, attempt });
        await sleep(backoff);
        continue;
      }
      if (res.status === 429 || (!isMutation && res.status >= 500)) {
        if (attempt >= max) throw new RailwayError(`${operation}: HTTP ${res.status}`, res.status);
        const retryAfter = Number(res.headers.get("retry-after"));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff;
        this.o.log.warn("railway throttled or unavailable, retrying", { operation, attempt, status: res.status, delayMs: Math.round(delay) });
        await sleep(delay);
        continue;
      }
      let json: { data?: T; errors?: { message?: string; extensions?: { code?: string; traceId?: string } }[] };
      try {
        json = JSON.parse(res.text);
      } catch {
        throw new RailwayError(`${operation}: HTTP ${res.status}, response is not JSON`, res.status);
      }
      const first = json.errors?.[0];
      if (first) {
        const code = first.extensions?.code;
        const traceId = first.extensions?.traceId ?? (first as { traceId?: string }).traceId;
        const where = [code && `code=${code}`, traceId && `trace=${traceId}`, `HTTP ${res.status}`].filter(Boolean).join(" ");
        throw new RailwayError(`${operation}: ${first.message ?? "error"} [${where}]`, res.status, code, traceId);
      }
      if (res.status >= 400 || json.data === undefined) throw new RailwayError(`${operation}: HTTP ${res.status}`, res.status);
      return json.data;
    }
  }

  async target(): Promise<Target> {
    if (this.cachedTarget) return this.cachedTarget;
    if (this.o.projectId && this.o.environmentId) return (this.cachedTarget = { projectId: this.o.projectId, environmentId: this.o.environmentId });
    const d = await this.gql<{ projectToken: Target }>("projectToken", "query projectToken { projectToken { projectId environmentId } }");
    return (this.cachedTarget = d.projectToken);
  }

  private async projectServices(): Promise<{ id: string; name: string }[]> {
    const { projectId } = await this.target();
    const d = await this.gql<{ project: { services: { edges: { node: { id: string; name: string } }[] } } }>(
      "projectServices",
      "query projectServices($id: String!) { project(id: $id) { services { edges { node { id name } } } } }",
      { id: projectId },
    );
    return d.project.services.edges.map((e) => e.node);
  }

  async findServiceByName(name: string): Promise<string | undefined> {
    return (await this.projectServices()).find((s) => s.name === name)?.id;
  }

  async serviceCount(): Promise<number> {
    return (await this.projectServices()).length;
  }

  async createService(name: string, variables: Record<string, string>): Promise<string> {
    const t = await this.target();
    const d = await this.gql<{ serviceCreate: { id: string } }>(
      "serviceCreate",
      "mutation serviceCreate($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }",
      { input: { projectId: t.projectId, environmentId: t.environmentId, name, variables } },
    );
    return d.serviceCreate.id;
  }

  async updateInstance(serviceId: string, input: Record<string, unknown>): Promise<void> {
    const { environmentId } = await this.target();
    await this.gql(
      "serviceInstanceUpdate",
      "mutation serviceInstanceUpdate($serviceId: String!, $environmentId: String, $input: ServiceInstanceUpdateInput!) { serviceInstanceUpdate(serviceId: $serviceId, environmentId: $environmentId, input: $input) }",
      { serviceId, environmentId, input },
    );
  }

  async connectService(serviceId: string, source: { repo: string; branch: string } | { image: string }): Promise<void> {
    try {
      if ("image" in source) {
        await this.updateInstance(serviceId, { source: { image: source.image } });
      } else {
        await this.updateInstance(serviceId, { source: { repo: source.repo } });
        await this.ensureTrigger(serviceId, source.repo, source.branch);
      }
    } catch (err) {
      if (!(err instanceof RailwayError) || err.transient) throw err;
      // Workspace/account tokens may still use serviceConnect; a project token gets the first error back.
      this.o.log.warn("environment-scoped source update refused, trying serviceConnect", { error: err });
      try {
        await this.gql("serviceConnect", "mutation serviceConnect($id: String!, $input: ServiceConnectInput!) { serviceConnect(id: $id, input: $input) { id } }", {
          id: serviceId,
          input: source,
        });
      } catch (err2) {
        if (!(err2 instanceof RailwayError)) throw err2;
        throw new RailwayError(`${err.message}; fallback ${err2.message}`, err2.status, err2.code ?? err.code, err2.traceId ?? err.traceId);
      }
    }
  }

  /** The branch a repo service deploys from, in the target environment only. */
  private async ensureTrigger(serviceId: string, repository: string, branch: string): Promise<void> {
    const t = await this.target();
    const d = await this.gql<{ deploymentTriggers: { edges: { node: { id: string; branch: string; repository: string } }[] } }>(
      "deploymentTriggers",
      "query deploymentTriggers($projectId: String!, $environmentId: String!, $serviceId: String!) { deploymentTriggers(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId, first: 10) { edges { node { id branch repository } } } }",
      { ...t, serviceId },
    );
    const existing = d.deploymentTriggers.edges.map((e) => e.node);
    if (existing.some((x) => x.repository === repository && x.branch === branch)) return;
    const first = existing[0];
    if (first) {
      await this.gql(
        "deploymentTriggerUpdate",
        "mutation deploymentTriggerUpdate($id: String!, $input: DeploymentTriggerUpdateInput!) { deploymentTriggerUpdate(id: $id, input: $input) { id } }",
        { id: first.id, input: { repository, branch } },
      );
      return;
    }
    await this.gql(
      "deploymentTriggerCreate",
      "mutation deploymentTriggerCreate($input: DeploymentTriggerCreateInput!) { deploymentTriggerCreate(input: $input) { id } }",
      { input: { projectId: t.projectId, environmentId: t.environmentId, serviceId, provider: "github", repository, branch } },
    );
  }

  async createVolume(serviceId: string, mountPath: string, region: string): Promise<string> {
    const t = await this.target();
    const d = await this.gql<{ volumeCreate: { id: string } }>(
      "volumeCreate",
      "mutation volumeCreate($input: VolumeCreateInput!) { volumeCreate(input: $input) { id } }",
      { input: { projectId: t.projectId, environmentId: t.environmentId, serviceId, mountPath, region } },
    );
    return d.volumeCreate.id;
  }

  async deploy(serviceId: string): Promise<void> {
    const { environmentId } = await this.target();
    await this.gql(
      "serviceInstanceDeployV2",
      "mutation serviceInstanceDeployV2($serviceId: String!, $environmentId: String!) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId) }",
      { serviceId, environmentId },
    );
  }

  async serviceDomains(serviceId: string): Promise<{ id: string; domain: string }[]> {
    const t = await this.target();
    const d = await this.gql<{ domains: { serviceDomains: { id: string; domain: string }[] } }>(
      "domains",
      "query domains($projectId: String!, $environmentId: String!, $serviceId: String!) { domains(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) { serviceDomains { id domain } } }",
      { ...t, serviceId },
    );
    return d.domains.serviceDomains;
  }

  async createDomain(serviceId: string, targetPort: number): Promise<{ id: string; domain: string }> {
    const { environmentId } = await this.target();
    const d = await this.gql<{ serviceDomainCreate: { id: string; domain: string } }>(
      "serviceDomainCreate",
      "mutation serviceDomainCreate($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { id domain } }",
      { input: { serviceId, environmentId, targetPort } },
    );
    return d.serviceDomainCreate;
  }

  async upsertVariables(serviceId: string, variables: Record<string, string>, skipDeploys: boolean): Promise<void> {
    const t = await this.target();
    await this.gql(
      "variableCollectionUpsert",
      "mutation variableCollectionUpsert($input: VariableCollectionUpsertInput!) { variableCollectionUpsert(input: $input) }",
      { input: { ...t, serviceId, variables, skipDeploys } },
    );
  }

  async getVariables(serviceId: string, opts: { unrendered?: boolean } = {}): Promise<Record<string, string>> {
    const t = await this.target();
    const d = await this.gql<{ variables: Record<string, string> }>(
      "variables",
      "query variables($projectId: String!, $environmentId: String!, $serviceId: String, $unrendered: Boolean) { variables(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId, unrendered: $unrendered) }",
      { ...t, serviceId, unrendered: opts.unrendered === true },
    );
    return d.variables;
  }

  async deleteService(serviceId: string): Promise<void> {
    const { environmentId } = await this.target();
    await this.gql("serviceDelete", "mutation serviceDelete($id: String!, $environmentId: String) { serviceDelete(id: $id, environmentId: $environmentId) }", {
      id: serviceId,
      environmentId,
    });
  }

  async deleteVolume(volumeId: string): Promise<void> {
    await this.gql("volumeDelete", "mutation volumeDelete($volumeId: String!) { volumeDelete(volumeId: $volumeId) }", { volumeId });
  }
}

/**
 * DRY_RUN=true: logs every call it would make (names and variable NAMES only) and returns
 * made-up ids, so the whole flow can be run end to end without touching Railway.
 */
export class DryRunRailway implements RailwayApi {
  readonly calls: { op: string; args: Record<string, unknown> }[] = [];
  private n = 0;
  private readonly services = new Map<string, string>();
  constructor(private readonly log: Logger) {}
  private record(op: string, args: Record<string, unknown>) {
    this.calls.push({ op, args });
    this.log.info("dry-run: would call Railway", { op, ...args });
  }
  private id(prefix: string) {
    return `dry-${prefix}-${++this.n}`;
  }
  async target() {
    return { projectId: "dry-project", environmentId: "dry-environment" };
  }
  async findServiceByName(name: string) {
    return this.services.get(name);
  }
  async serviceCount() {
    return this.services.size;
  }
  async createService(name: string, variables: Record<string, string>) {
    const id = this.id("service");
    this.services.set(name, id);
    this.record("serviceCreate", { name, variableNames: Object.keys(variables).sort() });
    return id;
  }
  async updateInstance(serviceId: string, input: Record<string, unknown>) {
    this.record("serviceInstanceUpdate", { serviceId, input });
  }
  async connectService(serviceId: string, source: { repo: string; branch: string } | { image: string }) {
    this.record("serviceInstanceUpdate", { serviceId, input: { source: "image" in source ? { image: source.image } : { repo: source.repo } } });
    if ("repo" in source) this.record("deploymentTriggerCreate", { serviceId, repository: source.repo, branch: source.branch });
  }
  async createVolume(serviceId: string, mountPath: string, region: string) {
    this.record("volumeCreate", { serviceId, mountPath, region });
    return this.id("volume");
  }
  async deploy(serviceId: string) {
    this.record("serviceInstanceDeployV2", { serviceId });
  }
  async serviceDomains() {
    return [];
  }
  async createDomain(serviceId: string, targetPort: number) {
    this.record("serviceDomainCreate", { serviceId, targetPort });
    return { id: this.id("domain"), domain: `${serviceId}.dry-run.invalid` };
  }
  async upsertVariables(serviceId: string, variables: Record<string, string>, skipDeploys: boolean) {
    this.record("variableCollectionUpsert", { serviceId, variableNames: Object.keys(variables).sort(), skipDeploys });
  }
  async getVariables() {
    return { ADMIN_PASSWORD: "dry-run-password-not-real" };
  }
  async deleteService(serviceId: string) {
    this.record("serviceDelete", { serviceId });
  }
  async deleteVolume(volumeId: string) {
    this.record("volumeDelete", { volumeId });
  }
}
