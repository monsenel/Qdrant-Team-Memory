---
name: qdrant-team-memory-handoff
description: Save a compact, structured handoff memory to Qdrant before switching threads, pausing, or ending a long T3 Code task so the next thread resumes cleanly without re-reading files.
---

# Session Handoff (`t3codeqdrant-teamMemory`)

When finishing a phase, hitting high turn counts, or pausing work:

1. Summarize durable state in **1–3 factual sentences**:
   - Completed & verified work (exact files, symbols, test results)
   - Current state / open decision or blocker
   - Next concrete step
2. Save via MCP tool `t3codeqdrant-teammemory` → `save_memory`:
   - `repo_path`: active workspace root
   - `kind`: `"handoff"`
   - `content`: the 1–3 sentence summary
3. Recommend starting a fresh T3 Code thread for the next phase so `get_repo_context` loads this handoff cleanly.
