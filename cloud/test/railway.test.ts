/**
 * Every Railway GraphQL call, replayed from recorded request/response shapes
 * (fixtures/railway-calls.json) and checked against an extract of the live schema
 * (fixtures/railway-schema.json, introspected 2026-12-03).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryLogger } from "../src/log.js";
import { RailwayClient, RailwayError, type Transport } from "../src/railway.js";
import { fixture } from "./helpers.js";

interface Recorded {
  method: string;
  args: unknown[];
  requests: { headers: Record<string, string>; body: { query: string; variables: Record<string, unknown>; operationName: string } }[];
  responses: { status: number; body: unknown }[];
}
const calls = (JSON.parse(fixture("railway-calls.json")) as { calls: Recorded[] }).calls;
const schema = JSON.parse(fixture("railway-schema.json")) as {
  query: Record<string, { args: Record<string, string> }>;
  mutation: Record<string, { args: Record<string, string> }>;
  inputs: Record<string, Record<string, string>>;
};

const ok = (data: unknown) => ({ status: 200, headers: new Headers(), text: JSON.stringify({ data }) });
const gqlError = (message: string, code = "INTERNAL_SERVER_ERROR") => ({
  status: 200,
  headers: new Headers(),
  text: JSON.stringify({ data: null, errors: [{ message, extensions: { code }, traceId: "777" }] }),
});

test("recorded Railway calls: the client sends exactly the recorded requests, with the Project-Access-Token header", async () => {
  for (const rec of calls) {
    const queue = rec.requests.map((r, i) => ({ req: r, res: rec.responses[i] }));
    const transport: Transport = async (body, headers) => {
      const next = queue.shift();
      assert.ok(next, `${rec.method}: unexpected extra request`);
      assert.deepEqual(JSON.parse(body), next.req.body, `${rec.method}: request differs from the recording`);
      assert.ok(headers["project-access-token"], `${rec.method}: project token header`);
      assert.equal(headers.authorization, undefined, `${rec.method}: a project token is never sent as a bearer token`);
      return { status: next.res?.status ?? 200, headers: new Headers(), text: JSON.stringify(next.res?.body) };
    };
    const target = rec.method === "target" ? {} : { projectId: "37776788-d704-4c89-821d-9cad0184c72d", environmentId: "296328bb-7597-44a9-a6ba-b9c10bf7bb2f" };
    const c = new RailwayClient({ projectToken: "tok", ...target, transport, log: memoryLogger() }) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    await c[rec.method]?.(...rec.args);
    assert.equal(queue.length, 0, `${rec.method}: not every recorded request was sent`);
  }
});

/** Root field, its arguments ($var bindings) and declared variable types of one operation. */
function parse(query: string) {
  const m = /^(query|mutation)\s+\w+\s*(?:\(([^)]*)\))?\s*\{\s*(\w+)\s*(?:\(([^)]*)\))?/.exec(query.trim());
  assert.ok(m, `cannot parse ${query}`);
  const decl: Record<string, string> = {};
  for (const d of (m[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const [name, type] = d.split(":").map((x) => x.trim());
    decl[String(name).slice(1)] = String(type);
  }
  const args: Record<string, string> = {};
  for (const a of (m[4] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const [name, value] = a.split(":").map((x) => x.trim());
    args[String(name)] = String(value);
  }
  return { kind: m[1] as "query" | "mutation", field: String(m[3]), decl, args };
}

function checkInput(typeName: string, value: Record<string, unknown>, where: string) {
  const fields = schema.inputs[typeName];
  assert.ok(fields, `${where}: input type ${typeName} not in schema extract`);
  for (const [k, v] of Object.entries(value)) {
    assert.ok(k in fields, `${where}: ${typeName} has no field ${k}`);
    const t = String(fields[k]).replace(/!$/, "");
    if (schema.inputs[t] && v && typeof v === "object") checkInput(t, v as Record<string, unknown>, `${where}.${k}`);
  }
  for (const [k, t] of Object.entries(fields)) if (t.endsWith("!")) assert.ok(value[k] !== undefined && value[k] !== null, `${where}: required ${typeName}.${k} missing`);
}

test("recorded Railway calls match the live schema: fields, argument types, required arguments, input object fields", () => {
  for (const rec of calls) {
    for (const r of rec.requests) {
      const { kind, field, decl, args } = parse(r.body.query);
      const where = `${rec.method}/${field}`;
      const def = schema[kind][field];
      assert.ok(def, `${where}: ${kind} field not in schema`);
      for (const [arg, value] of Object.entries(args)) {
        assert.ok(arg in def.args, `${where}: no argument ${arg}`);
        if (value.startsWith("$")) assert.equal(decl[value.slice(1)], def.args[arg], `${where}: $${value.slice(1)} declared with the schema's type`);
      }
      for (const [arg, type] of Object.entries(def.args)) if (type.endsWith("!")) assert.ok(arg in args, `${where}: required argument ${arg} missing`);
      for (const [name, type] of Object.entries(decl)) {
        const base = type.replace(/!$/, "");
        const v = r.body.variables[name];
        if (type.endsWith("!")) assert.ok(v !== undefined && v !== null, `${where}: $${name} required`);
        if (schema.inputs[base]) checkInput(base, v as Record<string, unknown>, where);
      }
    }
  }
});

test("with a project token every mutation is scoped to the token's environment (no serviceConnect)", () => {
  // Ids alone identify these; Railway checks the resource belongs to the token's project.
  const idOnly = new Set(["volumeDelete", "deploymentTriggerUpdate"]);
  for (const rec of calls) {
    for (const r of rec.requests) {
      const { kind, field } = parse(r.body.query);
      if (kind !== "mutation" || idOnly.has(field)) continue;
      const v = r.body.variables;
      const env = v.environmentId ?? (v.input as Record<string, unknown> | undefined)?.environmentId;
      assert.equal(env, "296328bb-7597-44a9-a6ba-b9c10bf7bb2f", `${rec.method}/${field} passes environmentId`);
    }
  }
  assert.ok(!calls.some((c) => c.requests.some((r) => r.body.operationName === "serviceConnect")));
});

test("source: a refused environment-scoped update falls back to serviceConnect; both refused gives both errors; transient errors do not fall back", async () => {
  const log = memoryLogger();
  const ops: string[] = [];
  let refuseConnect = false;
  const t: Transport = async (body) => {
    const { operationName } = JSON.parse(body) as { operationName: string };
    ops.push(operationName);
    if (operationName === "serviceInstanceUpdate") return gqlError("Not Authorized");
    if (operationName === "serviceConnect") return refuseConnect ? gqlError("Problem processing request", "BAD_REQUEST") : ok({ serviceConnect: { id: "s" } });
    return gqlError("unexpected");
  };
  const c = new RailwayClient({ apiToken: "ws", projectId: "p", environmentId: "e", transport: t, log, sleep: async () => {} });
  await c.connectService("s", { image: "postgres" });
  assert.deepEqual(ops, ["serviceInstanceUpdate", "serviceConnect"]);
  assert.ok(log.lines.some((l) => String(l.msg).includes("trying serviceConnect: serviceInstanceUpdate: Not Authorized [code=INTERNAL_SERVER_ERROR trace=777 HTTP 200]")));

  refuseConnect = true;
  await assert.rejects(c.connectService("s", { image: "postgres" }), (e: RailwayError) => /Not Authorized.*fallback serviceConnect: Problem processing request \[code=BAD_REQUEST/.test(e.message));

  ops.length = 0;
  const t429: Transport = async (body) => {
    ops.push((JSON.parse(body) as { operationName: string }).operationName);
    return { status: 429, headers: new Headers(), text: "" };
  };
  const c2 = new RailwayClient({ projectToken: "p", projectId: "p", environmentId: "e", transport: t429, log, sleep: async () => {} });
  await assert.rejects(c2.connectService("s", { image: "postgres" }), (e: RailwayError) => e.transient);
  assert.ok(!ops.includes("serviceConnect"));
});

test("repo source: an existing trigger on another branch is updated, the right one is left alone", async () => {
  const ops: { op: string; variables: Record<string, unknown> }[] = [];
  let triggers = [{ id: "trg-1", branch: "dev", repository: "Insipid5/openmargin" }];
  const t: Transport = async (body) => {
    const { operationName: op, variables } = JSON.parse(body) as { operationName: string; variables: Record<string, unknown> };
    ops.push({ op, variables });
    if (op === "serviceInstanceUpdate") return ok({ serviceInstanceUpdate: true });
    if (op === "deploymentTriggers") return ok({ deploymentTriggers: { edges: triggers.map((node) => ({ node })) } });
    if (op === "deploymentTriggerUpdate") return ok({ deploymentTriggerUpdate: { id: "trg-1" } });
    return gqlError("unexpected");
  };
  const c = new RailwayClient({ projectToken: "p", projectId: "p", environmentId: "e", transport: t, log: memoryLogger() });
  await c.connectService("s", { repo: "Insipid5/openmargin", branch: "main" });
  assert.deepEqual(ops.at(-1), { op: "deploymentTriggerUpdate", variables: { id: "trg-1", input: { repository: "Insipid5/openmargin", branch: "main" } } });
  triggers = [{ id: "trg-1", branch: "main", repository: "Insipid5/openmargin" }];
  ops.length = 0;
  await c.connectService("s", { repo: "Insipid5/openmargin", branch: "main" });
  assert.deepEqual(ops.map((o) => o.op), ["serviceInstanceUpdate", "deploymentTriggers"]);
});

test("errors carry Railway's code and trace id in the message, and logs put the error text in the message", async () => {
  const log = memoryLogger();
  const c = new RailwayClient({ projectToken: "p", projectId: "p", environmentId: "e", transport: async () => gqlError("Not Authorized"), log });
  const err = await c.deploy("s").catch((e: unknown) => e);
  assert.ok(err instanceof RailwayError);
  assert.equal(err.message, "serviceInstanceDeployV2: Not Authorized [code=INTERNAL_SERVER_ERROR trace=777 HTTP 200]");
  log.warn("provision job failed (attempt 1), will retry at x", { error: err.message });
  log.error("owner alert", { err: new Error("postgres://u:pw@h/db down") });
  assert.equal(log.lines[0]?.msg, "provision job failed (attempt 1), will retry at x: serviceInstanceDeployV2: Not Authorized [code=INTERNAL_SERVER_ERROR trace=777 HTTP 200]");
  assert.equal(log.lines[1]?.msg, "owner alert: postgres://[redacted]@h/db down");
});

test("an account token wins over a project token when both are set (it can attach the GitHub repo)", async () => {
  const seen: Record<string, string>[] = [];
  const t: Transport = async (_body, headers) => {
    seen.push(headers as Record<string, string>);
    return { status: 200, headers: new Headers(), text: JSON.stringify({ data: { serviceInstanceDeployV2: "d" } }) };
  };
  const both = new RailwayClient({ projectToken: "pt", apiToken: "acct", projectId: "p", environmentId: "e", transport: t, log: memoryLogger(), sleep: async () => {} });
  await both.deploy("s");
  assert.equal(seen[0]!.authorization, "Bearer acct");
  assert.equal(seen[0]!["project-access-token"], undefined);
  const onlyProject = new RailwayClient({ projectToken: "pt", projectId: "p", environmentId: "e", transport: t, log: memoryLogger(), sleep: async () => {} });
  await onlyProject.deploy("s");
  assert.equal(seen[1]!["project-access-token"], "pt");
});
