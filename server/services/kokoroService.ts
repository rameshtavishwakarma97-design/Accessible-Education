import { Worker } from "worker_threads";
import fs from "fs";
import path from "path";
import crypto from "crypto";

/**
 * Offloads Kokoro ONNX TTS generation into a dedicated Node worker thread so
 * CPU-bound inference never blocks the main Express event loop (preventing
 * UI/tab hangs while audio is generating).
 *
 * Uses an inline eval worker so it works identically in both `tsx` dev mode
 * and single-file `esbuild` production bundles (`dist/index.cjs`).
 */
const WORKER_CODE = `
const { parentPort } = require("worker_threads");
const fs = require("fs");
const path = require("path");

let kokoroTTS = null;
let loadPromise = null;
const cancelledJobs = new Set();

async function getTTS() {
  if (kokoroTTS) return kokoroTTS;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const { KokoroTTS } = await import("kokoro-js");
    kokoroTTS = await KokoroTTS.from_pretrained(
      "onnx-community/Kokoro-82M-v1.0-ONNX",
      { dtype: "q8", device: "cpu" }
    );
    return kokoroTTS;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });
  return loadPromise;
}

let queue = Promise.resolve();

parentPort.on("message", (msg) => {
  if (msg && msg.type === "cancel") {
    cancelledJobs.add(msg.jobId);
    return;
  }
  if (!msg || msg.type !== "generate") return;

  const { jobId, text, voice, cacheDir, textHash, cachePath } = msg;

  queue = queue.then(async () => {
    if (cancelledJobs.has(jobId)) {
      cancelledJobs.delete(jobId);
      parentPort.postMessage({ jobId, ok: false, cancelled: true });
      return;
    }

    try {
      if (fs.existsSync(cachePath)) {
        parentPort.postMessage({ jobId, ok: true, cachePath });
        return;
      }

      const tts = await getTTS();

      if (cancelledJobs.has(jobId)) {
        cancelledJobs.delete(jobId);
        parentPort.postMessage({ jobId, ok: false, cancelled: true });
        return;
      }

      const sentences = text.match(/[^.!?]+[.!?]+[\\s]*/g) || [text];
      const chunks = [];
      let current = "";
      for (const sentence of sentences) {
        if ((current + sentence).length > 400 && current.length > 0) {
          chunks.push(current.trim());
          current = sentence;
        } else {
          current += sentence;
        }
      }
      if (current.trim()) chunks.push(current.trim());

      if (chunks.length === 1) {
        const audio = await tts.generate(chunks[0], { voice });
        await audio.save(cachePath);
      } else {
        const audioBuffers = [];
        for (let i = 0; i < chunks.length; i++) {
          if (cancelledJobs.has(jobId)) {
            cancelledJobs.delete(jobId);
            parentPort.postMessage({ jobId, ok: false, cancelled: true });
            return;
          }
          const chunkPath = path.join(cacheDir, textHash + "_chunk_" + i + ".wav");
          const audio = await tts.generate(chunks[i], { voice });
          await audio.save(chunkPath);
          const wavBuffer = fs.readFileSync(chunkPath);
          audioBuffers.push(i === 0 ? wavBuffer : wavBuffer.slice(44));
          try { fs.unlinkSync(chunkPath); } catch {}
        }
        const combined = Buffer.concat(audioBuffers);
        const dataSize = combined.length - 44;
        combined.writeUInt32LE(dataSize + 36, 4);
        combined.writeUInt32LE(dataSize, 40);
        fs.writeFileSync(cachePath, combined);
      }

      parentPort.postMessage({ jobId, ok: true, cachePath });
    } catch (err) {
      parentPort.postMessage({
        jobId,
        ok: false,
        error: err && err.message ? err.message : String(err),
      });
    }
  });
});
`;

interface PendingJob {
  resolve: (cachePath: string) => void;
  reject: (err: Error) => void;
}

let worker: Worker | null = null;
const pendingJobs = new Map<string, PendingJob>();
const inFlightByHash = new Map<string, Promise<string>>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(WORKER_CODE, { eval: true });
  worker.on("message", (msg: { jobId: string; ok: boolean; cachePath?: string; error?: string; cancelled?: boolean }) => {
    const job = pendingJobs.get(msg.jobId);
    if (!job) return;
    pendingJobs.delete(msg.jobId);
    if (msg.ok && msg.cachePath) {
      job.resolve(msg.cachePath);
    } else if (msg.cancelled) {
      job.reject(new Error("TTS generation cancelled"));
    } else {
      job.reject(new Error(msg.error || "Kokoro TTS worker failed"));
    }
  });
  worker.on("error", (err) => {
    console.error("[KokoroWorker] Worker error:", err);
    for (const [, job] of pendingJobs) {
      job.reject(err);
    }
    pendingJobs.clear();
    worker = null;
  });
  worker.on("exit", (code) => {
    if (code !== 0) {
      console.error(`[KokoroWorker] Exited with code ${code}`);
    }
    for (const [, job] of pendingJobs) {
      job.reject(new Error(`Kokoro worker exited with code ${code}`));
    }
    pendingJobs.clear();
    worker = null;
  });
  return worker;
}

export function generateKokoroAudioOffThread(
  text: string,
  voice: string,
  signal?: AbortSignal
): Promise<string> {
  const cacheDir = path.join(process.cwd(), "uploads", "tts-cache");
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });

  const textHash = crypto.createHash("md5").update(`${voice}:${text}`).digest("hex");
  const cachePath = path.join(cacheDir, `${textHash}.wav`);

  if (fs.existsSync(cachePath)) {
    return Promise.resolve(cachePath);
  }

  // Deduplicate concurrent requests for the exact same audio hash
  const existing = inFlightByHash.get(textHash);
  if (existing) return existing;

  const jobId = `${textHash}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const promise = new Promise<string>((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new Error("TTS generation cancelled"));
    }

    const w = getWorker();
    pendingJobs.set(jobId, { resolve, reject });

    const onAbort = () => {
      try {
        w.postMessage({ type: "cancel", jobId });
      } catch {
        // ignore
      }
      const p = pendingJobs.get(jobId);
      if (p) {
        pendingJobs.delete(jobId);
        p.reject(new Error("TTS generation cancelled"));
      }
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    w.postMessage({
      type: "generate",
      jobId,
      text,
      voice,
      cacheDir,
      textHash,
      cachePath,
    });
  }).finally(() => {
    inFlightByHash.delete(textHash);
  });

  inFlightByHash.set(textHash, promise);
  return promise;
}
