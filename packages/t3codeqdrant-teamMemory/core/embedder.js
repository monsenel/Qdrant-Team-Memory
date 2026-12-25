import crypto from "node:crypto";

let _ollamaCache = { key: "", ok: false, checkedAt: 0, detail: "" };

export function builtinEmbed(text, dim = 1024) {
  const vec = new Float64Array(dim);
  const tokens = String(text || "")
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu) || [];
  const features = [];
  for (const tok of tokens) {
    features.push(tok);
    const chars = Array.from(tok);
    for (let i = 0; i <= chars.length - 3; i++) {
      features.push(chars.slice(i, i + 3).join(""));
    }
  }
  if (features.length === 0) {
    const out = new Array(dim).fill(0);
    out[0] = 1.0;
    return out;
  }
  for (const feat of features) {
    const digest = crypto.createHash("sha1").update(feat, "utf8").digest();
    const idx = digest.readUInt32LE(0) % dim;
    const sign = (digest[4] & 1) === 0 ? 1.0 : -1.0;
    vec[idx] += sign;
  }
  let sqSum = 0;
  for (let i = 0; i < dim; i++) sqSum += vec[i] * vec[i];
  const norm = Math.sqrt(sqSum) || 1.0;
  const out = new Array(dim);
  for (let i = 0; i < dim; i++) out[i] = vec[i] / norm;
  return out;
}

function fitDim(vec, dim) {
  if (!Array.isArray(vec)) throw new Error("Invalid embedding vector");
  if (vec.length === dim) return vec;
  if (vec.length > dim) return vec.slice(0, dim);
  return vec.concat(new Array(dim - vec.length).fill(0));
}

async function probeOllama(cfg) {
  const key = `${cfg.ollamaUrl}|${cfg.ollamaModel}`;
  const now = Date.now();
  if (_ollamaCache.key === key && now - _ollamaCache.checkedAt < 30_000) {
    return _ollamaCache;
  }
  try {
    const resp = await fetch(`${cfg.ollamaUrl.replace(/\/+$/, "")}/api/tags`, {
      signal: cfg.retrievalSignal ?? AbortSignal.timeout(3000),
    });
    if (!resp.ok) {
      _ollamaCache = { key, ok: false, checkedAt: now, detail: `HTTP ${resp.status}` };
      return _ollamaCache;
    }
    const data = await resp.json();
    const names = (data?.models || []).map((m) => String(m.name || ""));
    const modelBase = cfg.ollamaModel.split(":")[0];
    const hasModel = names.some((n) => n === cfg.ollamaModel || n.split(":")[0] === modelBase);
    _ollamaCache = {
      key,
      ok: hasModel,
      checkedAt: now,
      detail: hasModel ? "ready" : `model ${cfg.ollamaModel} not pulled`,
    };
    return _ollamaCache;
  } catch (err) {
    if (cfg.retrievalSignal?.aborted) throw err;
    _ollamaCache = {
      key,
      ok: false,
      checkedAt: now,
      detail: String(err?.message || err || "unreachable"),
    };
    return _ollamaCache;
  }
}

async function embedViaOllama(texts, cfg) {
  const url = `${cfg.ollamaUrl.replace(/\/+$/, "")}/api/embed`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: cfg.ollamaModel,
      input: texts,
      options: { num_ctx: 4096 },
    }),
    signal: cfg.retrievalSignal ?? AbortSignal.timeout(45_000),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`Ollama embed HTTP ${resp.status}: ${detail.slice(0, 160)}`);
  }
  const data = await resp.json();
  const embs = data?.embeddings;
  if (!Array.isArray(embs) || embs.length !== texts.length) {
    throw new Error("Ollama embed returned unexpected embeddings array");
  }
  return embs.map((v) => fitDim(v, cfg.embedDim));
}

async function embedViaOpenAI(texts, cfg) {
  const base = cfg.openaiBaseUrl.replace(/\/+$/, "");
  if (!base) throw new Error("openaiBaseUrl is not configured");
  const headers = { "content-type": "application/json" };
  if (cfg.openaiApiKey) headers.authorization = `Bearer ${cfg.openaiApiKey}`;
  const resp = await fetch(`${base}/embeddings`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: cfg.openaiModel,
      input: texts,
    }),
    signal: cfg.retrievalSignal ?? AbortSignal.timeout(45_000),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`OpenAI embed HTTP ${resp.status}: ${detail.slice(0, 160)}`);
  }
  const data = await resp.json();
  const items = [...(data?.data || [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  if (items.length !== texts.length) {
    throw new Error("OpenAI embed returned unexpected data count");
  }
  return items.map((it) => fitDim(it.embedding, cfg.embedDim));
}

export async function embedBatch(texts, cfg) {
  if (!texts || texts.length === 0) return [];
  const mode = cfg.embedProvider || "auto";

  if (mode === "builtin") {
    return texts.map((t) => builtinEmbed(t, cfg.embedDim));
  }
  if (mode === "ollama") {
    return embedViaOllama(texts, cfg);
  }
  if (mode === "openai") {
    return embedViaOpenAI(texts, cfg);
  }

  // "auto": prefer Ollama if running & model pulled -> OpenAI if URL set -> builtin
  const ollama = await probeOllama(cfg);
  if (ollama.ok) {
    try {
      return await embedViaOllama(texts, cfg);
    } catch {
      // fall through
    }
  }
  if (cfg.openaiBaseUrl) {
    try {
      return await embedViaOpenAI(texts, cfg);
    } catch {
      // fall through
    }
  }
  return texts.map((t) => builtinEmbed(t, cfg.embedDim));
}

export async function checkEmbedderHealth(cfg) {
  const mode = cfg.embedProvider || "auto";
  if (mode === "builtin") {
    return {
      ok: true,
      provider: "builtin",
      activeProvider: "builtin",
      model: `sha1-trigram-${cfg.embedDim}d`,
      detail: "Zero-dependency local hash embedder active",
    };
  }
  if (mode === "ollama" || mode === "auto") {
    const probe = await probeOllama(cfg);
    if (probe.ok) {
      return {
        ok: true,
        provider: mode,
        activeProvider: "ollama",
        model: cfg.ollamaModel,
        detail: `Ollama ready (${cfg.ollamaUrl})`,
      };
    }
    if (mode === "ollama") {
      return {
        ok: false,
        provider: "ollama",
        activeProvider: "ollama",
        model: cfg.ollamaModel,
        detail: probe.detail,
      };
    }
  }
  if ((mode === "openai" || mode === "auto") && cfg.openaiBaseUrl) {
    return {
      ok: true,
      provider: mode,
      activeProvider: "openai",
      model: cfg.openaiModel,
      detail: `OpenAI endpoint configured (${cfg.openaiBaseUrl})`,
    };
  }
  if (mode === "openai") {
    return {
      ok: false,
      provider: "openai",
      activeProvider: "openai",
      model: cfg.openaiModel,
      detail: "openaiBaseUrl is empty",
    };
  }
  return {
    ok: true,
    provider: "auto",
    activeProvider: "builtin",
    model: `sha1-trigram-${cfg.embedDim}d`,
    detail: "Ollama/OpenAI not running — using built-in zero-dep embedder",
  };
}

export async function unloadOllama(cfg) {
  const base = cfg.ollamaUrl.replace(/\/+$/, "");
  try {
    let resp = await fetch(`${base}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: cfg.ollamaModel, input: "", keep_alive: 0 }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      resp = await fetch(`${base}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: cfg.ollamaModel, keep_alive: 0 }),
        signal: AbortSignal.timeout(10_000),
      });
    }
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return { ok: true, model: cfg.ollamaModel };
  } catch (err) {
    return {
      ok: false,
      model: cfg.ollamaModel,
      error: String(err?.message || err || "unload failed").slice(0, 200),
    };
  }
}
