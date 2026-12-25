import { savingsHome, sessionPicker } from "./savings-home.js";
import { graphPanel } from "./graph-panel.js";
export function renderConfigUiHtml(title = "agyqdrant-teamMemory", options = {}) {
  const safeTitle = String(title || "qdrant-teamMemory").replace(/[<>&"]/g, "");
  const safeApiBase = String(options?.apiBase || "/api").trim().replace(/\/+$/, "") || "/api";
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
  * { box-sizing: border-box; scrollbar-width: thin; scrollbar-color: rgba(167,139,250,0.28) transparent; }
  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(167,139,250,0.24); border-radius: 999px; }
  ::-webkit-scrollbar-thumb:hover { background: rgba(167,139,250,0.48); }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
  ::-webkit-scrollbar-corner { background: transparent; }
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
  .graph-view .card { min-width:0; margin-bottom:10px }
  .graph-view input { min-width:0; max-width:100% }
  .graph-count { font-size:24px; font-weight:600 }
  .graph-area { display:grid; grid-template-columns:minmax(195px,24%) minmax(0,1fr); gap:14px; align-items:stretch; margin-bottom:12px }
  .graph-chart { display:grid; grid-template-columns:1fr 25px 1fr 25px 1fr; align-items:center; background:radial-gradient(#ffffff12 1px,transparent 1px) 0 0/15px 15px,var(--surface) }
  .graph-arrow { color:var(--cyan); text-align:center; font-size:20px }
  .graph-col { min-width:0; max-height:340px; overflow:auto; padding:4px }
  .graph-matches-col { height:376px; max-height:376px; padding:0 6px 6px 2px; overflow-y:auto; overscroll-behavior:contain }
  .graph-area.is-network .graph-matches-col { height:480px; max-height:480px }
  .graph-matches-col > .eyebrow { position:sticky; top:0; z-index:2; margin:0 0 6px; padding:4px 2px 6px; background:linear-gradient(180deg,var(--bg) 75%,transparent) }
  .graph-node.btn { display:block; width:100%; margin:7px 0; text-align:left; background:var(--surface2); white-space:normal; overflow-wrap:anywhere }
  .graph-node small { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; direction:rtl; text-align:left }
  .graph-node.selected,.graph-node:hover { border-color:var(--accent); background:#1b3257 }
  .graph-view pre { overflow:auto; max-height:390px; line-height:1.65; background:var(--bg); padding:12px }
  @media(max-width:760px){.graph-area,.graph-chart { grid-template-columns:1fr } .graph-arrow{transform:rotate(90deg)} .graph-col{max-height:200px}}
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
  .pbadge.t3code { background: rgba(251,191,36,0.22); color: #fde68a; }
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
  :root{--bg:#0a0b11;--surface:#12141e;--surface2:#191b29;--muted:#9da3b8;--accent:#ad9bff;color-scheme:dark}
  body{background:radial-gradient(ellipse at 50% 0,#17163055,transparent 65%),var(--bg);min-height:100vh}
  .wrap{padding-top:0}
  .mast{display:flex;align-items:center;justify-content:space-between;gap:32px;max-width:1216px;margin:auto;padding:0 22px}
  .top{background:#0e0f17;border-bottom:1px solid var(--border);margin-bottom:28px}
  .brand{font-size:17px;letter-spacing:-.65px;font-weight:650;display:flex;align-items:center;gap:10px;white-space:nowrap;color:#fafaff}
  .mast .tabs{margin:0;border:0;flex-wrap:nowrap;overflow:auto;gap:16px;scrollbar-width:none}
  .mast .tab{padding:22px 4px 20px;white-space:nowrap;color:#acafc2;font-weight:500;font-size:13px}
  .mast .tab.active{color:#d3c8ff;border-color:#a78bfa}
  .mast .tab:hover,.savings footer button:hover{color:white}
  .tools{display:none;margin:0 0 18px}
  body[data-view=live] .tools,body[data-view=config] .tools{display:block}
  .savings{max-width:988px;margin:36px auto 0;font-variant-numeric:tabular-nums}
  .s-head,.scopes,.equation,.savings footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .s-head h1{font-size:27px;font-weight:620;letter-spacing:-1px}
  .s-head h2{font-size:18px;font-weight:610;letter-spacing:-.55px;margin:0}
  .scopes{gap:8px}
  .scopes select{background-color:var(--surface);border:1px solid #ffffff24;border-radius:10px;max-width:198px;width:auto;padding:9px 12px;cursor:pointer;color:#dedfed;font:inherit}
  .scopes select[aria-label="Session"]{max-width:285px}
  select[aria-label="Session"]:disabled{cursor:default;opacity:.58}
  .balance{margin:21px 0 20px;position:relative;isolation:isolate;overflow:hidden;border-radius:22px;background:radial-gradient(ellipse at 75% 90%,#4737a5aa,transparent 54%),linear-gradient(110deg,#242044,#342765 60%,#1d285d);box-shadow:inset 0 0 0 1px #cfc4ff29}
  .balance-copy{padding:36px 38px;position:relative}
  .ribbon{mask-image:linear-gradient(90deg,transparent,#000 24%);position:absolute;right:0;top:0;width:64%;height:100%;pointer-events:none}
  .net-label{font-size:15px;color:#dbd6ff;font-weight:500}
  .net{font-size:clamp(44px,6vw,76px);font-weight:580;letter-spacing:-.058em;line-height:1.2;margin:5px 0 17px;color:white}
  .equation{justify-content:flex-start;color:#c6c1e4;font-size:13px}
  .equation b{color:#fff;font-weight:550}
  .usage-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:0 0 20px;align-items:stretch}
  .usage-card{--tone:#65dece;padding:18px 23px 19px;border:1px solid #ffffff16;border-radius:18px;background:linear-gradient(115deg,color-mix(in srgb,var(--tone) 4%,transparent),transparent 60%),var(--surface)}
  .memory-usage{--tone:#baabff}
  .usage-title,.connection,.graph-stat,.peer,.shared-count{display:flex;align-items:center}
  .usage-title{gap:9px;color:var(--tone)}
  .usage-title svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .usage-title h2{font-size:15px;font-weight:600;letter-spacing:-.3px;color:var(--text);margin:0}
  .usage-title>span{margin-left:auto;color:#b6bace;font-size:12.5px}
  .usage-body{display:grid;align-items:center;min-height:39px;margin-top:14px;font-size:13px;color:#cdd1e0}
  .graph-stat{display:flex;justify-content:space-between;gap:8px}
  .graph-stat b,.shared-count b{font-size:23px;font-weight:600;letter-spacing:-.6px;color:var(--tone);vertical-align:middle;margin-right:5px;line-height:1}
  .graph-stat button{background:transparent;border:0;color:var(--tone);font:inherit;cursor:pointer;padding:7px 0;white-space:nowrap}
  .graph-stat button:hover{text-decoration:underline}
  .connection{gap:7px}
  .peer{gap:6px;font-weight:520;color:#ececf6}
  .peer:before{content:'';width:7px;height:7px;border-radius:50%;background:var(--peer);box-shadow:0 0 10px color-mix(in srgb,var(--peer) 45%,transparent)}
  .bridge{height:1px;flex:1;background:linear-gradient(90deg,#736a9770,#a79cec)}
  .shared-count+.bridge{transform:rotate(180deg)}
  .shared-count{padding:8px 12px;border:1px solid #b29bff36;background:#9882fc14;border-radius:12px;font-weight:500;color:#e2dafa}
  .shared-count b{font-size:18px}
  .sharing-scope,.reuse-groups p{font-size:12px;color:#aeb4cb;line-height:1.55}
  .sharing-total{margin-top:8px;font-weight:500}
  .sharing-total b{color:var(--tone);font-size:26px;vertical-align:middle;margin-right:4px}
  .sharing-peers,.sharing-row{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:8px}
  .sharing-row{justify-content:space-between}
  .sharing-peers:empty{display:none}
  .reuse-groups{margin-top:12px;font-size:12px}
  .reuse-groups summary{cursor:pointer;color:var(--tone)}
  .reuse-groups[open] summary{margin-bottom:14px}
  .reuse-groups .connection,.peer-list{margin-top:8px}
  @media(max-width:910px){.usage-pair{grid-template-columns:1fr;gap:12px}}
  @media(max-width:520px){
    .usage-card{padding:15px 14px}.usage-title h2{font-size:14px}
    .usage-body{font-size:12px;margin-top:10px;min-height:36px}
    .connection{gap:4px}.peer{gap:4px}.peer:before{width:5px;height:5px}
    .shared-count{padding:7px 8px;font-size:11.5px}.shared-count b{font-size:16px}
  }
  @media(max-width:375px){.peer:before{display:none}.shared-count{flex-direction:column;text-align:center;max-width:90px}.shared-count b{margin:0}.graph-stat{font-size:11px}}
  .methods{padding:23px 30px 10px;background:var(--surface);border:1px solid #ffffff15;border-radius:20px}
  .total,.share,.savings footer{color:var(--muted);font-size:13px}
  .band{height:8px;display:flex;gap:3px;border-radius:6px;overflow:hidden;margin:20px 0 10px}
  .band span{min-width:3px}
  .method{display:grid;align-items:center;grid-template-columns:38px 1fr auto 62px;gap:15px;padding:15px 0}
  .method+.method{border-top:1px solid #ffffff0e}
  .method b,.method strong{font-size:14px;font-weight:570}
  .method strong{font-size:16px;letter-spacing:-.4px}
  .share{text-align:right}
  .method small{display:block;font-size:12.5px;margin-top:2px;color:var(--muted)}
  .glyph{display:grid;place-items:center;width:38px;height:38px;border-radius:12px;color:var(--tone);background:color-mix(in srgb,var(--tone) 12%,transparent)}
  .glyph svg{width:21px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
  .savings footer{margin:18px 3px;font-size:12px}
  .savings footer button{border:0;background:none;color:#b9aaff;cursor:pointer;font:inherit}
  .mobile-nav{display:none}
  @media(max-width:940px){
    .mast{flex-direction:column;align-items:stretch;padding-top:15px;gap:4px}
    .mast .tab{padding:12px 2px}
    .top{margin-bottom:18px}.savings{margin-top:20px}
  }
  @media(max-width:650px){
    .mast{flex-direction:row;align-items:center;padding-block:13px}
    .mast .tabs{display:none}
    .mobile-nav{display:block;width:auto;max-width:45%;font:inherit}
    .mast,.wrap{padding-inline:16px}.s-head{flex-wrap:wrap;gap:5px}
    .scopes{width:100%;margin-top:9px}.scopes select{min-width:0;flex:1;max-width:50%}
    .balance-copy{padding:22px 18px}.balance{margin:15px 0;border-radius:17px}
    .ribbon{opacity:.44;width:80%;right:-32%}
    .net{font-size:clamp(36px,11vw,55px);overflow-wrap:anywhere}.equation{font-size:12px;gap:6px;flex-wrap:wrap}
    .methods{padding:18px 16px 6px}.total{font-size:12px}.band{margin:14px 0 5px}
    .method{grid-template-columns:31px 1fr auto;gap:2px 10px;padding:13px 0}
    .glyph{width:31px;height:31px;grid-row:1/3;align-self:start}.glyph svg{width:17px}
    .method div{grid-row:1/3}.method b,.method strong{font-size:13px}
    .method small,.share,.savings footer{font-size:11px}.share{grid-column:3}.method strong{text-align:right}
  }
  .sharing-scope{margin:-4px 2px 10px}
  .usage-card .usage-body{display:grid;grid-template-columns:1fr;grid-auto-rows:max-content;align-content:start;gap:10px;margin-top:14px}
  .usage-card .sharing-total,.usage-card .sharing-peers,.usage-card .reuse-groups{margin:0}
  .usage-card .sharing-total{display:flex;align-items:center;gap:4px}
  .usage-card .sharing-total b{font-size:26px;margin-right:4px;line-height:1.35}
  .graph-stat button{justify-self:start;padding:0;font-size:12px;line-height:1.5}
  .usage-note{min-height:32px;display:flex;align-items:center}
  .page-intro:empty,[hidden]{display:none!important}
  body:not([data-view=home]) .wrap{max-width:1032px}
  .page-intro{margin:36px auto 24px}
  .page-intro h1{font-size:27px;letter-spacing:-1px;font-weight:620}
  .page-intro p{color:var(--muted);margin:6px 0;font-size:14px}
  #panel :is(.card,.mem,.analysis-card,.metric-strip){background:linear-gradient(120deg,#ffffff03,transparent 60%),var(--surface);border:1px solid #ffffff16;border-radius:18px;padding:22px;margin-bottom:14px;min-width:0;overflow-wrap:anywhere}
  #panel .card-title{font-size:16px;letter-spacing:-.32px;flex-wrap:wrap;gap:12px}
  #panel .card-title .muted{font-size:11px;font-weight:400}
  #panel :is(.row,.grid,.split,.grid2,.graph-area,.graph-chart)>*{min-width:0;max-width:100%}
  #panel .btn,.tools .btn,.sess-pill{border-radius:10px;background:#ffffff06;border:1px solid #ffffff1a;color:#dadced;font-weight:500;padding:9px 13px}
  #panel :is(.btn,.sess-pill):hover{background:#b5a2ff1f;border-color:#b5a2ff66}
  #panel .btn.primary,.sess-pill.active{background:#b8a7ff;color:#171328;border-color:transparent;font-weight:600}
  #panel .btn.danger{color:#ffa2ae;background:transparent}
  #panel .btn.warn{color:#efc394}
  #panel :is(input:not([type=checkbox]),select,textarea):not(.savings *){background:#0d0f18;border-color:#ffffff21;border-radius:10px;min-width:0;padding:11px 12px;max-width:100%}
  #panel :is(.grow,input.grow){flex:1 1 220px}
  #panel input[type=checkbox]{accent-color:#b8a7ff}
  #panel :focus-visible{outline:2px solid #b8a7ff;outline-offset:2px}
  #panel summary{cursor:pointer;color:#c4b7ff;line-height:1.5}
  #panel details[open]>summary{margin-bottom:14px}
  .project-row,.project-counts,.settings-nav,.metric-strip,.repo-search{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  .settings-nav,.repo-search{margin-bottom:18px}
  .project-row{justify-content:space-between}
  .project-row h2{font-size:17px;font-weight:600;margin:0 0 5px}
  .project-counts{gap:18px;color:var(--muted);font-variant-numeric:tabular-nums}
  .project-counts b{color:#f3f2ff}
  .project details{margin-top:10px;font-size:12px}
  .library-count{color:var(--muted);margin:20px 0 12px;font-size:13px}
  .library{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
  #panel .library .mem{display:flex;flex-direction:column;line-height:1.65;gap:10px;margin:0}
  .mem>.row{align-items:start;flex-wrap:nowrap}
  .mem>.row .btn{white-space:nowrap;flex-shrink:0}
  .mem>.row>.row{font-size:11px;color:var(--muted)}
  #panel .mem .btn{border:none;font-size:12px;padding:4px 0}
  .mem .badge.kind{background:#ac95ff1a;color:#c9bbff;border:0;padding:4px 9px}
  #panel .metric-strip{gap:0;background:linear-gradient(105deg,#242143,#161829 65%,#16262d)}
  .metric-strip>div{flex:1;display:grid;gap:6px;color:#c4c4dc;font-size:12px;padding-left:15px}
  .metric-strip strong{font-weight:550;font-size:26px;color:#fafaff}
  [data-view=live] .tools .pills,[data-view=live] .tools .warn,[data-view=config] .tools .chk{display:none}
  [data-view=config] .tools{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between}
  [data-view=config] .card>details,[data-view=config] .card>p.muted{padding:12px 0;border-top:1px solid #ffffff10;margin:0}
  [data-view=config] .card .chk{padding:8px 0}
  [data-view=config] .pills{max-width:100%;overflow-wrap:anywhere}
  .analysis-card>summary{font-weight:550}
  .analysis-card .grid2>*{overflow:auto}
  #panel .ev-list{max-height:395px;border:0;background:transparent}
  #panel .ev-row{grid-template-columns:64px minmax(0,1fr) auto;gap:4px 12px;padding:12px;border-radius:10px}
  .ev-row span:nth-child(2){font:550 13px system-ui;text-transform:capitalize}
  .ev-row span:nth-child(3){grid-area:2/2/3/4}
  #panel .ev-row.sel{background:#a18bff1a}
  #panel .inspector{border:1px solid #ffffff14;border-radius:12px;overflow-wrap:anywhere;line-height:1.7;background:#0c0e17}
  .graph-view form.row{gap:10px}
  .graph-suggest-wrap{position:relative;display:flex;min-width:0}
  .graph-suggest-wrap>input{width:100%}
  .graph-suggest-menu{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:40;max-height:280px;overflow-y:auto;padding:5px;border-radius:11px;background:rgba(13,15,25,.96);backdrop-filter:blur(12px);border:1px solid rgba(173,155,255,.26);box-shadow:0 14px 36px rgba(0,0,0,.6)}
  .graph-suggest-item{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:7px 10px;border:1px solid transparent;border-radius:8px;background:transparent;color:#dbe2f3;text-align:left;cursor:pointer;font-size:12px;transition:background-color .12s ease,border-color .12s ease}
  .graph-suggest-item:hover,.graph-suggest-item.active{background:rgba(139,116,255,.2);border-color:rgba(173,155,255,.4);color:#f5f2ff}
  .graph-suggest-path{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .graph-suggest-badge{flex:0 0 auto;font-size:9.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.07);color:#9da6bf}
  .graph-suggest-badge.recent{background:rgba(167,139,250,.22);color:#d8ccff}
  .graph-suggest-badge.repo{background:rgba(56,189,248,.18);color:#7dd3fc}
  .graph-suggest-badge.workspace{background:rgba(34,197,94,.18);color:#86efac}
  .graph-view>p{font-size:12px;margin:12px 0 20px}
  #panel .graph-view .kpis .card{margin:0;padding:16px}
  #panel .graph-stage{position:relative;padding:0;margin-bottom:0;overflow:hidden;background:radial-gradient(#ffffff12 1px,transparent 1px) 0 0/16px 16px,linear-gradient(120deg,#19172d,#101923);height:376px;display:flex;flex-direction:column}
  #panel .graph-stage.is-network{height:480px;background:radial-gradient(#ffffff0d 1px,transparent 1px) 0 0/18px 18px,linear-gradient(145deg,#0d0f1a,#080a12);border-color:rgba(167,139,250,.22)}
  #panel .graph-stage.fullscreen{position:fixed;inset:18px;height:auto;z-index:1000;margin:0;border-radius:16px;box-shadow:0 28px 90px rgba(0,0,0,.78);border-color:rgba(173,155,255,.35)}
  #panel .graph-stage .graph-chart{flex:1;min-height:0;display:grid;align-items:center;padding:44px 16px 16px;background:transparent;border:0;margin:0;grid-template-columns:minmax(0,1fr) 20px minmax(0,1fr) 20px minmax(0,1fr)}
  .graph-mode-switch{position:absolute;top:10px;right:10px;z-index:8;display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:rgba(12,14,24,.78);backdrop-filter:blur(10px);border:1px solid rgba(173,155,255,.2);box-shadow:0 6px 18px rgba(0,0,0,.35)}
  .graph-mode-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:28px;border:1px solid transparent;border-radius:7px;background:transparent;color:#9da6bf;cursor:pointer;padding:0;transition:background-color .16s ease,color .16s ease,border-color .16s ease}
  .graph-mode-btn:hover{color:#f0ecff;background:rgba(255,255,255,.07)}
  .graph-mode-btn.active{background:rgba(139,116,255,.28);border-color:rgba(173,155,255,.55);color:#f3efff;box-shadow:0 0 12px rgba(139,116,255,.25)}
  .graph-mode-btn:focus-visible,.graph-net-ctl:focus-visible,.graph-net-chip:focus-visible{outline:2px solid #ad9bff;outline-offset:2px}
  .graph-net-host{flex:1;display:flex;min-height:0;height:100%;position:relative}
  .graph-net-wrap{position:relative;flex:1;width:100%;height:100%;overflow:hidden;user-select:none}
  .graph-net-canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}
  .graph-net-loading,.graph-net-empty{margin:auto;padding:24px;font-size:12px}
  .graph-net-hud{position:absolute;top:12px;left:12px;z-index:6;max-width:min(360px,calc(100% - 104px));padding:9px 12px;border-radius:10px;background:rgba(11,13,23,.86);backdrop-filter:blur(10px);border:1px solid rgba(173,155,255,.22);box-shadow:0 8px 24px rgba(0,0,0,.42);pointer-events:none}
  .graph-net-hud-title{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#f3efff}
  .graph-net-hud-loc{font-size:11px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .graph-net-hud-meta{font-size:11px;color:#a5b4fc;margin-top:4px}
  .graph-net-dot{width:7px;height:7px;border-radius:50%;flex:0 0 7px;box-shadow:0 0 6px currentColor}
  .graph-net-legend{position:absolute;left:10px;bottom:10px;z-index:6;display:flex;flex-wrap:nowrap;overflow-x:auto;gap:5px;max-width:calc(100% - 182px);padding-bottom:2px;pointer-events:auto;scrollbar-width:none}
  .graph-net-legend::-webkit-scrollbar{display:none}
  .graph-net-chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:rgba(12,14,24,.78);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.1);color:#cbd5e1;font-size:10.5px;cursor:pointer;white-space:nowrap;transition:border-color .15s ease,background-color .15s ease,color .15s ease}
  .graph-net-chip:hover,.graph-net-chip.active{border-color:rgba(173,155,255,.55);background:rgba(139,116,255,.22);color:#f4f1ff}
  .graph-net-chip-n{color:#8f98ad;font-size:10px;font-variant-numeric:tabular-nums}
  .graph-net-cap{flex:0 0 auto;display:inline-flex;align-items:center;padding:3px 8px;border-radius:999px;background:rgba(12,14,24,.68);border:1px solid rgba(255,255,255,.08);color:#8f98ad;font-size:10px;white-space:nowrap}
  .graph-net-dock{position:absolute;right:10px;bottom:10px;z-index:6;display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:rgba(12,14,24,.82);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.12);box-shadow:0 6px 18px rgba(0,0,0,.38)}
  .graph-net-ctl{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:1px solid transparent;border-radius:7px;background:transparent;color:#a7b0c7;cursor:pointer;padding:0;transition:background-color .15s ease,color .15s ease}
  .graph-net-ctl:hover{background:rgba(255,255,255,.1);color:#f4f1ff}
  #panel .graph-node.selected{background:#362e60;color:#eeeaff;border-color:#ad9bff}
  #panel .graph-node{padding:12px;overflow:hidden;text-align:left}
  #panel .graph-view pre{border-radius:12px;color:#cbc9eb;padding:16px}
  .graph-view .graph-count{color:#d2c8ff;font-weight:550}
  @media(max-width:800px){
    .library,#panel .graph-chart,#panel .graph-stage .graph-chart,.graph-area,#panel .grid,#panel .grid2{grid-template-columns:minmax(0,1fr)}
    #panel .graph-stage{padding:0;height:auto;min-height:360px}
    #panel .graph-stage.is-network{height:400px}
    .graph-matches-col,.graph-area.is-network .graph-matches-col{height:auto;max-height:220px}
    .graph-net-legend{max-width:calc(100% - 24px);bottom:48px}
    .metric-strip>div{flex:0 0 50%;padding:8px}
    .graph-view .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
    #panel :is(.card,.mem,.analysis-card,.metric-strip){padding:15px}
    .settings-nav,.project-counts{gap:7px}
    .project-counts{font-size:12px}
    .rule{flex-wrap:wrap}
    .graph-view form input,.graph-suggest-wrap,.library+.row{flex:1 1 100%}
    .bar-row{grid-template-columns:1fr 1fr}
    .bar-row .bar-track{display:none}
  }

</style>
</head>
<body data-view="home">
<header class="top"><div class="mast">
  <div class="brand"><svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
    <path fill="#7560ed" d="M1 21l15-8 15 8-15 8z"/>
    <path fill="#a192fc" d="M1 16l15-8 15 8-15 8z"/>
    <path fill="#d5caff" d="M1 11l15-8 15 8-15 8z"/>
  </svg>Team Memory</div>
  <nav class="tabs" aria-label="Dashboard">
    <button class="tab active" data-tab="home" onclick="switchTab('home')">Overview</button>
    <button class="tab" data-tab="live" onclick="switchTab('live')">Activity</button>
    <button class="tab" data-tab="graph" onclick="switchTab('graph')">Code Graph</button>
    <button class="tab" data-tab="repos" onclick="switchTab('repos')">Repositories</button>
    <button class="tab" data-tab="memories" onclick="switchTab('memories')">Memories</button>
    <button class="tab" data-tab="allowlist" onclick="switchTab('allowlist')">Allowlist</button>
    <button class="tab" data-tab="config" onclick="switchTab('config')">Settings</button>
  </nav>
  <select class="mobile-nav" aria-label="Dashboard page" onchange="switchTab(this.value)">
    <option value="home">Overview</option><option value="live">Activity</option><option value="graph">Code Graph</option>
    <option value="repos">Repositories</option><option value="memories">Memories</option>
    <option value="allowlist">Allowlist</option><option value="config">Settings</option>
  </select>
</div></header>
<div class="wrap">
  <div id="notice"></div>
  <div class="page-intro"></div>
  <div class="tools">
    <div class="pills" id="pills"></div>
    <div class="row">

      <label class="chk"><input type="checkbox" id="auto-ref" checked onchange="toggleAuto()" /> Auto-refresh (5s)</label>
      <button class="btn" onclick="refreshAll()">Refresh</button>
      <button class="btn warn" onclick="unloadVram()">Free Ollama VRAM</button>
    </div>
  </div>
  <div id="panel"></div>
</div>
<script>
const API_BASE = ${JSON.stringify(safeApiBase)};
let state = {
  overview: null,
  telemetry: null,
  memories: [],
  tab: 'home',
  selectedPlatform: '',
  selectedSession: '',
  pinnedSession: '',
  latest: false,
  configHarness: '',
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
  const init = { method: opts.method || 'GET', credentials: 'same-origin', headers: {} };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers['content-type'] = 'application/json';
  }
  const r = await fetch(API_BASE + path, init);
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

${sessionPicker.toString()}
${savingsHome.toString()}
${graphPanel.toString()}
function switchTab(t) {
  if (t === 'graph' || location.hash === '#graph') history.replaceState(null, '', t === 'graph' ? '#graph' : location.pathname + location.search);
  document.body.dataset.view = t;
  const headings = {
    live:['Activity','See which tools ran and what they returned.'],
    graph:['Code graph','Trace a function through its callers and dependencies.'],
    repos:['Repositories','Browse indexed code and the memories linked to each project.'],
    memories:['Memories','Find decisions, handoffs and lessons from your projects.'],
    allowlist:['Workspace access','Choose which folders Team Memory can read. The most specific rule wins.'],
    config:['Settings','Check plugin status and manage connections and harness rules.']
  };
  const heading = headings[t];
  document.querySelector('.page-intro').innerHTML = heading ? '<h1>'+heading[0]+'</h1><p>'+heading[1]+'</p>' : '';
  document.querySelector('.mobile-nav').value = t;
  state.tab = t;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  if (t === 'memories') loadMemories();
  else if (t === 'live' || t === 'home') { renderPanel(); refreshAll(); }
  else renderPanel();
}

function toggleAuto() {
  if (state.autoTimer) { clearInterval(state.autoTimer); state.autoTimer = null; }
  const chk = document.getElementById('auto-ref');
  if (chk && chk.checked) {
    state.autoTimer = setInterval(() => {
      if (state.tab === 'live' || (state.tab === 'home' && !document.hidden && document.activeElement?.tagName !== 'SELECT')) refreshAll(true);
    }, 5000);
  }
}

async function refreshAll(silent = false) {
  try {
    const requestedLatest = state.latest;
    const requestedPlatform = state.selectedPlatform;
    const requestedPinned = state.pinnedSession;
    const params = new URLSearchParams();
    if (requestedPlatform) params.set('platform', requestedPlatform);
    if (requestedPinned) params.set('session_id', requestedPinned);
    else if (requestedPlatform && requestedLatest) params.set('latest', '1');
    const q = params.size ? '?' + params : '';
    const [ov, tel] = await Promise.all([
      silent && state.tab === 'home' && state.overview ? state.overview : api('/overview'),
      api('/telemetry' + q)
    ]);
    if (requestedLatest !== state.latest || requestedPlatform !== state.selectedPlatform || requestedPinned !== state.pinnedSession) return;
    const knownSessions = ov.knownSessions || [];
    const selectedKey = requestedPinned || (requestedPlatform && requestedLatest ? tel.currentSession?.key || '' : '');
    if (selectedKey !== state.selectedSession) state.selectedEvent = null;
    state.selectedSession = selectedKey;
    const knownHasPlat = knownSessions.some(s => s.platform === requestedPlatform);
    if (requestedPlatform && !tel.platforms?.some(p => p.platform === requestedPlatform) && !knownHasPlat) {
      state.latest = false;
      state.selectedPlatform = '';
      state.selectedSession = '';
      return refreshAll(silent);
    }
    state.overview = ov;
    state.telemetry = tel;
    if (!state.configHarness) {
      state.configHarness = ov.lockedPlatform || ov.defaultPlatform || 'antigravity';
    }
    renderPills();
    if (state.tab !== 'graph' && (!silent || state.tab === 'live' || state.tab === 'home')) renderPanel();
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

function currentHarnessConfig() {
  const ov = state.overview || {};
  const h = ov.lockedPlatform || state.configHarness || ov.defaultPlatform || 'antigravity';
  return {
    harness: h,
    cfg: (ov.platformConfigs && ov.platformConfigs[h]) || ov.config || {},
  };
}

function effectiveForScope(scopeKey) {
  const ov = state.overview || {};
  const plat = String(scopeKey || '').split(':')[0];
  const g = (ov.platformConfigs && ov.platformConfigs[plat]) || ov.config || {};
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
  const { harness, cfg: hCfg } = currentHarnessConfig();
  const hk = hCfg.hooks || {};
  const rl = hCfg.rules || {};
  const rulesOn = rl.enabled !== false;
  const totalHooks = Math.max(1, Object.keys(hk).length);
  const activeHooks = Object.values(hk).filter(Boolean).length;
  const ovCount = Object.keys(ov.sessionOverrides || {}).length;
  const maxLinesLabel = rl.largeFileBlock === false ? 'Off' : ((rl.largeFileMaxLines || 400) + 'L');
  document.getElementById('pills').innerHTML =
    '<span class="pill"><span class="dot ' + (qOk ? 'ok' : 'bad') + '"></span>Qdrant: ' + esc(ov.config?.qdrantUrl || '') + (qOk ? ' (Connected)' : ' (Offline)') + '</span>' +
    '<span class="pill"><span class="dot ' + (emb.ok ? 'ok' : 'warn') + '"></span>Embedder: ' + esc(emb.activeProvider || emb.provider || 'auto') + ' (' + esc(emb.model || '') + ')</span>' +
    '<span class="pill"><span class="dot ' + (rulesOn ? 'ok' : 'bad') + '"></span>' + esc(harness) + ': ' + (rulesOn ? ('Hooks ' + activeHooks + '/' + totalHooks + ' · Max ' + maxLinesLabel) : 'Rules Paused') + '</span>' +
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
  if (state.tab === 'graph') return graphPanel(document.getElementById('panel'),api);
  const ov = state.overview;
  if (!ov) return;
  const el = document.getElementById('panel');

  if (state.tab === 'home') {
    const html = savingsHome(state.telemetry || {}, state, esc, fmtNum);
    if (state.homeHtml !== html || !el.querySelector('.savings')) {
      const expanded = el.querySelector?.('.reuse-groups')?.open;
      el.innerHTML = html;
      if (expanded) el.querySelector('.reuse-groups')?.setAttribute('open','');
    }
    state.homeHtml = html;
    return;
  }
  if (state.tab === 'live') {
    const tel = state.telemetry || { sessions: [], lifetime: {}, summary: {}, savingsBreakdown: [], timeline: [], opStats: [], recentEvents: [] };
    const sum = tel.summary || {};
    const automaticHints = (sum.memoryHints||0) + (sum.hintsInjected||0);
    const memoryActivity = (sum.memoriesSaved||0) + (sum.memoriesRecalled||0) + (sum.searches||0) + automaticHints;
    const memoryDetail = memoryActivity
      ? (sum.memoriesSaved||0)+' saved · '+(sum.memoriesRecalled||0)+' recalled · '+(sum.searches||0)+' code · '+automaticHints+(automaticHints===1 ? ' auto hint' : ' auto hints')
      : 'No memory or search activity recorded';
    const repos = ov.repos || [];
    const maxChunks = Math.max(1, ...repos.map(r => r.code_chunks || 0));
    const maxOp = Math.max(1, ...(tel.opStats || []).map(o => o.count || 0));
    const filteredEvents = (tel.recentEvents || []).filter(ev => {
      if (state.evFilter === 'guards') return ev.event.startsWith('read_guard') || ev.event.startsWith('bash_read_guard') || ev.event === 'rtk_rewrite' || ev.event === 'rtk_compress';
      if (state.evFilter === 'graph') return ev.event.startsWith('graph_');
      if (state.evFilter === 'search') return ev.event === 'search_code' || ev.event === 'graph_search' || ev.event === 'auto_search_code' || ev.event === 'code_hints' || ev.event === 'get_symbol';
      if (state.evFilter === 'memory') return ev.event.includes('memory') || ev.event === 'session_start' || ev.event === 'get_repo_context';
      if (state.evFilter === 'index') return ev.event.startsWith('index_');
      return true;
    });
    const selEv = filteredEvents.find(e=>e.id===state.selectedEvent?.id) || filteredEvents[0] || null;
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
    const breakdown = (tel.savingsBreakdown || []).filter(item => item.tokens > 0);
    const scope = platform ? platform + (state.selectedSession ? ' · selected session' : ' · platform total') : (state.selectedSession ? 'selected session' : 'All platforms');
    const selSessScope = state.selectedSession ? effectiveForScope(state.selectedSession) : null;
    const selSessCfg = selSessScope?.cfg || {};
    const selSessRl = selSessCfg.rules || {};
    const selSessHk = selSessCfg.hooks || {};
    const selOvCount = selSessScope?.hasOverrides
      ? (Object.keys(selSessScope.overrides.rules || {}).length + Object.keys(selSessScope.overrides.hooks || {}).length + Object.keys(selSessScope.overrides.opencodeRetrieval || {}).length + (selSessScope.overrides.handoffNudgeSteps !== undefined ? 1 : 0))
      : 0;

    const scroll = el.querySelector?.(".ev-list")?.scrollTop || 0;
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
      '<label class="session-picker"><span>Session</span>'+sessionPicker(tel,state,esc)+'</label>' +
      (state.selectedSession && selSessScope?.hasOverrides ? '<div class="card"><div class="row">' +
        '<span class="badge kind">Custom Session Overrides (' + selOvCount + ')</span>' +
        '<span class="mono muted">' + esc(state.selectedSession) + '</span>' +
        '<button class="btn warn" style="margin-left:auto" onclick="resetSessionOverrides(' + esc(JSON.stringify(state.selectedSession)) + ')">Reset Session to Harness Defaults</button>' +
        '</div></div>' : '') +

      '<div class="metric-strip">'+
      [['Graph reminders',sum.graphPrompts],['Graph calls',sum.graphAttempts],['Graph hits',sum.graphSearches],['Memory recalls',sum.sharedMemoryUses]].map(([title,n])=>'<div><span>'+title+'</span><strong>'+fmtNum(n||0)+'</strong></div>').join('')+'</div>'+
      '<div class="card"><div class="card-title"><span>Recent events</span><div class="row">' +
      ['all','graph','guards','search','memory','index'].map(f => '<button class="btn'+(state.evFilter===f?' primary':'')+'" onclick="state.evFilter=\\''+f+'\\';renderPanel()">'+f+'</button>').join('') +
      '</div></div><div class="split">' +
      '<div class="ev-list">' +
      (filteredEvents.length ? filteredEvents.slice(0, 80).map(ev =>
        '<div class="ev-row'+(selEv && selEv.id===ev.id ? ' sel':'')+'" onclick="selectEv('+esc(JSON.stringify(ev.id))+')">' +
        '<span class="muted mono">'+esc(String(ev.ts||'').slice(11,19))+'</span>' +
        '<span class="mono">'+esc(ev.event.replaceAll('_',' '))+'</span>' +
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
      '</div></div></div>' +
      '<details class="analysis-card" '+(state.analytics?'open':'')+' ontoggle="if(this.isConnected)state.analytics=this.open"><summary>Token savings, latency and usage trends</summary>' +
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

      '</details>';
    if (scroll) el.querySelector('.ev-list').scrollTop = scroll;
    return;
  }

  if (state.tab === 'config') {
    const { harness, cfg: c } = currentHarnessConfig();
    const hk = c.hooks || {};
    const rl = c.rules || {};
    const oc = c.opencodeRetrieval || {};
    const masterOn = rl.enabled !== false;
    const lfbOn = rl.largeFileBlock !== false;
    const drbOn = rl.duplicateReadBlock !== false;
    const hnOn = Boolean(hk.handoffNudge);
    const harnessNames = [
      ['antigravity', 'Antigravity'],
      ['codex', 'Codex'],
      ['opencode', 'OpenCode'],
      ['zcode', 'ZCode'],
      ['t3code', 'T3 Code'],
      ['dsh', 'DeepSeek Harness'],
    ];

    el.innerHTML =
      '<div class="settings-nav">'+['Plugins','Connection','Embeddings','Harness rules'].map((label,i)=>'<button class="btn" onclick="settingsPage('+i+')">'+label+'</button>').join('')+'</div>'+
      '<div class="card"><div class="card-title">Running plugins</div>' +
      harnessNames.filter(([id]) => !ov.lockedPlatform || ov.lockedPlatform === id).map(([id,name]) => {
        const running = ov.runtimes?.[id] || [];
        if (!running.length) return '<p class="muted">'+name+' · Activation unverified</p>';
        return running.map(r => '<details><summary>'+name+' · v'+esc(r.version)+' · '+
          (r.restart ? 'Restart required' : r.graph ? 'Graph tool registered' : 'Graph tool missing')+
          '</summary><p class="mono muted">'+esc(r.tools.join(', '))+'</p></details>').join('');
      }).join('') + '<p class="muted">Open or restart the harness to refresh its tools. Registration does not guarantee a tool was called.</p></div>' +
      '<div class="card"><div class="card-title"><span>Qdrant Connection (Shared)</span><span class="mono muted">' + esc(ov.configPath || '') + '</span></div>' +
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
      '<div class="card"><div class="card-title"><span>Embedding Backend (Shared)</span></div>' +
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
      '</div></div>' +
      '<div class="card"><div class="card-title"><span>Rules &amp; Hooks (Per-Harness)</span>' +
      (!ov.lockedPlatform
        ? '<select id="cfg-harness" onchange="selectConfigHarness(this.value)">' +
          harnessNames.map(([id, lbl]) => '<option value="'+id+'"'+(harness===id?' selected':'')+'>'+esc(lbl)+'</option>').join('') +
          '</select>'
        : '<span class="badge kind">' + esc(harness) + '</span>') +
      '</div>' +
      '<p class="muted" style="margin:0 0 12px">Rules and hooks are isolated per harness — editing one never changes other installed harnesses. Per-session overrides are managed inside each session.</p>' +
      '<div class="row" style="margin-bottom:10px;font-weight:600">' +
      '<label class="chk"><input type="checkbox" id="r-enabled"' + (masterOn ? ' checked' : '') + ' onchange="syncRuleUiState()" /> Enable Plugin Rules &amp; Hooks</label>' +
      '</div>' +
      '<div id="rules-paused" class="muted" style="' + (masterOn ? 'display:none;' : '') + 'padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px dashed rgba(255,255,255,0.14)">All rules, read guards, RTK compression, and hooks are paused for ' + esc(harness) + '. Turn on above to configure individual rules.</div>' +
      '<div id="rules-body" style="' + (masterOn ? '' : 'display:none;') + '">' +
      '<div style="padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);margin-bottom:10px">' +
      '<div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px">Read Protection</div>' +
      '<div class="row" style="gap:14px">' +
      '<label class="chk"><input type="checkbox" id="r-lfb"' + (lfbOn ? ' checked' : '') + ' onchange="syncRuleUiState()" /> Large-File Block</label>' +
      '<label id="r-lfml-wrap" class="row" style="gap:6px;opacity:' + (lfbOn ? '1' : '0.45') + '"><span class="muted">Max lines</span><input id="r-lfml" type="number" min="1" max="100000" style="width:96px"' + (lfbOn ? '' : ' disabled') + ' value="' + esc(rl.largeFileMaxLines ?? 400) + '" /></label>' +
      '<label class="chk"><input type="checkbox" id="r-drb"' + (drbOn ? ' checked' : '') + ' onchange="syncRuleUiState()" /> Duplicate-Read Block</label>' +
      '<label id="r-dws-wrap" class="row" style="gap:6px;opacity:' + (drbOn ? '1' : '0.45') + '"><span class="muted">Window (steps)</span><input id="r-dws" type="number" min="1" max="1000" style="width:88px"' + (drbOn ? '' : ' disabled') + ' value="' + esc(rl.duplicateWindowSteps ?? 48) + '" /></label>' +
      '<label id="h-brg-wrap" class="chk" style="opacity:' + (lfbOn || drbOn ? '1' : '0.45') + '"><input type="checkbox" id="h-brg"' + (hk.bashReadGuard ? ' checked' : '') + ((lfbOn || drbOn) ? '' : ' disabled') + ' /> Also guard bash file dumps</label>' +
      '</div></div>' +
      '<div style="padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);margin-bottom:10px">' +
      '<div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px">Shell &amp; Context Hooks</div>' +
      '<div class="row" style="gap:14px">' +
      chkBox('h-rtk', 'RTK / Output Compression', hk.rtkRewrite) +
      chkBox('h-ss', 'Session Brief', hk.sessionBrief) +
      chkBox('h-ch', 'Code Hints', hk.codeHints) +
      chkBox('h-pe', 'Auto-Index on Edit', hk.postEditIndex) +
      '<label class="chk"><input type="checkbox" id="h-ho"' + (hnOn ? ' checked' : '') + ' onchange="syncRuleUiState()" /> Handoff Nudge</label>' +
      '<label id="r-hns-wrap" class="row" style="gap:6px;opacity:' + (hnOn ? '1' : '0.45') + '"><span class="muted">Interval (steps)</span><input id="r-hns" type="number" min="10" max="5000" style="width:88px"' + (hnOn ? '' : ' disabled') + ' value="' + esc(c.handoffNudgeSteps ?? 120) + '" /></label>' +
      '</div></div>' +
      (harness === 'opencode' ? (
        '<div style="padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06)">' +
        '<div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px">OpenCode Automatic Retrieval</div>' +
        '<div class="row">' +
        chkBox('oc-memory', 'Search memories on prompts (requires Session Brief)', oc.memories !== false) +
        chkBox('oc-search', 'Suggest symbols on searches (requires Code Hints)', oc.searches !== false) +
        '</div><p class="muted">The embedding provider receives prompt excerpts and recognized search terms for allowlisted projects.</p><div class="grid">' +
        [['briefChars','Brief characters',400], ['memoryChars','Memory characters',400],
         ['hintChars','Hint characters',320], ['timeoutMs','Timeout (ms)',1500]].map(([key,label,fallback]) =>
          '<label class="fld">'+label+'<input id="oc-'+key+'" type="number" min="50" max="'+(key==='timeoutMs'?5000:2000)+'" value="'+esc(oc[key]??fallback)+'" /></label>').join('') +
        '</div></div>'
      ) : '') +
      '</div>' +
      '<div class="row" style="margin-top:14px;justify-content:flex-end">' +
      '<button class="btn primary" onclick="saveConfig()">Save changes</button>' +
      '</div></div>';
    const save = el.querySelector('[onclick="saveConfig()"]').parentElement;
    save.classList.add('save-bar');
    el.append(save);
    settingsPage(state.settingsPage || 0);
  } else if (state.tab === 'allowlist') {
    const pol = ov.policy || { allow_file: '', rules: [], raw: '' };
    el.innerHTML =
      '<div class="card"><div class="card-title"><span>Add a folder</span><span class="mono muted">' + esc(pol.allow_file) + '</span></div>' +
      '<div class="row">' +
      '<input id="r-path" class="mono grow" placeholder="/path/to/workspace" />' +
      '<button class="btn primary" onclick="addRule(false)">Allow folder</button>' +
      '<button class="btn danger" onclick="addRule(true)">Exclude</button>' +
      '</div></div>' +
      '<div class="card"><div class="card-title"><span>Folder rules</span></div>' +
      (pol.rules.length ? pol.rules.map(r =>
        '<div class="rule"><div class="row"><span class="badge ' + esc(r.kind) + '">' + esc(r.kind) + '</span><span class="mono">' + esc(r.path) + '</span></div>' +
        '<button class="btn danger" onclick="removeRule(' + esc(JSON.stringify(r.raw)) + ')">Remove</button></div>'
      ).join('') : '<div class="muted">No rules yet. Add your workspace folder above.</div>') +
      '</div>' +
      '<div class="card"><div class="card-title"><span>Check access</span></div>' +
      '<div class="row"><input id="chk-path" class="mono grow" placeholder="/path/to/project" /><button class="btn" onclick="checkPath()">Check</button></div>' +
      '<div id="chk-out" style="margin-top:8px"></div></div>' +
      '<details class="analysis-card"><summary>Edit allow.txt</summary>' +
      '<textarea id="raw-allow" class="mono">' + esc(pol.raw) + '</textarea>' +
      '<div class="row" style="margin-top:8px;justify-content:flex-end"><button class="btn primary" onclick="saveRawAllow()">Save allow.txt</button></div></details>';
  } else if (state.tab === 'repos') {
    const repos = ov.repos || [];
    el.innerHTML =
      '<div class="row repo-search"><input class="grow" placeholder="Find a repository" aria-label="Find a repository" oninput="filterRepos(this.value)"><button class="btn primary" onclick="document.getElementById(&quot;add-index&quot;).toggleAttribute(&quot;hidden&quot;)">Index repository</button></div>'+
      '<div id="add-index" class="card" hidden><div class="row"><input id="idx-path" class="mono grow" placeholder="/path/to/project"><button class="btn primary" onclick="indexRepo()">Index now</button></div></div>'+
      repos.map(r=>{
        const id=esc(JSON.stringify(r.repo_id));
        return '<article class="card project"><div class="project-row"><div><h2>'+esc(r.repo_id.split('/').pop())+'</h2><span class="muted">'+esc(r.repo_id)+'</span></div>'+
          '<div class="project-counts"><span><b>'+fmtNum(r.code_chunks||0)+'</b> chunks</span><span><b>'+fmtNum(r.cached_files||0)+'</b> files</span>'+
          '<button class="btn" onclick="openRepoMemories('+id+')">'+fmtNum(r.team_memories||0)+' memories →</button></div></div>'+
          '<details><summary>Manage</summary><div class="row"><button class="btn" onclick="pruneHandoffs('+id+')">Prune handoffs</button>'+
          '<button class="btn warn" onclick="purgeRepo('+id+', true)">Purge chunks</button>'+
          '<button class="btn danger" onclick="purgeRepo('+id+', false)">Purge all</button></div></details></article>';
      }).join('') + '<p id="repo-empty" '+(repos.length?'hidden':'')+'>No repositories found.</p>';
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
      '<input class="grow" id="mem-query" placeholder="Search memories" value="' + esc(state.textFilter) + '" oninput="state.textFilter=this.value;const pos=this.selectionStart;renderPanel();const q=document.getElementById(&quot;mem-query&quot;);q.focus();q.setSelectionRange(pos,pos)" />' +
      '</div></div>' +
      '<div class="library-count">'+filtered.length+' memories</div><div class="library">'+
      (filtered.length ? filtered.map(m =>
        '<div class="mem"><div class="row" style="justify-content:space-between;margin-bottom:6px">' +
        '<div class="row"><span class="badge kind">' + esc(m.kind) + '</span><span class="mono muted">' + esc(m.created_at ? new Date(m.created_at).toLocaleDateString() : '') + '</span><span class="mono">' + esc(m.repo_id) + '</span></div>' +
        '<button class="btn danger" onclick="forgetMemory(' + esc(JSON.stringify(m.id)) + ')">Forget</button></div>' +
        '<div>' + esc(m.content) + '</div></div>'
      ).join('') : '<div class="muted">No active memories found.</div>')+'</div>';
  }
}

function filterRepos(value){
  const cards = [...document.querySelectorAll('.project')];
  cards.forEach(c=>c.hidden=!c.querySelector('.project-row').textContent.toLowerCase().includes(value.toLowerCase()));
  document.getElementById('repo-empty').hidden=cards.some(c=>!c.hidden);
}
function settingsPage(n) {
  state.settingsPage = n;
  document.querySelectorAll('.settings-nav button').forEach((b,i)=>b.classList.toggle('primary',i===n));
  document.querySelectorAll('#panel > .card').forEach((card,i)=>card.hidden = i!==n);
  document.querySelector('.save-bar').style.display = n ? 'flex' : 'none';
}
function chkBox(id, label, val, extraHtml = '') {
  return '<label class="chk"><input type="checkbox" id="' + id + '"' + (val ? ' checked' : '') + ' /> ' + esc(label) + (extraHtml || '') + '</label>';
}

function selectConfigHarness(val) {
  state.configHarness = val || 'antigravity';
  renderPills();
  renderPanel();
}

function syncRuleUiState() {
  const masterOn = Boolean(document.getElementById('r-enabled')?.checked);
  const pausedEl = document.getElementById('rules-paused');
  const bodyEl = document.getElementById('rules-body');
  if (pausedEl) pausedEl.style.display = masterOn ? 'none' : '';
  if (bodyEl) bodyEl.style.display = masterOn ? '' : 'none';

  const lfbOn = Boolean(document.getElementById('r-lfb')?.checked);
  const drbOn = Boolean(document.getElementById('r-drb')?.checked);
  const hnOn = Boolean(document.getElementById('h-ho')?.checked);

  const lfml = document.getElementById('r-lfml');
  const lfmlWrap = document.getElementById('r-lfml-wrap');
  if (lfml) lfml.disabled = !lfbOn;
  if (lfmlWrap) lfmlWrap.style.opacity = lfbOn ? '1' : '0.45';

  const dws = document.getElementById('r-dws');
  const dwsWrap = document.getElementById('r-dws-wrap');
  if (dws) dws.disabled = !drbOn;
  if (dwsWrap) dwsWrap.style.opacity = drbOn ? '1' : '0.45';

  const brg = document.getElementById('h-brg');
  const brgWrap = document.getElementById('h-brg-wrap');
  if (brg) brg.disabled = !lfbOn && !drbOn;
  if (brgWrap) brgWrap.style.opacity = (lfbOn || drbOn) ? '1' : '0.45';

  const hns = document.getElementById('r-hns');
  const hnsWrap = document.getElementById('r-hns-wrap');
  if (hns) hns.disabled = !hnOn;
  if (hnsWrap) hnsWrap.style.opacity = hnOn ? '1' : '0.45';
}

async function resetSessionOverrides(sessionKey) {
  try {
    await api('/session-overrides/reset', { method: 'POST', body: { sessionKey } });
    flash('Session reset to harness defaults.');
    await refreshAll();
  } catch (e) { flash(e.message, true); }
}

function selectPlatform(platform = '') {
  state.pinnedSession = '';
  state.selectedPlatform = platform;
  selectSession(platform ? 'latest' : '');
}

function selectSession(key) {
  state.pinnedSession = '';
  state.latest = !!state.selectedPlatform && key === 'latest';
  state.selectedSession = '';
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
    state.latest = false;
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
    const { harness, cfg: curCfg } = currentHarnessConfig();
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
      readGuard: rules.largeFileBlock || rules.duplicateReadBlock,
      bashReadGuard: document.getElementById('h-brg').checked,
      rtkRewrite: document.getElementById('h-rtk').checked,
      postEditIndex: document.getElementById('h-pe').checked,
      handoffNudge: document.getElementById('h-ho').checked,
    };
    const ocMem = document.getElementById('oc-memory');
    const opencodeRetrieval = ocMem ? {
      memories: ocMem.checked,
      searches: document.getElementById('oc-search').checked,
      ...Object.fromEntries(['briefChars','memoryChars','hintChars','timeoutMs'].map(key =>
        [key, Number(document.getElementById('oc-'+key).value)])),
    } : curCfg.opencodeRetrieval;

    await api('/config', {
      method: 'PUT',
      body: {
        platform: harness,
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
        ...(opencodeRetrieval ? { opencodeRetrieval } : {}),
        rules,
        hooks,
      },
    });
    flash('Configuration saved for ' + harness + '.');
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
const _q = new URLSearchParams(location.search);
const _initSession = (_q.get('session') || '').trim();
if (_initSession) state.pinnedSession = _initSession;
const _initTab = location.hash === '#graph' ? 'graph' : (_q.get('tab') || '').trim();
if (['live', 'graph', 'repos', 'memories', 'allowlist', 'config'].includes(_initTab)) {
  switchTab(_initTab);
  if (_initTab !== 'live') refreshAll();
} else {
  refreshAll();
}
</script>
</body>
</html>
`;
}
