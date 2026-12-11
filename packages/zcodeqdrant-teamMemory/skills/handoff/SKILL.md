---
name: qdrant-team-memory-handoff
description: Save a compact, structured handoff memory to Qdrant before switching tasks, pausing, or ending a long ZCode session so the next task resumes cleanly without re-reading files.
---

# Session Handoff (`zcodeqdrant-teamMemory`)

When finishing a phase, hitting high turn counts, or pausing work:

1. Summarize durable state in **1–3 factual sentences**:
   - Completed & verified work (exact files, symbols, test results)
   - Current state / open decision or blocker
   - Next concrete step
2. Save via MCP tool `zcodeqdrant-teammemory` → `save_memory`:
   - `repo_path`: active workspace root
   - `kind`: `"handoff"`
   - `content`: the 1–3 sentence summary
3. Recommend starting a fresh ZCode task for the next phase so `SessionStart` injects this handoff cleanly.
