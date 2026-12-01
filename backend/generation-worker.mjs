import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import Alea from "alea";
import { createServer } from "vite";

const backendDir = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(backendDir, "..");

function installHeadlessShims(width, height) {
  const storage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    get length() {
      return 0;
    }
  };

  const windowShim = {
    location: { href: "http://localhost/?options=default" },
    innerWidth: width,
    innerHeight: height,
    localStorage: storage,
    sessionStorage: storage,
    setTimeout,
    clearTimeout,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true
  };

  Object.defineProperty(globalThis, "window", {
    value: windowShim,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: storage,
    configurable: true,
    writable: true
  });
}

function collectTransferables(root) {
  const buffers = new Set();
  const visited = new WeakSet();

  function visit(value) {
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);

    if (ArrayBuffer.isView(value)) {
      if (value.buffer instanceof ArrayBuffer) buffers.add(value.buffer);
      return;
    }
    if (value instanceof ArrayBuffer) {
      buffers.add(value);
      return;
    }
    if (value instanceof Map) {
      for (const [key, item] of value) {
        visit(key);
        visit(item);
      }
      return;
    }
    if (value instanceof Set) {
      for (const item of value) visit(item);
      return;
    }
    for (const item of Object.values(value)) visit(item);
  }

  visit(root);
  return [...buffers];
}

async function run() {
  const { seed, width, height, points, template } = workerData;
  installHeadlessShims(width, height);

  let vite;
  try {
    vite = await createServer({
      configFile: resolve(repositoryRoot, "vite.config.ts"),
      root: repositoryRoot,
      server: {
        middlewareMode: true,
        hmr: false
      },
      appType: "custom",
      logLevel: "error"
    });

    // Initialize only the model globals and model defaults; do not boot the browser UI.
    await vite.ssrLoadModule("/model/globals.ts");
    await vite.ssrLoadModule("/model/options/options-defaults.ts");

    const { Options } = await vite.ssrLoadModule("/model/options/options-model.ts");
    const { GenerationPipeline } = await vite.ssrLoadModule("/model/generation-pipeline.ts");

    const densityForPoints = {
      1000: 1,
      2000: 2,
      5000: 3,
      10000: 4,
      20000: 5
    }[points];

    Math.random = Alea(seed);
    Options.setGraphSize(width, height);
    options.generation.graph.density = densityForPoints;
    options.generation.graph.width = width;
    options.generation.graph.height = height;
    Options.randomize();

    options.map.seed = seed;
    options.map.graph.width = width;
    options.map.graph.height = height;
    options.map.graph.points = points;
    if (template) options.generation.template = template;

    // Reset the PRNG after options are resolved so the model pipeline is repeatable for this seed.
    Math.random = Alea(seed);

    await GenerationPipeline.run({ graph: undefined }, progress => {
      parentPort?.postMessage({ type: "progress", progress });
    });

    const world = { grid, pack, options };
    const summary = {
      seed,
      width: options.map.graph.width,
      height: options.map.graph.height,
      gridPoints: grid.points.length,
      gridCells: grid.cells.i.length,
      packedCells: pack.cells.i.length,
      states: Math.max(0, (pack.states?.length ?? 1) - 1),
      provinces: Math.max(0, (pack.provinces?.length ?? 1) - 1),
      burgs: Math.max(0, (pack.burgs?.length ?? 1) - 1),
      cultures: Math.max(0, (pack.cultures?.length ?? 1) - 1),
      religions: Math.max(0, (pack.religions?.length ?? 1) - 1)
    };

    parentPort?.postMessage(
      { type: "completed", result: { summary, world } },
      collectTransferables(world)
    );
  } catch (error) {
    parentPort?.postMessage({
      type: "failed",
      error: error instanceof Error ? error.stack || error.message : "World generation failed"
    });
  } finally {
    if (vite) await vite.close().catch(() => {});
  }
}

void run();
