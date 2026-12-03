/**
 * All branding lives here. Rename the product by editing this file only.
 * Nothing else in the codebase hard-codes the product name, tagline or URLs.
 */
export const brand = {
  name: "OpenMargin",
  /** Short product description used in <title>, meta tags and the onboarding screen. */
  tagline: "The open-source alternative to Triple Whale. Know your true profit, every day.",
  description:
    "Self-hosted profit and ad dashboard for Shopify stores: net profit after COGS, shipping, payment fees and ad spend, from your own Shopify and Meta data.",
  urls: {
    repo: "https://github.com/Insipid5/openmargin",
    docs: "https://github.com/Insipid5/openmargin#readme",
    issues: "https://github.com/Insipid5/openmargin/issues",
  },
  /** Cookie names are derived from this slug. */
  slug: "openmargin",
  /**
   * Brand colours (brand kit "margin" green). `accent` is the profit colour used
   * for focus rings, positive numbers and profit bars. The rest of the palette
   * and the logo colours are in src/app/globals.css.
   */
  colors: {
    accent: "#17845a",
    accentDark: "#4cc891",
  },
} as const;

export type Brand = typeof brand;
