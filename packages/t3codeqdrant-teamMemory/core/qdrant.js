const _ensuredCollections = new Set();

function headersFor(cfg, jsonBody = false) {
  const headers = {};
  if (jsonBody) headers["content-type"] = "application/json";
  if (cfg.qdrantApiKey) headers["api-key"] = cfg.qdrantApiKey;
  return headers;
}

async function qdrantReq(cfg, route, method = "GET", body = undefined, timeoutMs = 15_000) {
  const base = cfg.qdrantUrl.replace(/\/+$/, "");
  const init = {
    method,
    headers: headersFor(cfg, body !== undefined),
    signal: cfg.retrievalSignal ?? AbortSignal.timeout(timeoutMs),
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const resp = await fetch(`${base}${route}`, init);
  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!resp.ok) {
    const err = new Error(
      data?.status?.error || data?.detail || `Qdrant ${method} ${route} HTTP ${resp.status}`
    );
    err.status = resp.status;
    err.isQdrantHttpError = true;
    throw err;
  }
  return data;
}

export async function qdrantHealth(cfg) {
  try {
    const data = await qdrantReq(cfg, "/collections", "GET", undefined, 4000);
    const cols = (data?.result?.collections || []).map((c) => c.name);
    return { ok: true, collections: cols };
  } catch (err) {
    return {
      ok: false,
      error: String(err?.message || err || "Qdrant unreachable").slice(0, 200),
    };
  }
}

export async function collectionExists(cfg, name) {
  try {
    const data = await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/exists`, "GET", undefined, 5000);
    return Boolean(data?.result?.exists);
  } catch (err) {
    if (err.status === 404) return false;
    throw err;
  }
}

export async function ensureCollection(cfg, name, dim, indexes = []) {
  const base = cfg.qdrantUrl.replace(/\/+$/, "");
  const cacheKey = `${base}|${name}|${dim}`;
  const exists = await collectionExists(cfg, name);
  if (!exists) {
    _ensuredCollections.delete(cacheKey);
    try {
      await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}`, "PUT", {
        vectors: { size: dim, distance: "Cosine" },
      });
    } catch (err) {
      if (err.status !== 409) throw err;
    }
  }
  if (!exists || !_ensuredCollections.has(cacheKey)) {
    for (const [fieldName, fieldSchema] of indexes) {
      try {
        await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/index?wait=true`, "PUT", {
          field_name: fieldName,
          field_schema: fieldSchema,
        });
      } catch {
        // Index creation is best-effort for compatibility with older Qdrant versions
      }
    }
    _ensuredCollections.add(cacheKey);
  }
}

export async function getPointsByIds(cfg, name, ids) {
  if (!ids || ids.length === 0) return [];
  const data = await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points`, "POST", {
    ids,
    with_payload: true,
    with_vector: false,
  });
  return data?.result || [];
}

export async function deleteCollection(cfg, name) {
  return qdrantReq(cfg, `/collections/${encodeURIComponent(name)}`, "DELETE");
}

export async function upsertPoints(cfg, name, points) {
  if (!points || points.length === 0) return;
  const BATCH = 64;
  for (let i = 0; i < points.length; i += BATCH) {
    const batch = points.slice(i, i + BATCH);
    await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points?wait=true`, "PUT", {
      points: batch,
    }, 30_000);
  }
}

export async function setPayload(cfg, name, payload, pointIds) {
  await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points/payload?wait=true`, "POST", {
    payload,
    points: pointIds,
  });
}

export async function deleteByFilter(cfg, name, filter) {
  await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points/delete?wait=true`, "POST", {
    filter,
  });
}

export async function deletePointsByIds(cfg, name, ids) {
  if (!ids || ids.length === 0) return;
  await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points/delete?wait=true`, "POST", {
    points: ids,
  });
}

export async function searchPoints(cfg, name, vector, filter, limit = 5) {
  const data = await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points/query`, "POST", {
    query: vector,
    filter,
    limit,
    with_payload: true,
    with_vector: false,
  });
  return data?.result?.points || [];
}

export async function scrollPoints(cfg, name, filter = undefined, limit = 500, offset = undefined) {
  const body = {
    limit,
    with_payload: true,
    with_vector: false,
  };
  if (filter) body.filter = filter;
  if (offset !== undefined && offset !== null) body.offset = offset;
  const data = await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/points/scroll`, "POST", body);
  return {
    points: data?.result?.points || [],
    nextOffset: data?.result?.next_page_offset ?? null,
  };
}

export async function facetRepoCounts(cfg, name) {
  if (!(await collectionExists(cfg, name))) return {};
  try {
    const data = await qdrantReq(cfg, `/collections/${encodeURIComponent(name)}/facet`, "POST", {
      key: "repo_id",
      limit: 1000,
    });
    const counts = {};
    for (const hit of data?.result?.hits || []) {
      if (hit?.value) counts[String(hit.value)] = Number(hit.count || 0);
    }
    return counts;
  } catch {
    const counts = {};
    let offset = null;
    while (true) {
      const { points, nextOffset } = await scrollPoints(cfg, name, undefined, 500, offset);
      for (const pt of points) {
        const rid = String(pt?.payload?.repo_id || "");
        if (rid) counts[rid] = (counts[rid] || 0) + 1;
      }
      if (nextOffset === null || nextOffset === undefined) break;
      offset = nextOffset;
    }
    return counts;
  }
}
