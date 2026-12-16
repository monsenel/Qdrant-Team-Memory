export function renderConfigUiHtml(title = "agyqdrant-teamMemory") {
  const safeTitle = String(title || "qdrant-teamMemory").replace(/[<>&"]/g, "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle} — Live Session &amp; Config</title>
<style>
  :root {
    --bg: #0c0f15;
    --surface: #141822;
    --surface2: #191f2c;
    --border: rgba(255,255,255,0.10);
    --text: #e9edf5;
    --muted: #8f98ad;
    --accent: #4f8cff;
    --purple: #a855f7;
    --cyan: #06b6d4;
    --ok: #22c55e;
    --warn: #f59e0b;
    --bad: #ef4444;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    font-size: 13px;
    line-height: 1.45;
  }
  .wrap { max-width: 1260px; margin: 0 auto; padding: 18px 22px 48px; }
  .hero {
    background: linear-gradient(135deg, rgba(79,140,255,0.16), rgba(168,85,247,0.12) 55%, rgba(6,182,212,0.08));
    border: 1px solid rgba(120,160,255,0.22);
    border-radius: 14px;
    padding: 16px 18px;
    margin-bottom: 14px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
  }
  .eyebrow { font-size: 10px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #9ec0ff; margin-bottom: 2px; }
  h1 { margin: 0 0 2px; font-size: 20px; font-weight: 700; }
  .sub { margin: 0; color: var(--muted); font-size: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .pills { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); font-size: 12px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #888; }
  .dot.ok { background: var(--ok); box-shadow: 0 0 8px rgba(34,197,94,.6); }
  .dot.warn { background: var(--warn); }
  .dot.bad { background: var(--bad); }
  .tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border); margin-bottom: 16px; flex-wrap: wrap; }
  .tab { background: none; border: none; border-bottom: 2px solid transparent; color: var(--muted); padding: 9px 14px; cursor: pointer; font-size: 13px; font-weight: 500; }
  .tab.active { color: var(--text); border-bottom-color: var(--accent); }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 14px; }
  .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 11px; padding: 12px 15px; }
  .kpi .lbl { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .kpi .val { font-size: 23px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
  .kpi .hint { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 11px; padding: 14px 16px; margin-bottom: 14px; }
  .grid2 > .card { margin-bottom: 0; }
  .card-title { font-weight: 600; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .sess-bar { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; margin-bottom: 14px; }
  .session-picker { display:flex; gap:9px; align-items:center; font-size:12px; margin:0 0 14px; }
  .session-picker select { width:auto; max-width:100%; min-width:0; padding:7px 10px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:7px; }
  .sess-pill {
    display: inline-flex; align-items: center; gap: 7px; padding: 5px 11px; border-radius: 999px;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted); cursor: pointer; font-size: 12px;
  }
  .sess-pill.active { background: rgba(79,140,255,0.18); border-color: rgba(79,140,255,0.5); color: #dce8ff; }
  .pbadge { font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 5px; text-transform: uppercase; background: rgba(255,255,255,0.08); }
  .pbadge.dsh { background: rgba(79,140,255,0.22); color: #93c5fd; }
  .pbadge.antigravity { background: rgba(168,85,247,0.22); color: #d8b4fe; }
  .pbadge.codex { background: rgba(34,197,94,0.22); color: #86efac; }
  .pbadge.opencode { background: rgba(249,115,22,0.22); color: #fdba74; }
  .pbadge.zcode { background: rgba(6,182,212,0.22); color: #67e8f9; }
  .bar-row { display: grid; grid-template-columns: 140px 1fr 90px; gap: 10px; align-items: center; margin-bottom: 8px; font-size: 12px; }
  .bar-track { height: 8px; background: rgba(255,255,255,0.06); border-radius: 99px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--accent), var(--purple)); }
  .split { display: grid; grid-template-columns: 1.25fr 1fr; gap: 12px; }
  @media (max-width: 860px) { .split { grid-template-columns: 1fr; } }
  .ev-list { max-height: 290px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; background: #0f131c; }
  .ev-row { display: grid; grid-template-columns: 62px 115px 1fr auto; gap: 8px; align-items: center; padding: 7px 10px; border-bottom: 1px solid rgba(255,255,255,0.05); cursor: pointer; font-size: 12px; }
  .ev-row:hover { background: rgba(255,255,255,0.04); }
  .ev-row.sel { background: rgba(79,140,255,0.16); }
  .inspector { border: 1px solid var(--border); border-radius: 8px; background: #0f131c; padding: 12px; min-height: 180px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(235px, 1fr)); gap: 12px; }
  label.fld { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--muted); }
  input, select, textarea {
    background: #0c0e13; color: var(--text); border: 1px solid var(--border);
    border-radius: 7px; padding: 7px 10px; font-size: 13px; font-family: inherit;
  }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
  .grow { flex: 1 1 240px; }
  textarea { width: 100%; min-height: 105px; resize: vertical; }
  .btn {
    background: rgba(255,255,255,0.08); color: var(--text); border: 1px solid var(--border);
    border-radius: 7px; padding: 6px 11px; font-size: 12px; font-weight: 500; cursor: pointer;
  }
  .btn:hover { background: rgba(255,255,255,0.14); }
  .btn.primary { background: rgba(79,140,255,0.22); border-color: rgba(79,140,255,0.5); color: #b5d0ff; }
  .btn.danger { background: rgba(239,68,68,0.16); border-color: rgba(239,68,68,0.45); color: #fca5a5; }
  .btn.warn { background: rgba(245,158,11,0.16); border-color: rgba(245,158,11,0.45); color: #fcd34d; }
  .banner { padding: 9px 12px; border-radius: 8px; margin-bottom: 14px; font-size: 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .banner.ok { background: rgba(34,197,94,0.14); border: 1px solid rgba(34,197,94,0.35); color: #bbf7d0; }
  .banner.err { background: rgba(239,68,68,0.16); border: 1px solid rgba(239,68,68,0.4); color: #fecaca; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; text-transform: uppercase; }
  .badge.allow { background: rgba(34,197,94,0.18); color: #86efac; border: 1px solid rgba(34,197,94,0.35); }
  .badge.exclude { background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.35); }
  .badge.kind { background: rgba(79,140,255,0.18); color: #93c5fd; border: 1px solid rgba(79,140,255,0.35); }
  .rule { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.06); }
  .rule:last-child { border-bottom: none; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; color: var(--muted); padding: 8px 10px; border-bottom: 1px solid var(--border); font-weight: 500; }
  td { padding: 9px 10px; border-bottom: 1px solid rgba(255,255,255,0.06); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .chk { display: inline-flex; align-items: center; gap: 6px; color: var(--text); font-size: 12px; cursor: pointer; }
  .mem { border: 1px solid var(--border); background: rgba(255,255,255,0.02); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; }
  .muted { color: var(--muted); }
  .donut-wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; }
  .legend { flex: 1 1 180px; display: flex; flex-direction: column; gap: 7px; }
  .leg-item { display: flex; justify-content: space-between; align-items: center; font-size: 12px; }
  .savings-hero {
    background: linear-gradient(135deg, rgba(34,197,94,0.12), rgba(79,140,255,0.09) 60%, rgba(6,182,212,0.07));
    border: 1px solid rgba(34,197,94,0.28);
    border-radius: 12px; padding: 14px 16px; margin-bottom: 14px;
  }
  .savings-top { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin: 12px 0; }
  .savings-top .muted { font-size: 12px; }
  .savings-top .savings-big { margin: 5px 0; }
  .savings-top .missing { color: var(--muted); font-size: 20px; line-height: 31px; }
  @media (max-width: 760px) { .savings-top { grid-template-columns: 1fr; } }
  .savings-big { font-size: 28px; font-weight: 800; color: #86efac; font-variant-numeric: tabular-nums; line-height: 1.1; }
  .savings-sub { margin: 12px 0 7px; display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: var(--muted); }
  .stack-bar { height: 11px; border-radius: 999px; background: rgba(255,255,255,0.07); overflow: hidden; display: flex; gap: 1px; }
  .stack-seg { height: 100%; transition: width .25s ease; }
  .stack-leg { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 9px; font-size: 11px; color: var(--muted); }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div>
      <div class="eyebrow">Qdrant Team Memory · Live Analytics &amp; Control</div>
      <h1>${safeTitle}</h1>
      <p class="sub">Real-time session telemetry, token savings, Qdrant AST index, allowlist rules, and memory inspector</p>
    </div>
    <div class="row">
      <label class="chk"><input type="checkbox" id="auto-ref" checked onchange="toggleAuto()" /> Auto-refresh (5s)</label>
      <button class="btn" onclick="refreshAll()">Refresh</button>
      <button class="btn warn" onclick="unloadVram()">Free Ollama VRAM</button>
      <button class="btn primary" onclick="switchTab('config')">Configure</button>
    </div>
  </div>

  <div class="pills" id="pills"></div>
  <div id="notice"></div>

  <div class="tabs">
    <button class="tab active" data-tab="live" onclick="switchTab('live')">Live Session</button>
    <button class="tab" data-tab="config" onclick="switchTab('config')">Configuration</button>
    <button class="tab" data-tab="allowlist" onclick="switchTab('allowlist')">Allowlist</button>
    <button class="tab" data-tab="repos" onclick="switchTab('repos')">Repositories</button>
    <button class="tab" data-tab="memories" onclick="switchTab('memories')">Memories</button>
  </div>

  <div id="panel"></div>
</div>
<script>
let state = {
  overview: null,
  telemetry: null,
  memories: [],
  tab: 'live',
  tabInit: false,
  selectedPlatform: '',
  selectedSession: '',
  configScope: '',
  evFilter: 'all',
  selectedEvent: null,
  repoFilter: '',
  kindFilter: '',
  textFilter: '',
  autoTimer: null
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function fmtNum(n) { return Number(n || 0).toLocaleString(); }

function fmtTok(n) {
  const v = Number(n || 0);
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + 'M';
  return v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v);
}

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {} };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers['content-type'] = 'application/json';
  }
  const r = await fetch('/api' + path, init);
  const txt = await r.text();
  let d = null;
  try { d = txt ? JSON.parse(txt) : null; } catch { d = { raw: txt }; }
  if (!r.ok) throw new Error(d?.error || d?.detail || ('HTTP ' + r.status));
  return d;
}

function flash(msg, isErr = false) {
  document.getElementById('notice').innerHTML =
    '<div class="banner ' + (isErr ? 'err' : 'ok') + '"><span>' + esc(msg) + '</span><button class="btn" onclick="this.parentElement.remove()">Dismiss</button></div>';
}

function switchTab(t) {
  state.tab = t;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  if (t === 'memories') loadMemories();
  else if (t === 'live') refreshAll();
  else renderPanel();
}

function toggleAuto() {
  if (state.autoTimer) { clearInterval(state.autoTimer); state.autoTimer = null; }
  const chk = document.getElementById('auto-ref');
  if (chk && chk.checked) {
    state.autoTimer = setInterval(() => {
      if (state.tab === 'live') refreshAll(true);
    }, 5000);
  }
}

async function refreshAll(silent = false) {
  try {
    const requestedSession = state.selectedSession;
    const requestedPlatform = state.selectedPlatform;
    const params = new URLSearchParams();
    if (requestedPlatform) params.set('platform', requestedPlatform);
    if (requestedSession) params.set('session_id', requestedSession);
    const q = params.size ? '?' + params : '';
    const [ov, tel] = await Promise.all([api('/overview'), api('/telemetry' + q)]);
    if (requestedSession !== state.selectedSession || requestedPlatform !== state.selectedPlatform) return;
    const knownSessions = ov.knownSessions || [];
    const knownHasSess = knownSessions.some(s => s.key === requestedSession);
    if (requestedSession && !tel.currentSession && !knownHasSess) {
      state.selectedSession = '';
      return refreshAll(silent);
    }
    const knownHasPlat = knownSessions.some(s => s.platform === requestedPlatform);
    if (requestedPlatform && !tel.platforms?.some(p => p.platform === requestedPlatform) && !knownHasPlat) {
      state.selectedPlatform = '';
      state.selectedSession = '';
      return refreshAll(silent);
    }
    state.overview = ov;
    state.telemetry = tel;
    if (!state.tabInit) {
      state.tabInit = true;
      if (ov?.health?.qdrant?.ok === false) {
        switchTab('config');
        return;
      }
    }
    renderPills();
    if (!silent || state.tab === 'live') renderPanel();
  } catch (e) {
    if (!silent) flash(e.message, true);
  }
}

async function loadMemories() {
  try {
    const q = state.repoFilter ? '?repo_id=' + encodeURIComponent(state.repoFilter) : '';
    const res = await api('/memories' + q);
    state.memories = res.memories || [];
    renderPanel();
  } catch (e) { flash(e.message, true); }
}

function effectiveForScope(scopeKey) {
  const ov = state.overview || {};
  const g = ov.config || {};
  const rec = scopeKey ? (ov.sessionOverrides || {})[scopeKey] : null;
  const o = rec?.overrides || {};
  return {
    cfg: {
      ...g,
      handoffNudgeSteps: o.handoffNudgeSteps ?? g.handoffNudgeSteps ?? 120,
      rules: { ...(g.rules || {}), ...(o.rules || {}) },
      hooks: { ...(g.hooks || {}), ...(o.hooks || {}) },
      opencodeRetrieval: { ...(g.opencodeRetrieval || {}), ...(o.opencodeRetrieval || {}) },
    },
    overrides: o,
    hasOverrides: Boolean(rec && o && Object.keys(o).length),
  };
}

function renderPills() {
  const ov = state.overview || {};
  const qOk = ov.health?.qdrant?.ok === true;
  const emb = ov.health?.embedder || {};
  const hk = ov.config?.hooks || {};
  const rl = ov.config?.rules || {};
  const rulesOn = rl.enabled !== false;
  const totalHooks = Math.max(1, Object.keys(hk).length);
  const activeHooks = Object.values(hk).filter(Boolean).length;
  const ovCount = Object.keys(ov.sessionOverrides || {}).length;
  const maxLinesLabel = rl.largeFileBlock === false ? 'Off' : ((rl.largeFileMaxLines || 400) + 'L');
  document.getElementById('pills').innerHTML =
    '<span class="pill"><span class="dot ' + (qOk ? 'ok' : 'bad') + '"></span>Qdrant: ' + esc(ov.config?.qdrantUrl || '') + (qOk ? ' (Connected)' : ' (Offline)') + '</span>' +
    '<span class="pill"><span class="dot ' + (emb.ok ? 'ok' : 'warn') + '"></span>Embedder: ' + esc(emb.activeProvider || emb.provider || 'auto') + ' (' + esc(emb.model || '') + ')</span>' +
    '<span class="pill"><span class="dot ' + (rulesOn ? 'ok' : 'bad') + '"></span>' + (rulesOn ? ('Hooks: ' + activeHooks + ' / ' + totalHooks + ' · Max Read: ' + maxLinesLabel) : 'Rules: Paused globally') + '</span>' +
    (ovCount ? '<span class="pill"><span class="dot warn"></span>' + ovCount + ' session override' + (ovCount === 1 ? '' : 's') + '</span>' : '') +
    '<span class="pill"><span class="dot ok"></span>Platforms: ' + ((state.telemetry?.platforms || []).length) + '</span>';
}

function renderDonutSvg(breakdown) {
  const total = breakdown.reduce((a, b) => a + (b.tokens || 0), 0);
  const size = 152, r = 56, cx = 76, cy = 76, circ = 2 * Math.PI * r;
  let offset = 0;
  let arcs = '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="18" />';
  if (total > 0) {
    for (const item of breakdown) {
      if (!item.tokens) continue;
      const len = (item.tokens / total) * circ;
      arcs += '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="'+item.color+'" stroke-width="18" stroke-dasharray="'+len.toFixed(2)+' '+circ.toFixed(2)+'" stroke-dashoffset="'+(-offset).toFixed(2)+'" transform="rotate(-90 '+cx+' '+cy+')"><title>'+esc(item.label)+': '+fmtNum(item.tokens)+' tok</title></circle>';
      offset += len;
    }
  }
  const svg = '<svg width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'">' + arcs +
    '<text x="'+cx+'" y="'+(cy-3)+'" text-anchor="middle" fill="#e9edf5" font-size="18" font-weight="700">' + esc(fmtNum(total)) + '</text>' +
    '<text x="'+cx+'" y="'+(cy+14)+'" text-anchor="middle" fill="#8f98ad" font-size="10">GROSS SAVED</text></svg>';

  const leg = breakdown.map(b => {
    const pct = total ? Math.round((b.tokens / total) * 100) : 0;
    return '<div class="leg-item"><span class="row" style="gap:6px"><span class="dot" style="background:'+b.color+'"></span><span>'+esc(b.label)+'</span></span><span class="mono muted">'+fmtTok(b.tokens)+' ('+pct+'%)</span></div>';
  }).join('');

  return '<div class="donut-wrap">' + svg + '<div class="legend">' + leg + '</div></div>';
}

function renderTimelineSvg(buckets) {
  const w = 460, h = 155, padL = 32, padB = 22, padT = 12, padR = 10;
  const innerW = w - padL - padR, innerH = h - padT - padB;
  const maxEv = Math.max(1, ...buckets.map(b => b.events || 0));
  const maxTok = Math.max(1, ...buckets.map(b => b.tokensSaved || 0));
  const bw = innerW / buckets.length;
  let bars = '', linePts = '', labels = '';
  buckets.forEach((b, i) => {
    const x = padL + i * bw + 3;
    const barW = Math.max(6, bw - 6);
    const bh = (b.events / maxEv) * innerH;
    const y = padT + innerH - bh;
    bars += '<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+barW.toFixed(1)+'" height="'+bh.toFixed(1)+'" rx="3" fill="rgba(79,140,255,0.45)"><title>'+esc(b.label)+': '+b.events+' events, '+fmtNum(b.tokensSaved)+' tok saved</title></rect>';
    const lx = padL + i * bw + bw / 2;
    const ly = padT + innerH - (b.tokensSaved / maxTok) * innerH;
    linePts += (i === 0 ? 'M' : 'L') + lx.toFixed(1) + ',' + ly.toFixed(1) + ' ';
    if (i % 2 === 0 || buckets.length <= 8) {
      labels += '<text x="'+lx.toFixed(1)+'" y="'+(h-5)+'" text-anchor="middle" fill="#8f98ad" font-size="9">'+esc(b.label)+'</text>';
    }
  });
  return '<svg width="100%" viewBox="0 0 '+w+' '+h+'" style="display:block">' +
    '<line x1="'+padL+'" y1="'+(padT+innerH)+'" x2="'+(w-padR)+'" y2="'+(padT+innerH)+'" stroke="rgba(255,255,255,0.12)" />' +
    bars +
    '<path d="'+linePts+'" fill="none" stroke="#22c55e" stroke-width="2" />' +
    labels +
    '<text x="4" y="'+(padT+8)+'" fill="#8f98ad" font-size="9">'+maxEv+'</text>' +
    '</svg><div class="row muted" style="font-size:11px;margin-top:4px"><span class="row" style="gap:4px"><span class="dot" style="background:#4f8cff"></span>Event volume</span><span class="row" style="gap:4px"><span class="dot" style="background:#22c55e"></span>Gross savings trend</span></div>';
}

function renderStackedBar(breakdown, total) {
  if (!total || total <= 0) {
    return '<div class="stack-bar"></div><div class="muted" style="font-size:11px;margin-top:7px">Use MCP tools or hooks to start tracking savings</div>';
  }
  const segs = (breakdown || []).filter(b => (b.tokens || 0) > 0).map(b => {
    const pct = (b.tokens / total) * 100;
    return '<div class="stack-seg" style="width:'+pct.toFixed(2)+'%;background:'+b.color+'" title="'+esc(b.label)+': '+fmtNum(b.tokens)+' tok ('+Math.round(pct)+'%)"></div>';
  }).join('');
  const leg = (breakdown || []).map(b => {
    const pct = Math.round(((b.tokens || 0) / total) * 100);
    return '<span class="row" style="gap:5px"><span class="dot" style="background:'+b.color+'"></span><span>'+esc(b.label)+'</span><span class="mono">'+fmtTok(b.tokens||0)+' ('+pct+'%)</span></span>';
  }).join('');
  return '<div class="stack-bar">'+segs+'</div><div class="stack-leg">'+leg+'</div>';
}

function savingsMetric(label, value, detail) {
  return '<div><div>'+esc(label)+'</div><div class="savings-big'+(value == null ? ' missing' : '')+'">'+
    esc(value ?? 'Unavailable')+'</div><div class="muted">'+esc(detail)+'</div></div>';
}

function renderSavings(sum, scope) {
  const net = sum.netTokensSavedEst ?? 0;
  const gross = sum.tokensSavedEst || 0;
  const overhead = sum.emittedContextTokensEst || 0;
  const partial = sum.missingUsageSessions > 0 && sum.coveredSessions > 0;
  const input = partial ? sum.coveredNetSavingsPct : sum.netSavingsPct;
  const coverage = sum.coveredSessions + ' of ' + (sum.coveredSessions + sum.missingUsageSessions) + ' sessions';
  const reduction = sum.interceptedSavingsPct;
  const missing = sum.inputTokens > 0 && sum.missingUsageSessions
    ? 'Host input missing for '+sum.missingUsageSessions+(sum.missingUsageSessions === 1 ? ' session' : ' sessions')
    : (sum.inputTokens > 0 ? 'No positive input baseline' : 'Host input token count unavailable');
  return '<div class="eyebrow" style="color:#86efac">Token Savings Spotlight · '+esc(scope)+'</div>'+
    '<div class="savings-top">'+
    savingsMetric('Est. net tokens saved', fmtNum(net), fmtNum(gross)+' gross − '+fmtNum(overhead)+' context tokens')+
    savingsMetric('Est. input savings'+(partial ? ' · '+coverage : ''), input == null ? null : input.toFixed(1)+'%',
      input == null ? missing : fmtNum(partial ? sum.coveredNetTokensSavedEst : net)+' of '+
      fmtNum(partial ? sum.coveredBaselineTokensEst : sum.inputBaselineTokensEst)+' estimated uncached tokens')+
    savingsMetric('Intercepted output reduction', reduction == null ? null : reduction.toFixed(1)+'%',
      reduction == null ? 'No raw output sizes recorded' : fmtNum(sum.interceptedSavedEst)+' of '+fmtNum(sum.interceptedRawTokensEst)+' raw tokens')+
    '</div>';
}

function renderPanel() {
  const ov = state.overview;
  if (!ov) return;
  const el = document.getElementById('panel');

  if (state.tab === 'live') {
    const tel = state.telemetry || { sessions: [], lifetime: {}, summary: {}, savingsBreakdown: [], timeline: [], opStats: [], recentEvents: [] };
    const sum = tel.summary || {};
    const automaticHints = (sum.memoryHints||0) + (sum.hintsInjected||0);
    const memoryActivity = (sum.memoriesSaved||0) + (sum.memoriesRecalled||0) + (sum.searches||0) + automaticHints;
    const memoryDetail = memoryActivity
      ? (sum.memoriesSaved||0)+' saved · '+(sum.memoriesRecalled||0)+' recalled · '+(sum.searches||0)+' code · '+automaticHints+(automaticHints===1 ? ' auto hint' : ' auto hints')
      : 'No memory or search activity recorded';
    const sessions = tel.sessions || [];
    const repos = ov.repos || [];
    const maxChunks = Math.max(1, ...repos.map(r => r.code_chunks || 0));
    const maxOp = Math.max(1, ...(tel.opStats || []).map(o => o.count || 0));
    const filteredEvents = (tel.recentEvents || []).filter(ev => {
      if (state.evFilter === 'guards') return ev.event.startsWith('read_guard') || ev.event.startsWith('bash_read_guard') || ev.event === 'rtk_rewrite' || ev.event === 'rtk_compress';
      if (state.evFilter === 'search') return ev.event === 'search_code' || ev.event === 'auto_search_code' || ev.event === 'code_hints' || ev.event === 'get_symbol';
      if (state.evFilter === 'memory') return ev.event.includes('memory') || ev.event === 'session_start' || ev.event === 'get_repo_context';
      if (state.evFilter === 'index') return ev.event.startsWith('index_');
      return true;
    });
    const selEv = state.selectedEvent || filteredEvents[0] || null;
    const platform = state.selectedPlatform || '';
    const hasKnown = Array.isArray(ov.knownSessions);
    const platMap = new Map();
    for (const p of (tel.platforms || [])) platMap.set(p.platform, p);
    if (hasKnown) {
      for (const s of ov.knownSessions) {
        if (s.platform && s.platform !== 'unknown' && (s.hasOverrides || s.isActiveSession) && !platMap.has(s.platform)) {
          platMap.set(s.platform, { platform: s.platform, netTokensSavedEst: 0 });
        }
      }
    }
    const platformList = [...platMap.values()];
    const choices = hasKnown
      ? ov.knownSessions.filter(s =>
          (!platform || s.platform === platform) &&
          s.sessionId !== 'mcp' &&
          s.platform !== 'unknown' &&
          (s.netTokensSavedEst !== 0 || s.hasOverrides || s.isActiveSession)
        )
      : sessions.filter(s => s.platform === platform && s.netTokensSavedEst !== 0);
    const showPicker = choices.length > 0 && (Boolean(platform) || choices.some(s => s.hasOverrides || s.isActiveSession));
    const breakdown = (tel.savingsBreakdown || []).filter(item => item.tokens > 0);
    const scope = platform ? platform + (state.selectedSession ? ' · selected session' : ' · platform total') : (state.selectedSession ? 'selected session' : 'All platforms');
    const selSessScope = state.selectedSession ? effectiveForScope(state.selectedSession) : null;
    const selSessCfg = selSessScope?.cfg || {};
    const selSessRl = selSessCfg.rules || {};
    const selSessHk = selSessCfg.hooks || {};
    const selOvCount = selSessScope?.hasOverrides
      ? (Object.keys(selSessScope.overrides.rules || {}).length + Object.keys(selSessScope.overrides.hooks || {}).length + Object.keys(selSessScope.overrides.opencodeRetrieval || {}).length + (selSessScope.overrides.handoffNudgeSteps !== undefined ? 1 : 0))
      : 0;

    el.innerHTML =
      '<div class="sess-bar">' +
      '<button class="sess-pill'+(!platform?' active':'')+'" onclick="selectPlatform()">All platforms</button>' +
      platformList.map(p =>
        '<button class="sess-pill'+(platform===p.platform?' active':'')+'" onclick="selectPlatform('+esc(JSON.stringify(p.platform))+')">' +
        '<span class="pbadge '+esc(p.platform)+'">'+esc(p.platform)+'</span>' +
        (p.netTokensSavedEst ? '<span>'+fmtNum(p.netTokensSavedEst)+' net</span>' : '')+'</button>'
      ).join('') +
      '<button class="btn" style="margin-left:auto" onclick="resetTelemetry()">Reset Stats</button>' +
      '</div>' +
      (showPicker ? '<label class="session-picker"><span>Session</span><select onchange="selectSession(this.value)">'+
        '<option value="">'+(platform ? 'Platform total' : 'All sessions')+'</option>'+
        choices.map(s => '<option value="'+esc(s.key)+'"'+(s.key===state.selectedSession?' selected':'')+'>'+
          (hasKnown ? (esc(s.platform) + ' · ' + esc(String(s.sessionId).slice(0,18))) : esc(s.sessionId.slice(0,12))) +
          (s.lastSeenAt ? ' · ' + esc(new Date(s.lastSeenAt).toLocaleString()) : (s.lastEventAt ? ' · ' + esc(new Date(s.lastEventAt).toLocaleString()) : '')) +
          (s.netTokensSavedEst ? ' · '+fmtNum(s.netTokensSavedEst)+' net' : '') +
          (s.hasOverrides ? ' [custom]' : '') + '</option>').join('')+
        '</select></label>' : '') +
      (state.selectedSession ? '<div class="card"><div class="card-title"><span>Session Rules (Quick Overrides) · <span class="mono">'+esc(state.selectedSession)+'</span></span>' +
        '<span class="badge '+(selSessScope.hasOverrides?'kind':'allow')+'">'+(selSessScope.hasOverrides?('Custom ('+selOvCount+')'):'Using Global Defaults')+'</span></div>' +
        '<div class="row">' +
        '<label class="chk"><input type="checkbox"'+(selSessRl.enabled!==false?' checked':'')+' onchange="updateQuickSessionRule('+esc(JSON.stringify(state.selectedSession))+',{rules:{enabled:this.checked}})" /> Rules Active</label>' +
        '<label class="chk"><input type="checkbox"'+(selSessHk.rtkRewrite?' checked':'')+' onchange="updateQuickSessionRule('+esc(JSON.stringify(state.selectedSession))+',{hooks:{rtkRewrite:this.checked}})" /> RTK / Compression</label>' +
        '<label class="chk"><input type="checkbox"'+(selSessRl.largeFileBlock!==false?' checked':'')+' onchange="updateQuickSessionRule('+esc(JSON.stringify(state.selectedSession))+',{rules:{largeFileBlock:this.checked}})" /> Large-File Block</label>' +
        '<label class="chk"><input type="checkbox"'+(selSessRl.duplicateReadBlock!==false?' checked':'')+' onchange="updateQuickSessionRule('+esc(JSON.stringify(state.selectedSession))+',{rules:{duplicateReadBlock:this.checked}})" /> Duplicate-Read Block</label>' +
        '<label class="chk"><input type="checkbox"'+(selSessHk.bashReadGuard?' checked':'')+' onchange="updateQuickSessionRule('+esc(JSON.stringify(state.selectedSession))+',{hooks:{bashReadGuard:this.checked}})" /> Bash Read Guard</label>' +
        '<label class="row" style="gap:6px"><span class="muted">Max Lines</span><input id="qs-max-lines" type="number" min="1" max="100000" style="width:92px" value="'+esc(selSessRl.largeFileMaxLines||400)+'" /><button class="btn" onclick="applyQuickMaxLines('+esc(JSON.stringify(state.selectedSession))+')">Apply</button></label>' +
        (selSessScope.hasOverrides ? '<button class="btn warn" onclick="resetSessionOverrides('+esc(JSON.stringify(state.selectedSession))+')">Reset to Global</button>' : '') +
        '<button class="btn" style="margin-left:auto" onclick="state.configScope='+esc(JSON.stringify(state.selectedSession))+';switchTab(\\'config\\')">All Rules…</button>' +
        '</div></div>' : '') +

      '<div class="savings-hero">' +
      renderSavings(sum, scope) +
      '<div class="savings-sub"><span>Share of gross savings by category</span>'+
      '<span>Reads Blocked · '+((sum.readBlocksLarge||0)+(sum.readBlocksDup||0))+'</span>'+
      '<span>Est. gross value at $3/M · $'+Number(sum.estCostSavedUsd?.standard||0).toFixed(3)+'</span></div>' +
      renderStackedBar(breakdown, sum.tokensSavedEst || 0) +
      '</div>' +

      '<div class="kpis">' +
      '<div class="kpi"><div class="lbl">Uncached Input Tokens</div><div class="val">'+(sum.inputTokens > 0 ? fmtNum(sum.inputTokens) : 'Unavailable')+'</div><div class="hint">'+(sum.inputTokens > 0 ? (sum.missingUsageSessions ? 'Host input missing for '+sum.missingUsageSessions+(sum.missingUsageSessions===1?' session':' sessions') : fmtNum(sum.cachedTokens)+' cached tokens excluded') : 'No host usage recorded')+'</div></div>' +
      '<div class="kpi"><div class="lbl">Guards &amp; Compressions</div><div class="val" style="color:#93c5fd">'+((sum.readBlocksDup||0)+(sum.readBlocksLarge||0)+(sum.rtkRewrites||0))+'</div><div class="hint">'+(sum.readBlocksLarge||0)+' large · '+(sum.readBlocksDup||0)+' dup · '+(sum.rtkRewrites||0)+' rtk</div></div>' +
      '<div class="kpi"><div class="lbl">Memories &amp; Searches</div><div class="val" style="color:#d8b4fe">'+memoryActivity+'</div><div class="hint">'+memoryDetail+'</div><div class="hint">Auto lookups · '+(sum.autoMemorySearches||0)+' memory · '+(sum.autoCodeSearches||0)+' code</div></div>' +
      '<div class="kpi"><div class="lbl">Avg Qdrant Latency</div><div class="val">'+(sum.avgLatencyMs||0)+' ms</div><div class="hint">'+(sum.totalEvents||0)+' events · '+(sum.filesIndexed||0)+' indexes</div></div>' +
      '</div>' +

      '<div class="grid2">' +
      '<div class="card"><div class="card-title"><span>Gross Savings Breakdown</span><span class="muted mono">'+fmtNum(sum.tokensSavedEst)+' tok</span></div>' + renderDonutSvg(breakdown) + '</div>' +
      '<div class="card"><div class="card-title"><span>Session Activity &amp; Savings Timeline</span><span class="muted">12 buckets</span></div>' + renderTimelineSvg(tel.timeline || []) + '</div>' +
      '</div>' +

      '<div class="grid2">' +
      '<div class="card"><div class="card-title"><span>Operation Breakdown &amp; Latency</span></div>' +
      ((tel.opStats||[]).length ? tel.opStats.slice(0, 7).map(o =>
        '<div class="bar-row"><span class="mono">'+esc(o.event)+'</span><div class="bar-track"><div class="bar-fill" style="width:'+Math.max(4, Math.round((o.count/maxOp)*100))+'%"></div></div><span class="mono muted num">'+o.count+' ('+o.avgLatencyMs+'ms)</span></div>'
      ).join('') : '<div class="muted">Run any MCP tool or hook to populate live operation metrics.</div>') +
      '</div>' +
      '<div class="card"><div class="card-title"><span>Qdrant Repository Footprint</span><span class="muted">'+repos.length+' repos</span></div>' +
      (repos.length ? repos.slice(0, 6).map(r =>
        '<div class="bar-row"><span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+esc(r.repo_id)+'">'+esc(r.repo_id)+'</span><div class="bar-track"><div class="bar-fill" style="width:'+Math.max(4, Math.round(((r.code_chunks||0)/maxChunks)*100))+'%"></div></div><span class="mono muted num">'+fmtNum(r.code_chunks)+' / '+(r.team_memories||0)+'m</span></div>'
      ).join('') : '<div class="muted">No indexed repositories in Qdrant yet.</div>') +
      '</div></div>' +

      '<div class="card"><div class="card-title"><span>Live Event Stream &amp; Inspector</span><div class="row">' +
      ['all','guards','search','memory','index'].map(f => '<button class="btn'+(state.evFilter===f?' primary':'')+'" onclick="state.evFilter=\\''+f+'\\';renderPanel()">'+f+'</button>').join('') +
      '</div></div><div class="split">' +
      '<div class="ev-list">' +
      (filteredEvents.length ? filteredEvents.slice(0, 80).map(ev =>
        '<div class="ev-row'+(selEv && selEv.id===ev.id ? ' sel':'')+'" onclick="selectEv('+esc(JSON.stringify(ev.id))+')">' +
        '<span class="muted mono">'+esc(String(ev.ts||'').slice(11,19))+'</span>' +
        '<span class="mono">'+esc(ev.event)+'</span>' +
        '<span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(ev.detail || ev.repoId)+'</span>' +
        '<span class="mono" style="color:'+(ev.tokensSavedEst?'#86efac':'#8f98ad')+'">'+(ev.tokensSavedEst?('+'+ev.tokensSavedEst+'t'):(ev.latencyMs+'ms'))+'</span></div>'
      ).join('') : '<div class="muted" style="padding:18px">No events recorded yet for this filter.</div>') +
      '</div>' +
      '<div class="inspector">' +
      (selEv ? '<div class="row" style="margin-bottom:8px"><span class="pbadge '+esc(selEv.platform)+'">'+esc(selEv.platform)+'</span><span class="mono"><b>'+esc(selEv.event)+'</b></span><span class="badge '+(selEv.ok!==false?'allow':'exclude')+'">'+(selEv.ok!==false?'OK':'ERR')+'</span></div>' +
        '<div class="mono muted" style="margin-bottom:6px">Time: '+esc(selEv.ts)+' | Session: '+esc(selEv.sessionId)+'</div>' +
        '<div class="mono muted" style="margin-bottom:6px">Repo: '+esc(selEv.repoId || '-')+' | Latency: '+selEv.latencyMs+' ms | Saved: '+selEv.tokensSavedEst+' tok</div>' +
        '<div style="padding:8px;background:#090b10;border-radius:6px;white-space:pre-wrap" class="mono">'+esc(selEv.detail || '(no extra detail)')+'</div>'
        : '<div class="muted">Click an event on the left to inspect its full telemetry record.</div>') +
      '</div></div></div>';
    return;
  }

  if (state.tab === 'config') {
    const scopeKey = state.configScope || '';
    const isSessionScope = Boolean(scopeKey);
    const { cfg: c, overrides: sessOv, hasOverrides } = effectiveForScope(scopeKey);
    const hk = c.hooks || {};
    const rl = c.rules || {};
    const oc = c.opencodeRetrieval || {};
    const known = ov.knownSessions || [];
    const scopeTag = (group, key) => {
      if (!isSessionScope) return '';
      const has = group ? (sessOv[group] && key in sessOv[group]) : (key in sessOv);
      return has ? ' <span class="badge kind">session</span>' : '';
    };
    const scopeOptions = ['<option value=""' + (!isSessionScope ? ' selected' : '') + '>Global (Whole Plugin Defaults)</option>']
      .concat(known.map(s =>
        '<option value="' + esc(s.key) + '"' + (scopeKey === s.key ? ' selected' : '') + '>' +
        esc(s.platform) + ' · ' + esc(String(s.sessionId).slice(0, 24)) +
        (s.hasOverrides ? ' (overridden)' : '') + '</option>'
      ));
    if (isSessionScope && !known.some(s => s.key === scopeKey)) {
      scopeOptions.push('<option value="' + esc(scopeKey) + '" selected>' + esc(scopeKey) + (hasOverrides ? ' (overridden)' : '') + '</option>');
    }

    el.innerHTML =
      '<div class="card"><div class="card-title"><span>Configuration Scope</span><span class="mono muted">' + (isSessionScope ? esc(scopeKey) : esc(ov.configPath || '')) + '</span></div>' +
      '<div class="row">' +
      '<select id="cfg-scope" class="grow" onchange="selectConfigScope(this.value)">' + scopeOptions.join('') + '</select>' +
      (isSessionScope && hasOverrides ? '<button class="btn warn" onclick="resetSessionOverrides(' + esc(JSON.stringify(scopeKey)) + ')">Reset Session to Global</button>' : '') +
      '</div>' +
      (isSessionScope ? '<p class="muted" style="margin:8px 0 0">Editing per-session overrides. Unchanged fields inherit from Global; saving values that match Global automatically clears their override.</p>' : '') +
      '</div>' +
      (!isSessionScope ? (
        '<div class="card"><div class="card-title"><span>Qdrant Connection</span><span class="mono muted">' + esc(ov.configPath || '') + '</span></div>' +
        '<div class="grid">' +
        '<label class="fld">Qdrant URL<input id="c-qurl" class="mono" value="' + esc(c.qdrantUrl) + '" /></label>' +
        '<label class="fld">Qdrant API Key (optional)<input id="c-qkey" class="mono" type="password" value="' + esc(c.qdrantApiKey) + '" /></label>' +
        '<label class="fld">Code Collection<input id="c-ccol" class="mono" value="' + esc(c.codeCollection) + '" /></label>' +
        '<label class="fld">Memory Collection<input id="c-mcol" class="mono" value="' + esc(c.memoryCollection) + '" /></label>' +
        '<label class="fld">Config UI Port<input id="c-port" type="number" min="1024" max="65535" value="' + esc(c.configUiPort ?? 8769) + '" /></label>' +
        '</div><div class="row" style="margin-top:12px">' +
        '<button class="btn" onclick="testQdrant()">Test Qdrant Connection</button>' +
        '<span id="test-q-out" class="muted mono"></span>' +
        '</div></div>' +
        '<div class="card"><div class="card-title"><span>Embedding Backend</span></div>' +
        '<div class="grid">' +
        '<label class="fld">Provider<select id="c-eprov">' +
        ['auto','ollama','openai','builtin'].map(p => '<option value="'+p+'"'+(c.embedProvider===p?' selected':'')+'>'+p+'</option>').join('') +
        '</select></label>' +
        '<label class="fld">Vector Dim<input id="c-edim" type="number" value="' + esc(c.embedDim) + '" /></label>' +
        '<label class="fld">Ollama URL<input id="c-ourl" class="mono" value="' + esc(c.ollamaUrl) + '" /></label>' +
        '<label class="fld">Ollama Model<input id="c-omod" class="mono" value="' + esc(c.ollamaModel) + '" /></label>' +
        '<label class="fld">OpenAI-Compat Base URL<input id="c-aurl" class="mono" value="' + esc(c.openaiBaseUrl) + '" placeholder="https://api.openai.com/v1" /></label>' +
        '<label class="fld">OpenAI-Compat Model<input id="c-amod" class="mono" value="' + esc(c.openaiModel) + '" /></label>' +
        '<label class="fld">OpenAI-Compat API Key<input id="c-akey" class="mono" type="password" value="' + esc(c.openaiApiKey) + '" /></label>' +
        '</div></div>'
      ) : '') +
      '<div class="card"><div class="card-title"><span>Rules &amp; Guard Thresholds</span></div>' +
      '<div class="row" style="margin-bottom:12px">' +
      chkBox('r-enabled', 'Enable All Rules & Hooks', rl.enabled !== false, scopeTag('rules', 'enabled')) +
      chkBox('r-lfb', 'Large-File Block', rl.largeFileBlock !== false, scopeTag('rules', 'largeFileBlock')) +
      chkBox('r-drb', 'Duplicate-Read Block', rl.duplicateReadBlock !== false, scopeTag('rules', 'duplicateReadBlock')) +
      '</div><div class="grid">' +
      '<label class="fld"><span>Large-File Max Lines' + scopeTag('rules', 'largeFileMaxLines') + '</span><input id="r-lfml" type="number" min="1" max="100000" value="' + esc(rl.largeFileMaxLines ?? 400) + '" /></label>' +
      '<label class="fld"><span>Duplicate Window (steps)' + scopeTag('rules', 'duplicateWindowSteps') + '</span><input id="r-dws" type="number" min="1" max="1000" value="' + esc(rl.duplicateWindowSteps ?? 48) + '" /></label>' +
      '<label class="fld"><span>Handoff Nudge Interval (steps)' + scopeTag(null, 'handoffNudgeSteps') + '</span><input id="r-hns" type="number" min="10" max="5000" value="' + esc(c.handoffNudgeSteps ?? 120) + '" /></label>' +
      '</div></div>' +
      '<div class="card"><div class="card-title"><span>Lifecycle Hooks</span></div><div class="row">' +
      chkBox('h-ss', 'Session Brief', hk.sessionBrief, scopeTag('hooks', 'sessionBrief')) +
      chkBox('h-ch', 'Code Hints', hk.codeHints, scopeTag('hooks', 'codeHints')) +
      chkBox('h-rg', 'Read Guard (Master)', hk.readGuard, scopeTag('hooks', 'readGuard')) +
      chkBox('h-brg', 'Bash File-Read Guard', hk.bashReadGuard, scopeTag('hooks', 'bashReadGuard')) +
      chkBox('h-rtk', 'RTK / Output Compression', hk.rtkRewrite, scopeTag('hooks', 'rtkRewrite')) +
      chkBox('h-pe', 'Post-Edit Auto Index', hk.postEditIndex, scopeTag('hooks', 'postEditIndex')) +
      chkBox('h-ho', 'Long-Session Handoff Nudge', hk.handoffNudge, scopeTag('hooks', 'handoffNudge')) +
      '</div></div><div class="card"><div class="card-title">OpenCode automatic retrieval</div><div class="row">' +
      chkBox('oc-memory', 'Search memories on prompts (requires Session Brief)', oc.memories !== false, scopeTag('opencodeRetrieval', 'memories')) +
      chkBox('oc-search', 'Suggest symbols on searches (requires Code Hints)', oc.searches !== false, scopeTag('opencodeRetrieval', 'searches')) +
      '</div><p class="muted">The embedding provider receives prompt excerpts and recognized search terms for allowlisted projects.</p><div class="grid">' +
      [['briefChars','Brief characters',400], ['memoryChars','Memory characters',400],
       ['hintChars','Hint characters',320], ['timeoutMs','Timeout (ms)',1500]].map(([key,label,fallback]) =>
        '<label class="fld"><span>'+label+scopeTag('opencodeRetrieval', key)+'</span><input id="oc-'+key+'" type="number" min="50" max="'+(key==='timeoutMs'?5000:2000)+'" value="'+esc(oc[key]??fallback)+'" /></label>').join('') +
      '</div><div class="row" style="margin-top:14px;justify-content:flex-end">' +
      '<button class="btn primary" onclick="saveConfig()">' + (isSessionScope ? 'Save Session Overrides' : 'Save Configuration') + '</button>' +
      '</div></div>';
  } else if (state.tab === 'allowlist') {
    const pol = ov.policy || { allow_file: '', rules: [], raw: '' };
    el.innerHTML =
      '<div class="card"><div class="card-title"><span>Add Folder Rule (subfolders included automatically)</span><span class="mono muted">' + esc(pol.allow_file) + '</span></div>' +
      '<div class="row">' +
      '<input id="r-path" class="mono grow" placeholder="/path/to/workspace" />' +
      '<button class="btn primary" onclick="addRule(false)">+ Allow (+ subfolders)</button>' +
      '<button class="btn danger" onclick="addRule(true)">+ Exclude (!)</button>' +
      '</div></div>' +
      '<div class="card"><div class="card-title"><span>Active Rules (longest match wins)</span></div>' +
      (pol.rules.length ? pol.rules.map(r =>
        '<div class="rule"><div class="row"><span class="badge ' + esc(r.kind) + '">' + esc(r.kind) + '</span><span class="mono">' + esc(r.path) + '</span></div>' +
        '<button class="btn danger" onclick="removeRule(' + esc(JSON.stringify(r.raw)) + ')">Remove</button></div>'
      ).join('') : '<div class="muted">No rules yet. Add your workspace folder above.</div>') +
      '</div>' +
      '<div class="card"><div class="card-title"><span>Test Any Folder or File Path</span></div>' +
      '<div class="row"><input id="chk-path" class="mono grow" placeholder="/path/to/project" /><button class="btn" onclick="checkPath()">Check</button></div>' +
      '<div id="chk-out" style="margin-top:8px"></div></div>' +
      '<div class="card"><div class="card-title"><span>Raw allow.txt</span></div>' +
      '<textarea id="raw-allow" class="mono">' + esc(pol.raw) + '</textarea>' +
      '<div class="row" style="margin-top:8px;justify-content:flex-end"><button class="btn primary" onclick="saveRawAllow()">Save allow.txt</button></div></div>';
  } else if (state.tab === 'repos') {
    const repos = ov.repos || [];
    el.innerHTML =
      '<div class="card"><div class="card-title"><span>Index Repository Manually</span></div>' +
      '<div class="row"><input id="idx-path" class="mono grow" placeholder="/path/to/project" /><button class="btn primary" onclick="indexRepo()">Index Now</button></div></div>' +
      '<div class="card" style="overflow-x:auto">' +
      (repos.length ? '<table><thead><tr><th>Repo ID</th><th class="num">AST Chunks</th><th class="num">Memories</th><th class="num">Cached Files</th><th>Actions</th></tr></thead><tbody>' +
        repos.map(r => '<tr><td class="mono">' + esc(r.repo_id) + '</td><td class="num">' + fmtNum(r.code_chunks||0) + '</td><td class="num">' + (r.team_memories||0) + '</td><td class="num">' + (r.cached_files||0) + '</td>' +
          '<td><div class="row">' +
          '<button class="btn" onclick="openRepoMemories(' + esc(JSON.stringify(r.repo_id)) + ')">Memories</button>' +
          '<button class="btn" onclick="pruneHandoffs(' + esc(JSON.stringify(r.repo_id)) + ')">Prune Handoffs</button>' +
          '<button class="btn warn" onclick="purgeRepo(' + esc(JSON.stringify(r.repo_id)) + ', true)">Purge Chunks</button>' +
          '<button class="btn danger" onclick="purgeRepo(' + esc(JSON.stringify(r.repo_id)) + ', false)">Purge All</button>' +
          '</div></td></tr>').join('') +
        '</tbody></table>' : '<div class="muted">No indexed repositories in Qdrant yet.</div>') +
      '</div>';
  } else {
    const repos = ov.repos || [];
    const filtered = state.memories.filter(m => {
      if (state.kindFilter && m.kind !== state.kindFilter) return false;
      const n = state.textFilter.trim().toLowerCase();
      if (!n) return true;
      return String(m.content||'').toLowerCase().includes(n) || String(m.repo_id||'').toLowerCase().includes(n);
    });
    el.innerHTML =
      '<div class="card"><div class="row">' +
      '<select onchange="state.repoFilter=this.value;loadMemories()">' +
      '<option value="">All repositories</option>' +
      repos.map(r => '<option value="'+esc(r.repo_id)+'"'+(state.repoFilter===r.repo_id?' selected':'')+'>'+esc(r.repo_id)+'</option>').join('') +
      '</select>' +
      '<select onchange="state.kindFilter=this.value;renderPanel()">' +
      '<option value="">All kinds</option>' +
      ['decision','gotcha','rejected_approach','handoff','architecture'].map(k => '<option value="'+k+'"'+(state.kindFilter===k?' selected':'')+'>'+k+'</option>').join('') +
      '</select>' +
      '<input class="grow" placeholder="Filter text..." value="' + esc(state.textFilter) + '" oninput="state.textFilter=this.value;renderPanel()" />' +
      '</div></div>' +
      (filtered.length ? filtered.map(m =>
        '<div class="mem"><div class="row" style="justify-content:space-between;margin-bottom:6px">' +
        '<div class="row"><span class="badge kind">' + esc(m.kind) + '</span><span class="mono muted">' + esc(String(m.id||'').slice(0,8)) + '</span><span class="mono">' + esc(m.repo_id) + '</span></div>' +
        '<button class="btn danger" onclick="forgetMemory(' + esc(JSON.stringify(m.id)) + ')">Forget</button></div>' +
        '<div>' + esc(m.content) + '</div></div>'
      ).join('') : '<div class="muted">No active memories found.</div>');
  }
}

function chkBox(id, label, val, extraHtml = '') {
  return '<label class="chk"><input type="checkbox" id="' + id + '"' + (val ? ' checked' : '') + ' /> ' + esc(label) + (extraHtml || '') + '</label>';
}

function selectConfigScope(val) {
  state.configScope = val || '';
  renderPanel();
}

async function updateQuickSessionRule(sessionKey, patch) {
  try {
    await api('/session-overrides', { method: 'PUT', body: { sessionKey, overrides: patch } });
    flash('Updated session rules.');
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

async function applyQuickMaxLines(sessionKey) {
  const val = Math.trunc(Number(document.getElementById('qs-max-lines')?.value || 0));
  if (!Number.isFinite(val) || val < 1 || val > 100000) {
    flash('Max lines must be between 1 and 100000.', true);
    return;
  }
  await updateQuickSessionRule(sessionKey, { rules: { largeFileBlock: true, largeFileMaxLines: val } });
}

async function resetSessionOverrides(sessionKey) {
  try {
    await api('/session-overrides/reset', { method: 'POST', body: { sessionKey } });
    flash('Session reset to global defaults.');
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

function selectPlatform(platform = '') {
  state.selectedPlatform = platform;
  selectSession('');
}

function selectSession(key) {
  state.selectedSession = key;
  state.selectedEvent = null;
  refreshAll();
}

function selectEv(id) {
  const found = (state.telemetry?.recentEvents || []).find(e => e.id === id);
  if (found) { state.selectedEvent = found; renderPanel(); }
}

async function resetTelemetry() {
  if (!confirm('Clear all recorded session telemetry events?')) return;
  try {
    await api('/telemetry/clear', { method: 'POST', body: {} });
    state.selectedEvent = null;
    state.selectedSession = '';
    state.selectedPlatform = '';
    flash('Telemetry stats cleared.');
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

async function testQdrant() {
  const out = document.getElementById('test-q-out');
  out.textContent = 'Testing...';
  try {
    const res = await api('/test-qdrant', { method: 'POST', body: { qdrantUrl: document.getElementById('c-qurl').value, qdrantApiKey: document.getElementById('c-qkey').value } });
    out.textContent = res.ok ? 'Connected! Collections: ' + (res.qdrant?.collections || []).length : ('Failed: ' + (res.qdrant?.error || 'error'));
  } catch (e) { out.textContent = 'Error: ' + e.message; }
}

async function saveConfig() {
  try {
    const rules = {
      enabled: document.getElementById('r-enabled').checked,
      largeFileBlock: document.getElementById('r-lfb').checked,
      largeFileMaxLines: Number(document.getElementById('r-lfml').value) || 400,
      duplicateReadBlock: document.getElementById('r-drb').checked,
      duplicateWindowSteps: Number(document.getElementById('r-dws').value) || 48,
    };
    const handoffNudgeSteps = Number(document.getElementById('r-hns').value) || 120;
    const hooks = {
      sessionBrief: document.getElementById('h-ss').checked,
      codeHints: document.getElementById('h-ch').checked,
      readGuard: document.getElementById('h-rg').checked,
      bashReadGuard: document.getElementById('h-brg').checked,
      rtkRewrite: document.getElementById('h-rtk').checked,
      postEditIndex: document.getElementById('h-pe').checked,
      handoffNudge: document.getElementById('h-ho').checked,
    };
    const opencodeRetrieval = {
      memories: document.getElementById('oc-memory').checked,
      searches: document.getElementById('oc-search').checked,
      ...Object.fromEntries(['briefChars','memoryChars','hintChars','timeoutMs'].map(key =>
        [key, Number(document.getElementById('oc-'+key).value)])),
    };

    if (state.configScope) {
      const g = state.overview?.config || {};
      const ovPatch = {};
      if (handoffNudgeSteps !== (g.handoffNudgeSteps ?? 120)) ovPatch.handoffNudgeSteps = handoffNudgeSteps;
      const rDiff = {};
      for (const [k, v] of Object.entries(rules)) {
        if (v !== (g.rules || {})[k]) rDiff[k] = v;
      }
      if (Object.keys(rDiff).length) ovPatch.rules = rDiff;
      const hDiff = {};
      for (const [k, v] of Object.entries(hooks)) {
        if (v !== Boolean((g.hooks || {})[k])) hDiff[k] = v;
      }
      if (Object.keys(hDiff).length) ovPatch.hooks = hDiff;
      const ocDiff = {};
      for (const [k, v] of Object.entries(opencodeRetrieval)) {
        if (v !== (g.opencodeRetrieval || {})[k]) ocDiff[k] = v;
      }
      if (Object.keys(ocDiff).length) ovPatch.opencodeRetrieval = ocDiff;

      await api('/session-overrides', {
        method: 'PUT',
        body: { sessionKey: state.configScope, overrides: ovPatch, replace: true },
      });
      flash(Object.keys(ovPatch).length ? 'Session overrides saved.' : 'Session matches global defaults (overrides cleared).');
      await refreshAll();
      return;
    }

    await api('/config', {
      method: 'PUT',
      body: {
        qdrantUrl: document.getElementById('c-qurl').value,
        qdrantApiKey: document.getElementById('c-qkey').value,
        codeCollection: document.getElementById('c-ccol').value,
        memoryCollection: document.getElementById('c-mcol').value,
        configUiPort: Number(document.getElementById('c-port').value) || 8769,
        embedProvider: document.getElementById('c-eprov').value,
        embedDim: Number(document.getElementById('c-edim').value) || 1024,
        ollamaUrl: document.getElementById('c-ourl').value,
        ollamaModel: document.getElementById('c-omod').value,
        openaiBaseUrl: document.getElementById('c-aurl').value,
        openaiModel: document.getElementById('c-amod').value,
        openaiApiKey: document.getElementById('c-akey').value,
        handoffNudgeSteps,
        opencodeRetrieval,
        rules,
        hooks,
      },
    });
    flash('Configuration saved.');
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

async function addRule(exclude) {
  const p = document.getElementById('r-path').value.trim();
  if (!p) return;
  try {
    state.overview.policy = await api('/policy/rule', { method: 'POST', body: { path: p, exclude } });
    flash('Updated allow.txt');
    renderPills();
    renderPanel();
  } catch (e) { flash(e.message, true); }
}

async function removeRule(entry) {
  try {
    state.overview.policy = await api('/policy/remove', { method: 'POST', body: { entry } });
    flash('Removed rule: ' + entry);
    renderPills();
    renderPanel();
  } catch (e) { flash(e.message, true); }
}

async function checkPath() {
  const p = document.getElementById('chk-path').value.trim();
  if (!p) return;
  try {
    const res = await api('/policy/check', { method: 'POST', body: { path: p } });
    document.getElementById('chk-out').innerHTML =
      '<span class="badge ' + (res.allowed ? 'allow' : 'exclude') + '">' + (res.allowed ? 'ALLOWED' : 'BLOCKED') + '</span> <span class="mono">' + esc(res.path) + '</span> <span class="muted mono">(' + esc(res.reason) + ')</span>';
  } catch (e) { flash(e.message, true); }
}

async function saveRawAllow() {
  try {
    state.overview.policy = await api('/policy', { method: 'PUT', body: { raw: document.getElementById('raw-allow').value } });
    flash('Saved allow.txt');
    renderPills();
    renderPanel();
  } catch (e) { flash(e.message, true); }
}

async function indexRepo() {
  const p = document.getElementById('idx-path').value.trim();
  if (!p) return;
  try {
    const res = await api('/repos/index', { method: 'POST', body: { repo_path: p } });
    if (res.skipped) flash('Skipped: ' + res.reason, true);
    else if (res.unavailable) flash('Indexing failed: ' + (res.detail || res.message || 'Qdrant unavailable'), true);
    else flash('Indexed ' + (res.files_indexed || 0) + ' files (' + (res.chunks_upserted || 0) + ' chunks)');
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

function openRepoMemories(rid) {
  state.repoFilter = rid;
  switchTab('memories');
}

async function pruneHandoffs(rid) {
  try {
    const r = await api('/memories/prune-handoffs', { method: 'POST', body: { repo_id: rid, keep: 3 } });
    flash('Kept ' + r.kept + ', deactivated ' + r.deactivated);
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

async function purgeRepo(rid, keepMemories) {
  if (!confirm(keepMemories ? 'Purge code chunks for ' + rid + '?' : 'Purge ALL chunks & memories for ' + rid + '?')) return;
  try {
    await api('/repos/purge', { method: 'POST', body: { repo_id: rid, keep_memories: keepMemories } });
    flash('Purged ' + rid);
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

async function forgetMemory(id) {
  try {
    await api('/memories/' + encodeURIComponent(id), { method: 'DELETE' });
    state.memories = state.memories.filter(m => m.id !== id);
    flash('Deleted memory ' + id.slice(0, 8));
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

async function unloadVram() {
  try {
    const r = await api('/ollama/unload', { method: 'POST', body: {} });
    flash(r.ok ? 'Unloaded Ollama model from VRAM' : (r.error || 'Failed'), !r.ok);
  } catch (e) { flash(e.message, true); }
}

toggleAuto();
refreshAll();
</script>
</body>
</html>
`;
}
