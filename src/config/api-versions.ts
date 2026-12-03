/**
 * External API versions. Bump these in one place when upgrading.
 * Shopify: https://shopify.dev/docs/api/usage/versioning (quarterly, supported for 12 months)
 * Meta:    https://developers.facebook.com/docs/graph-api/changelog/versions
 *          (the Marketing API has its own, shorter expiry dates than the Graph API)
 *
 * Checked on 2 Dec 2026: Shopify 2026-10 is the latest stable Admin API version;
 * Meta Marketing API v25.0 is the only unexpired version (v24.0 expired 6 Oct 2026).
 */
export const SHOPIFY_API_VERSION = "2026-10";
export const META_API_VERSION = "v25.0";
