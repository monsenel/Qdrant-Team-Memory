// Serialized into the standalone dashboard. Keep all dependencies local.
export function graphPanel(el, api) {
  const PALETTE = [
    "#60a5fa",
    "#f87171",
    "#fb923c",
    "#2dd4bf",
    "#a78bfa",
    "#facc15",
    "#f472b6",
    "#4ade80",
    "#38bdf8",
    "#818cf8",
  ];
  const SVG_NS = "http://www.w3.org/2000/svg";
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const svgIcon = (paths, size = 15) => {
    const s = document.createElementNS(SVG_NS, "svg");
    s.setAttribute("width", String(size));
    s.setAttribute("height", String(size));
    s.setAttribute("viewBox", "0 0 20 20");
    s.setAttribute("fill", "none");
    s.setAttribute("aria-hidden", "true");
    for (const spec of paths) {
      const p = document.createElementNS(SVG_NS, spec.tag || "path");
      for (const [k, v] of Object.entries(spec)) {
        if (k !== "tag") p.setAttribute(k, String(v));
      }
      s.appendChild(p);
    }
    return s;
  };
  const flowIcon = () =>
    svgIcon([
      { tag: "rect", x: 1.5, y: 3, width: 4.5, height: 4.5, rx: 1.2, stroke: "currentColor", "stroke-width": 1.6 },
      { tag: "rect", x: 1.5, y: 12.5, width: 4.5, height: 4.5, rx: 1.2, stroke: "currentColor", "stroke-width": 1.6 },
      { tag: "rect", x: 13.5, y: 7.75, width: 5, height: 4.5, rx: 1.2, stroke: "currentColor", "stroke-width": 1.6 },
      { d: "M6 5.25h3.25v4.75H13.5M6 14.75h3.25V10", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" },
    ]);
  const networkIcon = () =>
    svgIcon([
      { d: "M10 10L4.2 5.2M10 10L15.8 4.8M10 10L16 14.8M10 10L4.5 15.2M4.2 5.2L15.8 4.8", stroke: "currentColor", "stroke-width": 1.35, "stroke-linecap": "round", opacity: 0.8 },
      { tag: "circle", cx: 10, cy: 10, r: 2.3, fill: "currentColor" },
      { tag: "circle", cx: 4.2, cy: 5.2, r: 1.7, fill: "currentColor" },
      { tag: "circle", cx: 15.8, cy: 4.8, r: 1.7, fill: "currentColor" },
      { tag: "circle", cx: 16, cy: 14.8, r: 1.7, fill: "currentColor" },
      { tag: "circle", cx: 4.5, cy: 15.2, r: 1.5, fill: "currentColor" },
    ]);
  const plusIcon = () => svgIcon([{ d: "M10 4.5v11M4.5 10h11", stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round" }], 14);
  const minusIcon = () => svgIcon([{ d: "M4.5 10h11", stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round" }], 14);
  const fitIcon = () =>
    svgIcon([
      { d: "M3.5 7.5V4.5a1 1 0 011-1h3M12.5 3.5h3a1 1 0 011 1v3M16.5 12.5v3a1 1 0 01-1 1h-3M7.5 16.5h-3a1 1 0 01-1-1v-3", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round" },
    ], 14);
  const targetIcon = () =>
    svgIcon([
      { tag: "circle", cx: 10, cy: 10, r: 4.2, stroke: "currentColor", "stroke-width": 1.5 },
      { tag: "circle", cx: 10, cy: 10, r: 1.4, fill: "currentColor" },
      { d: "M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" },
    ], 14);
  const expandIcon = (isFull) =>
    svgIcon(
      isFull
        ? [
            { d: "M8 4v4H4M12 16v-4h4M16 8h-4V4M4 12h4v4", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" },
          ]
        : [
            { d: "M12.5 3.5h4v4M16.5 3.5l-5 5M7.5 16.5h-4v-4M3.5 16.5l5-5", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" },
          ],
      14
    );

  const box = make("div", "graph-view");
  el.replaceChildren(box);
  const controls = make("form", "card row");
  const repoWrap = make("div", "graph-suggest-wrap grow");
  const repo = make("input", "mono");
  repo.placeholder = "Absolute path to an allowed repository";
  repo.setAttribute("aria-label", "Repository path");
  repo.setAttribute("autocomplete", "off");
  repo.setAttribute("role", "combobox");
  repo.setAttribute("aria-expanded", "false");
  repo.setAttribute("aria-autocomplete", "list");
  const suggestMenu = make("div", "graph-suggest-menu");
  suggestMenu.setAttribute("role", "listbox");
  suggestMenu.hidden = true;
  repoWrap.append(repo, suggestMenu);
  const query = make("input", "mono");
  query.placeholder = "Function or method";
  query.setAttribute("aria-label", "Symbol search");
  const search = make("button", "btn primary", "Search");
  const back = make("button", "btn", "← Back");
  back.type = "button";
  back.disabled = true;
  controls.append(repoWrap, query, search, back);
  const status = make("p", "muted", "Loading local graphs…");
  const body = make("div", "");
  box.append(controls, status, body);

  let suggestItems = [],
    suggestActive = -1,
    suggestTimer = 0,
    suggestSerial = 0;

  function closeSuggest() {
    suggestMenu.hidden = true;
    suggestActive = -1;
    repo.setAttribute("aria-expanded", "false");
  }

  function renderSuggest() {
    if (!suggestItems.length) {
      closeSuggest();
      return;
    }
    suggestMenu.replaceChildren();
    suggestItems.forEach((item, idx) => {
      const opt = make("button", "graph-suggest-item" + (idx === suggestActive ? " active" : ""));
      opt.type = "button";
      opt.setAttribute("role", "option");
      opt.setAttribute("aria-selected", String(idx === suggestActive));
      const pEl = make("span", "graph-suggest-path mono", item.path);
      const badge = make("span", "graph-suggest-badge " + item.kind, item.kind);
      opt.append(pEl, badge);
      opt.onmousedown = (e) => {
        e.preventDefault();
        pickSuggestion(item, false);
      };
      suggestMenu.append(opt);
    });
    suggestMenu.hidden = false;
    repo.setAttribute("aria-expanded", "true");
  }

  function fetchSuggestions(val) {
    const seq = ++suggestSerial;
    api("/graph", { method: "POST", body: { action: "suggest", input: val } })
      .then(({ suggestions }) => {
        if (seq !== suggestSerial) return;
        suggestItems = Array.isArray(suggestions) ? suggestions : [];
        suggestActive = -1;
        if (document.activeElement === repo) renderSuggest();
      })
      .catch(() => {
        if (seq === suggestSerial) closeSuggest();
      });
  }

  function scheduleSuggest(delay = 110) {
    if (suggestTimer) clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => fetchSuggestions(repo.value), delay);
  }

  function pickSuggestion(item, drillOnly) {
    if (!item) return;
    if (drillOnly || item.kind === "workspace") {
      const nextVal = item.path.endsWith("/") ? item.path : item.path + "/";
      repo.value = nextVal;
      repo.focus();
      fetchSuggestions(nextVal);
      return;
    }
    repo.value = item.path;
    closeSuggest();
    run("search");
  }

  repo.addEventListener("focus", () => fetchSuggestions(repo.value));
  repo.addEventListener("input", () => scheduleSuggest(110));
  repo.addEventListener("blur", () => setTimeout(closeSuggest, 140));
  repo.addEventListener("keydown", (e) => {
    if (suggestMenu.hidden || !suggestItems.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      suggestActive = (suggestActive + 1) % suggestItems.length;
      renderSuggest();
      suggestMenu.children[suggestActive]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      suggestActive = suggestActive <= 0 ? suggestItems.length - 1 : suggestActive - 1;
      renderSuggest();
      suggestMenu.children[suggestActive]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Tab") {
      const chosen = suggestItems[suggestActive >= 0 ? suggestActive : 0];
      if (chosen) {
        e.preventDefault();
        pickSuggestion(chosen, true);
      }
    } else if (e.key === "Enter" && suggestActive >= 0) {
      e.preventDefault();
      pickSuggestion(suggestItems[suggestActive], false);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSuggest();
    }
  });

  const history = [];
  let current,
    serial = 0,
    viewMode = "flow",
    netCache = null,
    netCtrl = null,
    netLoading = false,
    netReqId = 0,
    sourceCard = null;

  function destroyNetwork() {
    if (netCtrl) {
      netCtrl.destroy();
      netCtrl = null;
    }
  }

  function buildNetworkCanvas(host, net, focusId, onSelectSymbol) {
    host.replaceChildren();
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const wrap = make("div", "graph-net-wrap");
    const canvas = document.createElement("canvas");
    canvas.className = "graph-net-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute(
      "aria-label",
      "Interactive call graph with " + net.nodes.length + " symbols and " + net.edges.length + " links"
    );

    const hud = make("div", "graph-net-hud");
    hud.hidden = true;

    const legend = make("div", "graph-net-legend");
    const dock = make("div", "graph-net-dock");

    const zIn = make("button", "graph-net-ctl");
    zIn.type = "button";
    zIn.title = "Zoom in";
    zIn.setAttribute("aria-label", "Zoom in");
    zIn.append(plusIcon());

    const zOut = make("button", "graph-net-ctl");
    zOut.type = "button";
    zOut.title = "Zoom out";
    zOut.setAttribute("aria-label", "Zoom out");
    zOut.append(minusIcon());

    const centerBtn = make("button", "graph-net-ctl");
    centerBtn.type = "button";
    centerBtn.title = "Focus selected symbol";
    centerBtn.setAttribute("aria-label", "Focus selected symbol");
    centerBtn.append(targetIcon());

    const fitBtn = make("button", "graph-net-ctl");
    fitBtn.type = "button";
    fitBtn.title = "Fit graph to view";
    fitBtn.setAttribute("aria-label", "Fit graph to view");
    fitBtn.append(fitIcon());

    const fullBtn = make("button", "graph-net-ctl");
    fullBtn.type = "button";
    fullBtn.title = "Expand graph";
    fullBtn.setAttribute("aria-label", "Expand graph");
    fullBtn.append(expandIcon(false));

    dock.append(zIn, zOut, centerBtn, fitBtn, fullBtn);
    wrap.append(canvas, hud, legend, dock);
    host.append(wrap);

    const N = net.nodes.length;
    const E = net.edges.length;
    if (!N) {
      host.replaceChildren(make("p", "muted graph-net-empty", "No symbols available to render."));
      return { setFocus() {}, destroy() {} };
    }

    // Build adjacency and cluster metadata
    const incoming = Array.from({ length: N }, () => []);
    const outgoing = Array.from({ length: N }, () => []);
    const neighbors = Array.from({ length: N }, () => new Set());
    const idToIdx = new Map();
    const groupCounts = new Array(net.groups.length).fill(0);
    for (let i = 0; i < N; i++) {
      idToIdx.set(net.nodes[i].id, i);
      groupCounts[net.nodes[i].g]++;
    }
    for (let i = 0; i < E; i++) {
      const [s, t] = net.edges[i];
      if (s === t || s < 0 || t < 0 || s >= N || t >= N) continue;
      outgoing[s].push(t);
      incoming[t].push(s);
      neighbors[s].add(t);
      neighbors[t].add(s);
    }

    // Color map: assign most populated groups first so major clusters get distinct hues
    const rankedGroups = net.groups
      .map((name, idx) => ({ name, idx, count: groupCounts[idx] }))
      .sort((a, b) => b.count - a.count);
    const groupColor = new Array(net.groups.length);
    for (let r = 0; r < rankedGroups.length; r++) {
      groupColor[rankedGroups[r].idx] = PALETTE[r % PALETTE.length];
    }

    // Cluster legend chips (top 6 clusters)
    let highlightGroup = -1;
    const shownGroups = rankedGroups.slice(0, 6);
    for (const g of shownGroups) {
      const chip = make("button", "graph-net-chip");
      chip.type = "button";
      const dot = make("span", "graph-net-dot");
      dot.style.background = groupColor[g.idx];
      const label = make("span", "mono", g.name.length > 22 ? "…" + g.name.slice(-21) : g.name);
      const cnt = make("span", "graph-net-chip-n", String(g.count));
      chip.append(dot, label, cnt);
      chip.title = g.name + " (" + g.count + " symbols)";
      chip.onmouseenter = () => {
        highlightGroup = g.idx;
        scheduleDraw();
      };
      chip.onmouseleave = () => {
        highlightGroup = -1;
        scheduleDraw();
      };
      chip.onclick = () => {
        highlightGroup = highlightGroup === g.idx ? -1 : g.idx;
        for (const elChip of legend.children) elChip.classList.remove("active");
        if (highlightGroup === g.idx) chip.classList.add("active");
        scheduleDraw();
      };
      legend.append(chip);
    }
    if (net.capped) {
      const capTag = make("span", "graph-net-cap mono", N + " / " + net.totalNodes + " symbols");
      capTag.title = "Showing focus neighborhood and highest-connectivity symbols";
      legend.append(capTag);
    }

    // Seed positions in cluster sectors so constellations unfold organically
    const G = Math.max(1, rankedGroups.length);
    const groupSector = new Array(net.groups.length).fill(0);
    for (let r = 0; r < rankedGroups.length; r++) groupSector[rankedGroups[r].idx] = r;
    const spread = Math.max(140, Math.sqrt(N) * 26);

    const px = new Float64Array(N);
    const py = new Float64Array(N);
    const vx = new Float64Array(N);
    const vy = new Float64Array(N);
    const rad = new Float64Array(N);
    const groupAnchorX = new Float64Array(net.groups.length);
    const groupAnchorY = new Float64Array(net.groups.length);

    for (let g = 0; g < net.groups.length; g++) {
      const angle = (groupSector[g] / G) * Math.PI * 2 - Math.PI / 2;
      const ring = G === 1 ? 0 : spread * (0.45 + 0.22 * (groupSector[g] % 2));
      groupAnchorX[g] = Math.cos(angle) * ring;
      groupAnchorY[g] = Math.sin(angle) * ring;
    }

    // Deterministic pseudo-random so layout feels stable between switches
    let seed = (net.built ^ (N * 2654435761)) >>> 0;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < N; i++) {
      const d = net.nodes[i].deg || 0;
      rad[i] = Math.min(6.4, 2.3 + Math.log2(d + 1) * 0.95);
      const g = net.nodes[i].g;
      const a = rand() * Math.PI * 2;
      const dist = (0.18 + Math.sqrt(rand()) * 0.82) * Math.max(44, Math.sqrt(groupCounts[g]) * 18);
      px[i] = groupAnchorX[g] + Math.cos(a) * dist;
      py[i] = groupAnchorY[g] + Math.sin(a) * dist;
    }

    // Top hub indices for permanent subtle labels
    const hubSet = new Set(
      net.nodes
        .map((n, i) => [i, n.deg || 0])
        .sort((a, b) => b[1] - a[1])
        .slice(0, Math.min(18, Math.max(6, Math.round(N * 0.04))))
        .filter((x) => x[1] >= 2)
        .map((x) => x[0])
    );

    // Barnes-Hut Quadtree repulsion (O(N log N))
    const repulsion = N > 500 ? -195 : N > 200 ? -245 : -310;
    const theta = 0.75;
    let alpha = 1.0;
    let dragIdx = -1;

    function buildQuadtree() {
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (let i = 0; i < N; i++) {
        if (px[i] < minX) minX = px[i];
        if (px[i] > maxX) maxX = px[i];
        if (py[i] < minY) minY = py[i];
        if (py[i] > maxY) maxY = py[i];
      }
      const size = Math.max(maxX - minX, maxY - minY, 10) * 1.04;
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const root = { x: cx - size * 0.5, y: cy - size * 0.5, s: size, mx: 0, my: 0, m: 0, idx: -1, ch: null };

      function insert(node, idx, depth) {
        if (node.m === 0) {
          node.idx = idx;
          node.mx = px[idx];
          node.my = py[idx];
          node.m = 1;
          return;
        }
        if (depth > 18) {
          node.mx = (node.mx * node.m + px[idx]) / (node.m + 1);
          node.my = (node.my * node.m + py[idx]) / (node.m + 1);
          node.m += 1;
          return;
        }
        if (!node.ch) {
          const hs = node.s * 0.5;
          node.ch = [
            { x: node.x, y: node.y, s: hs, mx: 0, my: 0, m: 0, idx: -1, ch: null },
            { x: node.x + hs, y: node.y, s: hs, mx: 0, my: 0, m: 0, idx: -1, ch: null },
            { x: node.x, y: node.y + hs, s: hs, mx: 0, my: 0, m: 0, idx: -1, ch: null },
            { x: node.x + hs, y: node.y + hs, s: hs, mx: 0, my: 0, m: 0, idx: -1, ch: null },
          ];
          const old = node.idx;
          node.idx = -1;
          if (old >= 0) {
            const q = (px[old] >= node.x + hs ? 1 : 0) + (py[old] >= node.y + hs ? 2 : 0);
            insert(node.ch[q], old, depth + 1);
          }
        }
        const hs = node.s * 0.5;
        const q = (px[idx] >= node.x + hs ? 1 : 0) + (py[idx] >= node.y + hs ? 2 : 0);
        insert(node.ch[q], idx, depth + 1);
        node.mx = (node.mx * node.m + px[idx]) / (node.m + 1);
        node.my = (node.my * node.m + py[idx]) / (node.m + 1);
        node.m += 1;
      }

      for (let i = 0; i < N; i++) insert(root, i, 0);
      return root;
    }

    function applyRepulsion(node, i) {
      if (node.m === 0 || node.idx === i) return;
      const dx = node.mx - px[i];
      const dy = node.my - py[i];
      const distSq = dx * dx + dy * dy + 16;
      if (!node.ch || (node.s * node.s) / distSq < theta * theta) {
        const inv = 1 / Math.sqrt(distSq);
        const f = (repulsion * node.m * alpha) / distSq;
        vx[i] += dx * inv * f;
        vy[i] += dy * inv * f;
        return;
      }
      for (let c = 0; c < 4; c++) applyRepulsion(node.ch[c], i);
    }

    function stepPhysics() {
      if (alpha < 0.008) return false;
      const qt = buildQuadtree();
      for (let i = 0; i < N; i++) applyRepulsion(qt, i);

      // Dynamic cluster centroids for cohesive module clouds
      const gcx = new Float64Array(net.groups.length);
      const gcy = new Float64Array(net.groups.length);
      for (let i = 0; i < N; i++) {
        const g = net.nodes[i].g;
        gcx[g] += px[i];
        gcy[g] += py[i];
      }
      for (let g = 0; g < net.groups.length; g++) {
        if (groupCounts[g]) {
          gcx[g] /= groupCounts[g];
          gcy[g] /= groupCounts[g];
        }
      }

      // Spring forces along call edges
      const linkK = 0.06 * alpha;
      for (let i = 0; i < E; i++) {
        const [s, t] = net.edges[i];
        const dx = px[t] - px[s];
        const dy = py[t] - py[s];
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const sameGroup = net.nodes[s].g === net.nodes[t].g;
        const target = sameGroup ? 38 : 72;
        const pull = (dist - target) * linkK * (sameGroup ? 1.05 : 0.6);
        const fx = (dx / dist) * pull;
        const fy = (dy / dist) * pull;
        vx[s] += fx;
        vy[s] += fy;
        vx[t] -= fx;
        vy[t] -= fy;
      }

      // Gentle cluster cohesion + center gravity
      const grav = 0.014 * alpha;
      const coh = 0.018 * alpha;
      for (let i = 0; i < N; i++) {
        if (i === dragIdx) {
          vx[i] = 0;
          vy[i] = 0;
          continue;
        }
        const g = net.nodes[i].g;
        const deg = net.nodes[i].deg || 0;
        // Keep isolated nodes gently tucked near their cluster
        const isoBoost = deg === 0 ? 1.8 : 1.0;
        vx[i] += (gcx[g] - px[i]) * coh * isoBoost - px[i] * grav;
        vy[i] += (gcy[g] - py[i]) * coh * isoBoost - py[i] * grav;
        vx[i] *= 0.82;
        vy[i] *= 0.82;
        const maxV = 26;
        if (vx[i] > maxV) vx[i] = maxV;
        else if (vx[i] < -maxV) vx[i] = -maxV;
        if (vy[i] > maxV) vy[i] = maxV;
        else if (vy[i] < -maxV) vy[i] = -maxV;
        px[i] += vx[i];
        py[i] += vy[i];
      }
      alpha *= 0.985;
      return true;
    }

    // Warm up layout before first paint
    const warmup = reduced ? 130 : 75;
    for (let t = 0; t < warmup; t++) stepPhysics();
    if (reduced) alpha = 0;

    // Camera state (world -> screen: sx = x * cam.k + cam.x)
    const cam = { x: 0, y: 0, k: 1 };
    let width = 640,
      height = 440,
      dpr = Math.min(2, window.devicePixelRatio || 1);
    let selectedIdx = idToIdx.has(focusId) ? idToIdx.get(focusId) : -1;
    let hoverIdx = -1;
    let rafId = 0,
      dirty = true,
      isFull = false,
      destroyed = false;

    function resize() {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(260, Math.round(rect.width));
      height = Math.max(320, Math.round(rect.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      scheduleDraw();
    }

    function fitView(pad = 44) {
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (let i = 0; i < N; i++) {
        if (px[i] < minX) minX = px[i];
        if (px[i] > maxX) maxX = px[i];
        if (py[i] < minY) minY = py[i];
        if (py[i] > maxY) maxY = py[i];
      }
      const bw = Math.max(40, maxX - minX);
      const bh = Math.max(40, maxY - minY);
      const k = Math.min(2.2, Math.max(0.18, Math.min((width - pad * 2) / bw, (height - pad * 2) / bh)));
      cam.k = k;
      cam.x = width * 0.5 - ((minX + maxX) * 0.5) * k;
      cam.y = height * 0.5 - ((minY + maxY) * 0.5) * k;
      scheduleDraw();
    }

    function centerOn(idx) {
      if (idx < 0 || idx >= N) return fitView();
      const targetK = Math.max(cam.k, 1.85);
      cam.k = Math.min(4.5, targetK);
      cam.x = width * 0.5 - px[idx] * cam.k;
      cam.y = height * 0.5 - py[idx] * cam.k;
      scheduleDraw();
    }

    function updateHud(idx) {
      if (idx < 0 || idx >= N) {
        hud.hidden = true;
        return;
      }
      const n = net.nodes[idx];
      const dot = make("span", "graph-net-dot");
      dot.style.background = groupColor[n.g];
      const title = make("div", "graph-net-hud-title");
      title.append(dot, make("strong", "mono", n.name));
      const loc = make("div", "graph-net-hud-loc mono muted", n.file + ":" + n.line);
      const stats = make(
        "div",
        "graph-net-hud-meta",
        incoming[idx].length + " callers · " + outgoing[idx].length + " callees · " + net.groups[n.g]
      );
      hud.replaceChildren(title, loc, stats);
      hud.hidden = false;
    }

    const ctx = canvas.getContext("2d");
    const sxBuf = new Float64Array(N);
    const syBuf = new Float64Array(N);

    function screenRadius(i) {
      const zScale = Math.min(1.3, Math.max(0.74, Math.pow(cam.k, 0.18)));
      return rad[i] * zScale;
    }

    function drawArrow(x1, y1, x2, y2, rTarget) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < rTarget + 12) return;
      const ux = dx / len;
      const uy = dy / len;
      const tipX = x2 - ux * (rTarget + 3.5);
      const tipY = y2 - uy * (rTarget + 3.5);
      const headLen = 6.5;
      const headW = 3.1;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - ux * headLen - uy * headW, tipY - uy * headLen + ux * headW);
      ctx.lineTo(tipX - ux * headLen + uy * headW, tipY - uy * headLen - ux * headW);
      ctx.closePath();
      ctx.fill();
    }

    function draw() {
      if (destroyed || !ctx) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle atmospheric center vignette
      const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.48, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
      bgGrad.addColorStop(0, "rgba(38, 32, 74, 0.22)");
      bgGrad.addColorStop(1, "rgba(7, 9, 16, 0.0)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Project nodes to screen coordinates once so node/edge sizes stay crisp at all zoom levels
      for (let i = 0; i < N; i++) {
        sxBuf[i] = px[i] * cam.k + cam.x;
        syBuf[i] = py[i] * cam.k + cam.y;
      }

      const activeIdx = hoverIdx >= 0 ? hoverIdx : selectedIdx;
      const hasFocus = activeIdx >= 0;
      const activeNbrs = hasFocus ? neighbors[activeIdx] : null;
      const filteringGroup = highlightGroup >= 0;
      const margin = 48;

      // 1. Draw background edges in screen space (razor-thin, never bloated when zoomed)
      for (let i = 0; i < E; i++) {
        const [s, t] = net.edges[i];
        const isDirect = hasFocus && (s === activeIdx || t === activeIdx);
        if (isDirect) continue;
        const x1 = sxBuf[s],
          y1 = syBuf[s],
          x2 = sxBuf[t],
          y2 = syBuf[t];
        if ((x1 < -margin && x2 < -margin) || (x1 > width + margin && x2 > width + margin)) continue;
        if ((y1 < -margin && y2 < -margin) || (y1 > height + margin && y2 > height + margin)) continue;

        const inGroup = filteringGroup && (net.nodes[s].g === highlightGroup || net.nodes[t].g === highlightGroup);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineWidth = filteringGroup && inGroup ? 0.95 : 0.7;
        ctx.strokeStyle = groupColor[net.nodes[s].g];
        ctx.globalAlpha = filteringGroup ? (inGroup ? 0.44 : 0.035) : hasFocus ? 0.055 : 0.2;
        ctx.stroke();
      }

      // 1b. Draw highlighted direct edges with directional tint + crisp arrowhead
      if (hasFocus) {
        for (let i = 0; i < E; i++) {
          const [s, t] = net.edges[i];
          if (s !== activeIdx && t !== activeIdx) continue;
          const x1 = sxBuf[s],
            y1 = syBuf[s],
            x2 = sxBuf[t],
            y2 = syBuf[t];
          const isCaller = t === activeIdx;
          const edgeCol = isCaller ? "#38bdf8" : "#c4b5fd";
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineWidth = 1.45;
          ctx.strokeStyle = edgeCol;
          ctx.globalAlpha = 0.88;
          ctx.stroke();

          ctx.fillStyle = edgeCol;
          ctx.globalAlpha = 0.92;
          const rT = screenRadius(t) * (t === selectedIdx || t === hoverIdx ? 1.22 : 1.0);
          drawArrow(x1, y1, x2, y2, rT);
        }
      }

      // 2. Draw nodes in screen space (stays refined & readable at any zoom level)
      for (let i = 0; i < N; i++) {
        const sx = sxBuf[i];
        const sy = syBuf[i];
        if (sx < -24 || sx > width + 24 || sy < -24 || sy > height + 24) continue;

        const isSel = i === selectedIdx;
        const isHov = i === hoverIdx;
        const isNbr = hasFocus && activeNbrs.has(i);
        const inGroup = !filteringGroup || net.nodes[i].g === highlightGroup;
        const col = groupColor[net.nodes[i].g];
        const r = screenRadius(i);

        let nodeAlpha = 0.92;
        if (filteringGroup && !inGroup && !isSel && !isHov) nodeAlpha = 0.1;
        else if (hasFocus && !isSel && !isHov && !isNbr) nodeAlpha = 0.14;

        // Crisp subtle halo only on active/hovered nodes or top hubs
        if (isSel || isHov) {
          ctx.beginPath();
          ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
          ctx.fillStyle = isSel ? "#a78bfa" : col;
          ctx.globalAlpha = 0.22;
          ctx.fill();
        } else if (hubSet.has(i) && nodeAlpha > 0.5) {
          ctx.beginPath();
          ctx.arc(sx, sy, r + 2.8, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.12;
          ctx.fill();
        }

        const drawR = isSel || isHov ? r * 1.22 : isNbr ? r * 1.08 : r;
        ctx.beginPath();
        ctx.arc(sx, sy, drawR, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.globalAlpha = nodeAlpha;
        ctx.fill();

        if (isSel || isHov) {
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = isSel ? "#f5f3ff" : "#ffffff";
          ctx.globalAlpha = 0.98;
          ctx.stroke();
        } else if (isNbr) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = "rgba(255,255,255,0.45)";
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }
      }

      // 3. Draw crisp collision-avoiding labels in screen space
      ctx.font = "500 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textBaseline = "middle";
      const placedBoxes = [];

      const overlaps = (x, y, w, h) => {
        for (let k = 0; k < placedBoxes.length; k++) {
          const b = placedBoxes[k];
          if (x < b[0] + b[2] + 4 && x + w + 4 > b[0] && y < b[1] + b[3] + 3 && y + h + 3 > b[1]) return true;
        }
        return false;
      };

      const drawLabel = (idx, prominent) => {
        const sx = sxBuf[idx];
        const sy = syBuf[idx];
        if (sx < -60 || sx > width + 60 || sy < -30 || sy > height + 30) return;
        const name = net.nodes[idx].name;
        const text = name.length > 26 ? name.slice(0, 25) + "…" : name;
        const rPx = screenRadius(idx) * (prominent ? 1.25 : 1);
        const tw = ctx.measureText(text).width;
        const padX = prominent ? 7 : 5;
        const boxW = tw + padX * 2;
        const boxH = prominent ? 20 : 17;
        const ly = sy - rPx - boxH * 0.5 - 5;
        const bx = sx - boxW * 0.5;
        const by = ly - boxH * 0.5;

        if (!prominent && overlaps(bx, by, boxW, boxH)) return;
        placedBoxes.push([bx, by, boxW, boxH]);

        ctx.globalAlpha = prominent ? 0.95 : 0.82;
        ctx.fillStyle = prominent ? "#1e1a36" : "rgba(11, 13, 22, 0.84)";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, boxW, boxH, 6);
        else ctx.rect(bx, by, boxW, boxH);
        ctx.fill();

        if (prominent) {
          ctx.strokeStyle = idx === selectedIdx ? "#ad9bff" : "rgba(255,255,255,0.4)";
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.strokeStyle = "rgba(255,255,255,0.08)";
          ctx.lineWidth = 0.75;
          ctx.stroke();
        }

        ctx.globalAlpha = prominent ? 1 : 0.9;
        ctx.fillStyle = prominent ? "#f4f1ff" : "#cbd5e1";
        ctx.textAlign = "center";
        ctx.fillText(text, sx, ly + 0.5);
      };

      // Reserve priority for hovered & selected labels first
      if (hoverIdx >= 0) drawLabel(hoverIdx, true);
      if (selectedIdx >= 0 && selectedIdx !== hoverIdx) drawLabel(selectedIdx, true);

      const labelIndices = [];
      const showZoomLabels = cam.k >= 1.35;
      for (let i = 0; i < N; i++) {
        if (i === selectedIdx || i === hoverIdx) continue;
        const isNbr = hasFocus && activeNbrs.has(i);
        if (isNbr) labelIndices.push(i);
        else if (!hasFocus && (hubSet.has(i) || (showZoomLabels && (!filteringGroup || net.nodes[i].g === highlightGroup)))) {
          labelIndices.push(i);
        }
      }
      // Sort candidates by degree so most important symbols win label space
      labelIndices.sort((a, b) => (net.nodes[b].deg || 0) - (net.nodes[a].deg || 0));
      const maxLabels = showZoomLabels ? 64 : 26;
      for (let i = 0; i < Math.min(labelIndices.length, maxLabels); i++) {
        drawLabel(labelIndices[i], false);
      }

      ctx.restore();
    }

    function loop() {
      rafId = 0;
      if (destroyed) return;
      const moved = !reduced && stepPhysics();
      if (moved || dirty) {
        dirty = false;
        draw();
      }
      if (moved) rafId = requestAnimationFrame(loop);
    }

    function scheduleDraw() {
      dirty = true;
      if (!rafId && !destroyed) rafId = requestAnimationFrame(loop);
    }

    function screenToWorld(cx, cy) {
      return [(cx - cam.x) / cam.k, (cy - cam.y) / cam.k];
    }

    function hitTest(cx, cy) {
      let best = -1,
        bestD = Infinity;
      for (let i = 0; i < N; i++) {
        const dx = px[i] * cam.k + cam.x - cx;
        const dy = py[i] * cam.k + cam.y - cy;
        const limit = screenRadius(i) + 6;
        const d2 = dx * dx + dy * dy;
        if (d2 <= limit * limit && d2 < bestD) {
          bestD = d2;
          best = i;
        }
      }
      return best;
    }

    // Pointer interactions: pan, zoom, drag node, click to select
    let pointerDown = false,
      panning = false,
      movedPx = 0,
      startX = 0,
      startY = 0,
      camStartX = 0,
      camStartY = 0;

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      pointerDown = true;
      movedPx = 0;
      startX = cx;
      startY = cy;
      const hit = hitTest(cx, cy);
      if (hit >= 0) {
        dragIdx = hit;
        panning = false;
        canvas.style.cursor = "grabbing";
      } else {
        dragIdx = -1;
        panning = true;
        camStartX = cam.x;
        camStartY = cam.y;
        canvas.style.cursor = "grabbing";
      }
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
    });

    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      if (pointerDown) {
        movedPx = Math.max(movedPx, Math.hypot(cx - startX, cy - startY));
        if (dragIdx >= 0) {
          const [wx, wy] = screenToWorld(cx, cy);
          px[dragIdx] = wx;
          py[dragIdx] = wy;
          vx[dragIdx] = 0;
          vy[dragIdx] = 0;
          if (!reduced && alpha < 0.14) alpha = 0.14;
          scheduleDraw();
        } else if (panning) {
          cam.x = camStartX + (cx - startX);
          cam.y = camStartY + (cy - startY);
          scheduleDraw();
        }
        return;
      }
      const hit = hitTest(cx, cy);
      if (hit !== hoverIdx) {
        hoverIdx = hit;
        canvas.style.cursor = hit >= 0 ? "pointer" : "grab";
        updateHud(hit);
        scheduleDraw();
      }
    });

    const endPointer = (e) => {
      if (!pointerDown) return;
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const wasDrag = dragIdx;
      pointerDown = false;
      panning = false;
      dragIdx = -1;
      canvas.style.cursor = hoverIdx >= 0 ? "pointer" : "grab";
      if (movedPx < 5 && wasDrag >= 0) {
        selectedIdx = wasDrag;
        updateHud(selectedIdx);
        scheduleDraw();
        onSelectSymbol(net.nodes[wasDrag]);
      }
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("pointerleave", () => {
      if (!pointerDown && hoverIdx >= 0) {
        hoverIdx = -1;
        updateHud(-1);
        scheduleDraw();
      }
    });
    canvas.addEventListener("dblclick", () => fitView());

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        const nextK = Math.min(12, Math.max(0.14, cam.k * factor));
        const ratio = nextK / cam.k;
        cam.x = cx - (cx - cam.x) * ratio;
        cam.y = cy - (cy - cam.y) * ratio;
        cam.k = nextK;
        scheduleDraw();
      },
      { passive: false }
    );

    const zoomBy = (factor) => {
      const nextK = Math.min(12, Math.max(0.14, cam.k * factor));
      const ratio = nextK / cam.k;
      cam.x = width * 0.5 - (width * 0.5 - cam.x) * ratio;
      cam.y = height * 0.5 - (height * 0.5 - cam.y) * ratio;
      cam.k = nextK;
      scheduleDraw();
    };
    zIn.onclick = () => zoomBy(1.25);
    zOut.onclick = () => zoomBy(0.8);
    fitBtn.onclick = () => fitView();
    centerBtn.onclick = () => centerOn(selectedIdx);

    const setFullscreen = (next) => {
      isFull = next;
      const stage = host.closest(".graph-stage");
      if (stage) stage.classList.toggle("fullscreen", isFull);
      fullBtn.replaceChildren(expandIcon(isFull));
      fullBtn.title = isFull ? "Exit fullscreen" : "Expand graph";
      fullBtn.setAttribute("aria-label", fullBtn.title);
      requestAnimationFrame(() => {
        resize();
        fitView();
      });
    };
    fullBtn.onclick = () => setFullscreen(!isFull);
    const onKeyDown = (e) => {
      if (e.key === "Escape" && isFull) setFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(wrap);

    resize();
    fitView();
    if (!reduced) rafId = requestAnimationFrame(loop);

    return {
      setFocus(newFocusId) {
        const idx = idToIdx.has(newFocusId) ? idToIdx.get(newFocusId) : -1;
        selectedIdx = idx;
        if (idx >= 0) updateHud(idx);
        scheduleDraw();
      },
      destroy() {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        window.removeEventListener("keydown", onKeyDown);
        const stage = host.closest(".graph-stage");
        if (stage) stage.classList.remove("fullscreen");
      },
    };
  }

  async function run(action, id, remember = true) {
    const request = ++serial;
    const watching = action === "watch";
    if (!watching) status.textContent = "Checking sources and updating the graph…";
    search.disabled = true;
    try {
      const path = repo.value.trim();
      const selected =
        current && [...current.matches, ...current.callers, ...current.callees, current.focus].find((n) => n?.id === id);
      const term = query.value.trim();
      const d = await api("/graph", {
        method: "POST",
        body: {
          action,
          repo_path: path,
          query: term,
          id,
          built: current?.built,
          symbol: selected?.name,
          sourceFile: selected?.file,
        },
      });
      if (d.unchanged || term !== query.value.trim() || path !== repo.value.trim()) return;
      if (request !== serial) return;
      const graphChanged = current?.root !== d.root || current?.built !== d.built;
      if (graphChanged) {
        history.length = 0;
        netCache = null;
      } else if (remember && current.focus) {
        history.push([current.query, current.focus.id]);
      }
      const reuseNetwork = !graphChanged && viewMode === "network" && netCtrl && netCache;
      current = { ...d, query: query.value };
      repo.value = d.root;
      back.disabled = !history.length;
      if (reuseNetwork) {
        updateSummaryAndMatches(d);
        netCtrl.setFocus(d.focus?.id);
      } else {
        render(d);
      }
    } catch (e) {
      if (request !== serial) return;
      destroyNetwork();
      current = undefined;
      netCache = null;
      status.textContent = e.message;
      body.replaceChildren();
    } finally {
      if (request === serial) search.disabled = false;
    }
  }

  function makeNodeButton(d, n, selected = false) {
    const btn = make("button", "btn graph-node" + (n.id === d.focus?.id ? " selected" : ""));
    btn.title = n.file + ":" + n.line;
    const location = btn.title
      .replace(/^packages\/([a-z]+)qdrant-teamMemory\/core\//, "$1 · ")
      .replace(/^packages\/shared-core\//, "shared · ");
    btn.append(make("b", "mono", n.name), make("small", "muted mono", location));
    btn.onclick = () => {
      if (n.id === d.focus?.id) return sourceCard?.scrollIntoView({ block: "nearest" });
      if (!selected) query.value = n.name;
      run("search", n.id);
    };
    return btn;
  }

  function buildSourceCard(d) {
    const card = make("div", "card");
    if (!d.focus) return card;
    card.append(
      make("div", "card-title mono", d.focus.file + " · lines " + d.focus.line + "–" + d.focus.end),
      make(
        "pre",
        "mono",
        d.source
          .split("\n")
          .map((line, i) => String(i + d.focus.line).padStart(5) + "   " + line)
          .join("\n")
      )
    );
    return card;
  }

  function updateSummaryAndMatches(d) {
    status.textContent =
      "JS / TS  ·  Updated " + new Date(d.built).toLocaleString() + " · " + d.ms + " ms · Automatic refresh";
    if (d.truncated && viewMode === "flow") status.textContent += " Showing up to 60 links per side.";
    const kpiCounts = body.querySelectorAll(".graph-count");
    const vals = [d.files, d.symbols, d.edges, d.impact];
    kpiCounts.forEach((nodeEl, idx) => {
      if (vals[idx] !== undefined) nodeEl.textContent = vals[idx].toLocaleString();
    });
    const matchesCol = body.querySelector(".graph-matches-col");
    if (matchesCol) {
      matchesCol.replaceChildren();
      matchesCol.append(make("div", "eyebrow", "Matches · " + d.matches.length + " of " + d.total));
      d.matches.forEach((n) => matchesCol.append(makeNodeButton(d, n, true)));
      if (!d.matches.length) matchesCol.append(make("p", "muted", "None resolved"));
    }
    if (sourceCard && d.focus) {
      const nextSource = buildSourceCard(d);
      sourceCard.replaceWith(nextSource);
      sourceCard = nextSource;
    }
  }

  function renderStageContent(stageBody, d) {
    destroyNetwork();
    stageBody.replaceChildren();
    if (viewMode === "flow") {
      stageBody.className = "graph-chart";
      const column = (title, items) => {
        const col = make("div", "graph-col");
        col.append(make("div", "eyebrow", title));
        items.forEach((n) => col.append(makeNodeButton(d, n, false)));
        if (!items.length) col.append(make("p", "muted", "None resolved"));
        return col;
      };
      stageBody.append(
        column("Callers · " + d.callers.length, d.callers),
        make("span", "graph-arrow", "→"),
        column("Selected symbol", [d.focus]),
        make("span", "graph-arrow", "→"),
        column("Callees · " + d.callees.length, d.callees)
      );
      return;
    }

    stageBody.className = "graph-net-host";
    const mount = (net) => {
      netCtrl = buildNetworkCanvas(stageBody, net, d.focus?.id, (sym) => {
        if (!sym || sym.id === current?.focus?.id) return;
        query.value = sym.name;
        run("search", sym.id);
      });
    };

    if (netCache && netCache.root === d.root && netCache.built === d.built) {
      mount(netCache);
      return;
    }

    const loader = make("div", "graph-net-loading muted", "Mapping symbol constellation…");
    stageBody.append(loader);
    const reqId = ++netReqId;
    netLoading = true;
    api("/graph", {
      method: "POST",
      body: { action: "network", repo_path: d.root, id: d.focus?.id },
    })
      .then((net) => {
        if (reqId !== netReqId || viewMode !== "network" || !stageBody.isConnected) return;
        netCache = net;
        mount(net);
      })
      .catch((err) => {
        if (reqId !== netReqId || !stageBody.isConnected) return;
        stageBody.replaceChildren(make("p", "muted graph-net-empty", err.message || "Failed to load network graph."));
      })
      .finally(() => {
        if (reqId === netReqId) netLoading = false;
      });
  }

  function render(d) {
    destroyNetwork();
    status.textContent =
      "JS / TS  ·  Updated " + new Date(d.built).toLocaleString() + " · " + d.ms + " ms · Automatic refresh";
    const strip = make("div", "kpis");
    for (const [label, value] of [
      ["Source files", d.files],
      ["Symbols", d.symbols],
      ["Direct call links", d.edges],
      ["Upstream symbols", d.impact],
    ]) {
      const tile = make("div", "card");
      tile.append(make("div", "muted", label), make("strong", "graph-count", value.toLocaleString()));
      strip.append(tile);
    }
    body.replaceChildren(strip);
    if (!d.focus) {
      body.append(make("p", "card", "No matching functions. Try part of a symbol name."));
      return;
    }

    const area = make("div", "graph-area" + (viewMode === "network" ? " is-network" : ""));
    const matchesCol = make("div", "graph-col graph-matches-col");
    matchesCol.append(make("div", "eyebrow", "Matches · " + d.matches.length + " of " + d.total));
    d.matches.forEach((n) => matchesCol.append(makeNodeButton(d, n, true)));
    if (!d.matches.length) matchesCol.append(make("p", "muted", "None resolved"));

    const stage = make("div", "card graph-stage");
    const switcher = make("div", "graph-mode-switch");
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "Graph view mode");

    const flowBtn = make("button", "graph-mode-btn" + (viewMode === "flow" ? " active" : ""));
    flowBtn.type = "button";
    flowBtn.title = "Flow view (Callers → Callees)";
    flowBtn.setAttribute("aria-label", "Flow view");
    flowBtn.setAttribute("aria-pressed", String(viewMode === "flow"));
    flowBtn.append(flowIcon());

    const netBtn = make("button", "graph-mode-btn" + (viewMode === "network" ? " active" : ""));
    netBtn.type = "button";
    netBtn.title = "Network graph view";
    netBtn.setAttribute("aria-label", "Network graph view");
    netBtn.setAttribute("aria-pressed", String(viewMode === "network"));
    netBtn.append(networkIcon());

    const stageBody = make("div", "");
    const setMode = (nextMode) => {
      if (viewMode === nextMode) return;
      viewMode = nextMode;
      flowBtn.classList.toggle("active", viewMode === "flow");
      netBtn.classList.toggle("active", viewMode === "network");
      flowBtn.setAttribute("aria-pressed", String(viewMode === "flow"));
      netBtn.setAttribute("aria-pressed", String(viewMode === "network"));
      area.classList.toggle("is-network", viewMode === "network");
      stage.classList.toggle("is-network", viewMode === "network");
      renderStageContent(stageBody, current || d);
    };
    flowBtn.onclick = () => setMode("flow");
    netBtn.onclick = () => setMode("network");
    switcher.append(flowBtn, netBtn);

    stage.classList.toggle("is-network", viewMode === "network");
    stage.append(switcher, stageBody);
    renderStageContent(stageBody, d);

    area.append(matchesCol, stage);
    sourceCard = buildSourceCard(d);
    body.append(area, sourceCard);
    if (d.truncated && viewMode === "flow") status.textContent += " Showing up to 60 links per side.";
  }

  const timer = setInterval(() => {
    if (!box.isConnected) {
      destroyNetwork();
      return clearInterval(timer);
    }
    if (
      document.hidden ||
      !current ||
      search.disabled ||
      netLoading ||
      repo.value !== current.root ||
      query.value !== current.query
    ) {
      return;
    }
    run("watch", current.focus?.id, false);
  }, 15000);

  controls.onsubmit = (e) => {
    e.preventDefault();
    closeSuggest();
    run("search");
  };

  back.onclick = () => {
    const prev = history.pop();
    if (prev) {
      query.value = prev[0];
      run("search", prev[1], false);
    }
  };

  api("/graph", { method: "POST", body: { action: "list" } })
    .then(({ roots: paths }) => {
      if (!paths.length) {
        status.textContent = "Select an allowed checkout path from Workspace Access. Search builds the graph automatically.";
        return;
      }
      if (repo.value) return;
      repo.value = paths[0];
      if (repo.value.endsWith("/team-memory")) query.value = "searchCode";
      run("search");
    })
    .catch((e) => {
      status.textContent = e.message;
    });
}
