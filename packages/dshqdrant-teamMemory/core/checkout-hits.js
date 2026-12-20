import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isPathAllowed } from "./config.js";

export function filterCheckoutHits(repoRoot, hits, query, cfg) {
  const root = fs.realpathSync(path.resolve(repoRoot));
  const canon = (cfg?.retrieval?.canonicalPaths || []).map(p => p.replace(/\/$/, ""));
  const genExcl = (cfg?.retrieval?.generatedExclusions || []).map(d => d.replace(/\/$/, "") + "/");
  const deduplicate = cfg?.retrieval?.deduplicate !== false;
  const isTM = fs.existsSync(path.join(root, "scripts/sync-and-pack.mjs"));
  const requested = new Set(String(query).split(/\s+/).map(token => path.posix.normalize(token)));
  const fileCache = new Map();
  const entries = new Map();

  for (const hit of hits) {
    const p = hit?.payload;
    const rel = p?.file_path;
    if (typeof rel !== "string" || !p.file_sha1 || path.isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) continue;
    if (!fileCache.has(rel)) {
      fileCache.set(rel, null);
      try {
        const real = fs.realpathSync(path.resolve(root, rel));
        if (!real.startsWith(root + path.sep) || !isPathAllowed(real).allowed) continue;
        const st = fs.statSync(real);
        if (!st.isFile() || st.size > 200_000) continue;
        const bytes = fs.readFileSync(real);
        fileCache.set(rel, { bytes, sha1: crypto.createHash("sha1").update(bytes).digest("hex") });
      } catch { continue; }
    }
    const file = fileCache.get(rel);
    if (file?.sha1 !== p.file_sha1) continue;
    const isExplicit = requested.has(rel);
    const isCanon = canon.some(c => rel === c || rel.startsWith(c + "/")) ||
      (isTM && !canon.length && rel.startsWith("packages/shared-core/"));

    const genPrefix = genExcl.find(d => rel.startsWith(d));
    if (genPrefix && !isExplicit) continue;

    const sym = p.symbol_name || "";
    const sl = p.start_line ?? 0, el = p.end_line ?? 0;
    const priority = isExplicit ? 2 : isCanon ? 1 : 0;
    let dedupKey = JSON.stringify([deduplicate ? file.sha1 : rel, sym, sl, el]);
    // Fingerprint the full declaration, including lines beyond the stored snippet.
    if (deduplicate && p.symbol_kind && p.symbol_kind !== "block" && sl >= 1 && el >= sl) {
      file.lines ??= file.bytes.toString("utf8").split(/\r?\n/);
      if (el <= file.lines.length) {
        const source = file.lines.slice(sl - 1, el).join("\n").trim();
        const digest = crypto.createHash("sha256").update(source).digest("hex");
        dedupKey = JSON.stringify([sym, p.symbol_kind, digest]);
      }
    }
    const existing = entries.get(dedupKey);
    if (!existing || priority > existing.priority) entries.set(dedupKey, { hit, priority });
  }
  return [...entries.values()].map(({ hit }) => hit);
}
