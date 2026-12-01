import { randomUUID } from "node:crypto";

export const ALLOWED_POINTS = [1000, 2000, 5000, 10000, 20000];

export const ALLOWED_TEMPLATES = [
  "volcano", "highIsland", "lowIsland", "continents", "archipelago", "atoll",
  "mediterranean", "peninsula", "pangea", "isthmus", "shattered", "taklamakan",
  "oldWorld", "fractious"
];

export function validateGenerationInput(body, { maxPoints = 20000 } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new TypeError("Request body must be a JSON object");
  }

  const width = body.width ?? 1280;
  const height = body.height ?? 800;
  const points = body.points ?? 10000;

  if (!Number.isInteger(width) || width < 640 || width > 4096) {
    throw new RangeError("width must be an integer between 640 and 4096");
  }
  if (!Number.isInteger(height) || height < 480 || height > 3072) {
    throw new RangeError("height must be an integer between 480 and 3072");
  }
  if (!ALLOWED_POINTS.includes(points) || points > maxPoints) {
    throw new RangeError("points must be one of the supported counts and within this server's limit");
  }

  let seed = body.seed;
  if (seed === undefined || seed === null || seed === "") seed = randomUUID();
  if (typeof seed !== "string" || seed.length > 64 || !/^[A-Za-z0-9._-]{1,64}$/.test(seed)) {
    throw new TypeError("seed must contain 1–64 letters, numbers, dots, underscores, or hyphens");
  }

  const template = body.template ?? null;
  if (template !== null && (typeof template !== "string" || !ALLOWED_TEMPLATES.includes(template))) {
    throw new TypeError("template is not a supported Azgaar heightmap template");
  }

  return { seed, width, height, points, template };
}
