import { describe, expect, it } from "vitest";
import { fillFromSaved } from "@/lib/shopify/reconnect";

const saved = { shop: "tea.myshopify.com", credentials: { clientId: "client-id-123", clientSecret: "saved-secret-abc" } };

describe("Shopify reconnect", () => {
  it("one click: blank fields take the saved shop, client ID and secret", () => {
    expect(fillFromSaved({ method: "client" }, saved)).toMatchObject({ shop: "tea.myshopify.com", clientId: "client-id-123", clientSecret: "saved-secret-abc" });
  });
  it("a typed field wins; only the missing ones are filled", () => {
    expect(fillFromSaved({ method: "client", clientSecret: "new-secret-xyz" }, saved)).toMatchObject({ clientId: "client-id-123", clientSecret: "new-secret-xyz" });
  });
  it("never sends the saved secret to another shop or another app", () => {
    expect(fillFromSaved({ method: "client", shop: "other.myshopify.com" }, saved).clientSecret).toBeUndefined();
    expect(fillFromSaved({ method: "client", clientId: "another-app-id" }, saved).clientSecret).toBeUndefined();
  });
  it("token connections keep the saved token for the same shop; nothing saved leaves the form as is", () => {
    const tok = { shop: "tea.myshopify.com", credentials: { accessToken: "shpat_saved" } };
    expect(fillFromSaved({ method: "token" }, tok).token).toBe("shpat_saved");
    expect(fillFromSaved({ method: "client" }, tok).clientSecret).toBeUndefined();
    expect(fillFromSaved({ method: "client" }, null)).toEqual({ method: "client" });
  });
});
