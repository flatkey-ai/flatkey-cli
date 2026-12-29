import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A small stand-in for the Flatkey API. It answers in the shapes of
// https://docs.flatkey.ai and remembers every request, so the tests see what the
// server sends without a real key and without spending credits.

export const KEY = "sk-test-key";
export const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
export const CLIP = Buffer.from("the bytes of a finished video");

const MODELS = [
  ["seedream-5-0", "image"],
  ["seedream-5-0-pro", "image"],
  ["gemini-3.1-flash-image", "image"],
  ["seedance-2.0-mini", "video"],
  ["seedance-2.0", "video"],
  ["happywan", "video"],
  ["kling-4.0", "video"],
  ["deepseek-v4-1-flash-1214", "text"],
].map(([id, type]) => ({ id, object: "model", type }));

async function listen(handler) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

export async function startStandIn({ pollsUntilDone = 2 } = {}) {
  const requests = [];
  const polls = new Map();

  // Pictures come from a storage host, not from the API's own address.
  const storage = await listen((req, res) => {
    requests.push({ host: "storage", method: req.method, path: req.url, headers: req.headers });
    res.writeHead(200, { "content-type": "image/png" });
    res.end(PICTURE);
  });

  const api = await listen(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const path = new URL(req.url, "http://localhost").pathname;
    const isJson = String(req.headers["content-type"]).startsWith("application/json");
    const body = isJson && raw.length > 0 ? JSON.parse(raw) : undefined;
    requests.push({ host: "api", method: req.method, path, headers: req.headers, body, raw });
    const send = (status, value) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };

    const clip = /^\/v1\/videos\/[^/]+\/content$/.test(path);
    if (clip) {
      res.writeHead(200, { "content-type": "video/mp4" });
      return res.end(CLIP);
    }
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { error: { message: "Invalid token" } });

    if (path === "/v1/available_models") return send(200, { data: MODELS });
    if (path === "/v1/credits") return send(200, { remaining: 9.5, used: 0.5 });
    if (path === "/v1/temp-media/images") return send(200, { data: { signed_url: `${storage.url}/uploaded.png` } });
    if (path === "/v1/images/generations" || path === "/v1/images/edits") {
      return send(200, { data: [{ url: `${storage.url}/result.png` }] });
    }
    if (/^\/v1beta\/models\/[^/]+:generateContent$/.test(path)) {
      return send(200, { candidates: [{ content: { parts: [{ fileData: { mimeType: "image/png", fileUri: `${storage.url}/result.png` } }] } }] });
    }
    if (path === "/v1/videos" && req.method === "POST") {
      const id = `task_${polls.size + 1}`;
      polls.set(id, 0);
      return send(200, { id, task_id: id, status: "queued", model: body.model });
    }
    const id = /^\/v1\/videos\/([^/]+)$/.exec(path)?.[1];
    if (polls.has(id)) {
      polls.set(id, polls.get(id) + 1);
      return polls.get(id) < pollsUntilDone
        ? send(200, { id, status: "in_progress", progress: 40 })
        : send(200, { id, status: "completed", metadata: { url: `${api.url}/v1/videos/${id}/content` } });
    }
    return send(400, { error: { message: "task_not_exist" } });
  });

  return {
    url: api.url,
    storageUrl: storage.url,
    requests,
    /** The requests that would spend credits. */
    paid: () => requests.filter((request) => request.method === "POST" && !request.path.startsWith("/v1/temp-media")),
    close: () => {
      for (const { server } of [api, storage]) {
        server.closeAllConnections();
        server.close();
      }
    },
  };
}

export const tempFolder = () => mkdtemp(join(tmpdir(), "flatkey-mcp-"));

/** The JSON a tool answered with. */
export function answer(result) {
  if (result.isError) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}
