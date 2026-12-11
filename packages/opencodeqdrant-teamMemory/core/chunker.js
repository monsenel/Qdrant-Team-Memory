import path from "node:path";

const MAX_CHUNK_CHARS = 3200;
const FALLBACK_WINDOW_LINES = 60;
const FALLBACK_OVERLAP_LINES = 10;

const LANG_BY_EXT = {
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescript",
  ".py": "python",
  ".pyi": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".cs": "csharp",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".cc": "cpp",
  ".php": "php",
  ".rb": "ruby",
  ".md": "markdown",
  ".mdx": "markdown",
};

export function languageForPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return LANG_BY_EXT[ext] || "text";
}

function findBraceBlockEnd(lines, startIdx) {
  let depth = 0;
  let seenOpen = false;
  let inBlockComment = false;
  let quote = ""; // "'", '"', or '`'
  const templateExprDepths = [];

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      const next = j + 1 < line.length ? line[j + 1] : "";

      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          j++;
        }
        continue;
      }

      if (quote) {
        if (ch === "\\") {
          j++; // skip escaped character
          continue;
        }
        if (quote === "`" && ch === "$" && next === "{") {
          templateExprDepths.push(depth);
          depth++;
          quote = "";
          j++;
          continue;
        }
        if (ch === quote) {
          quote = "";
        }
        continue;
      }

      if (ch === "/" && next === "/") {
        break; // line comment
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        j++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        quote = ch;
        continue;
      }

      if (ch === "{") {
        depth++;
        seenOpen = true;
      } else if (ch === "}") {
        depth--;
        if (templateExprDepths.length > 0 && depth === templateExprDepths[templateExprDepths.length - 1]) {
          templateExprDepths.pop();
          quote = "`";
          continue;
        }
        if (seenOpen && depth <= 0) {
          return i;
        }
      }
    }
    // Single- and double-quoted strings do not span unescaped lines in JS/TS/Go/Rust/C/Java
    if (quote === "'" || quote === '"') {
      quote = "";
    }
    if (!seenOpen && i > startIdx + 3) {
      return i;
    }
  }
  return Math.min(lines.length - 1, startIdx + 80);
}

function findIndentBlockEnd(lines, startIdx) {
  const header = lines[startIdx];
  const baseIndent = header.match(/^(\s*)/)[1].length;
  let endIdx = startIdx;
  for (let i = startIdx + 1; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trim()) {
      continue;
    }
    const indent = ln.match(/^(\s*)/)[1].length;
    if (indent <= baseIndent) {
      break;
    }
    endIdx = i;
  }
  return endIdx;
}

function extractPython(lines) {
  const out = [];
  const classStack = [];
  const re = /^(\s*)(async\s+def|def|class)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const indent = m[1].length;
    while (classStack.length && classStack[classStack.length - 1].indent >= indent) {
      classStack.pop();
    }
    const kw = m[2];
    const rawName = m[3];
    const kind = kw === "class" ? "class" : "function";
    const fullName =
      kind === "function" && classStack.length
        ? `${classStack[classStack.length - 1].name}.${rawName}`
        : rawName;
    const endIdx = findIndentBlockEnd(lines, i);
    out.push({
      symbolName: fullName,
      symbolKind: kind,
      startLine: i + 1,
      endLine: endIdx + 1,
      signature: lines[i].trim().slice(0, 200),
      text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
    });
    if (kind === "class") {
      classStack.push({ name: rawName, indent });
    }
  }
  return out;
}

function extractJsTs(lines) {
  const out = [];
  const patterns = [
    { re: /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/, kind: "class" },
    { re: /^(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/, kind: "interface" },
    { re: /^(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/, kind: "type" },
    { re: /^(?:export\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/, kind: "enum" },
    { re: /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\*?\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*[(<]/, kind: "function" },
    { re: /^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/, kind: "function" },
  ];
  const methodRe = /^\s{2,}(?:public|private|protected|static|async|get|set|\s)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*(?::\s*[^\{]+)?\{/;
  const skipMethods = new Set(["if", "for", "while", "switch", "catch", "function", "return"]);

  let currentClass = null;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
      continue;
    }
    if (currentClass && i > currentClass.endIdx) {
      currentClass = null;
    }

    let matched = false;
    const indent = lines[i].match(/^(\s*)/)[1].length;
    if (indent <= 2) {
      for (const p of patterns) {
        const m = trimmed.match(p.re);
        if (!m) continue;
        const name = m[1];
        const endIdx = p.kind === "type" && !trimmed.includes("{") ? i : findBraceBlockEnd(lines, i);
        out.push({
          symbolName: name,
          symbolKind: p.kind,
          startLine: i + 1,
          endLine: endIdx + 1,
          signature: trimmed.slice(0, 200),
          text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
        });
        if (p.kind === "class") {
          currentClass = { name, endIdx };
        }
        matched = true;
        break;
      }
    }
    if (!matched && indent >= 2) {
      const mm = lines[i].match(methodRe);
      if (mm && !skipMethods.has(mm[1])) {
        const endIdx = findBraceBlockEnd(lines, i);
        const symName = currentClass ? `${currentClass.name}.${mm[1]}` : mm[1];
        out.push({
          symbolName: symName,
          symbolKind: "method",
          startLine: i + 1,
          endLine: endIdx + 1,
          signature: trimmed.slice(0, 200),
          text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
        });
      }
    }
  }
  return out;
}

function extractGo(lines) {
  const out = [];
  const funcRe = /^func\s+(?:\(([^)]+)\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
  const typeRe = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const tm = trimmed.match(typeRe);
    if (tm) {
      const endIdx = findBraceBlockEnd(lines, i);
      out.push({
        symbolName: tm[1],
        symbolKind: tm[2],
        startLine: i + 1,
        endLine: endIdx + 1,
        signature: trimmed.slice(0, 200),
        text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
      });
      continue;
    }
    const fm = trimmed.match(funcRe);
    if (fm) {
      const endIdx = findBraceBlockEnd(lines, i);
      let symName = fm[2];
      if (fm[1]) {
        const recv = fm[1].trim().split(/\s+/).pop()?.replace(/^\*/, "");
        if (recv) symName = `${recv}.${symName}`;
      }
      out.push({
        symbolName: symName,
        symbolKind: fm[1] ? "method" : "function",
        startLine: i + 1,
        endLine: endIdx + 1,
        signature: trimmed.slice(0, 200),
        text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
      });
    }
  }
  return out;
}

function extractRust(lines) {
  const out = [];
  const itemRe = /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|impl)\s+([A-Za-z_][A-Za-z0-9_<>:]*)/;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const m = trimmed.match(itemRe);
    if (!m) continue;
    const endIdx = findBraceBlockEnd(lines, i);
    out.push({
      symbolName: m[2],
      symbolKind: m[1] === "fn" ? "function" : m[1],
      startLine: i + 1,
      endLine: endIdx + 1,
      signature: trimmed.slice(0, 200),
      text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
    });
  }
  return out;
}

function extractMarkdown(lines) {
  const headings = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,3})\s+(.+)$/);
    if (m) headings.push({ idx: i, title: m[2].trim() });
  }
  return headings.map((h, idx) => {
    const endIdx = idx + 1 < headings.length ? headings[idx + 1].idx - 1 : lines.length - 1;
    return {
      symbolName: h.title.slice(0, 80),
      symbolKind: "section",
      startLine: h.idx + 1,
      endLine: Math.max(h.idx + 1, endIdx + 1),
      signature: lines[h.idx].trim().slice(0, 200),
      text: lines.slice(h.idx, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
    };
  });
}

function extractGenericBrace(lines) {
  const out = [];
  const re = /^(?:public|private|protected|static|final|abstract|\s)*(class|interface|struct|enum|def|function)\s+([A-Za-z_][A-Za-z0-9_]*)/;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const m = trimmed.match(re);
    if (!m) continue;
    const endIdx = findBraceBlockEnd(lines, i);
    out.push({
      symbolName: m[2],
      symbolKind: m[1],
      startLine: i + 1,
      endLine: endIdx + 1,
      signature: trimmed.slice(0, 200),
      text: lines.slice(i, endIdx + 1).join("\n").slice(0, MAX_CHUNK_CHARS),
    });
  }
  return out;
}

export function chunkFile(filePath, text) {
  const lines = String(text || "").split(/\r?\n/);
  const lang = languageForPath(filePath);
  let symbols = [];

  if (lang === "python") symbols = extractPython(lines);
  else if (lang === "javascript" || lang === "typescript") symbols = extractJsTs(lines);
  else if (lang === "go") symbols = extractGo(lines);
  else if (lang === "rust") symbols = extractRust(lines);
  else if (lang === "markdown") symbols = extractMarkdown(lines);
  else if (lang !== "text") symbols = extractGenericBrace(lines);

  if (symbols.length > 0) return symbols;

  const chunks = [];
  const step = Math.max(1, FALLBACK_WINDOW_LINES - FALLBACK_OVERLAP_LINES);
  for (let start = 0; start < lines.length; start += step) {
    const slice = lines.slice(start, start + FALLBACK_WINDOW_LINES);
    const body = slice.join("\n").trimEnd();
    if (!body) continue;
    const sLine = start + 1;
    const eLine = start + slice.length;
    chunks.push({
      symbolName: `${path.basename(filePath)}#L${sLine}-${eLine}`,
      symbolKind: "block",
      startLine: sLine,
      endLine: eLine,
      signature: (slice[0] || "").trim().slice(0, 160),
      text: body.slice(0, MAX_CHUNK_CHARS),
    });
    if (eLine >= lines.length) break;
  }
  return chunks;
}

export function buildFileSkeleton(relPath, text) {
  const lines = String(text || "").split(/\r?\n/);
  const chunks = chunkFile(relPath, text);
  const imports = [];
  for (const ln of lines.slice(0, 50)) {
    const s = ln.trim();
    if (/^(import |from |use |#include |require\(|using )/.test(s)) {
      imports.push(s.slice(0, 140));
    }
    if (imports.length >= 25) break;
  }

  const out = [`File: ${relPath} (${lines.length} lines)`];
  if (imports.length) {
    out.push("## Imports");
    for (const imp of imports) out.push(imp);
  }
  out.push("## Symbols");
  for (const c of chunks.slice(0, 80)) {
    out.push(`- ${c.symbolKind} ${c.symbolName} [L${c.startLine}-${c.endLine}]: ${c.signature}`);
  }
  if (chunks.length > 80) {
    out.push(`... (+${chunks.length - 80} more symbols)`);
  }
  return out.join("\n");
}

export function extractSymbolSlice(relPath, text, symbolName) {
  const needle = String(symbolName || "").trim().toLowerCase();
  const chunks = chunkFile(relPath, text);
  const match =
    chunks.find((c) => c.symbolName.toLowerCase() === needle) ||
    chunks.find((c) => c.symbolName.toLowerCase().includes(needle));
  if (!match) {
    return {
      found: false,
      file_path: relPath,
      error: `Symbol '${symbolName}' not found in ${relPath}.`,
      available: chunks.map((c) => c.symbolName).slice(0, 30),
    };
  }
  const lines = String(text || "").split(/\r?\n/);
  const numbered = [];
  for (let ln = match.startLine; ln <= Math.min(match.endLine, lines.length); ln++) {
    numbered.push(`${ln}: ${lines[ln - 1]}`);
  }
  return {
    found: true,
    file_path: relPath,
    symbol_name: match.symbolName,
    symbol_kind: match.symbolKind,
    start_line: match.startLine,
    end_line: match.endLine,
    content: numbered.join("\n"),
  };
}
