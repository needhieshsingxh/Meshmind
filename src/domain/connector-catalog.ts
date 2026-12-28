import { z } from "zod";

export const CONNECTOR_PROVIDERS = [
  "google_drive",
  "github",
  "gmail",
  "notion",
  "slack",
  "custom_rest",
  "custom_mcp",
] as const;

export type ConnectorProviderId = (typeof CONNECTOR_PROVIDERS)[number];
export const connectorProviderSchema = z.enum(CONNECTOR_PROVIDERS);

export type ConnectorStatus = "connected" | "disconnected" | "setup_required" | "error";

export type ConnectorCatalogEntry = {
  id: ConnectorProviderId;
  name: string;
  tagline: string;
  category: "Files & Docs" | "Developer" | "Communication" | "Knowledge" | "Custom";
  priority: 1 | 2;
  kind: "api" | "mcp";
  authMode: "oauth_pkce" | "token" | "configurable";
  defaultUrl: string;
  defaultPermissions: ("read" | "list_tools" | "read_resources" | "call_readonly_tools")[];
  allowedScopes: string[];
  readOnlyTools: { name: string; description: string }[];
  tokenLabel?: string;
  tokenPlaceholder?: string;
  oauthProvider?: "google_drive" | "gmail" | "github";
  envVars: string[];
  resourceHint: string;
  setupSteps: string[];
};

export const CONNECTOR_CATALOG: readonly ConnectorCatalogEntry[] = [
  {
    id: "google_drive",
    name: "Google Drive",
    tagline: "Browse and ingest Docs, Sheets exports, PDFs, and text files (read-only).",
    category: "Files & Docs",
    priority: 1,
    kind: "api",
    authMode: "oauth_pkce",
    defaultUrl: "https://www.googleapis.com/drive/v3/files",
    defaultPermissions: ["read"],
    allowedScopes: ["https://www.googleapis.com/auth/drive.readonly"],
    readOnlyTools: [
      { name: "list_drive_files", description: "List accessible Drive files with metadata" },
      { name: "read_drive_file", description: "Export or read selected file contents into a mission snapshot" },
    ],
    oauthProvider: "google_drive",
    envVars: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI"],
    resourceHint: "Select specific Drive file IDs after connecting so agents only ingest approved documents.",
    setupSteps: [
      "Create an OAuth 2.0 Web Client in Google Cloud Console and enable the Google Drive API.",
      "Add {APP_ORIGIN}/api/integrations/google/callback as an authorized redirect URI.",
      "Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI in .env.",
      "Restart the server and click Connect Google Drive (PKCE S256, drive.readonly).",
    ],
  },
  {
    id: "github",
    name: "GitHub",
    tagline: "Inspect repositories, READMEs, and open issues using strictly read-only endpoints.",
    category: "Developer",
    priority: 1,
    kind: "api",
    authMode: "token",
    defaultUrl: "https://api.github.com/user/repos",
    defaultPermissions: ["read"],
    allowedScopes: ["repo:read", "metadata:read"],
    readOnlyTools: [
      { name: "list_repos", description: "List repositories accessible to the configured read-only token" },
      { name: "read_repo_readme", description: "Fetch README markdown from selected owner/repo entries" },
      { name: "list_repo_issues", description: "Read open issues from selected owner/repo entries (no writes)" },
    ],
    tokenLabel: "Fine-grained Personal Access Token (read-only)",
    tokenPlaceholder: "github_pat_… or ghp_…",
    oauthProvider: "github",
    envVars: ["GITHUB_OAUTH_CLIENT_ID (optional)", "GITHUB_OAUTH_CLIENT_SECRET (optional)"],
    resourceHint: "Optional repository names in owner/repo format (e.g. acme/product-spec).",
    setupSteps: [
      "In GitHub Settings → Developer settings → Fine-grained tokens, create a read-only token (Metadata: Read, Contents: Read, Issues: Read).",
      "Paste the token below (encrypted server-side with AES-256-GCM; never exposed to browsers or LLMs).",
      "Click Test connection to list repositories, then optionally select specific owner/repo entries for missions.",
    ],
  },
  {
    id: "custom_rest",
    name: "Custom REST API",
    tagline: "Connect any public HTTPS JSON/CSV/text endpoint with custom headers and query params.",
    category: "Custom",
    priority: 1,
    kind: "api",
    authMode: "configurable",
    defaultUrl: "",
    defaultPermissions: ["read"],
    allowedScopes: ["read"],
    readOnlyTools: [
      { name: "get_rest_endpoint", description: "Execute a DNS-pinned, no-redirect read-only GET request" },
    ],
    envVars: [],
    resourceHint: "Optional safe query parameters are appended cleanly at request time.",
    setupSteps: [
      "Enter a public HTTPS URL (no private IPs, redirects, or embedded credentials).",
      "Choose auth type (None, Bearer, API Key Header, Basic, or Custom Headers) and optional query parameters.",
      "Click Test connection to preview live data, then authorize for mission selection.",
    ],
  },
  {
    id: "custom_mcp",
    name: "Custom MCP Server",
    tagline: "Official MCP SDK client over pinned-IPv4 HTTPS with tool allowlists & AJV validation.",
    category: "Custom",
    priority: 1,
    kind: "mcp",
    authMode: "configurable",
    defaultUrl: "",
    defaultPermissions: ["list_tools", "read_resources", "call_readonly_tools"],
    allowedScopes: ["mcp:discover", "mcp:read_resources", "mcp:call_readonly_tools"],
    readOnlyTools: [
      { name: "discover_mcp", description: "Negotiate MCP capabilities and list tools, resources, and prompts" },
      { name: "call_allowed_tool", description: "Invoke explicitly allowlisted read-only tools with schema validation" },
    ],
    envVars: [],
    resourceHint: "Authorize individual discovered read-only tools before missions can invoke them.",
    setupSteps: [
      "Provide a public HTTPS Streamable HTTP MCP endpoint.",
      "Supply an optional Bearer token (or OAuth access token obtained externally from the server's authorization server).",
      "Click Test connection to discover tools/resources/prompts, then check only the read-only tools you explicitly allow.",
    ],
  },
  {
    id: "gmail",
    name: "Gmail",
    tagline: "Read-only inbox search and message summary ingestion (never sends or deletes email).",
    category: "Communication",
    priority: 2,
    kind: "api",
    authMode: "oauth_pkce",
    defaultUrl: "https://gmail.googleapis.com/gmail/v1/users/me/messages",
    defaultPermissions: ["read"],
    allowedScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    readOnlyTools: [
      { name: "list_messages", description: "List recent message subjects and snippets (read-only)" },
      { name: "read_message", description: "Fetch selected email metadata and snippet text" },
    ],
    oauthProvider: "gmail",
    envVars: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI"],
    resourceHint: "Gmail is strictly locked to gmail.readonly; sending, drafting, or deleting messages is blocked.",
    setupSteps: [
      "Enable the Gmail API in the same Google Cloud project as your OAuth 2.0 Web Client.",
      "Add {APP_ORIGIN}/api/integrations/google/callback as an authorized redirect URI.",
      "Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI in .env.",
      "Click Connect Gmail (PKCE S256, gmail.readonly only).",
    ],
  },
  {
    id: "notion",
    name: "Notion",
    tagline: "Search pages and read block content from shared Notion workspaces (read-only).",
    category: "Knowledge",
    priority: 2,
    kind: "api",
    authMode: "token",
    defaultUrl: "https://api.notion.com/v1/search",
    defaultPermissions: ["read"],
    allowedScopes: ["read_content"],
    readOnlyTools: [
      { name: "search_pages", description: "List shared Notion pages accessible to this integration" },
      { name: "read_page_blocks", description: "Extract plain text from selected Notion page IDs" },
    ],
    tokenLabel: "Notion Internal Integration Secret",
    tokenPlaceholder: "ntn_… or secret_…",
    envVars: [],
    resourceHint: "Share target Notion pages with your integration, then optionally pin page IDs here.",
    setupSteps: [
      "Create an internal integration at notion.so/my-integrations with Read Content capability only.",
      "Share only the specific pages/databases you want Meshmind agents to read.",
      "Paste the secret below (encrypted with AES-256-GCM) and click Test connection.",
    ],
  },
  {
    id: "slack",
    name: "Slack",
    tagline: "Read public channel lists and recent messages (no posting or messaging permissions).",
    category: "Communication",
    priority: 2,
    kind: "api",
    authMode: "token",
    defaultUrl: "https://slack.com/api/conversations.list",
    defaultPermissions: ["read"],
    allowedScopes: ["channels:read", "channels:history"],
    readOnlyTools: [
      { name: "list_channels", description: "List accessible public Slack channels" },
      { name: "read_channel_history", description: "Read recent messages from selected channel IDs" },
    ],
    tokenLabel: "Slack Read-Only Bot Token",
    tokenPlaceholder: "xoxb-…",
    envVars: [],
    resourceHint: "Select specific channel IDs (e.g. C01234567) so missions only read approved threads.",
    setupSteps: [
      "Create a Slack app with ONLY channels:read and channels:history scopes (do NOT add chat:write).",
      "Install it into your workspace, invite the bot to target public channels, and copy the Bot User OAuth Token.",
      "Paste the token below and click Test connection.",
    ],
  },
];

export function getCatalogEntry(id: ConnectorProviderId): ConnectorCatalogEntry {
  return CONNECTOR_CATALOG.find(item => item.id === id) ?? CONNECTOR_CATALOG[2];
}
