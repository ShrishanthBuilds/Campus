import { z } from "zod";
import { createClassSchema, reminderSchema, updateClassSchema } from "./routes/classes/shared.js";

function zodSchemaToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { unrepresentable: "any" }) as Record<string, unknown>;
  delete json["$schema"];
  return json;
}

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
});

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.email(),
  password: z.string().min(8),
  role: z.enum(["student", "teacher"]).optional(),
});

const sendChatMessageSchema = z.object({
  body: z.string().min(1).max(2000),
  attachmentUrl: z.string().nullable().optional(),
  attachmentName: z.string().nullable().optional(),
  attachmentType: z.string().nullable().optional(),
});

const fileUploadMetaSchema = z.object({
  classId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  async: z.enum(["true", "false"]).optional(),
});

let cachedOpenApiDocument: Record<string, unknown> | null = null;

export function buildOpenApiDocument(): Record<string, unknown> {
  if (cachedOpenApiDocument !== null) {
    return cachedOpenApiDocument;
  }
  cachedOpenApiDocument = {
    openapi: "3.1.0",
    info: {
      title: "SmartCampus AI API",
      version: "1.0.0",
      description:
        "Contract-first API for SmartCampus AI (web, mobile, worker, and realtime SSE streams).",
    },
    servers: [{ url: "/", description: "Current API host" }],
    tags: [
      { name: "Health", description: "Liveness and readiness probes" },
      { name: "Auth", description: "Email/password, OTP, and Google PKCE OAuth" },
      { name: "Classes", description: "Class groups, CR management, chat, and schedule" },
      { name: "Realtime", description: "Server-Sent Events (SSE) streams" },
      { name: "Schedule", description: "Academic timetables and AI auto-arrange" },
      { name: "Files", description: "Uploads, background ingestion jobs, and library" },
      { name: "Notifications", description: "Inbox notifications and preferences" },
      { name: "Jobs", description: "pg-boss background worker queues" },
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "smartcampus_session",
        },
        bearerAuth: {
          type: "http",
          scheme: "bearer",
        },
      },
      schemas: {
        LoginRequest: zodSchemaToJsonSchema(loginSchema),
        RegisterRequest: zodSchemaToJsonSchema(registerSchema),
        CreateClassRequest: zodSchemaToJsonSchema(createClassSchema),
        UpdateClassRequest: zodSchemaToJsonSchema(updateClassSchema),
        SendChatMessageRequest: zodSchemaToJsonSchema(sendChatMessageSchema),
        ReminderRequest: zodSchemaToJsonSchema(reminderSchema),
        FileUploadQuery: zodSchemaToJsonSchema(fileUploadMetaSchema),
      },
    },
    paths: {
      "/health/live": {
        get: {
          tags: ["Health"],
          summary: "Liveness probe",
          responses: { "200": { description: "Process is alive" } },
        },
      },
      "/health/ready": {
        get: {
          tags: ["Health"],
          summary: "Readiness probe (PostgreSQL & AI service)",
          responses: {
            "200": { description: "All dependencies ready" },
            "503": { description: "Database or dependency degraded" },
          },
        },
      },
      "/auth/login": {
        post: {
          tags: ["Auth"],
          summary: "Sign in with email and password",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/LoginRequest" } },
            },
          },
          responses: { "200": { description: "Authenticated user session" } },
        },
      },
      "/auth/register": {
        post: {
          tags: ["Auth"],
          summary: "Register a student or teacher account",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/RegisterRequest" } },
            },
          },
          responses: { "201": { description: "Account created" } },
        },
      },
      "/auth/me": {
        get: {
          tags: ["Auth"],
          summary: "Get the signed-in user principal",
          responses: { "200": { description: "Current authenticated user" } },
        },
      },
      "/classes": {
        get: {
          tags: ["Classes"],
          summary: "List visible class groups",
          responses: { "200": { description: "Classes list and summary" } },
        },
        post: {
          tags: ["Classes"],
          summary: "Create a class group",
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/CreateClassRequest" } },
            },
          },
          responses: { "201": { description: "Created class" } },
        },
      },
      "/classes/{classId}/messages": {
        get: {
          tags: ["Classes"],
          summary: "Fetch class group messages",
          parameters: [{ name: "classId", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Messages list" } },
        },
        post: {
          tags: ["Classes"],
          summary: "Send a message to a class group (broadcasts over SSE)",
          parameters: [{ name: "classId", in: "path", required: true, schema: { type: "string" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SendChatMessageRequest" },
              },
            },
          },
          responses: { "201": { description: "Sent message" } },
        },
      },
      "/classes/{classId}/stream": {
        get: {
          tags: ["Realtime"],
          summary: "SSE realtime stream for class messages, schedule edits, and file status",
          parameters: [{ name: "classId", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": {
              description: "text/event-stream",
              content: { "text/event-stream": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/notifications/stream": {
        get: {
          tags: ["Realtime"],
          summary: "SSE realtime stream for user notifications and file ingestion updates",
          responses: {
            "200": {
              description: "text/event-stream",
              content: { "text/event-stream": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/files/upload": {
        post: {
          tags: ["Files"],
          summary: "Upload a file (returns 202 when queued via ?async=true or async worker)",
          responses: {
            "201": { description: "Ingested synchronously" },
            "202": { description: "Accepted for background processing or admin review" },
          },
        },
      },
      "/timetable": {
        get: {
          tags: ["Schedule"],
          summary: "Get scoped timetable cells (and matched classes for teachers)",
          responses: { "200": { description: "Timetable cells" } },
        },
      },
      "/admin/jobs": {
        get: {
          tags: ["Jobs"],
          summary: "Inspect background pg-boss queues and failed jobs (admin only)",
          responses: { "200": { description: "Queue statistics and recent jobs" } },
        },
      },
    },
  };
  return cachedOpenApiDocument;
}

export function renderDocsHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SmartCampus AI — OpenAPI Docs</title>
  <style>
    :root { color-scheme: dark; }
    body { font-family: ui-sans-serif, system-ui, sans-serif; background: #0d1311; color: #e5ebe8; margin: 0; padding: 24px; }
    main { max-width: 980px; margin: 0 auto; }
    h1 { margin: 0 0 6px; font-size: 1.6rem; }
    .muted { color: #9aa7a2; font-size: 0.9rem; margin-bottom: 20px; }
    .card { background: #141d1a; border: 1px solid #26342f; border-radius: 12px; padding: 14px 16px; margin-bottom: 12px; }
    .method { display: inline-block; font-size: 0.75rem; font-weight: 700; padding: 2px 8px; border-radius: 6px; margin-right: 8px; background: #0d9488; color: #fff; text-transform: uppercase; }
    .path { font-family: ui-monospace, monospace; font-weight: 600; }
    .tag { float: right; font-size: 0.75rem; color: #9dd6bd; }
    pre { background: #0a0f0d; padding: 12px; border-radius: 8px; overflow: auto; font-size: 0.8rem; }
    a { color: #5eead4; }
  </style>
</head>
<body>
  <main>
    <h1>SmartCampus AI — API Reference</h1>
    <p class="muted">Contract-first OpenAPI 3.1 generated from Zod contracts. Raw spec: <a href="/openapi.json">/openapi.json</a></p>
    <div id="routes">Loading /openapi.json...</div>
  </main>
  <script>
    fetch('/openapi.json').then(r => r.json()).then(spec => {
      const root = document.getElementById('routes');
      const items = [];
      for (const [path, ops] of Object.entries(spec.paths || {})) {
        for (const [method, op] of Object.entries(ops || {})) {
          items.push('<div class="card"><span class="tag">' + ((op.tags || []).join(', ')) + '</span><span class="method">' + method + '</span><span class="path">' + path + '</span><p class="muted" style="margin:8px 0 0">' + (op.summary || '') + '</p></div>');
        }
      }
      root.innerHTML = items.join('') + '<details class="card"><summary>OpenAPI JSON Components</summary><pre>' + JSON.stringify(spec.components, null, 2) + '</pre></details>';
    }).catch(err => {
      document.getElementById('routes').textContent = 'Failed to load /openapi.json: ' + err;
    });
  </script>
</body>
</html>`;
}
