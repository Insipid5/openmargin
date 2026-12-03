import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const dev = process.env.NODE_ENV !== "production";

/**
 * One id per build, read at build time (the Dockerfile declares Railway's variables as ARG, or set
 * NEXT_DEPLOYMENT_ID). Next tags assets and router requests with it, so a navigation from a tab of an
 * older build becomes a hard reload. Server actions from such a tab still fail (the action id is gone);
 * src/components/update-reload.tsx catches that and reloads once, keeping the form's values.
 */
const deploymentId =
  process.env.NEXT_DEPLOYMENT_ID || process.env.RAILWAY_GIT_COMMIT_SHA || process.env.RAILWAY_DEPLOYMENT_ID || process.env.SOURCE_COMMIT || undefined;

const config: NextConfig = {
  deploymentId,
  // Standalone output is for the Docker image only (STANDALONE=1 in the Dockerfile); `npm start` uses `next start`.
  output: process.env.STANDALONE === "1" ? "standalone" : undefined,
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  poweredByHeader: false,
  devIndicators: false,
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  // CSV imports (COGS ledger, ad spend) go through server actions; allow files up to 2 MB.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(dev) },
      // The Shopify pixel posts from the shop's domain; its answers carry no data.
      { source: "/api/pixel", headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }] },
    ];
  },
};

export default config;
