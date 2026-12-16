window.__ModuleLoader__.load({
  id: 'dshqdrant-teammemory',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require('react');
    const { createElement: h, useState, useEffect, useMemo, useCallback, useRef } = React;

    const NS = 'dshqdrantTeamMemory';
    const PANEL_ID = 'dshqdrant-teamMemory';
    const API_BASE = '/api/dshqdrant-teammemory';

    const DICT = {
      en: {
        nav: 'Team Memory',
        tab: 'Memory',
        settingsNav: 'dshqdrant-teamMemory',
        title: 'dshqdrant-teamMemory',
        subtitle: 'Live session token savings, Qdrant AST code index, allowlist rules, and memory inspector',
      },
      zh: {
        nav: 'Team Memory',
        tab: '记忆 Telemetry',
        settingsNav: 'dshqdrant-teamMemory',
        title: 'dshqdrant-teamMemory',
        subtitle: '实时会话 Token 节省统计、Qdrant AST 代码索引、允许目录规则与持久记忆管理',
      },
    };

    const CSS = `
.dqtm-root {
  color: var(--text-primary, #e9edf5);
  font-family: inherit;
  padding: 18px 22px 36px;
  max-width: 1260px;
  margin: 0 auto;
  box-sizing: border-box;
  font-size: 13px;
  line-height: 1.45;
}
.dqtm-root.dqtm-compact { padding: 8px 4px 20px; }
.dqtm-hero {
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
.dqtm-eyebrow { font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #9ec0ff; margin-bottom: 2px; }
.dqtm-title { font-size: 20px; font-weight: 700; margin: 0 0 2px; }
.dqtm-sub { color: var(--text-muted, rgba(255,255,255,0.62)); font-size: 12px; margin: 0; }
.dqtm-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dqtm-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.dqtm-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font-size: 12px; border: 1px solid var(--border-subtle, rgba(255,255,255,0.12)); background: var(--bg-surface, rgba(255,255,255,0.04)); }
.dqtm-dot { width: 7px; height: 7px; border-radius: 50%; background: #888; flex: none; }
.dqtm-dot.ok { background: #22c55e; box-shadow: 0 0 8px rgba(34,197,94,0.55); }
.dqtm-dot.warn { background: #f59e0b; }
.dqtm-dot.bad { background: #ef4444; }
.dqtm-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; margin-bottom: 14px; }
.dqtm-kpi { border: 1px solid var(--border-subtle, rgba(255,255,255,0.1)); background: var(--bg-surface, rgba(255,255,255,0.03)); border-radius: 11px; padding: 12px 15px; }
.dqtm-kpi-label { color: var(--text-muted, rgba(255,255,255,0.58)); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
.dqtm-kpi-val { font-size: 22px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
.dqtm-kpi-hint { font-size: 11px; color: var(--text-muted, rgba(255,255,255,0.55)); margin-top: 2px; }
.dqtm-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.12)); margin-bottom: 16px; flex-wrap: wrap; }
.dqtm-tab { background: transparent; border: none; border-bottom: 2px solid transparent; color: var(--text-muted, rgba(255,255,255,0.65)); padding: 8px 14px; font-size: 13px; font-weight: 500; cursor: pointer; }
.dqtm-tab.active { color: var(--text-primary, #fff); border-bottom-color: var(--accent-color, #4f8cff); }
.dqtm-grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; margin-bottom: 14px; }
.dqtm-card { border: 1px solid var(--border-subtle, rgba(255,255,255,0.1)); background: var(--bg-surface, rgba(255,255,255,0.03)); border-radius: 11px; padding: 14px 16px; margin-bottom: 14px; }
.dqtm-grid2 > .dqtm-card { margin-bottom: 0; }
.dqtm-card-title { font-size: 13px; font-weight: 600; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.dqtm-sess-bar { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; margin-bottom: 14px; }
.dqtm-sess-pill { display: inline-flex; align-items: center; gap: 7px; padding: 5px 11px; border-radius: 999px; background: var(--bg-surface, rgba(255,255,255,0.04)); border: 1px solid var(--border-subtle, rgba(255,255,255,0.12)); color: var(--text-muted, rgba(255,255,255,0.65)); cursor: pointer; font-size: 12px; }
.dqtm-sess-pill.active { background: rgba(79,140,255,0.18); border-color: rgba(79,140,255,0.5); color: #dce8ff; }
.dqtm-pbadge { font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 5px; text-transform: uppercase; background: rgba(255,255,255,0.08); }
.dqtm-pbadge.dsh { background: rgba(79,140,255,0.22); color: #93c5fd; }
.dqtm-pbadge.antigravity { background: rgba(168,85,247,0.22); color: #d8b4fe; }
.dqtm-pbadge.codex { background: rgba(34,197,94,0.22); color: #86efac; }
.dqtm-pbadge.opencode { background: rgba(249,115,22,0.22); color: #fdba74; }
.dqtm-pbadge.zcode { background: rgba(6,182,212,0.22); color: #67e8f9; }
.dqtm-bar-row { display: grid; grid-template-columns: 145px 1fr 90px; gap: 10px; align-items: center; margin-bottom: 8px; font-size: 12px; }
.dqtm-bar-track { height: 8px; background: rgba(255,255,255,0.07); border-radius: 99px; overflow: hidden; }
.dqtm-bar-fill { height: 100%; border-radius: 99px; background: linear-gradient(90deg, #4f8cff, #a855f7); }
.dqtm-split { display: grid; grid-template-columns: 1.25fr 1fr; gap: 12px; }
@media (max-width: 860px) { .dqtm-split { grid-template-columns: 1fr; } }
.dqtm-ev-list { max-height: 280px; overflow-y: auto; border: 1px solid var(--border-subtle, rgba(255,255,255,0.1)); border-radius: 8px; background: rgba(0,0,0,0.22); }
.dqtm-ev-row { display: grid; grid-template-columns: 62px 118px 1fr auto; gap: 8px; align-items: center; padding: 7px 10px; border-bottom: 1px solid rgba(255,255,255,0.05); cursor: pointer; font-size: 12px; }
.dqtm-ev-row:hover { background: rgba(255,255,255,0.04); }
.dqtm-ev-row.sel { background: rgba(79,140,255,0.16); }
.dqtm-inspector { border: 1px solid var(--border-subtle, rgba(255,255,255,0.1)); border-radius: 8px; background: rgba(0,0,0,0.22); padding: 12px; min-height: 180px; }
.dqtm-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; }
.dqtm-legend { flex: 1 1 180px; display: flex; flex-direction: column; gap: 7px; }
.dqtm-leg-item { display: flex; justify-content: space-between; align-items: center; font-size: 12px; }
.dqtm-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
.dqtm-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--text-muted, rgba(255,255,255,0.65)); }
.dqtm-input, .dqtm-select, .dqtm-textarea {
  background: var(--bg-input, rgba(0,0,0,0.25));
  color: var(--text-primary, #e6e8ec);
  border: 1px solid var(--border-subtle, rgba(255,255,255,0.16));
  border-radius: 7px; padding: 7px 10px; font-size: 13px; font-family: inherit; box-sizing: border-box;
}
.dqtm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; }
.dqtm-grow { flex: 1 1 240px; min-width: 170px; }
.dqtm-textarea { width: 100%; min-height: 110px; resize: vertical; }
.dqtm-btn {
  background: var(--bg-surface-hover, rgba(255,255,255,0.08));
  color: var(--text-primary, #e6e8ec);
  border: 1px solid var(--border-subtle, rgba(255,255,255,0.16));
  border-radius: 7px; padding: 6px 11px; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
}
.dqtm-btn:hover:not(:disabled) { background: rgba(255,255,255,0.14); }
.dqtm-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dqtm-btn.primary { background: rgba(79,140,255,0.22); border-color: rgba(79,140,255,0.48); color: #a7c6ff; }
.dqtm-btn.danger { background: rgba(239,68,68,0.16); border-color: rgba(239,68,68,0.4); color: #fca5a5; }
.dqtm-btn.warn { background: rgba(245,158,11,0.15); border-color: rgba(245,158,11,0.4); color: #fcd34d; }
.dqtm-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
.dqtm-badge.allow { background: rgba(34,197,94,0.18); color: #86efac; border: 1px solid rgba(34,197,94,0.35); }
.dqtm-badge.exclude { background: rgba(239,68,68,0.18); color: #fca5a5; border: 1px solid rgba(239,68,68,0.35); }
.dqtm-badge.kind { background: rgba(79,140,255,0.16); color: #93c5fd; border: 1px solid rgba(79,140,255,0.35); }
.dqtm-rule { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.08)); }
.dqtm-rule:last-child { border-bottom: none; }
.dqtm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.dqtm-table th { text-align: left; color: var(--text-muted, rgba(255,255,255,0.6)); font-weight: 500; padding: 8px 10px; border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.12)); }
.dqtm-table td { padding: 9px 10px; border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.07)); vertical-align: middle; }
.dqtm-num { text-align: right; font-variant-numeric: tabular-nums; }
.dqtm-mem { border: 1px solid var(--border-subtle, rgba(255,255,255,0.1)); background: var(--bg-surface, rgba(255,255,255,0.025)); border-radius: 9px; padding: 11px 14px; margin-bottom: 10px; }
.dqtm-banner { padding: 9px 12px; border-radius: 8px; margin-bottom: 14px; font-size: 12px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.dqtm-banner.ok { background: rgba(34,197,94,0.15); border: 1px solid rgba(34,197,94,0.35); color: #bbf7d0; }
.dqtm-banner.err { background: rgba(239,68,68,0.16); border: 1px solid rgba(239,68,68,0.4); color: #fecaca; }
.dqtm-muted { color: var(--text-muted, rgba(255,255,255,0.58)); }
.dqtm-chk { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
.dqtm-header-pill {
  display: inline-flex; align-items: center; gap: 6px;
  height: 26px; padding: 0 10px; border-radius: 999px;
  background: rgba(34,197,94,0.14); border: 1px solid rgba(34,197,94,0.34);
  color: #bbf7d0; font-size: 12px; font-weight: 500;
  font-variant-numeric: tabular-nums; cursor: pointer; white-space: nowrap;
}
.dqtm-header-pill:hover { background: rgba(34,197,94,0.24); border-color: rgba(34,197,94,0.52); }
.dqtm-savings-hero {
  background: linear-gradient(135deg, rgba(34,197,94,0.12), rgba(79,140,255,0.09) 60%, rgba(6,182,212,0.07));
  border: 1px solid rgba(34,197,94,0.28);
  border-radius: 12px; padding: 14px 16px; margin-bottom: 14px;
}
.dqtm-savings-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 14px; margin-bottom: 12px; }
.dqtm-savings-big { font-size: 28px; font-weight: 800; color: #86efac; font-variant-numeric: tabular-nums; line-height: 1.1; }
.dqtm-savings-sub { display: flex; flex-wrap: wrap; gap: 16px; font-size: 12px; color: var(--text-muted, rgba(255,255,255,0.62)); }
.dqtm-stack-bar { height: 11px; border-radius: 999px; background: rgba(255,255,255,0.07); overflow: hidden; display: flex; gap: 1px; }
.dqtm-stack-seg { height: 100%; transition: width 0.25s ease; }
.dqtm-stack-leg { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 9px; font-size: 11px; color: var(--text-muted, rgba(255,255,255,0.62)); }
`;

    function fmtNum(n) {
      return Number(n || 0).toLocaleString();
    }

    function fmtTok(n) {
      const v = Number(n || 0);
      return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v);
    }

    async function apiCall(path, opts = {}) {
      const init = {
        method: opts.method || 'GET',
        credentials: 'same-origin',
        headers: { ...(opts.headers || {}) },
      };
      if (opts.body !== undefined) {
        init.body = JSON.stringify(opts.body);
        init.headers['content-type'] = 'application/json';
      }
      const resp = await fetch(`${API_BASE}${path}`, init);
      const txt = await resp.text();
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch { data = { raw: txt }; }
      if (!resp.ok) throw new Error(data?.detail || data?.error || `HTTP ${resp.status}`);
      return data;
    }

    function PluginIcon({ size = 16 }) {
      return h(
        'svg',
        {
          width: size, height: size, viewBox: '0 0 24 24',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
          strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
        },
        h('ellipse', { cx: 12, cy: 5, rx: 8, ry: 3 }),
        h('path', { d: 'M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5' }),
        h('path', { d: 'M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6' })
      );
    }

    function Pill({ label, state }) {
      return h('span', { className: 'dqtm-pill' }, h('span', { className: `dqtm-dot ${state}` }), h('span', null, label));
    }

    function DonutChart({ breakdown = [] }) {
      const total = breakdown.reduce((a, b) => a + (b.tokens || 0), 0);
      const size = 152;
      const r = 56;
      const cx = 76;
      const cy = 76;
      const circ = 2 * Math.PI * r;
      let offset = 0;

      const circles = [
        h('circle', {
          key: 'bg', cx, cy, r, fill: 'none', stroke: 'rgba(255,255,255,0.07)', strokeWidth: 18,
        }),
      ];

      if (total > 0) {
        for (const item of breakdown) {
          if (!item.tokens) continue;
          const len = (item.tokens / total) * circ;
          const curOffset = offset;
          offset += len;
          circles.push(
            h(
              'circle',
              {
                key: item.key,
                cx,
                cy,
                r,
                fill: 'none',
                stroke: item.color,
                strokeWidth: 18,
                strokeDasharray: `${len.toFixed(2)} ${circ.toFixed(2)}`,
                strokeDashoffset: (-curOffset).toFixed(2),
                transform: `rotate(-90 ${cx} ${cy})`,
              },
              h('title', null, `${item.label}: ${fmtNum(item.tokens)} tok`)
            )
          );
        }
      }

      return h(
        'div',
        { className: 'dqtm-donut-wrap' },
        h(
          'svg',
          { width: size, height: size, viewBox: `0 0 ${size} ${size}` },
          ...circles,
          h('text', { x: cx, y: cy - 3, textAnchor: 'middle', fill: '#e9edf5', fontSize: 18, fontWeight: 700 }, fmtTok(total)),
          h('text', { x: cx, y: cy + 14, textAnchor: 'middle', fill: '#8f98ad', fontSize: 10 }, 'EST. SAVED')
        ),
        h(
          'div',
          { className: 'dqtm-legend' },
          breakdown.map((b) => {
            const pct = total ? Math.round((b.tokens / total) * 100) : 0;
            return h(
              'div',
              { key: b.key, className: 'dqtm-leg-item' },
              h('span', { className: 'dqtm-row', style: { gap: '6px' } }, h('span', { className: 'dqtm-dot', style: { background: b.color } }), h('span', null, b.label)),
              h('span', { className: 'dqtm-mono dqtm-muted' }, `${fmtTok(b.tokens)} (${pct}%)`)
            );
          })
        )
      );
    }

    function TimelineChart({ buckets = [] }) {
      const w = 460;
      const height = 155;
      const padL = 32;
      const padB = 22;
      const padT = 12;
      const padR = 10;
      const innerW = w - padL - padR;
      const innerH = height - padT - padB;
      const list = buckets.length ? buckets : Array.from({ length: 12 }, (_, i) => ({ label: `#${i + 1}`, events: 0, tokensSaved: 0 }));
      const maxEv = Math.max(1, ...list.map((b) => b.events || 0));
      const maxTok = Math.max(1, ...list.map((b) => b.tokensSaved || 0));
      const bw = innerW / list.length;

      let dPath = '';
      const bars = [];
      const xLabels = [];

      list.forEach((b, i) => {
        const x = padL + i * bw + 3;
        const barW = Math.max(6, bw - 6);
        const bh = (b.events / maxEv) * innerH;
        const y = padT + innerH - bh;
        bars.push(
          h(
            'rect',
            {
              key: `bar-${i}`,
              x: x.toFixed(1),
              y: y.toFixed(1),
              width: barW.toFixed(1),
              height: bh.toFixed(1),
              rx: 3,
              fill: 'rgba(79,140,255,0.45)',
            },
            h('title', null, `${b.label}: ${b.events} events, ${fmtNum(b.tokensSaved)} tok saved`)
          )
        );
        const lx = padL + i * bw + bw / 2;
        const ly = padT + innerH - (b.tokensSaved / maxTok) * innerH;
        dPath += `${i === 0 ? 'M' : 'L'}${lx.toFixed(1)},${ly.toFixed(1)} `;
        if (i % 2 === 0 || list.length <= 8) {
          xLabels.push(
            h('text', { key: `lbl-${i}`, x: lx.toFixed(1), y: height - 5, textAnchor: 'middle', fill: '#8f98ad', fontSize: 9 }, b.label)
          );
        }
      });

      return h(
        'div',
        null,
        h(
          'svg',
          { width: '100%', viewBox: `0 0 ${w} ${height}`, style: { display: 'block' } },
          h('line', { x1: padL, y1: padT + innerH, x2: w - padR, y2: padT + innerH, stroke: 'rgba(255,255,255,0.12)' }),
          ...bars,
          h('path', { d: dPath, fill: 'none', stroke: '#22c55e', strokeWidth: 2 }),
          ...xLabels,
          h('text', { x: 4, y: padT + 8, fill: '#8f98ad', fontSize: 9 }, maxEv)
        ),
        h(
          'div',
          { className: 'dqtm-row dqtm-muted', style: { fontSize: '11px', marginTop: '4px' } },
          h('span', { className: 'dqtm-row', style: { gap: '4px' } }, h('span', { className: 'dqtm-dot', style: { background: '#4f8cff' } }), 'Event volume'),
          h('span', { className: 'dqtm-row', style: { gap: '4px' } }, h('span', { className: 'dqtm-dot', style: { background: '#22c55e' } }), 'Tokens saved trend')
        )
      );
    }

    function StackedSavingsBar({ breakdown = [], total = 0 }) {
      if (!total || total <= 0) {
        return h(
          'div',
          null,
          h('div', { className: 'dqtm-stack-bar' }),
          h('div', { className: 'dqtm-muted', style: { fontSize: '11px', marginTop: '7px' } }, 'Use MCP tools or hooks to start tracking savings')
        );
      }
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'dqtm-stack-bar' },
          breakdown
            .filter((b) => (b.tokens || 0) > 0)
            .map((b) => {
              const pct = Math.max(1, (b.tokens / total) * 100);
              return h('div', {
                key: b.key,
                className: 'dqtm-stack-seg',
                style: { width: `${pct.toFixed(2)}%`, background: b.color },
                title: `${b.label}: ${fmtNum(b.tokens)} tok (${Math.round(pct)}%)`,
              });
            })
        ),
        h(
          'div',
          { className: 'dqtm-stack-leg' },
          breakdown.map((b) => {
            const pct = Math.round(((b.tokens || 0) / total) * 100);
            return h(
              'span',
              { key: b.key, className: 'dqtm-row', style: { gap: '5px' } },
              h('span', { className: 'dqtm-dot', style: { background: b.color } }),
              h('span', null, b.label),
              h('span', { className: 'dqtm-mono' }, `${fmtTok(b.tokens || 0)} (${pct}%)`)
            );
          })
        )
      );
    }

    function HeaderSavingsPill({ sessionId = '', openView }) {
      const [data, setData] = useState(null);

      useEffect(() => {
        let alive = true;
        async function poll() {
          try {
            const q = sessionId ? `?session_id=${encodeURIComponent(`dsh:${sessionId}`)}&limit=1` : '?limit=1';
            const res = await apiCall(`/telemetry${q}`);
            if (alive) setData(res);
          } catch {
            // Silent fail in header pill
          }
        }
        poll();
        const id = setInterval(poll, 5000);
        return () => {
          alive = false;
          clearInterval(id);
        };
      }, [sessionId]);

      const sessTok = data?.currentSession?.tokensSavedEst || 0;
      const totalTok = data?.lifetime?.tokensSavedEst || 0;
      const label =
        sessTok > 0
          ? `Saved ${fmtTok(sessTok)} tok`
          : totalTok > 0
            ? `Saved ${fmtTok(totalTok)} total`
            : 'Memory · 0 tok saved';
      const tip = `Team Memory savings — This session: ${fmtNum(sessTok)} tok · All sessions: ${fmtNum(totalTok)} tok. Click to open Memory tab.`;

      return h(
        'button',
        {
          type: 'button',
          className: 'dqtm-header-pill',
          title: tip,
          onClick: () => openView?.(PANEL_ID),
        },
        h('span', { className: 'dqtm-dot ok' }),
        h('span', null, label)
      );
    }

    function App({ compact = false, defaultTab = '', currentDshSessionId = '' }) {
      const currentSessionKey = currentDshSessionId ? `dsh:${currentDshSessionId}` : '';
      const [overview, setOverview] = useState(null);
      const [telemetry, setTelemetry] = useState(null);
      const [cfgForm, setCfgForm] = useState(null);
      const [configScope, setConfigScope] = useState('');
      const [qsMaxLines, setQsMaxLines] = useState('400');
      const cfgDirtyRef = useRef(false);
      const updateCfgForm = useCallback((next) => {
        cfgDirtyRef.current = true;
        setCfgForm(next);
      }, []);

      const effectiveForScope = useCallback((ov, scopeKey) => {
        const g = ov?.config || {};
        const rec = scopeKey ? (ov?.sessionOverrides || {})[scopeKey] : null;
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
      }, []);
      const [tab, setTab] = useState(defaultTab || 'live');
      const [tabInit, setTabInit] = useState(Boolean(defaultTab));
      const [selectedSession, setSelectedSession] = useState('');
      const [sessionUserPicked, setSessionUserPicked] = useState(false);
      const [autoRefresh, setAutoRefresh] = useState(true);
      const [evFilter, setEvFilter] = useState('all');
      const [selectedEv, setSelectedEv] = useState(null);
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState(null);
      const [qdrantTestMsg, setQdrantTestMsg] = useState('');

      const [rulePath, setRulePath] = useState('');
      const [checkPath, setCheckPath] = useState('');
      const [checkRes, setCheckRes] = useState(null);
      const [showRaw, setShowRaw] = useState(false);
      const [rawText, setRawText] = useState('');

      const [indexPath, setIndexPath] = useState('');

      const [memories, setMemories] = useState([]);
      const [repoFilter, setRepoFilter] = useState('');
      const [kindFilter, setKindFilter] = useState('');
      const [textFilter, setTextFilter] = useState('');
      const [showNewMem, setShowNewMem] = useState(false);
      const [newMemRepo, setNewMemRepo] = useState('');
      const [newMemKind, setNewMemKind] = useState('decision');
      const [newMemContent, setNewMemContent] = useState('');

      const flashOk = useCallback((msg) => setNotice({ type: 'ok', msg }), []);
      const flashErr = useCallback((e) => setNotice({ type: 'err', msg: String(e?.message || e) }), []);

      useEffect(() => {
        setSessionUserPicked(false);
        setSelectedSession('');
        setSelectedEv(null);
      }, [currentSessionKey]);

      const loadAll = useCallback(async (silent = false) => {
        try {
          const q = selectedSession ? `?session_id=${encodeURIComponent(selectedSession)}` : '';
          const [ov, tel] = await Promise.all([apiCall('/overview'), apiCall(`/telemetry${q}`)]);
          setOverview(ov);
          setTelemetry(tel);
          if (!sessionUserPicked && currentSessionKey && selectedSession !== currentSessionKey) {
            const hasCur = (tel?.sessions || []).some((s) => s.key === currentSessionKey || s.sessionId === currentSessionKey);
            if (hasCur) setSelectedSession(currentSessionKey);
          }
          if (!silent && !cfgDirtyRef.current) {
            setCfgForm(effectiveForScope(ov, configScope).cfg);
          } else {
            setCfgForm((prev) => prev || effectiveForScope(ov, configScope).cfg);
          }
          setRawText(ov?.policy?.raw || '');
          if (!tabInit) {
            setTabInit(true);
            setTab(ov?.health?.qdrant?.ok ? 'live' : 'config');
          }
        } catch (err) {
          if (!silent) flashErr(err);
        }
      }, [selectedSession, sessionUserPicked, currentSessionKey, flashErr, tabInit, configScope, effectiveForScope]);

      useEffect(() => {
        if (!overview || !selectedSession) return;
        const eff = effectiveForScope(overview, selectedSession).cfg;
        setQsMaxLines(String(eff?.rules?.largeFileMaxLines ?? 400));
      }, [overview, selectedSession, effectiveForScope]);

      const loadMemories = useCallback(async (rid = repoFilter) => {
        try {
          const q = rid ? `?repo_id=${encodeURIComponent(rid)}` : '';
          const res = await apiCall(`/memories${q}`);
          setMemories(res?.memories || []);
        } catch (err) {
          flashErr(err);
        }
      }, [repoFilter, flashErr]);

      useEffect(() => { loadAll(); }, [loadAll]);
      useEffect(() => { if (tab === 'memories') loadMemories(repoFilter); }, [tab, repoFilter, loadMemories]);

      useEffect(() => {
        if (!autoRefresh || tab !== 'live') return undefined;
        const id = setInterval(() => { loadAll(true); }, 5000);
        return () => clearInterval(id);
      }, [autoRefresh, tab, loadAll]);

      const repos = overview?.repos || [];
      const rules = overview?.policy?.rules || [];
      const qdrantOk = overview?.health?.qdrant?.ok === true;
      const emb = overview?.health?.embedder || {};
      const hooksObj = overview?.config?.hooks || {};
      const totalHooksCount = Math.max(1, Object.keys(hooksObj).length);
      const activeHooksCount = Object.values(hooksObj).filter(Boolean).length;
      const rulesEnabledGlobal = overview?.config?.rules?.enabled !== false;
      const maxReadLabel = overview?.config?.rules?.largeFileBlock === false
        ? 'Off'
        : `${overview?.config?.rules?.largeFileMaxLines || 400}L`;
      const knownSessions = overview?.knownSessions || [];
      const sessOverridesMap = overview?.sessionOverrides || {};
      const selSessScope = selectedSession ? effectiveForScope(overview, selectedSession) : null;
      const cfgScopeData = effectiveForScope(overview, configScope);

      const telSummary = telemetry?.summary || {};
      const lifetime = telemetry?.lifetime || {};
      const sessions = telemetry?.sessions || [];
      const curSessionObj = currentSessionKey ? sessions.find((s) => s.key === currentSessionKey) : null;
      const platEntries = Object.entries(lifetime.byPlatform || {});
      const opStats = telemetry?.opStats || [];
      const maxOp = Math.max(1, ...opStats.map((o) => o.count || 0));
      const maxChunks = Math.max(1, ...repos.map((r) => r.code_chunks || 0));

      const filteredEvents = useMemo(() => {
        const list = telemetry?.recentEvents || [];
        return list.filter((ev) => {
          if (evFilter === 'guards') return ev.event.startsWith('read_guard') || ev.event.startsWith('bash_read_guard') || ev.event === 'rtk_rewrite' || ev.event === 'rtk_compress';
          if (evFilter === 'search') return ev.event === 'search_code' || ev.event === 'code_hints' || ev.event === 'get_symbol';
          if (evFilter === 'memory') return ev.event.includes('memory') || ev.event === 'session_start' || ev.event === 'get_repo_context';
          if (evFilter === 'index') return ev.event.startsWith('index_');
          return true;
        });
      }, [telemetry, evFilter]);

      const activeEv = selectedEv || filteredEvents[0] || null;

      async function handleTestQdrant() {
        if (!cfgForm) return;
        setQdrantTestMsg('Testing...');
        try {
          const r = await apiCall('/test-qdrant', {
            method: 'POST',
            body: { qdrantUrl: cfgForm.qdrantUrl, qdrantApiKey: cfgForm.qdrantApiKey },
          });
          setQdrantTestMsg(r.ok ? `Connected (${(r.qdrant?.collections || []).length} collections)` : `Failed: ${r.qdrant?.error || 'unreachable'}`);
        } catch (e) { setQdrantTestMsg(`Error: ${e.message}`); }
      }

      function handleSelectConfigScope(nextScope) {
        setConfigScope(nextScope || '');
        cfgDirtyRef.current = false;
        setCfgForm(effectiveForScope(overview, nextScope || '').cfg);
      }

      async function handleQuickSessionRule(sessionKey, patch) {
        setBusy(true);
        try {
          await apiCall('/session-overrides', { method: 'PUT', body: { sessionKey, overrides: patch } });
          flashOk('Updated session rules.');
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleApplyQuickMaxLines(sessionKey) {
        const val = Math.trunc(Number(qsMaxLines || 0));
        if (!Number.isFinite(val) || val < 1 || val > 100000) {
          flashErr(new Error('Max lines must be between 1 and 100000.'));
          return;
        }
        await handleQuickSessionRule(sessionKey, { rules: { largeFileBlock: true, largeFileMaxLines: val } });
      }

      async function handleResetSessionOverrides(sessionKey) {
        setBusy(true);
        try {
          await apiCall('/session-overrides/reset', { method: 'POST', body: { sessionKey } });
          cfgDirtyRef.current = false;
          flashOk('Session reset to global defaults.');
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleSaveConfig(e) {
        e?.preventDefault();
        if (!cfgForm) return;
        setBusy(true);
        try {
          if (configScope) {
            const g = overview?.config || {};
            const ovPatch = {};
            const hns = Number(cfgForm.handoffNudgeSteps || 120);
            if (hns !== (g.handoffNudgeSteps ?? 120)) ovPatch.handoffNudgeSteps = hns;
            const rDiff = {};
            for (const [k, v] of Object.entries(cfgForm.rules || {})) {
              if (v !== (g.rules || {})[k]) rDiff[k] = v;
            }
            if (Object.keys(rDiff).length) ovPatch.rules = rDiff;
            const hDiff = {};
            for (const [k, v] of Object.entries(cfgForm.hooks || {})) {
              if (Boolean(v) !== Boolean((g.hooks || {})[k])) hDiff[k] = Boolean(v);
            }
            if (Object.keys(hDiff).length) ovPatch.hooks = hDiff;
            await apiCall('/session-overrides', {
              method: 'PUT',
              body: { sessionKey: configScope, overrides: ovPatch, replace: true },
            });
            cfgDirtyRef.current = false;
            flashOk(Object.keys(ovPatch).length ? 'Session overrides saved.' : 'Session matches global defaults (overrides cleared).');
            await loadAll();
            return;
          }
          const saved = await apiCall('/config', { method: 'PUT', body: cfgForm });
          cfgDirtyRef.current = false;
          setCfgForm(saved.config);
          flashOk('Configuration saved. Hooks & tools now use your updated settings.');
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleResetTelemetry() {
        if (typeof window !== 'undefined' && !window.confirm('Clear all recorded session telemetry events?')) return;
        setBusy(true);
        try {
          await apiCall('/telemetry/clear', { method: 'POST', body: {} });
          setSelectedEv(null);
          flashOk('Session telemetry stats cleared.');
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleAddRule(exclude) {
        if (!rulePath.trim()) return;
        setBusy(true);
        try {
          const policy = await apiCall('/policy/rule', { method: 'POST', body: { path: rulePath.trim(), exclude } });
          setOverview((p) => (p ? { ...p, policy } : p));
          setRawText(policy.raw || '');
          setRulePath('');
          flashOk(`${exclude ? 'Excluded' : 'Allowed'} folder added`);
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleRemoveRule(entry) {
        setBusy(true);
        try {
          const policy = await apiCall('/policy/remove', { method: 'POST', body: { entry } });
          setOverview((p) => (p ? { ...p, policy } : p));
          setRawText(policy.raw || '');
          flashOk(`Removed: ${entry}`);
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleCheckPath(e) {
        e?.preventDefault();
        if (!checkPath.trim()) return;
        try {
          const r = await apiCall('/policy/check', { method: 'POST', body: { path: checkPath.trim() } });
          setCheckRes(r);
        } catch (err) { flashErr(err); }
      }

      async function handleSaveRaw() {
        setBusy(true);
        try {
          const policy = await apiCall('/policy', { method: 'PUT', body: { raw: rawText } });
          setOverview((p) => (p ? { ...p, policy } : p));
          flashOk('Saved allow.txt');
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleIndexRepo(e) {
        e?.preventDefault();
        if (!indexPath.trim()) return;
        setBusy(true);
        try {
          const r = await apiCall('/repos/index', { method: 'POST', body: { repo_path: indexPath.trim() } });
          if (r?.skipped) flashErr(`Skipped (${r.reason || 'blocked'})`);
          else if (r?.unavailable) flashErr(r.detail || r.message || 'Qdrant unavailable');
          else {
            flashOk(`Indexed ${r?.files_indexed ?? 0} files (${r?.chunks_upserted ?? 0} chunks)`);
            setIndexPath('');
          }
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handlePrune(rid) {
        setBusy(true);
        try {
          const r = await apiCall('/memories/prune-handoffs', { method: 'POST', body: { repo_id: rid, keep: 3 } });
          flashOk(`Kept ${r.kept}, deactivated ${r.deactivated}`);
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handlePurge(rid, keepMemories) {
        if (typeof window !== 'undefined' && !window.confirm(keepMemories ? `Purge code chunks for ${rid}?` : `Purge ALL data for ${rid}?`)) return;
        setBusy(true);
        try {
          await apiCall('/repos/purge', { method: 'POST', body: { repo_id: rid, keep_memories: keepMemories } });
          flashOk(`Purged ${rid}`);
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleForget(id) {
        setBusy(true);
        try {
          await apiCall(`/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
          setMemories((prev) => prev.filter((m) => m.id !== id));
          flashOk(`Deleted ${id.slice(0, 8)}`);
          await loadAll();
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleSaveMemory(e) {
        e?.preventDefault();
        if (!newMemRepo.trim() || !newMemContent.trim()) return;
        setBusy(true);
        try {
          const r = await apiCall('/memories', {
            method: 'POST',
            body: { repo_path: newMemRepo.trim(), kind: newMemKind, content: newMemContent.trim() },
          });
          if (r?.unavailable || r?.saved === false) {
            flashErr(r.detail || r.message || 'Failed to save memory (Qdrant unavailable)');
            return;
          }
          setNewMemContent('');
          setShowNewMem(false);
          flashOk('Memory saved');
          await loadAll();
          await loadMemories(repoFilter);
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      async function handleUnloadVram() {
        setBusy(true);
        try {
          const r = await apiCall('/ollama/unload', { method: 'POST', body: {} });
          if (r?.ok) flashOk(`Unloaded ${r.model} from VRAM`);
          else flashErr(r?.error || 'Unload failed');
        } catch (err) { flashErr(err); }
        finally { setBusy(false); }
      }

      const filteredMemories = useMemo(() => {
        const needle = textFilter.trim().toLowerCase();
        return memories.filter((m) => {
          if (kindFilter && m.kind !== kindFilter) return false;
          if (!needle) return true;
          return String(m.content || '').toLowerCase().includes(needle) || String(m.repo_id || '').toLowerCase().includes(needle);
        });
      }, [memories, kindFilter, textFilter]);

      return h(
        'div',
        { className: `dqtm-root${compact ? ' dqtm-compact' : ''}` },
        h(
          'div',
          { className: 'dqtm-hero' },
          h(
            'div',
            null,
            h('div', { className: 'dqtm-eyebrow' }, 'Qdrant Team Memory · Live Analytics & Control'),
            h('h2', { className: 'dqtm-title' }, DICT.en.title),
            h('p', { className: 'dqtm-sub' }, DICT.en.subtitle)
          ),
          h(
            'div',
            { className: 'dqtm-row' },
            h(
              'label',
              { className: 'dqtm-chk' },
              h('input', { type: 'checkbox', checked: autoRefresh, onChange: (e) => setAutoRefresh(e.target.checked) }),
              'Auto-refresh (5s)'
            ),
            h('button', { className: 'dqtm-btn', onClick: () => loadAll(false), disabled: busy }, 'Refresh'),
            h('button', { className: 'dqtm-btn warn', onClick: handleUnloadVram, disabled: busy }, 'Free VRAM'),
            h('button', { className: 'dqtm-btn primary', onClick: () => setTab('config') }, 'Configure')
          )
        ),

        h(
          'div',
          { className: 'dqtm-pills' },
          h(Pill, { label: `Qdrant: ${overview?.config?.qdrantUrl || '...'} (${qdrantOk ? 'Connected' : 'Offline'})`, state: qdrantOk ? 'ok' : 'bad' }),
          h(Pill, { label: `Embedder: ${emb.activeProvider || emb.provider || 'auto'} (${emb.model || '...'})`, state: emb.ok ? 'ok' : 'warn' }),
          h(Pill, { label: rulesEnabledGlobal ? `Hooks: ${activeHooksCount} / ${totalHooksCount} · Max Read: ${maxReadLabel}` : 'Rules: Paused globally', state: rulesEnabledGlobal ? 'ok' : 'bad' }),
          Object.keys(sessOverridesMap).length ? h(Pill, { label: `${Object.keys(sessOverridesMap).length} session override${Object.keys(sessOverridesMap).length === 1 ? '' : 's'}`, state: 'warn' }) : null,
          h(Pill, { label: `Tracked Sessions: ${Math.max(sessions.length, knownSessions.length)}`, state: 'ok' })
        ),

        overview && !qdrantOk
          ? h('div', { className: 'dqtm-banner err' }, h('span', null, `Qdrant unreachable (${overview?.health?.qdrant?.error || 'offline'}). Set your Qdrant URL in Configuration.`))
          : null,

        notice
          ? h('div', { className: `dqtm-banner ${notice.type === 'ok' ? 'ok' : 'err'}` }, h('span', null, notice.msg), h('button', { className: 'dqtm-btn', onClick: () => setNotice(null) }, 'Dismiss'))
          : null,

        h(
          'div',
          { className: 'dqtm-tabs' },
          h('button', { className: `dqtm-tab${tab === 'live' ? ' active' : ''}`, onClick: () => setTab('live') }, 'Live Session'),
          h('button', { className: `dqtm-tab${tab === 'config' ? ' active' : ''}`, onClick: () => setTab('config') }, 'Configuration'),
          h('button', { className: `dqtm-tab${tab === 'allowlist' ? ' active' : ''}`, onClick: () => setTab('allowlist') }, `Allowlist (${rules.length})`),
          h('button', { className: `dqtm-tab${tab === 'repos' ? ' active' : ''}`, onClick: () => setTab('repos') }, `Repositories (${repos.length})`),
          h('button', { className: `dqtm-tab${tab === 'memories' ? ' active' : ''}`, onClick: () => setTab('memories') }, `Memories (${repos.reduce((a, r) => a + (r.team_memories || 0), 0)})`)
        ),

        tab === 'live'
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'dqtm-sess-bar' },
                h(
                  'button',
                  {
                    className: `dqtm-sess-pill${selectedSession === '' ? ' active' : ''}`,
                    onClick: () => {
                      setSessionUserPicked(true);
                      setSelectedSession('');
                      setSelectedEv(null);
                    },
                  },
                  `All Sessions (${sessions.length})`
                ),
                currentSessionKey
                  ? h(
                      'button',
                      {
                        className: `dqtm-sess-pill${selectedSession === currentSessionKey ? ' active' : ''}`,
                        onClick: () => {
                          setSessionUserPicked(true);
                          setSelectedSession(currentSessionKey);
                          setSelectedEv(null);
                        },
                      },
                      h('span', { className: `dqtm-dot ${curSessionObj ? 'ok' : 'warn'}` }),
                      h('span', { className: 'dqtm-pbadge dsh' }, 'This Chat'),
                      h('span', { className: 'dqtm-mono' }, `${fmtTok(curSessionObj?.tokensSavedEst || 0)} tok`)
                    )
                  : null,
                (knownSessions.length ? knownSessions : sessions).slice(0, 8).map((s) =>
                  h(
                    'button',
                    {
                      key: s.key,
                      className: `dqtm-sess-pill${selectedSession === s.key || selectedSession === s.sessionId ? ' active' : ''}`,
                      onClick: () => {
                        setSessionUserPicked(true);
                        setSelectedSession(s.key);
                        setSelectedEv(null);
                      },
                    },
                    h('span', { className: `dqtm-dot ${s.active ? 'ok' : 'warn'}` }),
                    h('span', { className: `dqtm-pbadge ${s.platform}` }, s.platform),
                    h('span', { className: 'dqtm-mono' }, String(s.sessionId).slice(0, 12)),
                    h('span', { className: 'dqtm-muted' }, `· ${fmtTok(s.tokensSavedEst)} saved${s.hasOverrides ? ' · custom' : ''}`)
                  )
                ),
                h('button', { className: 'dqtm-btn', style: { marginLeft: 'auto' }, onClick: handleResetTelemetry, disabled: busy }, 'Reset Stats')
              ),

              selectedSession && selSessScope
                ? h(
                    'div',
                    { className: 'dqtm-card' },
                    h(
                      'div',
                      { className: 'dqtm-card-title' },
                      h('span', null, `Session Rules (Quick Overrides) · ${selectedSession}`),
                      h('span', { className: `dqtm-badge ${selSessScope.hasOverrides ? 'kind' : 'allow'}` }, selSessScope.hasOverrides ? 'Custom Session Rules' : 'Using Global Defaults')
                    ),
                    h(
                      'div',
                      { className: 'dqtm-row' },
                      h('label', { className: 'dqtm-chk' }, h('input', { type: 'checkbox', checked: selSessScope.cfg?.rules?.enabled !== false, onChange: (e) => handleQuickSessionRule(selectedSession, { rules: { enabled: e.target.checked } }) }), 'Rules Active'),
                      h('label', { className: 'dqtm-chk' }, h('input', { type: 'checkbox', checked: Boolean(selSessScope.cfg?.hooks?.rtkRewrite), onChange: (e) => handleQuickSessionRule(selectedSession, { hooks: { rtkRewrite: e.target.checked } }) }), 'RTK / Compression'),
                      h('label', { className: 'dqtm-chk' }, h('input', { type: 'checkbox', checked: selSessScope.cfg?.rules?.largeFileBlock !== false, onChange: (e) => handleQuickSessionRule(selectedSession, { rules: { largeFileBlock: e.target.checked } }) }), 'Large-File Block'),
                      h('label', { className: 'dqtm-chk' }, h('input', { type: 'checkbox', checked: selSessScope.cfg?.rules?.duplicateReadBlock !== false, onChange: (e) => handleQuickSessionRule(selectedSession, { rules: { duplicateReadBlock: e.target.checked } }) }), 'Duplicate-Read Block'),
                      h('label', { className: 'dqtm-chk' }, h('input', { type: 'checkbox', checked: Boolean(selSessScope.cfg?.hooks?.bashReadGuard), onChange: (e) => handleQuickSessionRule(selectedSession, { hooks: { bashReadGuard: e.target.checked } }) }), 'Bash Read Guard'),
                      h('label', { className: 'dqtm-row', style: { gap: '6px' } },
                        h('span', { className: 'dqtm-muted' }, 'Max Lines'),
                        h('input', { className: 'dqtm-input', type: 'number', min: 1, max: 100000, style: { width: '92px' }, value: qsMaxLines, onChange: (e) => setQsMaxLines(e.target.value) }),
                        h('button', { type: 'button', className: 'dqtm-btn', disabled: busy, onClick: () => handleApplyQuickMaxLines(selectedSession) }, 'Apply')
                      ),
                      selSessScope.hasOverrides ? h('button', { type: 'button', className: 'dqtm-btn warn', disabled: busy, onClick: () => handleResetSessionOverrides(selectedSession) }, 'Reset to Global') : null,
                      h('button', { type: 'button', className: 'dqtm-btn', style: { marginLeft: 'auto' }, onClick: () => { handleSelectConfigScope(selectedSession); setTab('config'); } }, 'All Rules…')
                    )
                  )
                : null,

              h(
                'div',
                { className: 'dqtm-savings-hero' },
                h(
                  'div',
                  { className: 'dqtm-savings-top' },
                  h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'dqtm-eyebrow', style: { color: '#86efac' } },
                      `Token Savings Spotlight · ${selectedSession ? 'Selected Session' : 'All Sessions'}`
                    ),
                    h(
                      'div',
                      { className: 'dqtm-savings-big' },
                      fmtNum(telSummary.tokensSavedEst || 0),
                      ' ',
                      h('span', { style: { fontSize: '15px', fontWeight: 600, color: '#bbf7d0' } }, `tok (${fmtTok(telSummary.tokensSavedEst || 0)})`)
                    )
                  ),
                  h(
                    'div',
                    { className: 'dqtm-savings-sub' },
                    h(
                      'div',
                      null,
                      h('div', { className: 'dqtm-muted' }, 'All-Time Total Saved'),
                      h('div', { className: 'dqtm-mono', style: { color: '#e9edf5', fontWeight: 700 } }, `${fmtNum(lifetime.tokensSavedEst || 0)} tok · ${lifetime.sessionCount || 0} sessions`)
                    ),
                    h(
                      'div',
                      null,
                      h('div', { className: 'dqtm-muted' }, 'Full-File Reads Avoided'),
                      h('div', { className: 'dqtm-mono', style: { color: '#93c5fd', fontWeight: 700 } }, `~${fmtNum(telSummary.equivFullReadsAvoided || 0)} files`)
                    ),
                    h(
                      'div',
                      null,
                      h('div', { className: 'dqtm-muted' }, 'Est. Cost Avoided'),
                      h(
                        'div',
                        { className: 'dqtm-mono', style: { color: '#fcd34d', fontWeight: 700 } },
                        `$${Number(telSummary.estCostSavedUsd?.standard || 0).toFixed(3)} @ $3/M · $${Number(telSummary.estCostSavedUsd?.deepseek || 0).toFixed(4)} DeepSeek`
                      )
                    ),
                    platEntries.length
                      ? h(
                          'div',
                          null,
                          h('div', { className: 'dqtm-muted' }, 'By Platform'),
                          h(
                            'div',
                            { className: 'dqtm-row', style: { gap: '5px', marginTop: '2px' } },
                            platEntries.map(([p, v]) => h('span', { key: p, className: `dqtm-pbadge ${p}` }, `${p} ${fmtTok(v)}`))
                          )
                        )
                      : null
                  )
                ),
                h(StackedSavingsBar, { breakdown: telemetry?.savingsBreakdown || [], total: telSummary.tokensSavedEst || 0 })
              ),

              h(
                'div',
                { className: 'dqtm-kpis' },
                h(
                  'div',
                  { className: 'dqtm-kpi' },
                  h('div', { className: 'dqtm-kpi-label' }, 'Est. Tokens Saved'),
                  h('div', { className: 'dqtm-kpi-val', style: { color: '#86efac' } }, fmtNum(telSummary.tokensSavedEst)),
                  h('div', { className: 'dqtm-kpi-hint' }, `${telSummary.symbolSlices || 0} symbol slices · ${telSummary.hintsInjected || 0} hints`)
                ),
                h(
                  'div',
                  { className: 'dqtm-kpi' },
                  h('div', { className: 'dqtm-kpi-label' }, 'Guards & Rewrites'),
                  h('div', { className: 'dqtm-kpi-val', style: { color: '#93c5fd' } }, (telSummary.readBlocksDup || 0) + (telSummary.readBlocksLarge || 0) + (telSummary.rtkRewrites || 0)),
                  h('div', { className: 'dqtm-kpi-hint' }, `${telSummary.readBlocksLarge || 0} large · ${telSummary.readBlocksDup || 0} dup · ${telSummary.rtkRewrites || 0} rtk`)
                ),
                h(
                  'div',
                  { className: 'dqtm-kpi' },
                  h('div', { className: 'dqtm-kpi-label' }, 'Memories & Searches'),
                  h('div', { className: 'dqtm-kpi-val', style: { color: '#d8b4fe' } }, (telSummary.memoriesSaved || 0) + (telSummary.memoriesRecalled || 0) + (telSummary.searches || 0)),
                  h('div', { className: 'dqtm-kpi-hint' }, `${telSummary.memoriesSaved || 0} saved · ${telSummary.memoriesRecalled || 0} recalled · ${telSummary.searches || 0} code`)
                ),
                h(
                  'div',
                  { className: 'dqtm-kpi' },
                  h('div', { className: 'dqtm-kpi-label' }, 'Avg Qdrant Latency'),
                  h('div', { className: 'dqtm-kpi-val' }, `${telSummary.avgLatencyMs || 0} ms`),
                  h('div', { className: 'dqtm-kpi-hint' }, `${telSummary.totalEvents || 0} events · ${telSummary.filesIndexed || 0} indexes`)
                )
              ),

              h(
                'div',
                { className: 'dqtm-grid2' },
                h(
                  'div',
                  { className: 'dqtm-card' },
                  h('div', { className: 'dqtm-card-title' }, h('span', null, 'Token Savings Breakdown'), h('span', { className: 'dqtm-muted dqtm-mono' }, `${fmtNum(telSummary.tokensSavedEst)} tok`)),
                  h(DonutChart, { breakdown: telemetry?.savingsBreakdown || [] })
                ),
                h(
                  'div',
                  { className: 'dqtm-card' },
                  h('div', { className: 'dqtm-card-title' }, h('span', null, 'Session Activity & Savings Timeline'), h('span', { className: 'dqtm-muted' }, '12 buckets')),
                  h(TimelineChart, { buckets: telemetry?.timeline || [] })
                )
              ),

              h(
                'div',
                { className: 'dqtm-grid2' },
                h(
                  'div',
                  { className: 'dqtm-card' },
                  h('div', { className: 'dqtm-card-title' }, h('span', null, 'Operation Breakdown & Latency')),
                  opStats.length === 0
                    ? h('div', { className: 'dqtm-muted' }, 'Run any team_memory tool or read guard to see live operation metrics.')
                    : opStats.slice(0, 7).map((o) =>
                        h(
                          'div',
                          { key: o.event, className: 'dqtm-bar-row' },
                          h('span', { className: 'dqtm-mono' }, o.event),
                          h('div', { className: 'dqtm-bar-track' }, h('div', { className: 'dqtm-bar-fill', style: { width: `${Math.max(4, Math.round((o.count / maxOp) * 100))}%` } })),
                          h('span', { className: 'dqtm-mono dqtm-muted dqtm-num' }, `${o.count} (${o.avgLatencyMs}ms)`)
                        )
                      )
                ),
                h(
                  'div',
                  { className: 'dqtm-card' },
                  h('div', { className: 'dqtm-card-title' }, h('span', null, 'Qdrant Repository Footprint'), h('span', { className: 'dqtm-muted' }, `${repos.length} repos`)),
                  repos.length === 0
                    ? h('div', { className: 'dqtm-muted' }, 'No indexed repositories in Qdrant yet.')
                    : repos.slice(0, 6).map((r) =>
                        h(
                          'div',
                          { key: r.repo_id, className: 'dqtm-bar-row' },
                          h('span', { className: 'dqtm-mono', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: r.repo_id }, r.repo_id),
                          h('div', { className: 'dqtm-bar-track' }, h('div', { className: 'dqtm-bar-fill', style: { width: `${Math.max(4, Math.round(((r.code_chunks || 0) / maxChunks) * 100))}%` } })),
                          h('span', { className: 'dqtm-mono dqtm-muted dqtm-num' }, `${fmtNum(r.code_chunks)} / ${r.team_memories || 0}m`)
                        )
                      )
                )
              ),

              h(
                'div',
                { className: 'dqtm-card' },
                h(
                  'div',
                  { className: 'dqtm-card-title' },
                  h('span', null, 'Live Event Stream & Inspector'),
                  h(
                    'div',
                    { className: 'dqtm-row' },
                    ['all', 'guards', 'search', 'memory', 'index'].map((f) =>
                      h('button', { key: f, className: `dqtm-btn${evFilter === f ? ' primary' : ''}`, onClick: () => setEvFilter(f) }, f)
                    )
                  )
                ),
                h(
                  'div',
                  { className: 'dqtm-split' },
                  h(
                    'div',
                    { className: 'dqtm-ev-list' },
                    filteredEvents.length === 0
                      ? h('div', { className: 'dqtm-muted', style: { padding: '18px' } }, 'No events recorded yet for this filter.')
                      : filteredEvents.slice(0, 80).map((ev) =>
                          h(
                            'div',
                            {
                              key: ev.id,
                              className: `dqtm-ev-row${activeEv && activeEv.id === ev.id ? ' sel' : ''}`,
                              onClick: () => setSelectedEv(ev),
                            },
                            h('span', { className: 'dqtm-muted dqtm-mono' }, String(ev.ts || '').slice(11, 19)),
                            h('span', { className: 'dqtm-mono' }, ev.event),
                            h('span', { className: 'dqtm-muted', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, ev.detail || ev.repoId),
                            h('span', { className: 'dqtm-mono', style: { color: ev.tokensSavedEst ? '#86efac' : '#8f98ad' } }, ev.tokensSavedEst ? `+${ev.tokensSavedEst}t` : `${ev.latencyMs}ms`)
                          )
                        )
                  ),
                  h(
                    'div',
                    { className: 'dqtm-inspector' },
                    activeEv
                      ? h(
                          'div',
                          null,
                          h(
                            'div',
                            { className: 'dqtm-row', style: { marginBottom: '8px' } },
                            h('span', { className: `dqtm-pbadge ${activeEv.platform}` }, activeEv.platform),
                            h('span', { className: 'dqtm-mono' }, h('b', null, activeEv.event)),
                            h('span', { className: `dqtm-badge ${activeEv.ok !== false ? 'allow' : 'exclude'}` }, activeEv.ok !== false ? 'OK' : 'ERR')
                          ),
                          h('div', { className: 'dqtm-mono dqtm-muted', style: { marginBottom: '6px' } }, `Time: ${activeEv.ts} | Session: ${activeEv.sessionId}`),
                          h('div', { className: 'dqtm-mono dqtm-muted', style: { marginBottom: '8px' } }, `Repo: ${activeEv.repoId || '-'} | Latency: ${activeEv.latencyMs} ms | Saved: ${activeEv.tokensSavedEst} tok`),
                          h('div', { className: 'dqtm-mono', style: { padding: '8px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', whiteSpace: 'pre-wrap' } }, activeEv.detail || '(no extra detail)')
                        )
                      : h('div', { className: 'dqtm-muted' }, 'Click an event row to inspect its full record.')
                  )
                )
              )
            )
          : null,

        tab === 'config' && cfgForm
          ? h(
              'form',
              { onSubmit: handleSaveConfig },
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Configuration Scope'), h('span', { className: 'dqtm-muted dqtm-mono' }, configScope || (overview?.configPath || ''))),
                h(
                  'div',
                  { className: 'dqtm-row' },
                  h(
                    'select',
                    { className: 'dqtm-select dqtm-grow', value: configScope, onChange: (e) => handleSelectConfigScope(e.target.value) },
                    h('option', { value: '' }, 'Global (Whole Plugin Defaults)'),
                    currentSessionKey && !knownSessions.some((s) => s.key === currentSessionKey)
                      ? h('option', { value: currentSessionKey }, `This Chat (${currentSessionKey})${sessOverridesMap[currentSessionKey] ? ' (overridden)' : ''}`)
                      : null,
                    knownSessions.map((s) =>
                      h('option', { key: s.key, value: s.key }, `${s.platform} · ${String(s.sessionId).slice(0, 24)}${s.hasOverrides ? ' (overridden)' : ''}`)
                    )
                  ),
                  configScope && cfgScopeData.hasOverrides
                    ? h('button', { type: 'button', className: 'dqtm-btn warn', disabled: busy, onClick: () => handleResetSessionOverrides(configScope) }, 'Reset Session to Global')
                    : null
                ),
                configScope
                  ? h('div', { className: 'dqtm-muted', style: { marginTop: '8px' } }, 'Editing per-session overrides. Fields matching Global automatically clear their override.')
                  : null
              ),
              !configScope
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'dqtm-card' },
                      h('div', { className: 'dqtm-card-title' }, h('span', null, 'Qdrant Connection'), h('span', { className: 'dqtm-muted dqtm-mono' }, overview?.configPath || '')),
                      h(
                        'div',
                        { className: 'dqtm-grid' },
                        h('label', { className: 'dqtm-field' }, 'Qdrant URL', h('input', { className: 'dqtm-input dqtm-mono', value: cfgForm.qdrantUrl, onChange: (e) => updateCfgForm({ ...cfgForm, qdrantUrl: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'Qdrant API Key (optional)', h('input', { className: 'dqtm-input dqtm-mono', type: 'password', value: cfgForm.qdrantApiKey, onChange: (e) => updateCfgForm({ ...cfgForm, qdrantApiKey: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'Code Collection', h('input', { className: 'dqtm-input dqtm-mono', value: cfgForm.codeCollection, onChange: (e) => updateCfgForm({ ...cfgForm, codeCollection: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'Memory Collection', h('input', { className: 'dqtm-input dqtm-mono', value: cfgForm.memoryCollection, onChange: (e) => updateCfgForm({ ...cfgForm, memoryCollection: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'Config UI Port', h('input', { className: 'dqtm-input', type: 'number', min: 1024, max: 65535, value: cfgForm.configUiPort ?? 8769, onChange: (e) => updateCfgForm({ ...cfgForm, configUiPort: Number(e.target.value) || 8769 }) }))
                      ),
                      h('div', { className: 'dqtm-row', style: { marginTop: '12px' } }, h('button', { type: 'button', className: 'dqtm-btn', onClick: handleTestQdrant }, 'Test Connection'), qdrantTestMsg ? h('span', { className: 'dqtm-muted dqtm-mono' }, qdrantTestMsg) : null)
                    ),
                    h(
                      'div',
                      { className: 'dqtm-card' },
                      h('div', { className: 'dqtm-card-title' }, h('span', null, 'Embedding Backend')),
                      h(
                        'div',
                        { className: 'dqtm-grid' },
                        h('label', { className: 'dqtm-field' }, 'Provider', h('select', { className: 'dqtm-select', value: cfgForm.embedProvider, onChange: (e) => updateCfgForm({ ...cfgForm, embedProvider: e.target.value }) }, ['auto', 'ollama', 'openai', 'builtin'].map((p) => h('option', { key: p, value: p }, p)))),
                        h('label', { className: 'dqtm-field' }, 'Vector Dim', h('input', { className: 'dqtm-input', type: 'number', value: cfgForm.embedDim, onChange: (e) => updateCfgForm({ ...cfgForm, embedDim: Number(e.target.value) || 1024 }) })),
                        h('label', { className: 'dqtm-field' }, 'Ollama URL', h('input', { className: 'dqtm-input dqtm-mono', value: cfgForm.ollamaUrl, onChange: (e) => updateCfgForm({ ...cfgForm, ollamaUrl: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'Ollama Model', h('input', { className: 'dqtm-input dqtm-mono', value: cfgForm.ollamaModel, onChange: (e) => updateCfgForm({ ...cfgForm, ollamaModel: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'OpenAI-Compat Base URL', h('input', { className: 'dqtm-input dqtm-mono', placeholder: 'https://api.openai.com/v1', value: cfgForm.openaiBaseUrl, onChange: (e) => updateCfgForm({ ...cfgForm, openaiBaseUrl: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'OpenAI-Compat Model', h('input', { className: 'dqtm-input dqtm-mono', value: cfgForm.openaiModel, onChange: (e) => updateCfgForm({ ...cfgForm, openaiModel: e.target.value }) })),
                        h('label', { className: 'dqtm-field' }, 'OpenAI-Compat API Key', h('input', { className: 'dqtm-input dqtm-mono', type: 'password', value: cfgForm.openaiApiKey, onChange: (e) => updateCfgForm({ ...cfgForm, openaiApiKey: e.target.value }) }))
                      )
                    )
                  )
                : null,
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Rules & Guard Thresholds')),
                h(
                  'div',
                  { className: 'dqtm-row', style: { marginBottom: '12px' } },
                  [
                    ['enabled', 'Enable All Rules & Hooks'],
                    ['largeFileBlock', 'Large-File Block'],
                    ['duplicateReadBlock', 'Duplicate-Read Block'],
                  ].map(([k, lbl]) =>
                    h(
                      'label',
                      { key: k, className: 'dqtm-chk' },
                      h('input', {
                        type: 'checkbox',
                        checked: cfgForm.rules?.[k] !== false,
                        onChange: (e) => updateCfgForm({ ...cfgForm, rules: { ...(cfgForm.rules || {}), [k]: e.target.checked } }),
                      }),
                      lbl,
                      configScope && cfgScopeData.overrides?.rules && k in cfgScopeData.overrides.rules
                        ? h('span', { className: 'dqtm-badge kind' }, 'session')
                        : null
                    )
                  )
                ),
                h(
                  'div',
                  { className: 'dqtm-grid' },
                  h(
                    'label',
                    { className: 'dqtm-field' },
                    h('span', null, 'Large-File Max Lines', configScope && cfgScopeData.overrides?.rules && 'largeFileMaxLines' in cfgScopeData.overrides.rules ? h('span', { className: 'dqtm-badge kind', style: { marginLeft: '6px' } }, 'session') : null),
                    h('input', { className: 'dqtm-input', type: 'number', min: 1, max: 100000, value: cfgForm.rules?.largeFileMaxLines ?? 400, onChange: (e) => updateCfgForm({ ...cfgForm, rules: { ...(cfgForm.rules || {}), largeFileMaxLines: Number(e.target.value) || 400 } }) })
                  ),
                  h(
                    'label',
                    { className: 'dqtm-field' },
                    h('span', null, 'Duplicate Window (steps)', configScope && cfgScopeData.overrides?.rules && 'duplicateWindowSteps' in cfgScopeData.overrides.rules ? h('span', { className: 'dqtm-badge kind', style: { marginLeft: '6px' } }, 'session') : null),
                    h('input', { className: 'dqtm-input', type: 'number', min: 1, max: 1000, value: cfgForm.rules?.duplicateWindowSteps ?? 48, onChange: (e) => updateCfgForm({ ...cfgForm, rules: { ...(cfgForm.rules || {}), duplicateWindowSteps: Number(e.target.value) || 48 } }) })
                  ),
                  h(
                    'label',
                    { className: 'dqtm-field' },
                    h('span', null, 'Handoff Nudge Interval (steps)', configScope && cfgScopeData.overrides?.handoffNudgeSteps !== undefined ? h('span', { className: 'dqtm-badge kind', style: { marginLeft: '6px' } }, 'session') : null),
                    h('input', { className: 'dqtm-input', type: 'number', min: 10, max: 5000, value: cfgForm.handoffNudgeSteps ?? 120, onChange: (e) => updateCfgForm({ ...cfgForm, handoffNudgeSteps: Number(e.target.value) || 120 }) })
                  )
                )
              ),
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Hooks & Token Guards')),
                h(
                  'div',
                  { className: 'dqtm-row' },
                  [
                    ['sessionBrief', 'Prompt Instructions & Brief'],
                    ['codeHints', 'Code Hints'],
                    ['readGuard', 'Read Guard (Master)'],
                    ['bashReadGuard', 'Bash File-Read Guard'],
                    ['rtkRewrite', 'RTK / Output Compression'],
                    ['postEditIndex', 'Auto-Index on Edit/Write'],
                    ['handoffNudge', 'Long-Session Handoff Nudge'],
                  ].map(([k, lbl]) =>
                    h(
                      'label',
                      { key: k, className: 'dqtm-chk' },
                      h('input', {
                        type: 'checkbox',
                        checked: Boolean(cfgForm.hooks?.[k]),
                        onChange: (e) => updateCfgForm({ ...cfgForm, hooks: { ...cfgForm.hooks, [k]: e.target.checked } }),
                      }),
                      lbl,
                      configScope && cfgScopeData.overrides?.hooks && k in cfgScopeData.overrides.hooks
                        ? h('span', { className: 'dqtm-badge kind' }, 'session')
                        : null
                    )
                  )
                ),
                h('div', { className: 'dqtm-row', style: { marginTop: '14px', justifyContent: 'flex-end' } }, h('button', { type: 'submit', className: 'dqtm-btn primary', disabled: busy }, configScope ? 'Save Session Overrides' : 'Save Configuration'))
              )
            )
          : null,

        tab === 'allowlist'
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Add Folder Rule (subfolders included automatically)'), h('span', { className: 'dqtm-muted dqtm-mono' }, overview?.policy?.allow_file || '')),
                h(
                  'div',
                  { className: 'dqtm-row' },
                  h('input', { className: 'dqtm-input dqtm-mono dqtm-grow', placeholder: '/path/to/workspace', value: rulePath, onChange: (e) => setRulePath(e.target.value) }),
                  h('button', { className: 'dqtm-btn primary', disabled: busy || !rulePath.trim(), onClick: () => handleAddRule(false) }, '+ Allow (+ subfolders)'),
                  h('button', { className: 'dqtm-btn danger', disabled: busy || !rulePath.trim(), onClick: () => handleAddRule(true) }, '+ Exclude (!)')
                )
              ),
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Active Rules (longest match wins)')),
                rules.length === 0
                  ? h('div', { className: 'dqtm-muted' }, 'No rules yet. Add your workspace folder above.')
                  : rules.map((r) =>
                      h(
                        'div',
                        { key: `${r.line}-${r.raw}`, className: 'dqtm-rule' },
                        h('div', { className: 'dqtm-row' }, h('span', { className: `dqtm-badge ${r.kind}` }, r.kind), h('span', { className: 'dqtm-mono' }, r.path)),
                        h('button', { className: 'dqtm-btn danger', disabled: busy, onClick: () => handleRemoveRule(r.raw) }, 'Remove')
                      )
                    )
              ),
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Test Path')),
                h('form', { className: 'dqtm-row', onSubmit: handleCheckPath }, h('input', { className: 'dqtm-input dqtm-mono dqtm-grow', placeholder: '/path/to/project', value: checkPath, onChange: (e) => setCheckPath(e.target.value) }), h('button', { type: 'submit', className: 'dqtm-btn' }, 'Check')),
                checkRes
                  ? h('div', { className: 'dqtm-row', style: { marginTop: '8px' } }, h('span', { className: `dqtm-badge ${checkRes.allowed ? 'allow' : 'exclude'}` }, checkRes.allowed ? 'ALLOWED' : 'BLOCKED'), h('span', { className: 'dqtm-mono' }, checkRes.path), h('span', { className: 'dqtm-muted dqtm-mono' }, `(${checkRes.reason})`))
                  : null
              ),
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Raw allow.txt'), h('button', { className: 'dqtm-btn', onClick: () => setShowRaw((v) => !v) }, showRaw ? 'Hide' : 'Edit Raw')),
                showRaw
                  ? h('div', null, h('textarea', { className: 'dqtm-textarea dqtm-mono', value: rawText, onChange: (e) => setRawText(e.target.value) }), h('div', { className: 'dqtm-row', style: { marginTop: '8px', justifyContent: 'flex-end' } }, h('button', { className: 'dqtm-btn primary', disabled: busy, onClick: handleSaveRaw }, 'Save allow.txt')))
                  : null
              )
            )
          : null,

        tab === 'repos'
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'dqtm-card' },
                h('div', { className: 'dqtm-card-title' }, h('span', null, 'Index Repository Manually')),
                h('form', { className: 'dqtm-row', onSubmit: handleIndexRepo }, h('input', { className: 'dqtm-input dqtm-mono dqtm-grow', placeholder: '/path/to/project', value: indexPath, onChange: (e) => setIndexPath(e.target.value) }), h('button', { type: 'submit', className: 'dqtm-btn primary', disabled: busy || !indexPath.trim() }, 'Index Now'))
              ),
              h(
                'div',
                { className: 'dqtm-card', style: { overflowX: 'auto' } },
                repos.length === 0
                  ? h('div', { className: 'dqtm-muted' }, 'No indexed repositories yet.')
                  : h(
                      'table',
                      { className: 'dqtm-table' },
                      h('thead', null, h('tr', null, h('th', null, 'Repo ID'), h('th', { className: 'dqtm-num' }, 'Chunks'), h('th', { className: 'dqtm-num' }, 'Memories'), h('th', { className: 'dqtm-num' }, 'Files'), h('th', null, 'Actions'))),
                      h(
                        'tbody',
                        null,
                        repos.map((r) =>
                          h(
                            'tr',
                            { key: r.repo_id },
                            h('td', { className: 'dqtm-mono' }, r.repo_id),
                            h('td', { className: 'dqtm-num' }, fmtNum(r.code_chunks || 0)),
                            h('td', { className: 'dqtm-num' }, fmtNum(r.team_memories || 0)),
                            h('td', { className: 'dqtm-num' }, fmtNum(r.cached_files || 0)),
                            h(
                              'td',
                              null,
                              h(
                                'div',
                                { className: 'dqtm-row' },
                                h('button', { className: 'dqtm-btn', onClick: () => { setRepoFilter(r.repo_id); setTab('memories'); } }, 'Memories'),
                                h('button', { className: 'dqtm-btn', disabled: busy, onClick: () => handlePrune(r.repo_id) }, 'Prune Handoffs'),
                                h('button', { className: 'dqtm-btn warn', disabled: busy, onClick: () => handlePurge(r.repo_id, true) }, 'Purge Chunks'),
                                h('button', { className: 'dqtm-btn danger', disabled: busy, onClick: () => handlePurge(r.repo_id, false) }, 'Purge All')
                              )
                            )
                          )
                        )
                      )
                    )
              )
            )
          : null,

        tab === 'memories'
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'dqtm-card' },
                h(
                  'div',
                  { className: 'dqtm-row' },
                  h(
                    'select',
                    { className: 'dqtm-select', value: repoFilter, onChange: (e) => setRepoFilter(e.target.value) },
                    h('option', { value: '' }, 'All repositories'),
                    repos.map((r) => h('option', { key: r.repo_id, value: r.repo_id }, r.repo_id))
                  ),
                  h(
                    'select',
                    { className: 'dqtm-select', value: kindFilter, onChange: (e) => setKindFilter(e.target.value) },
                    h('option', { value: '' }, 'All kinds'),
                    ['decision', 'gotcha', 'rejected_approach', 'handoff', 'architecture'].map((k) => h('option', { key: k, value: k }, k))
                  ),
                  h('input', { className: 'dqtm-input dqtm-grow', placeholder: 'Filter memory text...', value: textFilter, onChange: (e) => setTextFilter(e.target.value) }),
                  h('button', { className: 'dqtm-btn primary', onClick: () => setShowNewMem((v) => !v) }, showNewMem ? 'Close' : '+ Save Memory')
                ),
                showNewMem
                  ? h(
                      'form',
                      { onSubmit: handleSaveMemory, style: { marginTop: '12px' } },
                      h(
                        'div',
                        { className: 'dqtm-row', style: { marginBottom: '8px' } },
                        h('input', { className: 'dqtm-input dqtm-mono dqtm-grow', placeholder: '/path/to/repo', value: newMemRepo, onChange: (e) => setNewMemRepo(e.target.value) }),
                        h('select', { className: 'dqtm-select', value: newMemKind, onChange: (e) => setNewMemKind(e.target.value) }, ['decision', 'gotcha', 'rejected_approach', 'handoff', 'architecture'].map((k) => h('option', { key: k, value: k }, k)))
                      ),
                      h('textarea', { className: 'dqtm-textarea', placeholder: 'Concise 1-3 sentence memory...', value: newMemContent, onChange: (e) => setNewMemContent(e.target.value) }),
                      h('div', { className: 'dqtm-row', style: { marginTop: '8px', justifyContent: 'flex-end' } }, h('button', { type: 'submit', className: 'dqtm-btn primary', disabled: busy || !newMemRepo.trim() || !newMemContent.trim() }, 'Save Memory'))
                    )
                  : null
              ),
              filteredMemories.length === 0
                ? h('div', { className: 'dqtm-muted' }, 'No active memories found.')
                : filteredMemories.map((m) =>
                    h(
                      'div',
                      { key: m.id, className: 'dqtm-mem' },
                      h(
                        'div',
                        { className: 'dqtm-row', style: { justifyContent: 'space-between', marginBottom: '6px' } },
                        h('div', { className: 'dqtm-row' }, h('span', { className: 'dqtm-badge kind' }, m.kind), h('span', { className: 'dqtm-mono dqtm-muted' }, String(m.id || '').slice(0, 8)), h('span', { className: 'dqtm-mono' }, m.repo_id)),
                        h('button', { className: 'dqtm-btn danger', disabled: busy, onClick: () => handleForget(m.id) }, 'Forget')
                      ),
                      h('div', { style: { whiteSpace: 'pre-wrap' } }, m.content)
                    )
                  )
            )
          : null
      );
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS);
      ctx.effect(() => ctx.locale.register(NS, DICT), 'dshqdrant-teamMemory: dictionaries');

      ctx.effect(() => {
        const style = document.createElement('style');
        style.setAttribute('data-plugin', 'dshqdrant-teammemory');
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'dshqdrant-teamMemory: styles');

      ctx.slots.inject('conversation.view', () =>
        ctx.slots.register(
          {
            name: 'conversation.view',
            id: PANEL_ID,
            order: 32,
            locale: NS,
            label: () => t('tab'),
          },
          (props) =>
            h(App, {
              compact: false,
              defaultTab: 'live',
              currentDshSessionId: props?.sessionId ? String(props.sessionId) : '',
            })
        )
      );

      ctx.slots.inject('conversation.session.header.actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.actions',
            id: 'dshqdrant-teamMemory-savings',
            order: 2,
            locale: NS,
          },
          (props) =>
            h(HeaderSavingsPill, {
              sessionId: props?.sessionId ? String(props.sessionId) : '',
              openView: props?.openView,
            })
        )
      );

      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, () => h(App, { defaultTab: 'live' }))
      );

      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 25,
            label: () => t('nav'),
            locale: NS,
          },
          (props) => h(PluginIcon, { size: typeof props?.size === 'number' ? props.size : 16 })
        )
      );

      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: PANEL_ID,
            order: 36,
            label: () => t('settingsNav'),
            locale: NS,
          },
          () => h(App, { compact: true, defaultTab: 'config' })
        )
      );
    }

    exports.name = 'dshqdrant-teamMemory';
    exports.inject = ['slots', 'locale'];
    exports.apply = apply;
    return module.exports;
  },
});
