#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGES = path.join(ROOT, "packages");
const DIST = path.join(ROOT, "dist");
const AGY_DIR = path.join(PACKAGES, "agyqdrant-teamMemory");
const CODEX_DIR = path.join(PACKAGES, "codexqdrant-teamMemory");
const OPENCODE_DIR = path.join(PACKAGES, "opencodeqdrant-teamMemory");
const ZCODE_DIR = path.join(PACKAGES, "zcodeqdrant-teamMemory");
const T3CODE_DIR = path.join(PACKAGES, "t3codeqdrant-teamMemory");
const DSH_SRC = path.join(PACKAGES, "dshqdrant-teamMemory");
const DSH_MANIFEST = JSON.parse(fs.readFileSync(path.join(DSH_SRC, "package.json"), "utf8"));
const DSH_TGZ = path.join(DIST, `${path.basename(DSH_SRC)}-${DSH_MANIFEST.version}.tgz`);

const CANONICAL_CORE = path.join(PACKAGES, "shared-core");
const TARGET_CORES = [AGY_DIR, CODEX_DIR, OPENCODE_DIR, ZCODE_DIR, T3CODE_DIR, DSH_SRC].map((dir) => path.join(dir, "core"));

const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check");
const buildArchives = args.has("--archives");

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function listCoreFiles(dir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".js") || (f.endsWith(".mjs") && !f.endsWith("test.mjs")))
    .sort();
}

function checkCoreParity() {
  const canonicalFiles = listCoreFiles(CANONICAL_CORE);
  let ok = true;
  for (const target of TARGET_CORES) {
    const targetFiles = fs.existsSync(target) ? listCoreFiles(target) : [];
    if (JSON.stringify(canonicalFiles) !== JSON.stringify(targetFiles)) {
      console.error(`File list mismatch in ${target}`);
      ok = false;
      continue;
    }
    for (const f of canonicalFiles) {
      const a = sha256(path.join(CANONICAL_CORE, f));
      const b = sha256(path.join(target, f));
      if (a !== b) {
        console.error(`Hash mismatch for core/${f} in ${target}`);
        ok = false;
      }
    }
  }
  return ok;
}

function syncCore() {
  const canonicalFiles = listCoreFiles(CANONICAL_CORE);
  for (const target of TARGET_CORES) {
    fs.mkdirSync(target, { recursive: true });
    for (const existing of listCoreFiles(target)) {
      if (!canonicalFiles.includes(existing)) {
        fs.unlinkSync(path.join(target, existing));
      }
    }
    for (const f of canonicalFiles) {
      fs.copyFileSync(path.join(CANONICAL_CORE, f), path.join(target, f));
    }
    console.log(`Synced ${canonicalFiles.length} core files -> ${path.relative(ROOT, target)}`);
  }
}

function packDshTgz() {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-pack-"));
  const pkgDir = path.join(stage, "package");
  try {
    fs.mkdirSync(pkgDir);
    for (const entry of ["package.json", ...DSH_MANIFEST.files]) {
      fs.cpSync(path.join(DSH_SRC, entry), path.join(pkgDir, entry), { recursive: true });
    }
    fs.mkdirSync(DIST, { recursive: true });
    execFileSync("tar", ["-czf", DSH_TGZ, "-C", stage, "package"], { stdio: "inherit" });
    console.log(`Packed ${path.relative(ROOT, DSH_TGZ)} (${fs.statSync(DSH_TGZ).size} bytes)`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function packDistArchives() {
  const archives = [path.basename(DSH_TGZ)];
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "team-memory-dist-"));
  try {
    for (const [src, manifestPath] of [
      [AGY_DIR, "plugin.json"],
      [CODEX_DIR, ".codex-plugin/plugin.json"],
      [OPENCODE_DIR, "package.json"],
      [ZCODE_DIR, ".zcode-plugin/plugin.json"],
      [T3CODE_DIR, "package.json"],
    ]) {
      const folder = path.basename(src);
      const { version } = JSON.parse(fs.readFileSync(path.join(src, manifestPath), "utf8"));
      const tarName = `${folder}-${version}.tar.gz`;
      execFileSync("tar", ["-czf", path.join(DIST, tarName), "-C", PACKAGES, folder], { stdio: "inherit" });
      archives.push(tarName, packZip(PACKAGES, folder, version));
    }

    const folder = path.basename(DSH_SRC);
    const wrapper = path.join(stage, folder);
    fs.mkdirSync(wrapper);
    for (const entry of ["LICENSE", "README.md", "INSTALL_EN.md", "INSTALL_FA.md"]) {
      fs.copyFileSync(path.join(DSH_SRC, entry), path.join(wrapper, entry));
    }
    fs.copyFileSync(DSH_TGZ, path.join(wrapper, path.basename(DSH_TGZ)));
    archives.push(packZip(stage, folder, DSH_MANIFEST.version));
    const checksums = archives.sort().map((name) => `${sha256(path.join(DIST, name))}  ${name}\n`);
    fs.writeFileSync(path.join(DIST, "SHA256SUMS"), checksums.join(""));
    console.log(`Wrote checksums for ${archives.length} archives`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function packZip(parent, folder, version) {
  const target = path.join(DIST, `${folder}-${version}.zip`);
  const staged = path.join(os.tmpdir(), folder + "-" + crypto.randomUUID() + ".zip");
  try {
    execFileSync("zip", ["-qr", staged, folder], { cwd: parent, stdio: "inherit" });
    fs.copyFileSync(staged, target);
    console.log(`Packed ${path.relative(ROOT, target)}`);
    return path.basename(target);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}

if (checkOnly) {
  if (!checkCoreParity()) {
    process.exit(1);
  }
  console.log(`Core parity check passed across all ${TARGET_CORES.length} packages.`);
  process.exit(0);
}

syncCore();
packDshTgz();
if (buildArchives) {
  packDistArchives();
}
if (!checkCoreParity()) {
  process.exit(1);
}
console.log("Sync & pack complete.");
