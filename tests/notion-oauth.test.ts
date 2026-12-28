import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { connectorOAuthStatus, googleDriveOAuthStatus, notionOAuthStatus } from "@/server/connections";

describe("Notion & Google production OAuth status", () => {
  it("reports Notion OAuth ready for valid production callback and preserves manual fallback when unset", () => {
    const empty = notionOAuthStatus({});
    expect(empty.configured).toBe(false);
    expect(empty.oauthConfigured).toBe(false);
    expect(empty.available).toBe(true); // manual internal token fallback always available

    const badRedirect = notionOAuthStatus({
      NOTION_OAUTH_CLIENT_ID: "id-123",
      NOTION_OAUTH_CLIENT_SECRET: "secret-456",
      NOTION_OAUTH_REDIRECT_URI: "https://meshmind-one.vercel.app/wrong/callback",
    });
    expect(badRedirect.configured).toBe(false);
    expect(badRedirect.redirectValid).toBe(false);

    const prod = notionOAuthStatus({
      NOTION_OAUTH_CLIENT_ID: "id-123",
      NOTION_OAUTH_CLIENT_SECRET: "secret-456",
      NOTION_OAUTH_REDIRECT_URI: "https://meshmind-one.vercel.app/api/integrations/notion/callback",
    });
    expect(prod.configured).toBe(true);
    expect(prod.oauthConfigured).toBe(true);
    expect(prod.redirectValid).toBe(true);
    expect(prod.routesImplemented).toBe(true);
    expect(prod.scopes).toEqual(["read_content"]);
  });

  it("reports Google Drive and Gmail ready with the Vercel production callback URL", () => {
    const prodEnv = {
      GOOGLE_OAUTH_CLIENT_ID: "g-id",
      GOOGLE_OAUTH_CLIENT_SECRET: "g-secret",
      GOOGLE_OAUTH_REDIRECT_URI: "https://meshmind-one.vercel.app/api/integrations/google/callback",
    };
    const drive = googleDriveOAuthStatus(prodEnv);
    expect(drive.configured).toBe(true);
    expect(drive.available).toBe(true);
    const list = connectorOAuthStatus(prodEnv);
    expect(list.find(p => p.provider === "gmail")?.configured).toBe(true);
    expect(list.find(p => p.provider === "notion")?.routesImplemented).toBe(true);
  });
});
