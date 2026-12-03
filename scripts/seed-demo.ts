// Seeds the deterministic demo store (DEMO database, or DATABASE_URL if set). Pass --force to regenerate.
export {};
process.env.DEMO ??= "true";
const { getDb } = await import("../src/db");
const { seedDemoData } = await import("../src/lib/demo/seed");

const started = Date.now();
const db = await getDb(); // migrates and seeds if the demo data is missing or stale
if (process.argv.includes("--force")) {
  const r = await seedDemoData(db, undefined, { resetAccounts: true });
  console.log(`Regenerated ${r.orders} orders and ${r.adRows} ad rows ending ${r.endDay}.`);
}
if (process.argv.includes("--saved-connections")) {
  // e2e only: placeholder credentials on store 2, so the reconnect form has something saved. Nothing syncs with them.
  const { connections } = await import("../src/db/schema");
  const { encrypt } = await import("../src/lib/crypto");
  const { appSecret } = await import("../src/lib/env");
  const rows = [
    { storeId: 2, provider: "shopify" as const, account: "tea-e2e.myshopify.com", encryptedToken: encrypt(JSON.stringify({ clientId: "e2e-client-id-0123", clientSecret: "e2e-saved-client-secret-XYZ" }), appSecret()), currency: "EUR", timezone: "Europe/Berlin" },
    { storeId: 2, provider: "meta" as const, account: "act_1234567890", encryptedToken: encrypt("EAAB-e2e-saved-meta-token-XYZ", appSecret()), currency: "EUR", timezone: "Europe/Berlin" },
  ];
  for (const row of rows) await db.insert(connections).values(row).onConflictDoUpdate({ target: [connections.storeId, connections.provider], set: row });
  console.log("Saved placeholder connections on store 2.");
}
console.log(`Demo data ready in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
process.exit(0);
