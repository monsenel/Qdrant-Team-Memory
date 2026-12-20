# Team Memory plugin routing plan

The goal is to help an agent choose the cheapest reliable evidence for a task. A review should reveal affected callers even when the user never mentions the graph.

## What to borrow from SpannerCG

SpannerCG pairs a [short rule](https://github.com/cloudspannerecosystem/spannercg/blob/main/plugin/rules/AGENTS.md) with an [exploration skill](https://github.com/cloudspannerecosystem/spannercg/blob/main/plugin/skills/spannercg/SKILL.md) and a [separate setup skill](https://github.com/cloudspannerecosystem/spannercg/blob/main/plugin/skills/spannercg-setup/SKILL.md). Its [Antigravity configuration](https://github.com/cloudspannerecosystem/spannercg/blob/main/plugin/mcp_config.json) makes the exploration tool eager. This helps discovery. The agent still decides whether to call it.

SpannerCG accepts broad questions and can return source. Team Memory currently takes one JS/TS symbol and returns relationships. Keep semantic discovery and targeted source reads available.

## Proposed routing policy

| User intent | First action | Follow-up |
|---|---|---|
| Review behavior changes | Inspect the diff | Trace the primary changed JS/TS function and inspect affected callers |
| Find callers, dependencies or impact | Call explore_code with a symbol in an allowed checkout | Disambiguate with relative file and declaration line. Treat direct edges as partial evidence |
| Locate an unfamiliar feature | Use search_code | Trace a specific result if relationships matter |
| Explain a past decision | Use search_memory | Check current code if the decision may have changed |
| Read one known implementation | Use get_symbol | Reuse source already in context |
| Review prose, formatting or unsupported languages | Inspect the relevant diff or source | Skip the graph |

For example, when reviewing a change to prepareFileChunks in packages/shared-core/store.js, check indexRepo and indexFile for affected assumptions and chunkFile for the downstream contract. Read only the bodies needed to verify the change.

## Rollout

1. **Pilot in Antigravity and DeepSeek.** Review guidance and tool discovery are updated. In fresh sessions, ask each harness to review a fixture diff without naming tools, and also ask a repo-wide wiring/usage question (e.g. *"do we use graph search in this repo, and is it wired across the harnesses?"*). Capture actual calls and check whether it finds a deliberately affected caller and verifies runtime reachability via `explore_code`. Repeat with a docs-only diff as a negative control.
2. **Share the rules.** Maintain one routing table and a tool-name map. Generate short instructions for Antigravity, DeepSeek, Codex, OpenCode and ZCode. Check packaged instructions against registered tools in CI. Test both OpenCode session context and legacy chat.message. Check upgrades for stale global instructions.
3. **Separate exploration from setup.** Put examples and recovery in an on-demand skill or equivalent native help. Show checkout eligibility, runtime availability and snapshot status in diagnostics. Keep the normal brief short. Retry a stale lookup once after an allowed refresh. Fall back to targeted source search on ambiguity or unavailable graphs. Never treat missing edges as proof of no callers.
4. **Measure before automating.** Compare matched tasks with and without routing on the same checkout and model. Record eligible reviews using the graph, unnecessary calls, correct impact findings, repeat reads, latency and total tokens per successful task including prompt overhead. Count observed reads separately from estimated savings. Require unchanged quality, at least 10% lower overall tokens per success and at most 5% ordinary-task regression before expanding automatic retrieval. Keep the automatic context budget fixed.

Consider opt-in automatic lookup only if the pilot shows missed high-value calls with an unambiguous changed symbol. Keep setup and indexing out of ordinary memory prompts.
