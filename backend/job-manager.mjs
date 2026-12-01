import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";

export class JobManager {
  constructor({ timeoutMs = 180000, historyLimit = 8 } = {}) {
    this.timeoutMs = timeoutMs;
    this.historyLimit = historyLimit;
    this.jobs = new Map();
    this.activeJobId = null;
  }

  isBusy() {
    return this.activeJobId !== null;
  }

  create(input) {
    if (this.isBusy()) {
      const error = new Error("A generation is already running on this personal server");
      error.statusCode = 409;
      throw error;
    }

    for (const job of this.jobs.values()) {
      if (job.state === "completed") job.result = null;
    }

    const id = randomUUID();
    const job = {
      id,
      state: "queued",
      input,
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      progress: null,
      summary: null,
      result: null,
      error: null,
      worker: null,
      timeout: null
    };

    this.jobs.set(id, job);
    this.activeJobId = id;
    job.state = "running";
    job.startedAt = Date.now();

    try {
      const worker = new Worker(new URL("./generation-worker.mjs", import.meta.url), {
        workerData: input
      });
      job.worker = worker;

      job.timeout = setTimeout(() => {
        if (job.state !== "running") return;
        job.state = "failed";
        job.error = "Generation timed out. Try a smaller map.";
        job.finishedAt = Date.now();
        if (job.worker) void worker.terminate();
        else this.release(job);
      }, this.timeoutMs);
      job.timeout.unref?.();

      worker.on("message", message => this.onMessage(job, message));
      worker.on("error", error => this.fail(job, error.message));
      worker.on("exit", code => {
        clearTimeout(job.timeout);
        if (job.state === "running") {
          this.fail(job, code === 0
            ? "The generation worker exited before returning a result"
            : "The generation worker stopped unexpectedly");
        }
        this.release(job);
      });
    } catch (error) {
      this.fail(job, error instanceof Error ? error.message : "Unable to start generation worker");
    }

    this.trimHistory();
    return this.publicStatus(job);
  }

  onMessage(job, message) {
    if (job.state !== "running" || !message || typeof message !== "object") return;

    if (message.type === "progress") {
      job.progress = message.progress ?? null;
      return;
    }

    if (message.type === "completed") {
      job.state = "completed";
      job.summary = message.result?.summary ?? null;
      job.result = message.result?.world ?? null;
      job.progress = { phase: "completed", step: 1, total: 1, stepId: "complete" };
      job.finishedAt = Date.now();
      clearTimeout(job.timeout);
      this.release(job);
      return;
    }

    if (message.type === "failed") {
      this.fail(job, message.error || "World generation failed");
    }
  }

  fail(job, message) {
    if (job.state !== "running" && job.state !== "queued") return;
    job.state = "failed";
    job.error = String(message).slice(0, 500);
    job.finishedAt = Date.now();
    clearTimeout(job.timeout);
    if (!job.worker) this.release(job);
  }

  release(job) {
    if (this.activeJobId === job.id) this.activeJobId = null;
  }

  get(id) {
    return this.jobs.get(id) ?? null;
  }

  getResult(id) {
    const job = this.get(id);
    if (!job || job.state !== "completed" || !job.result) return null;
    return { summary: job.summary, world: job.result };
  }

  cancel(id) {
    const job = this.get(id);
    if (!job || !["queued", "running"].includes(job.state)) return false;

    job.state = "cancelled";
    job.finishedAt = Date.now();
    job.result = null;
    clearTimeout(job.timeout);
    if (job.worker) void job.worker.terminate();
    else this.release(job);
    return true;
  }

  publicStatus(job) {
    return {
      id: job.id,
      state: job.state,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      progress: job.progress,
      summary: job.summary,
      resultAvailable: Boolean(job.result),
      error: job.error
    };
  }

  trimHistory() {
    const entries = [...this.jobs.entries()];
    while (entries.length > this.historyLimit) {
      const [id, job] = entries.shift();
      if (id !== this.activeJobId) {
        clearTimeout(job.timeout);
        this.jobs.delete(id);
      }
    }
  }
}
