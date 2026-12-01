import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";
import { JobManager } from "./job-manager.mjs";
import { validateGenerationInput } from "./generation-input.mjs";
import { stringifyWorld } from "./world-serialization.mjs";

const repositoryRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDirectory = resolve(repositoryRoot, "dist");
const port = Number(process.env.PORT || 3000);
const apiToken = process.env.API_TOKEN || "";
const maxPoints = Number(process.env.MAX_GENERATION_POINTS || 20000);
const jobs = new JobManager({ timeoutMs: Number(process.env.GENERATION_TIMEOUT_MS || 180000) });

if (process.env.NODE_ENV === "production" && !apiToken) {
  throw new Error("API_TOKEN must be set in production before the service can start");
}

function authorized(request) {
  if (!apiToken) return process.env.NODE_ENV !== "production";
  const header = request.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;

  const supplied = Buffer.from(match[1]);
  const expected = Buffer.from(apiToken);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function sendJson(request, response, status, value) {
  const raw = Buffer.from(stringifyWorld(value));
  const acceptsGzip = /gzip/.test(request.headers["accept-encoding"] || "");
  const body = acceptsGzip && raw.length > 1024 ? gzipSync(raw) : raw;

  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": body.length,
    "cache-control": "no-store",
    ...(body !== raw ? { "content-encoding": "gzip", vary: "accept-encoding" } : {})
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

function sendError(request, response, status, message) {
  sendJson(request, response, status, { error: message });
}

async function readJson(request, maxBytes = 16 * 1024) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error("Request body is too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON");
    error.statusCode = 400;
    throw error;
  }
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon"
};

function serveStatic(request, response, pathname) {
  if (!existsSync(resolve(distDirectory, "index.html"))) {
    sendError(request, response, 503, "Frontend build not found. Run npm run build first.");
    return;
  }

  let requestedPath;
  try {
    requestedPath = decodeURIComponent(pathname);
  } catch {
    sendError(request, response, 400, "Invalid URL path");
    return;
  }

  const relative = requestedPath === "/" ? "index.html" : requestedPath.replace(/^\/+/, "");
  const candidate = resolve(distDirectory, relative);
  if (candidate !== distDirectory && !candidate.startsWith(distDirectory + sep)) {
    sendError(request, response, 403, "Forbidden");
    return;
  }

  let filePath = candidate;
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    if (extname(requestedPath)) {
      sendError(request, response, 404, "Not found");
      return;
    }
    filePath = resolve(distDirectory, "index.html");
  }

  response.writeHead(200, {
    "content-type": mimeTypes[extname(filePath).toLowerCase()] || "application/octet-stream",
    "cache-control": filePath.endsWith("index.html") ? "no-store" : "public, max-age=3600"
  });
  if (request.method === "HEAD") response.end();
  else createReadStream(filePath).pipe(response);
}

async function route(request, response) {
  const url = new URL(request.url || "/", "http://localhost");
  const pathname = url.pathname;

  if (request.method === "GET" && pathname === "/api/health") {
    sendJson(request, response, 200, {
      ok: true,
      service: "azgaar-server-generation",
      generation: "worker-thread",
      busy: jobs.isBusy()
    });
    return;
  }

  if (pathname.startsWith("/api/")) {
    if (!authorized(request)) {
      sendError(request, response, 401, "Unauthorized");
      return;
    }

    if (request.method === "POST" && pathname === "/api/generations") {
      let input;
      try {
        input = validateGenerationInput(await readJson(request), { maxPoints });
      } catch (error) {
        sendError(request, response, error.statusCode || 400, error.message || "Invalid generation request");
        return;
      }

      try {
        sendJson(request, response, 202, jobs.create(input));
      } catch (error) {
        sendError(request, response, error.statusCode || 500, error.message || "Unable to create generation");
      }
      return;
    }

    const match = /^\/api\/generations\/([0-9a-f-]+)(?:\/(result))?$/.exec(pathname);
    if (match) {
      const [, id, resultRoute] = match;
      const job = jobs.get(id);
      if (!job) {
        sendError(request, response, 404, "Generation job not found");
        return;
      }

      if (request.method === "GET" && resultRoute === "result") {
        const result = jobs.getResult(id);
        if (!result) {
          const status = job.state === "completed" ? 410 : 409;
          sendError(request, response, status, "Generation result is not available yet");
          return;
        }
        sendJson(request, response, 200, result);
        return;
      }

      if (request.method === "GET" && !resultRoute) {
        sendJson(request, response, 200, jobs.publicStatus(job));
        return;
      }

      if (request.method === "DELETE" && !resultRoute) {
        if (!jobs.cancel(id)) {
          sendError(request, response, 409, "This job cannot be cancelled");
          return;
        }
        response.writeHead(204, { "cache-control": "no-store" });
        response.end();
        return;
      }
    }

    sendError(request, response, 404, "API route not found");
    return;
  }

  if (request.method === "GET" || request.method === "HEAD") {
    serveStatic(request, response, pathname);
    return;
  }

  sendError(request, response, 405, "Method not allowed");
}

const server = createServer((request, response) => {
  route(request, response).catch(error => {
    if (!response.headersSent) {
      sendError(request, response, error.statusCode || 500, "Internal server error");
    } else {
      response.destroy();
    }
  });
});

server.listen(port, "0.0.0.0", () => {
  console.info("Azgaar server API listening on port " + port);
  if (!apiToken && process.env.NODE_ENV !== "production") {
    console.warn("API_TOKEN is unset; generation routes are open to local development requests only.");
  }
});
