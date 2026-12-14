import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { expandUser } from "./config.js";

const ANSI_RE =
  // eslint-disable-next-line no-control-regex
  /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g;

export function stripAnsiAndCarriage(text) {
  const clean = String(text ?? "").replace(ANSI_RE, "");
  const rawLines = clean.split("\n");
  const out = [];
  for (const line of rawLines) {
    if (line.includes("\r")) {
      const segs = line.split("\r");
      // Keep the final non-empty segment, or empty if all segments empty
      let chosen = "";
      for (let i = segs.length - 1; i >= 0; i--) {
        if (segs[i].length > 0) {
          chosen = segs[i];
          break;
        }
      }
      out.push(chosen);
    } else {
      out.push(line);
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

function detectCommandFamily(command) {
  const cmd = String(command || "").trim().toLowerCase();
  if (!cmd) return "generic";

  // Check segments separated by &&, ||, ;, |
  const segs = cmd.split(/(?:&&|\|\||[;|])+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segs) {
    if (/\bgit\s+status\b/.test(seg)) return "git-status";
    if (/\bgit\s+(diff|show)\b/.test(seg)) return "git-diff";
    if (/\bgit\s+log\b/.test(seg)) return "git-log";
    if (
      /\b(pytest|vitest|jest|playwright|cargo\s+test|go\s+test|npm\s+test|npm\s+run\s+test|pnpm\s+test|yarn\s+test|bun\s+test|node\s+--test)\b/.test(
        seg
      )
    ) {
      return "test";
    }
    if (
      /\b(tsc|eslint|ruff|mypy|vite|webpack|next\s+build|cargo\s+check|cargo\s+build|npm\s+run\s+(build|lint|typecheck|check)|pnpm\s+(build|lint|typecheck))\b/.test(
        seg
      )
    ) {
      return "build";
    }
    if (/^(rg|grep|ag|find|fd|ls|tree)\b/.test(seg)) return "search";
  }
  return "generic";
}

function compactGitStatus(text) {
  const lines = text.split("\n");
  const kept = [];
  let strippedHints = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (
      /^\(use "git [^"]+" to .*\)$/.test(trimmed) ||
      trimmed === "no changes added to commit (use \"git add\" and \"git commit -a\" to commit them)" ||
      trimmed === "nothing added to commit but untracked files present (use \"git add\" to track)"
    ) {
      strippedHints++;
      continue;
    }
    kept.push(line);
  }
  if (!strippedHints) return text;
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

function compactGitDiff(text, maxTotal = 7500) {
  if (text.length <= maxTotal) return text;
  const lines = text.split("\n");
  const out = [];
  let inHunk = false;
  let hunkLines = 0;
  let omittedInHunk = 0;
  const MAX_HUNK_LINES = 36;

  const flushOmitted = () => {
    if (omittedInHunk > 0) {
      out.push(`... [diff hunk truncated: ${omittedInHunk} lines omitted] ...`);
      omittedInHunk = 0;
    }
  };

  for (const line of lines) {
    if (
      line.startsWith("diff --git ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("index ") ||
      line.startsWith("@@ ")
    ) {
      flushOmitted();
      inHunk = line.startsWith("@@ ");
      hunkLines = 0;
      out.push(line);
      continue;
    }
    if (inHunk) {
      hunkLines++;
      if (hunkLines <= MAX_HUNK_LINES) {
        out.push(line);
      } else {
        omittedInHunk++;
      }
    } else {
      out.push(line);
    }
  }
  flushOmitted();
  return out.join("\n");
}

function compactTestOutput(text) {
  const lines = text.split("\n");
  const out = [];
  let passCount = 0;
  let inFailure = false;

  const flushPasses = () => {
    if (passCount > 0) {
      out.push(`[tm-compress: ${passCount} passing test lines collapsed]`);
      passCount = 0;
    }
  };

  const isPassLine = (t) =>
    /^(✓|✔|PASS\b|ok\s+\d+|ok\t|\s*✓\s|\s*✔\s|\.\.\.\s*ok$)/.test(t) ||
    /\bPASSED\s*$/.test(t) ||
    /^test\s+.+\.\.\.\s+ok$/.test(t);

  const isFailureStart = (t) =>
    /^(FAIL\b|FAILED\b|ERROR\b|not ok\b|✗|✘|×\s|AssertionError|TypeError|ReferenceError|SyntaxError|Traceback|={3,}\s*(FAIL|ERROR))/.test(
      t
    ) || /\b(AssertionError|FAILED|FAILURES|Error:)\b/.test(t);

  const isSummaryLine = (t) =>
    /^(Test Files|Tests|Suites|Snapshots|Time|Duration|Ran \d+ test|\d+ passed|\d+ failed|Summary|test result:)/i.test(
      t
    );

  for (const line of lines) {
    const trimmed = line.trim();
    if (isSummaryLine(trimmed)) {
      inFailure = false;
      flushPasses();
      out.push(line);
      continue;
    }
    if (isFailureStart(trimmed)) {
      inFailure = true;
      flushPasses();
      out.push(line);
      continue;
    }
    if (inFailure) {
      if (trimmed === "" && out.length > 0 && out[out.length - 1].trim() === "") {
        inFailure = false;
      }
      out.push(line);
      continue;
    }
    if (isPassLine(trimmed)) {
      passCount++;
      continue;
    }
    flushPasses();
    out.push(line);
  }
  flushPasses();
  return out.join("\n");
}

function dedupConsecutiveLines(text) {
  const lines = text.split("\n");
  const out = [];
  let prev = null;
  let count = 0;

  const flush = () => {
    if (count > 1) {
      out.push(`  [repeated ${count}x]`);
    }
  };

  for (const line of lines) {
    if (line === prev && line.trim() !== "") {
      count++;
    } else {
      flush();
      out.push(line);
      prev = line;
      count = 1;
    }
  }
  flush();
  return out.join("\n");
}

function compactSearchOrListing(text) {
  const lines = text.split("\n");
  if (lines.length <= 80) return text;
  const head = lines.slice(0, 60);
  const tail = lines.slice(-10);
  const omitted = lines.length - head.length - tail.length;
  return [
    ...head,
    `... [tm-compress: omitted ${omitted} matching/listing lines; pass RTK_BYPASS=1 for full output] ...`,
    ...tail,
  ].join("\n");
}

function compactBuildOutput(text) {
  const lines = text.split("\n");
  const seenDiag = new Map();
  const out = [];
  for (const line of lines) {
    const t = line.trim();
    // Skip noisy bundler progress/spinner lines
    if (/^(transforming|resolving|rendering chunks|computing gzip size)\b/i.test(t)) {
      continue;
    }
    if (t.length > 20 && /^(warning|warn)\b/i.test(t)) {
      const cnt = (seenDiag.get(t) || 0) + 1;
      seenDiag.set(t, cnt);
      if (cnt > 1) continue;
    }
    out.push(line);
  }
  return dedupConsecutiveLines(out.join("\n"));
}

function applyHardCap(text, maxChars, headChars, tailChars) {
  if (text.length <= maxChars) return text;
  let headEnd = Math.min(headChars, text.length);
  const lastNl = text.lastIndexOf("\n", headEnd);
  if (lastNl > Math.floor(headChars * 0.6)) headEnd = lastNl;

  let tailStart = Math.max(headEnd + 1, text.length - tailChars);
  const nextNl = text.indexOf("\n", tailStart);
  if (nextNl !== -1 && nextNl < text.length - Math.floor(tailChars * 0.4)) {
    tailStart = nextNl + 1;
  }

  const head = text.slice(0, headEnd).trimEnd();
  const tail = text.slice(tailStart).trimStart();
  const omittedBody = text.slice(headEnd, tailStart);
  const omittedChars = omittedBody.length;
  const omittedLines = omittedBody ? omittedBody.split("\n").length : 0;

  return `${head}\n... [tm-compress: omitted ${omittedLines} lines / ${omittedChars} chars; pass RTK_BYPASS=1 for raw] ...\n${tail}`;
}

export function compressCommandOutput(command, rawText, options = {}) {
  const raw = typeof rawText === "string" ? rawText : String(rawText ?? "");
  const rawChars = raw.length;
  const {
    minChars = 800,
    maxChars = 8000,
    headChars = 5200,
    tailChars = 2200,
    minSavedChars = 200,
    minSavedRatio = 0.15,
  } = options;

  const cmdStr = String(command || "");
  if (!raw || cmdStr.includes("RTK_BYPASS=1") || rawChars < minChars) {
    return {
      text: raw,
      compressed: false,
      rawChars,
      outChars: rawChars,
      tokensSavedEst: 0,
      mode: "bypass",
    };
  }

  const family = detectCommandFamily(cmdStr);
  let out = stripAnsiAndCarriage(raw);

  if (family === "git-status") {
    out = compactGitStatus(out);
  } else if (family === "git-diff") {
    out = compactGitDiff(out, maxChars);
  } else if (family === "test") {
    out = compactTestOutput(out);
  } else if (family === "build") {
    out = compactBuildOutput(out);
  } else if (family === "search") {
    out = compactSearchOrListing(out);
  } else {
    const passHits = out.split("\n").filter((l) => /^(✓|✔|PASS\b|ok\s+\d+|\s*✓\s|\s*✔\s)/.test(l.trim())).length;
    out = passHits >= 10 ? compactTestOutput(out) : dedupConsecutiveLines(out);
  }

  out = applyHardCap(out, maxChars, headChars, tailChars);
  const outChars = out.length;
  const savedChars = rawChars - outChars;
  const ratio = rawChars > 0 ? savedChars / rawChars : 0;

  if (savedChars < minSavedChars || ratio < minSavedRatio) {
    return {
      text: raw,
      compressed: false,
      rawChars,
      outChars: rawChars,
      tokensSavedEst: 0,
      mode: family,
    };
  }

  return {
    text: out,
    compressed: true,
    rawChars,
    outChars,
    tokensSavedEst: Math.max(1, Math.round(savedChars / 4)),
    mode: family,
  };
}

const SHELL_UNSAFE_READ_RE = /[|><`$;\n*?]/;
const MAX_BOUNDED_LINES = 160;

function unquoteToken(tok) {
  const s = String(tok || "").trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function splitSimpleArgs(str) {
  const out = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) {
        quote = "";
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (quote) return null; // unbalanced quotes -> fail open
  if (cur) out.push(cur);
  return out;
}

export function extractBashReadTarget(command, cwd = process.cwd()) {
  const raw = String(command || "").trim();
  if (!raw || raw.includes("RTK_BYPASS=1")) return null;
  if (SHELL_UNSAFE_READ_RE.test(raw) || raw.includes("<<") || raw.includes("||")) return null;

  let effectiveCwd = cwd || process.cwd();
  let rest = raw;

  // Strip optional leading `cd <dir> &&`
  const cdMatch = rest.match(/^cd\s+([^\s&]+|"[^"]+"|'[^']+')\s*&&\s*(.+)$/);
  if (cdMatch) {
    const cdDir = expandUser(unquoteToken(cdMatch[1]));
    effectiveCwd = path.isAbsolute(cdDir) ? cdDir : path.resolve(effectiveCwd, cdDir);
    rest = cdMatch[2].trim();
  }

  // Bail out on any remaining chained commands
  if (rest.includes("&&")) return null;

  const tokens = splitSimpleArgs(rest);
  if (!tokens || tokens.length < 2) return null;

  // Strip leading VAR=val env assignments
  let idx = 0;
  while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) {
    idx++;
  }
  if (idx >= tokens.length - 1) return null;

  const bin = path.basename(tokens[idx]);
  const args = tokens.slice(idx + 1);
  if (!["cat", "nl", "head", "tail", "sed"].includes(bin)) return null;

  let fileArg = null;
  let bounded = false;

  if (bin === "cat" || bin === "nl") {
    const nonFlags = args.filter((a) => !a.startsWith("-"));
    if (nonFlags.length !== 1) return null;
    fileArg = nonFlags[0];
    bounded = false;
  } else if (bin === "head" || bin === "tail") {
    let lines = 10; // POSIX default for head/tail without -n
    const nonFlags = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-n" && i + 1 < args.length && /^\d+$/.test(args[i + 1])) {
        lines = Number(args[++i]);
      } else if (/^-n\d+$/.test(a)) {
        lines = Number(a.slice(2));
      } else if (/^-\d+$/.test(a)) {
        lines = Number(a.slice(1));
      } else if (a === "-c" || /^-c\d+$/.test(a)) {
        if (a === "-c" && i + 1 < args.length) i++;
        lines = 10;
      } else if (a.startsWith("-")) {
        // other flag
      } else {
        nonFlags.push(a);
      }
    }
    if (nonFlags.length !== 1) return null;
    fileArg = nonFlags[0];
    bounded = lines <= MAX_BOUNDED_LINES;
  } else if (bin === "sed") {
    if (args.some((a) => a === "-i" || a.startsWith("-i"))) return null;
    let script = "";
    const nonFlags = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-n" || a === "-E" || a === "-r") {
        continue;
      } else if (a === "-e" && i + 1 < args.length) {
        script = args[++i];
      } else if (a.startsWith("-")) {
        return null;
      } else {
        nonFlags.push(a);
      }
    }
    if (script) {
      if (nonFlags.length !== 1) return null;
      fileArg = nonFlags[0];
    } else {
      if (nonFlags.length !== 2) return null;
      script = nonFlags[0];
      fileArg = nonFlags[1];
    }
    const rangeMatch = script.match(/^(\d+)\s*,\s*(\d+)p$/);
    const singleMatch = script.match(/^(\d+)p$/);
    if (rangeMatch) {
      const span = Number(rangeMatch[2]) - Number(rangeMatch[1]) + 1;
      bounded = span > 0 && span <= MAX_BOUNDED_LINES;
    } else if (singleMatch) {
      bounded = true;
    } else {
      bounded = false;
    }
  }

  if (!fileArg || fileArg === "-") return null;
  const expanded = expandUser(fileArg);
  const filePath = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(effectiveCwd, expanded);
  return { filePath, bounded, kind: bin };
}

const SIMPLE_UNSAFE_TOKENS = ["|", "||", ";", ">", "<", "$(", "`", "\n"];
const ALLOW_PREFIXES = [
  "git status",
  "git diff",
  "git log",
  "git show",
  "pytest",
  "python -m pytest",
  "python3 -m pytest",
  "vitest",
  "jest",
  "playwright",
  "tsc",
  "eslint",
  "ruff",
  "mypy",
  "cargo test",
  "cargo check",
  "cargo build",
  "go test",
  "node --test",
  "npm --prefix",
  "npm test",
  "npm run test",
  "npm run typecheck",
  "npm run check",
  "npm run lint",
  "npm run build",
  "npx vitest",
  "npx playwright",
  "npx tsc",
  "npx eslint",
  "pnpm test",
  "pnpm build",
  "pnpm lint",
  "docker ps",
  "docker logs",
  "rg",
  "grep",
  "find",
];
const SAFE_INSPECT_PREFIXES = [...ALLOW_PREFIXES, "ls", "tree", "cat", "nl", "head", "tail", "sed -n", "wc"];
const SAFE_FILTER_PREFIXES = ["head", "tail", "grep", "rg", "sort", "uniq", "wc", "cut", "awk", "sed", "tr", "cat"];
const SAFE_CD_RE = /^cd\s+[^;&|`$()<>]+$/;
const INTERACTIVE_CMD_RE = /\b(vim|vi|nano|less|more|top|htop|ssh|screen|tmux|watch)\b/;
const SED_INPLACE_RE = /\bsed\b.*\s(?:-[a-zA-Z]*i|--in-place)\b/;

export function shellQuote(str) {
  return "'" + String(str).replace(/'/g, "'\\''") + "'";
}

function findRtkBinary() {
  if (process.env.TM_DISABLE_EXTERNAL_RTK === "1") return null;
  for (const d of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(d, "rtk");
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // continue
    }
  }
  const local = path.join(os.homedir(), ".local", "bin", "rtk");
  try {
    fs.accessSync(local, fs.constants.X_OK);
    if (fs.statSync(local).isFile()) return local;
  } catch {
    // not installed
  }
  return null;
}

function isSimpleAllowlisted(cmd) {
  if (!cmd || cmd.includes("RTK_BYPASS=1")) return false;
  if (SIMPLE_UNSAFE_TOKENS.some((t) => cmd.includes(t))) return false;
  const segments = cmd.split("&&").map((s) => s.trim());
  if (segments.some((s) => !s || s.startsWith("rtk "))) return false;
  let hasAllowed = false;
  for (const seg of segments) {
    if (ALLOW_PREFIXES.some((p) => seg === p || seg.startsWith(p + " "))) {
      hasAllowed = true;
      continue;
    }
    if (!SAFE_CD_RE.test(seg)) return false;
  }
  return hasAllowed;
}

function splitTopLevel(str, separators) {
  const parts = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote === "'") {
      cur += ch;
      if (ch === "'") quote = "";
      continue;
    }
    if (quote === '"') {
      cur += ch;
      if (ch === "\\" && i + 1 < str.length) {
        cur += str[++i];
      } else if (ch === '"') {
        quote = "";
      }
      continue;
    }
    if (ch === "\\" && i + 1 < str.length) {
      cur += ch + str[++i];
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    let matchedSep = "";
    for (const sep of separators) {
      if (str.startsWith(sep, i)) {
        matchedSep = sep;
        break;
      }
    }
    if (matchedSep) {
      parts.push(cur.trim());
      cur = "";
      i += matchedSep.length - 1;
      continue;
    }
    cur += ch;
  }
  if (quote) return null;
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

function stripBenignRedirectsAndValidateTopLevel(cmd) {
  let out = "";
  let quote = "";
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote === "'") {
      out += ch;
      if (ch === "'") quote = "";
      continue;
    }
    if (quote === '"') {
      out += ch;
      if (ch === "\\" && i + 1 < cmd.length) {
        out += cmd[++i];
      } else if (ch === '"') {
        quote = "";
      }
      continue;
    }
    if (ch === "\\" && i + 1 < cmd.length) {
      out += ch + cmd[++i];
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      continue;
    }

    // Outside quotes: check benign redirects first
    const rest = cmd.slice(i);
    const benign = rest.match(/^(?:2>&1|1>&2|(?:2|1|&)?>>?\s*\/dev\/null)(?=\s|$|[;&|])/);
    if (benign) {
      i += benign[0].length - 1;
      continue;
    }

    if (ch === "\n" || ch === "`" || ch === "<" || ch === ">") return null;
    if (cmd.startsWith("$(", i) || cmd.startsWith("||", i)) return null;
    if (ch === "&") {
      if (cmd[i + 1] === "&") {
        out += "&&";
        i += 1;
        continue;
      }
      return null;
    }
    out += ch;
  }
  return quote ? null : out;
}

function matchesPrefix(seg, prefixes) {
  return prefixes.some((p) => seg === p || seg.startsWith(p + " "));
}

function isSafeNoisyCommand(cmd) {
  if (!cmd || cmd.includes("RTK_BYPASS=1") || cmd.includes("tm-compress.mjs")) return false;
  if (INTERACTIVE_CMD_RE.test(cmd)) return false;

  const cleaned = stripBenignRedirectsAndValidateTopLevel(cmd);
  if (!cleaned) return false;

  const batchSegs = splitTopLevel(cleaned, ["&&", ";"]);
  if (!batchSegs || !batchSegs.length) return false;

  let hasAllowPrefix = false;
  let hasInspect = false;
  let hasPipe = false;

  for (const seg of batchSegs) {
    if (SAFE_CD_RE.test(seg)) continue;
    const pipeParts = splitTopLevel(seg, ["|"]);
    if (!pipeParts || !pipeParts.length) return false;
    if (pipeParts.length > 1) hasPipe = true;

    const first = pipeParts[0];
    if (SED_INPLACE_RE.test(first)) return false;
    if (matchesPrefix(first, ALLOW_PREFIXES)) {
      hasAllowPrefix = true;
      hasInspect = true;
    } else if (matchesPrefix(first, SAFE_INSPECT_PREFIXES)) {
      hasInspect = true;
    } else {
      return false;
    }

    for (let i = 1; i < pipeParts.length; i++) {
      const pf = pipeParts[i];
      if (SED_INPLACE_RE.test(pf)) return false;
      if (!matchesPrefix(pf, SAFE_FILTER_PREFIXES)) return false;
    }
  }
  return hasAllowPrefix || (hasInspect && (batchSegs.length > 1 || hasPipe));
}

export function chooseCommandRewrite(cmd, { platform = "unknown", sessionId = "default", compressBin = "" } = {}) {
  const trimmed = String(cmd || "").trim();
  if (!trimmed || trimmed.includes("RTK_BYPASS=1") || trimmed.includes("tm-compress.mjs")) {
    return null;
  }
  if (/\brtk\s/.test(trimmed)) return null;

  if (isSimpleAllowlisted(trimmed)) {
    const rtkBin = findRtkBinary();
    if (rtkBin) {
      let rewritten = "";
      let status = 1;
      try {
        rewritten = execFileSync(rtkBin, ["rewrite", "--", trimmed], {
          encoding: "utf8",
          timeout: 1000,
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        status = 0;
      } catch (err) {
        status = err?.status ?? 1;
        rewritten = String(err?.stdout || "").trim();
      }
      if ((status === 0 || status === 3) && rewritten.includes("rtk ") && rewritten !== trimmed) {
        return { command: rewritten, mode: "rtk_rewrite" };
      }
    }
  }

  if (compressBin && fs.existsSync(compressBin) && isSafeNoisyCommand(trimmed)) {
    const wrapped = `${shellQuote(process.execPath)} ${shellQuote(compressBin)} --platform ${shellQuote(
      platform
    )} --session ${shellQuote(sessionId)} -- ${shellQuote(trimmed)}`;
    return { command: wrapped, mode: "tm_compress" };
  }
  return null;
}
