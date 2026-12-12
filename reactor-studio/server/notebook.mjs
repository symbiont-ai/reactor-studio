const MAX_REQUEST_BYTES = 768 * 1024;

function json(status, data, headers = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers }
  });
}

// Sites dispatch authenticates visitors and injects these headers. Local proxies must strip them.
export function getNotebookUser(request) {
  const id = request.headers.get("oai-authenticated-user-id")?.trim();
  if (!id) return null;
  const email = request.headers.get("oai-authenticated-user-email") || "";
  let name = request.headers.get("oai-authenticated-user-full-name") || "";
  if (name && request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try {
      name = decodeURIComponent(name);
    } catch {
      name = "";
    }
  }
  return { id, name: name.trim() || email || "Student" };
}

async function readSave(request) {
  const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return { error: json(415, { error: "Use an application/json request." }) };
  if (Number(request.headers.get("Content-Length")) > MAX_REQUEST_BYTES) {
    return { error: json(413, { error: "Notebook exceeds the 768 KiB save limit." }) };
  }
  if (!request.body) return { error: json(400, { error: "The notebook save is empty." }) };
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return { error: json(413, { error: "Notebook exceeds the 768 KiB save limit." }) };
      }
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    if (!data || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
        data.revision >= Number.MAX_SAFE_INTEGER || !data.notebook ||
        typeof data.notebook !== "object" || Array.isArray(data.notebook)) {
      return { error: json(400, { error: "Supply a notebook object and its current revision." }) };
    }
    return { revision: data.revision, notebook: JSON.stringify(data.notebook) };
  } catch {
    return { error: json(400, { error: "The notebook save must contain valid JSON." }) };
  } finally {
    reader.releaseLock();
  }
}

export async function handleNotebook(request, env) {
  const method = request.method;
  if (method !== "GET" && method !== "PUT") {
    return json(405, { error: "Use GET or PUT." }, { Allow: "GET, PUT" });
  }
  const user = getNotebookUser(request);
  if (!user) {
    return method === "GET"
      ? json(200, { user: null, revision: 0, notebook: null })
      : json(401, { error: "Sign in to save a notebook to your account." });
  }
  if (method === "PUT" && request.headers.get("Origin") !== new URL(request.url).origin) {
    return json(403, { error: "Save notebooks from the studio's own origin." });
  }
  const db = env?.DB;
  if (!db) return json(503, { error: "Notebook storage is unavailable." });
  try {
    if (method === "GET") {
      const row = await db.prepare("SELECT revision, document FROM student_notebooks WHERE user_id = ?")
        .bind(user.id).first();
      return json(200, { user, revision: row?.revision ?? 0, notebook: row ? JSON.parse(row.document) : null });
    }
    const body = await readSave(request);
    if (body.error) return body.error;
    const { revision, notebook } = body;
    // Each mutation checks the version and writes inside a single SQLite statement.
    const saved = revision === 0
      ? await db.prepare("INSERT INTO student_notebooks(user_id, revision, document) VALUES (?, 1, ?) ON CONFLICT(user_id) DO NOTHING RETURNING revision")
          .bind(user.id, notebook).first()
      : await db.prepare("UPDATE student_notebooks SET document = ?, revision = revision + 1 WHERE user_id = ? AND revision = ? RETURNING revision")
          .bind(notebook, user.id, revision).first();
    if (saved) return json(200, { revision: saved.revision });
    const current = await db.prepare("SELECT revision FROM student_notebooks WHERE user_id = ?").bind(user.id).first();
    return json(409, { error: "Your notebook has a newer revision. Reload before saving.", revision: current?.revision ?? 0 });
  } catch {
    return json(503, { error: "Notebook storage is temporarily unavailable." });
  }
}
