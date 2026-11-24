/** Dokumentasi OpenAPI ringkas, tampil di http://localhost:3000/docs */
const bearer = [{ bearerAuth: [] }];
const json = (schema: object) => ({ content: { "application/json": { schema } } });

export const openapi = {
  openapi: "3.0.3",
  info: { title: "RAG Banking Lab API", version: "1.0.0", description: "Backend RAG: auth, dokumen, search, chat." },
  servers: [{ url: "/" }],
  components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
  paths: {
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Login, mengembalikan JWT",
        requestBody: json({ type: "object", properties: { email: { type: "string", example: "admin@bank.local" }, password: { type: "string", example: "Rahasia123!" } } }),
        responses: { 200: { description: "OK" } },
      },
    },
    "/api/auth/me": { get: { tags: ["Auth"], security: bearer, summary: "Profil user login", responses: { 200: { description: "OK" } } } },
    "/api/users": {
      get: { tags: ["Users"], security: bearer, summary: "Daftar user (admin)", responses: { 200: { description: "OK" } } },
      post: {
        tags: ["Users"],
        security: bearer,
        summary: "Buat user (admin)",
        requestBody: json({ type: "object", properties: { email: { type: "string" }, name: { type: "string" }, password: { type: "string" }, role: { type: "string", enum: ["admin", "editor", "user"] } } }),
        responses: { 201: { description: "Created" } },
      },
    },
    "/api/users/{id}": {
      patch: { tags: ["Users"], security: bearer, parameters: [{ name: "id", in: "path", required: true }], responses: { 200: { description: "OK" } } },
      delete: { tags: ["Users"], security: bearer, parameters: [{ name: "id", in: "path", required: true }], responses: { 204: { description: "Deleted" } } },
    },
    "/api/llm/chat": {
      post: {
        tags: ["LLM (Lab 1)"],
        security: bearer,
        summary: "Chat LLM: plain, structured output, atau tool calling",
        requestBody: json({ type: "object", properties: { message: { type: "string" }, mode: { type: "string", enum: ["plain", "structured", "tool"] } } }),
        responses: { 200: { description: "OK" } },
      },
    },
    "/api/documents": {
      get: { tags: ["Documents"], security: bearer, summary: "Daftar dokumen", responses: { 200: { description: "OK" } } },
      post: {
        tags: ["Documents"],
        security: bearer,
        summary: "Upload dokumen (PDF, DOCX, TXT, MD, PNG, JPG)",
        requestBody: {
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  file: { type: "string", format: "binary" },
                  title: { type: "string" },
                  category: { type: "string" },
                  accessRoles: { type: "string", example: "admin,editor,user" },
                },
              },
            },
          },
        },
        responses: { 201: { description: "Created" } },
      },
    },
    "/api/documents/{id}/jobs": {
      get: { tags: ["Documents"], security: bearer, summary: "Progres pipeline per tahap", parameters: [{ name: "id", in: "path", required: true }], responses: { 200: { description: "OK" } } },
    },
    "/api/documents/{id}/chunks": {
      get: { tags: ["Documents"], security: bearer, summary: "Pratinjau chunk", parameters: [{ name: "id", in: "path", required: true }], responses: { 200: { description: "OK" } } },
    },
    "/api/documents/{id}/reprocess": {
      post: { tags: ["Documents"], security: bearer, summary: "Proses ulang dokumen", parameters: [{ name: "id", in: "path", required: true }], responses: { 200: { description: "OK" } } },
    },
    "/api/search": {
      post: {
        tags: ["Search (Lab 3)"],
        security: bearer,
        summary: "Cari chunk relevan",
        requestBody: json({
          type: "object",
          properties: {
            query: { type: "string", example: "berapa setoran awal tabungan?" },
            mode: { type: "string", enum: ["vector", "hybrid", "hybrid_rerank"] },
            k: { type: "integer", example: 5 },
            multiQuery: { type: "boolean" },
          },
        }),
        responses: { 200: { description: "OK" } },
      },
    },
    "/api/search/compare": {
      post: { tags: ["Search (Lab 3)"], security: bearer, summary: "Bandingkan tiga mode retrieval", requestBody: json({ type: "object", properties: { query: { type: "string" } } }), responses: { 200: { description: "OK" } } },
    },
    "/api/chat": {
      post: {
        tags: ["Chat (Lab 4)"],
        security: bearer,
        summary: "Chat RAG dengan streaming SSE",
        requestBody: json({ type: "object", properties: { question: { type: "string" }, sessionId: { type: "string" } } }),
        responses: { 200: { description: "text/event-stream" } },
      },
    },
    "/api/chat/complete": {
      post: { tags: ["Chat (Lab 4)"], security: bearer, summary: "Chat RAG tanpa streaming (untuk evaluasi)", requestBody: json({ type: "object", properties: { question: { type: "string" } } }), responses: { 200: { description: "OK" } } },
    },
    "/api/chat/sessions": { get: { tags: ["Chat (Lab 4)"], security: bearer, summary: "Daftar sesi chat milik user", responses: { 200: { description: "OK" } } } },
    "/api/audit-logs": { get: { tags: ["Audit (Lab 4)"], security: bearer, summary: "Audit log percakapan (admin)", responses: { 200: { description: "OK" } } } },
    "/api/eval/runs": { get: { tags: ["Eval (Lab 5)"], security: bearer, summary: "Hasil evaluasi dan red teaming", responses: { 200: { description: "OK" } } } },
  },
};
