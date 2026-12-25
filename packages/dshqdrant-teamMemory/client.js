window.__ModuleLoader__.load({
  id: 'dshqdrant-teammemory',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require('react');
    const { createElement: h, Fragment, useState, useEffect, useMemo, useCallback, useRef } = React;

    const NS = 'dshqdrantTeamMemory';
    const PANEL_ID = 'dshqdrant-teamMemory';
    const API_BASE = '/api/dshqdrant-teammemory';
    const SESSION_RULES_EVENT = 'dqtm:session-rules-updated';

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
.dqtm-dock-btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 1px 8px;
  border: none; border-radius: var(--dsw-radius-sm, 6px); background: transparent;
  color: var(--label-tertiary, var(--text-muted, rgba(255,255,255,0.62)));
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  cursor: pointer; white-space: nowrap; font-family: inherit;
}
.dqtm-dock-btn:hover, .dqtm-dock-btn[aria-expanded="true"] {
  background: var(--interactive-bg-hover, rgba(255,255,255,0.08));
  color: var(--label-secondary, var(--text-primary, #e9edf5));
}
.dqtm-dock-btn.custom { color: #93c5fd; background: rgba(79,140,255,0.12); }
.dqtm-dock-btn.custom:hover, .dqtm-dock-btn.custom[aria-expanded="true"] { background: rgba(79,140,255,0.22); color: #bfdbfe; }
.dqtm-dock-btn.paused { color: #fca5a5; background: rgba(239,68,68,0.12); }
.dqtm-dock-btn.paused:hover, .dqtm-dock-btn.paused[aria-expanded="true"] { background: rgba(239,68,68,0.22); color: #fecaca; }
dialog.dqtm-modal {
  padding: 0; margin: auto; width: min(680px, calc(100vw - 32px)); max-height: min(84vh, 740px);
  border: 1px solid var(--border-subtle, rgba(255,255,255,0.14)); border-radius: 12px;
  background: var(--bg-elevated, var(--bg-surface-elevated, #1c1d21));
  color: var(--text-primary, #e9edf5); box-shadow: 0 24px 64px rgba(0,0,0,0.55);
  overflow: hidden; font-family: inherit; font-size: 13px; line-height: 1.45;
}
dialog.dqtm-modal::backdrop { background: rgba(0,0,0,0.52); backdrop-filter: blur(2px); }
.dqtm-modal-inner { display: flex; flex-direction: column; max-height: min(84vh, 740px); }
.dqtm-modal-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 14px 18px; border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.1));
}
.dqtm-modal-title { font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dqtm-modal-close {
  background: transparent; border: none; color: var(--text-muted, rgba(255,255,255,0.65));
  font-size: 18px; line-height: 1; padding: 4px 8px; border-radius: 6px; cursor: pointer;
}
.dqtm-modal-close:hover { background: rgba(255,255,255,0.1); color: var(--text-primary, #fff); }
.dqtm-modal-body { padding: 16px 18px 18px; overflow-y: auto; }
.dqtm-frame-wrap {
  width: 100%; height: 100%; min-height: calc(100vh - 56px);
  display: flex; flex-direction: column; flex: 1;
  background: #0a0b11;
}
.dqtm-frame-wrap.dqtm-frame-compact { min-height: 75vh; }
.dqtm-frame {
  width: 100%; height: 100%; flex: 1;
  border: 0; display: block; background: #0a0b11;
}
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

    function computeSessionOverridesDiff(baseConfig, form) {
      const g = baseConfig || {};
      const nextRules = { ...(form?.rules || {}) };
      const nextHooks = {
        ...(form?.hooks || {}),
        readGuard: nextRules.largeFileBlock !== false || nextRules.duplicateReadBlock !== false,
      };
      const ovPatch = {};
      const hns = Number(form?.handoffNudgeSteps || 120);
      if (hns !== (g.handoffNudgeSteps ?? 120)) ovPatch.handoffNudgeSteps = hns;
      const rDiff = {};
      for (const [k, v] of Object.entries(nextRules)) {
        if (v !== (g.rules || {})[k]) rDiff[k] = v;
      }
      if (Object.keys(rDiff).length) ovPatch.rules = rDiff;
      const hDiff = {};
      for (const [k, v] of Object.entries(nextHooks)) {
        if (Boolean(v) !== Boolean((g.hooks || {})[k])) hDiff[k] = Boolean(v);
      }
      if (Object.keys(hDiff).length) ovPatch.hooks = hDiff;
      return ovPatch;
    }

    function RulesAndHooksEditor({
      form,
      onChange,
      isSession = false,
      cardless = false,
      title,
      headerRight,
      overrides = {},
      hasOverrides = false,
      busy = false,
      onReset,
      onCancel,
      submitLabel,
    }) {
      const rl = form?.rules || {};
      const hk = form?.hooks || {};
      const masterOn = rl.enabled !== false;
      const lfbOn = rl.largeFileBlock !== false;
      const drbOn = rl.duplicateReadBlock !== false;
      const hnOn = Boolean(hk.handoffNudge);
      const sessBadge = (group, key) =>
        isSession && overrides?.[group] && key in overrides[group]
          ? h('span', { className: 'dqtm-badge kind' }, 'session')
          : null;
      const hnsBadge =
        isSession && overrides?.handoffNudgeSteps !== undefined
          ? h('span', { className: 'dqtm-badge kind' }, 'session')
          : null;

      return h(
        'div',
        { className: cardless ? undefined : 'dqtm-card' },
        !cardless
          ? h(
              'div',
              { className: 'dqtm-card-title' },
              h('span', null, title || (isSession ? 'This Session Rules & Hooks' : 'DSH Rules & Hooks')),
              headerRight !== undefined
                ? headerRight
                : isSession
                  ? h('span', { className: `dqtm-badge ${hasOverrides ? 'kind' : 'allow'}` }, hasOverrides ? 'Custom Session Rules' : 'Using DSH Defaults')
                  : h('span', { className: 'dqtm-muted' }, 'Applies only to DeepSeek Harness')
            )
          : null,
        h(
          'div',
          { className: 'dqtm-row', style: { marginBottom: masterOn ? '14px' : '6px' } },
          h(
            'label',
            { className: 'dqtm-chk', style: { fontWeight: 600 } },
            h('input', {
              type: 'checkbox',
              checked: masterOn,
              onChange: (e) => onChange({ ...form, rules: { ...rl, enabled: e.target.checked } }),
            }),
            'Enable Plugin Rules & Hooks',
            sessBadge('rules', 'enabled')
          )
        ),
        !masterOn
          ? h(
              'div',
              { className: 'dqtm-muted', style: { padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px dashed rgba(255,255,255,0.12)' } },
              isSession
                ? 'All rules, read guards, RTK compression, and hooks are paused for this session. Turn on above to configure individual rules.'
                : 'All rules, read guards, RTK compression, and hooks are paused for DeepSeek Harness. Turn on above to configure individual rules.'
            )
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
              h(
                'div',
                { style: { padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' } },
                h('div', { className: 'dqtm-muted', style: { fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' } }, 'Read Protection'),
                h(
                  'div',
                  { className: 'dqtm-row', style: { gap: '14px' } },
                  h(
                    'label',
                    { className: 'dqtm-chk' },
                    h('input', {
                      type: 'checkbox',
                      checked: lfbOn,
                      onChange: (e) => onChange({ ...form, rules: { ...rl, largeFileBlock: e.target.checked } }),
                    }),
                    'Large-File Block',
                    sessBadge('rules', 'largeFileBlock')
                  ),
                  h(
                    'label',
                    { className: 'dqtm-row', style: { gap: '6px', opacity: lfbOn ? 1 : 0.45 } },
                    h('span', { className: 'dqtm-muted' }, 'Max lines'),
                    sessBadge('rules', 'largeFileMaxLines'),
                    h('input', {
                      className: 'dqtm-input',
                      type: 'number',
                      min: 1,
                      max: 100000,
                      disabled: !lfbOn,
                      style: { width: '96px' },
                      value: rl.largeFileMaxLines ?? 400,
                      onChange: (e) => onChange({ ...form, rules: { ...rl, largeFileMaxLines: Number(e.target.value) || 400 } }),
                    })
                  ),
                  h(
                    'label',
                    { className: 'dqtm-chk' },
                    h('input', {
                      type: 'checkbox',
                      checked: drbOn,
                      onChange: (e) => onChange({ ...form, rules: { ...rl, duplicateReadBlock: e.target.checked } }),
                    }),
                    'Duplicate-Read Block',
                    sessBadge('rules', 'duplicateReadBlock')
                  ),
                  h(
                    'label',
                    { className: 'dqtm-row', style: { gap: '6px', opacity: drbOn ? 1 : 0.45 } },
                    h('span', { className: 'dqtm-muted' }, 'Window (steps)'),
                    sessBadge('rules', 'duplicateWindowSteps'),
                    h('input', {
                      className: 'dqtm-input',
                      type: 'number',
                      min: 1,
                      max: 1000,
                      disabled: !drbOn,
                      style: { width: '88px' },
                      value: rl.duplicateWindowSteps ?? 48,
                      onChange: (e) => onChange({ ...form, rules: { ...rl, duplicateWindowSteps: Number(e.target.value) || 48 } }),
                    })
                  ),
                  h(
                    'label',
                    { className: 'dqtm-chk', style: { opacity: lfbOn || drbOn ? 1 : 0.45 } },
                    h('input', {
                      type: 'checkbox',
                      disabled: !lfbOn && !drbOn,
                      checked: Boolean(hk.bashReadGuard),
                      onChange: (e) => onChange({ ...form, hooks: { ...hk, bashReadGuard: e.target.checked } }),
                    }),
                    'Also guard bash file dumps',
                    sessBadge('hooks', 'bashReadGuard')
                  )
                )
              ),
              h(
                'div',
                { style: { padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' } },
                h('div', { className: 'dqtm-muted', style: { fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' } }, 'Shell & Context Hooks'),
                h(
                  'div',
                  { className: 'dqtm-row', style: { gap: '14px' } },
                  [
                    ['rtkRewrite', 'RTK / Output Compression'],
                    ['sessionBrief', 'Session Brief'],
                    ['codeHints', 'Code Hints'],
                    ['postEditIndex', 'Auto-Index on Edit'],
                  ].map(([k, lbl]) =>
                    h(
                      'label',
                      { key: k, className: 'dqtm-chk' },
                      h('input', {
                        type: 'checkbox',
                        checked: Boolean(hk[k]),
                        onChange: (e) => onChange({ ...form, hooks: { ...hk, [k]: e.target.checked } }),
                      }),
                      lbl,
                      sessBadge('hooks', k)
                    )
                  ),
                  h(
                    'label',
                    { className: 'dqtm-chk' },
                    h('input', {
                      type: 'checkbox',
                      checked: hnOn,
                      onChange: (e) => onChange({ ...form, hooks: { ...hk, handoffNudge: e.target.checked } }),
                    }),
                    'Handoff Nudge',
                    sessBadge('hooks', 'handoffNudge')
                  ),
                  h(
                    'label',
                    { className: 'dqtm-row', style: { gap: '6px', opacity: hnOn ? 1 : 0.45 } },
                    h('span', { className: 'dqtm-muted' }, 'Interval (steps)'),
                    hnsBadge,
                    h('input', {
                      className: 'dqtm-input',
                      type: 'number',
                      min: 10,
                      max: 5000,
                      disabled: !hnOn,
                      style: { width: '88px' },
                      value: form?.handoffNudgeSteps ?? 120,
                      onChange: (e) => onChange({ ...form, handoffNudgeSteps: Number(e.target.value) || 120 }),
                    })
                  )
                )
              )
            ),
        h(
          'div',
          { className: 'dqtm-row', style: { marginTop: '14px', justifyContent: 'flex-end' } },
          isSession && hasOverrides && onReset
            ? h('button', { type: 'button', className: 'dqtm-btn warn', disabled: busy, onClick: onReset }, 'Reset to DSH Defaults')
            : null,
          onCancel
            ? h('button', { type: 'button', className: 'dqtm-btn', disabled: busy, onClick: onCancel }, 'Cancel')
            : null,
          h('button', { type: 'submit', className: 'dqtm-btn primary', disabled: busy }, submitLabel || (isSession ? 'Save Session Rules' : 'Save Configuration'))
        )
      );
    }

    function SessionRulesModal({ open, onClose, sessionId }) {
      const dialogRef = useRef(null);
      const sessionKey = sessionId ? `dsh:${sessionId}` : '';
      const [loading, setLoading] = useState(false);
      const [busy, setBusy] = useState(false);
      const [baseConfig, setBaseConfig] = useState(null);
      const [form, setForm] = useState(null);
      const [overrides, setOverrides] = useState({});
      const [errMsg, setErrMsg] = useState('');
      const [okMsg, setOkMsg] = useState('');

      const loadModalData = useCallback(async () => {
        if (!sessionKey) return;
        setLoading(true);
        setErrMsg('');
        try {
          const res = await apiCall(`/session-overrides/effective?session_key=${encodeURIComponent(sessionKey)}`);
          setBaseConfig(res.globalConfig || {});
          setForm(res.effectiveConfig || res.globalConfig || {});
          setOverrides(res.overrides || {});
        } catch (err) {
          setErrMsg(String(err?.message || err));
        } finally {
          setLoading(false);
        }
      }, [sessionKey]);

      useEffect(() => {
        const el = dialogRef.current;
        if (!open) {
          if (el && el.open) el.close();
          return;
        }
        setOkMsg('');
        setErrMsg('');
        if (el && !el.open && typeof el.showModal === 'function') {
          el.showModal();
        }
        loadModalData();
        return () => {
          if (el && el.open) el.close();
        };
      }, [open, loadModalData]);

      if (!open) return null;

      const hasOverrides = Boolean(overrides && Object.keys(overrides).length);

      async function handleSave(e) {
        e?.preventDefault();
        if (!form || !sessionKey) return;
        setBusy(true);
        setErrMsg('');
        setOkMsg('');
        try {
          const ovPatch = computeSessionOverridesDiff(baseConfig, form);
          await apiCall('/session-overrides', {
            method: 'PUT',
            body: { sessionKey, overrides: ovPatch, replace: true },
          });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(SESSION_RULES_EVENT, { detail: { sessionKey } }));
          }
          onClose();
        } catch (err) {
          setErrMsg(String(err?.message || err));
        } finally {
          setBusy(false);
        }
      }

      async function handleReset() {
        if (!sessionKey) return;
        setBusy(true);
        setErrMsg('');
        setOkMsg('');
        try {
          await apiCall('/session-overrides/reset', {
            method: 'POST',
            body: { sessionKey },
          });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(SESSION_RULES_EVENT, { detail: { sessionKey } }));
          }
          await loadModalData();
          setOkMsg('Session reset to DSH defaults.');
        } catch (err) {
          setErrMsg(String(err?.message || err));
        } finally {
          setBusy(false);
        }
      }

      return h(
        'dialog',
        {
          ref: dialogRef,
          role: 'dialog',
          className: 'dqtm-modal',
          'aria-label': 'Session Team Memory Rules',
          onCancel: (e) => {
            e.preventDefault();
            onClose();
          },
          onClick: (e) => {
            if (e.target === dialogRef.current) onClose();
          },
        },
        h(
          'div',
          { className: 'dqtm-modal-inner' },
          h(
            'header',
            { className: 'dqtm-modal-head' },
            h(
              'div',
              { className: 'dqtm-modal-title' },
              h('span', null, 'Session Team Memory Rules'),
              h('span', { className: `dqtm-badge ${hasOverrides ? 'kind' : 'allow'}` }, hasOverrides ? 'Custom Session Rules' : 'Using DSH Defaults'),
              sessionKey ? h('span', { className: 'dqtm-mono dqtm-muted', style: { fontSize: '11px', fontWeight: 400 } }, sessionId.slice(0, 12)) : null
            ),
            h(
              'button',
              { type: 'button', className: 'dqtm-modal-close', 'aria-label': 'Close', onClick: onClose },
              '×'
            )
          ),
          h(
            'div',
            { className: 'dqtm-modal-body' },
            errMsg
              ? h('div', { className: 'dqtm-banner err' }, h('span', null, errMsg))
              : null,
            okMsg
              ? h('div', { className: 'dqtm-banner ok' }, h('span', null, okMsg))
              : null,
            loading && !form
              ? h('div', { className: 'dqtm-muted', style: { padding: '12px 0' } }, 'Loading session rules...')
              : form
                ? h(
                    'form',
                    { onSubmit: handleSave },
                    h(RulesAndHooksEditor, {
                      form,
                      onChange: setForm,
                      isSession: true,
                      cardless: true,
                      overrides,
                      hasOverrides,
                      busy,
                      onReset: handleReset,
                      onCancel: onClose,
                    })
                  )
                : null
          )
        )
      );
    }

    function SessionRulesDock({ sessionId = '' }) {
      const [open, setOpen] = useState(false);
      const [snap, setSnap] = useState(null);
      const sessionKey = sessionId ? `dsh:${sessionId}` : '';

      useEffect(() => {
        setOpen(false);
      }, [sessionId]);

      const loadSnap = useCallback(async () => {
        if (!sessionKey) return;
        try {
          const res = await apiCall(`/session-overrides/effective?session_key=${encodeURIComponent(sessionKey)}`);
          setSnap({
            effectiveConfig: res.effectiveConfig || {},
            overrides: res.overrides || {},
            hasOverrides: Boolean(res.overrides && Object.keys(res.overrides).length),
          });
        } catch {
          // Silent fallback in composer dock
        }
      }, [sessionKey]);

      useEffect(() => {
        if (!sessionKey) return undefined;
        loadSnap();
        const onUpdated = (ev) => {
          const targetKey = ev?.detail?.sessionKey;
          if (!targetKey || targetKey === sessionKey) loadSnap();
        };
        const onFocus = () => loadSnap();
        if (typeof window !== 'undefined') {
          window.addEventListener(SESSION_RULES_EVENT, onUpdated);
          window.addEventListener('focus', onFocus);
        }
        const id = open ? null : setInterval(loadSnap, 8000);
        return () => {
          if (typeof window !== 'undefined') {
            window.removeEventListener(SESSION_RULES_EVENT, onUpdated);
            window.removeEventListener('focus', onFocus);
          }
          if (id) clearInterval(id);
        };
      }, [sessionKey, open, loadSnap]);

      if (!sessionId) return null;

      const eff = snap?.effectiveConfig;
      const rl = eff?.rules || {};
      const hk = eff?.hooks || {};
      const hasOverrides = Boolean(snap?.hasOverrides);
      const paused = eff ? rl.enabled === false : false;

      let dotClass = 'ok';
      let btnClass = 'dqtm-dock-btn';
      let label = 'Memory: Rules…';
      if (eff) {
        if (paused) {
          dotClass = 'bad';
          btnClass = 'dqtm-dock-btn paused';
          label = 'Memory: Paused';
        } else {
          const readPart = rl.largeFileBlock === false ? 'No line limit' : `${rl.largeFileMaxLines ?? 400}L`;
          const rtkPart = hk.rtkRewrite ? 'RTK on' : 'RTK off';
          const prefix = hasOverrides ? 'Memory (Session)' : 'Memory';
          dotClass = hasOverrides ? 'warn' : 'ok';
          btnClass = hasOverrides ? 'dqtm-dock-btn custom' : 'dqtm-dock-btn';
          label = `${prefix}: ${readPart} · ${rtkPart}`;
        }
      }

      const tip = paused
        ? 'Team Memory rules are paused for this session. Click to edit.'
        : `Team Memory rules (${hasOverrides ? 'custom session overrides active' : 'using DSH defaults'}). Click to configure this session.`;

      return h(
        Fragment,
        null,
        h(
          'button',
          {
            type: 'button',
            className: btnClass,
            'aria-label': 'Session Team Memory Rules',
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            title: tip,
            onClick: () => setOpen(true),
          },
          h('span', { className: `dqtm-dot ${dotClass}` }),
          h('span', null, label)
        ),
        h(SessionRulesModal, { open, onClose: () => setOpen(false), sessionId })
      );
    }

    function DashboardFrame({ compact = false, defaultTab = 'home', currentDshSessionId = '' }) {
      const iframeRef = useRef(null);
      const src = useMemo(() => {
        const params = new URLSearchParams();
        if (defaultTab && defaultTab !== 'home') params.set('tab', defaultTab);
        if (currentDshSessionId) params.set('session', `dsh:${currentDshSessionId}`);
        const qs = params.toString();
        return `${API_BASE}/ui${qs ? `?${qs}` : ''}`;
      }, [defaultTab, currentDshSessionId]);

      useEffect(() => {
        const onRulesUpdated = () => {
          try {
            iframeRef.current?.contentWindow?.refreshAll?.(true);
          } catch {
            // ignore cross-frame or unloaded errors
          }
        };
        window.addEventListener(SESSION_RULES_EVENT, onRulesUpdated);
        return () => window.removeEventListener(SESSION_RULES_EVENT, onRulesUpdated);
      }, []);

      return h(
        'div',
        { className: `dqtm-frame-wrap${compact ? ' dqtm-frame-compact' : ''}` },
        h('iframe', {
          ref: iframeRef,
          src,
          title: 'Team Memory Dashboard',
          className: 'dqtm-frame',
        })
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
            h(DashboardFrame, {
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

      ctx.slots.inject('conversation.composer.dock', () =>
        ctx.slots.register(
          {
            name: 'conversation.composer.dock',
            id: 'dshqdrant-teamMemory-session-rules',
            order: 12,
            locale: NS,
          },
          (props) =>
            h(SessionRulesDock, {
              sessionId: props?.sessionId ? String(props.sessionId) : '',
            })
        )
      );

      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, () => h(DashboardFrame, { compact: false, defaultTab: 'home' }))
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
          () => h(DashboardFrame, { compact: true, defaultTab: 'config' })
        )
      );
    }

    exports.name = 'dshqdrant-teamMemory';
    exports.inject = ['slots', 'locale'];
    exports.apply = apply;
    return module.exports;
  },
});
