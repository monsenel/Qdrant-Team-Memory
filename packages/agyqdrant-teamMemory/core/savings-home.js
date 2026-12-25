export function sessionPicker(tel, state, esc) {
  const latest = state.selectedPlatform && tel.latestSession;
  const time = latest && new Date(latest.lastEventAt);
  const when = time && Number.isFinite(time.getTime()) ?
    time.toLocaleString(undefined, {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}) : "";
  const label = "Latest session" + (when ? " · " + when : "");
  const total = state.selectedPlatform ? "Platform total" : "All sessions";
  return `<select aria-label="Session" onchange="selectSession(this.value)" ${latest ? "" : "disabled"}>
    <option value="">${total}</option>
    ${latest ? `<option value="latest" ${state.latest ? "selected" : ""}>${esc(label)}</option>` : ""}
  </select>`;
}

// The standalone dashboard embeds this function, so keep it browser-only.
export function savingsHome(tel, state, esc, fmtNum) {
  const sum = tel.summary || {};
  const net = sum.netTokensSavedEst ?? 0;
  const gross = sum.tokensSavedEst || 0;
  const overhead = sum.emittedContextTokensEst || 0;
  const methods = {
    rtk: ["Command compression","Shortened terminal output before it entered the chat.", "#9b8aff","M4 5h16v14H4z M8 9l3 3-3 3m5 0h4"],
    guard_large: ["Large file protection","Stopped oversized reads from filling the context window.", "#58d7ca","M6 3h8l4 4v14H6z M14 3v5h4M9 12h6m-6 4h4"],
    symbol_slice: ["Targeted code reads","Returned the relevant symbols or lines instead of entire files.", "#71aeff","M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"],
    hints: ["Memory & code hints","Reused short project notes and code references.", "#f0b777","M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"],
    guard_dup: ["Duplicate reads","Skipped repeated requests for unchanged content.", "#ef96bd","M9 8h11v13H9zM5 16H3V3h11v2"],
    other: ["Other savings","Additional savings recorded by Team Memory.", "#abb5c6","M4 12h16M12 4v16"]
  };
  const rows = (tel.savingsBreakdown || []).filter(r => r.tokens > 0).sort((a,b)=>b.tokens-a.tokens);
  const platforms = {codex:"Codex",opencode:"OpenCode",antigravity:"Antigravity",dsh:"DeepSeek",zcode:"ZCode",t3code:"T3 Code"};
  const options = (tel.platforms || []).filter(p=>p.platform && p.platform!=="unknown").map(p =>
    `<option value="${esc(p.platform)}" ${state.selectedPlatform===p.platform?'selected':''}>${esc(platforms[p.platform] || p.platform)}</option>`).join("");
  const reused = sum.crossPlatformMemories;
  const groups = sum.memoryPlatformGroups || [];
  const colors = {codex:"#74daca",antigravity:"#ac95ff",opencode:"#88baff",zcode:"#efaccc",t3code:"#fbbf24",dsh:"#7e9fff"};
  const countLabel = (n, singular, plural) => fmtNum(n) + " " + (n === 1 ? singular : plural);
  const scope = state.selectedPlatform ? (platforms[state.selectedPlatform] || state.selectedPlatform) +
    (state.latest ? " · Latest session" : " · All sessions") : "All platforms";
  const platformDots = peers => peers.map(p => `<span class="peer" style="--peer:${colors[p] || "#adb5cb"}">${esc(platforms[p] || p)}</span>`).join("");
  function reuseBody() {
    const peers = sum.sharingPlatforms || [...new Set(groups.flatMap(g => g.platforms))];
    const names = ids => new Intl.ListFormat("en").format(ids.map(id => platforms[id] || id));
    const headline = reused ? `<div class="sharing-total"><b>${fmtNum(reused)}</b> ${reused === 1 ? "memory" : "memories"} reused across platforms</div>` :
      `<div class="usage-note">${reused == null ? "New recalls will show which platforms share memories." : "No memories recalled on multiple platforms yet."}</div>`;
    const participants = platformDots(peers);
    const rows = groups.map(g => `<div class="sharing-row"><span>${esc(names(g.platforms))}</span><b>${fmtNum(g.count)}</b></div>`).join("");
    const missing = sum.untrackableRecalls || 0;
    const note = missing ? `<p>${countLabel(missing,"recall lacks","recalls lack")} tracking data and cannot establish sharing.</p>` : "";
    return `${headline}<div class="sharing-peers">${participants}</div>
      ${rows || note ? `<details class="reuse-groups"><summary>Sharing details</summary>${rows}
        <p>Each memory counts once, grouped by every platform that recalled it. The same memory can appear in many recalls.</p>${note}</details>` : ""}`;
  }
  const art = Array.from({length:70},(_,i)=>{
    const t=i/69;
    return `<path d="M-40 ${125+t*210} C155 ${315-t*360} 195 ${34+t*370} 382 ${122+t*55} S565 ${-92+t*350} 740 ${125+t*105}"/>`;
  }).join("");
  const ribbon = `<svg aria-hidden="true" class="ribbon" viewBox="0 0 680 280" preserveAspectRatio="none"><defs><linearGradient id="silk"><stop stop-color="#a88dff" stop-opacity="0"/><stop offset=".42" stop-color="#b49dff"/><stop offset=".74" stop-color="#88eeff"/><stop offset="1" stop-color="#9991ff"/></linearGradient></defs><g fill="none" stroke="url(#silk)" stroke-width=".85" opacity=".67">${art}</g></svg>`;
  const pct = n => gross ? 100*n/gross : 0;
  const band = rows.map(r=>`<span style="flex:${Number(r.tokens)};background:${(methods[r.key] || methods.other)[2]}"></span>`).join("");
  const list = rows.map(r=>{
    const [name,detail,color,path] = methods[r.key] || methods.other;
    return `<div class="method" style="--tone:${color}"><span class="glyph"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg></span>
      <div><b>${name}</b><small>${detail}</small></div><strong>${fmtNum(r.tokens)}</strong><span class="share">${pct(r.tokens)<0.1?'&lt;0.1':pct(r.tokens).toFixed(1)}%</span></div>`;
  }).join("");
  return `<main class="savings"><div class="s-head"><h1>Token savings</h1><div class="scopes">
    <select aria-label="Platform" onchange="selectPlatform(this.value)"><option value="">All platforms</option>${options}</select>
    ${sessionPicker(tel,state,esc)}</div></div>
    <section class="balance">${ribbon}<div class="balance-copy"><div class="net-label">${net<0?"Estimated extra tokens used":"Estimated net tokens saved"}</div>
    <div class="net">${fmtNum(Math.abs(net))}</div>
    <div class="equation"><span><b>${fmtNum(gross)}</b> avoided</span><span aria-hidden="true">−</span><span><b>${fmtNum(overhead)}</b> added for context</span></div></div></section>
    <div class="sharing-scope">${esc(scope)} · All repositories</div>
    <section class="usage-pair" aria-label="Graph and shared memory usage">
      <div class="usage-card graph-usage">
        <div class="usage-title"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="12" r="3"/><path d="M9 7l6 4M9 17l6-4"/></svg>
          <h2>Code graph</h2><span>${countLabel(sum.graphSearches, "graph hit", "graph hits")}</span></div>
        <div class="usage-body graph-stat">
          <div class="sharing-total" title="Each file represented in agent graph results counts once per checkout and session."><b>${fmtNum(sum.graphReadsSavedEst)}</b> estimated file ${sum.graphReadsSavedEst===1?"read":"reads"} avoided</div>
          <div class="sharing-peers">${platformDots(sum.graphPlatforms || [])}</div>
          <button type="button" onclick="switchTab('graph')">Explore graph <span aria-hidden="true">→</span></button>
        </div>
      </div>
      <div class="usage-card memory-usage">
        <div class="usage-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4"/></svg>
          <h2>Shared memory</h2><span title="Each search or brief that returned memories counts once.">${countLabel(sum.sharedMemoryUses, "recall", "recalls")}</span></div>
        <div class="usage-body">${reuseBody()}</div>
      </div>
    </section>
    <section class="methods"><div class="s-head"><h2>How you saved tokens</h2><span class="total">${fmtNum(gross)} gross tokens</span></div>
    ${rows.length?`<div class="band" aria-hidden="true">${band}</div>${list}`:'<p class="muted">Savings will appear here when Team Memory shortens output or avoids a read.</p>'}</section>
    <footer><span>Estimates from recorded activity</span><button onclick="switchTab('live')">View activity <span aria-hidden="true">→</span></button></footer></main>`;
}
