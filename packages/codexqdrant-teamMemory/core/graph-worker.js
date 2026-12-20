import { workerData, parentPort } from "node:worker_threads";
import { createRequire } from "node:module";
import path from "node:path";
import { getCacheDir } from "./config.js";

import { inventory } from "./graph.js";

const {root} = workerData;
// A long-running host can still start a worker using the previous protocol.
const stamps = workerData.stamps ?? inventory(root);
const runtime = path.join(getCacheDir(), "graph-runtime/node_modules/typescript/lib/typescript.js");
const ts = createRequire(import.meta.url)(runtime);
const files = stamps.map(([rel]) => path.join(root,rel));
if (!files.length) throw Error("No eligible JavaScript or TypeScript files found.");
function extractGraph(ts, root, files) {
  const set = new Set(files), norm = f => f.split(/[\\/]/).join("/");
  const rel = f => norm(path.relative(root,f));
  const host = ts.createCompilerHost({ allowJs: true, moduleResolution: ts.ModuleResolutionKind.Bundler });
  const orig = host.getSourceFile.bind(host);
  host.getSourceFile = (fn, lv, onErr, sh) => set.has(fn) ? orig(fn, lv, onErr, sh) : undefined;
  host.fileExists = fn => set.has(fn);
  host.readFile = fn => set.has(fn) ? ts.sys.readFile(fn) : undefined;
  const prog = ts.createProgram(files, { allowJs: true, noLib: true, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.Latest }, host);
  const checker = prog.getTypeChecker(), nodes = [], edges = [], seen = new Set();
  const ids = new Map(), calls = [];
  for (const f of files) {
    const sf = prog.getSourceFile(f);
    if (!sf) continue;
    function visit(node, owner) {
      if (ts.isFunctionLike(node) && node.body) {
        const variable = ts.isVariableDeclaration(node.parent) ? node.parent : null;
        const binding = ts.isPropertyAssignment(node.parent) ? node.parent.name : variable?.name;
        const callback = ts.isCallExpression(node.parent) && owner !== undefined;
        const name = (node.name || binding)?.getText(sf) ||
          (callback ? nodes[owner].name.slice(0,70) + " › callback" : "");
        if (name) {
          const id = nodes.length;
          const line = sf.getLineAndCharacterOfPosition((variable || node).getStart(sf)).line + 1;
          const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
          nodes.push({id, name, file: rel(f), line, end});
          ids.set(node, id);
          owner = id;
        } else owner = undefined;
      }
      if (owner !== undefined && ts.isCallExpression(node)) calls.push([owner, node]);
      ts.forEachChild(node, child => visit(child, owner));
    }
    visit(sf);
  }
  // Resolve declaration objects after registration, including forward and imported calls.
  for (const [caller, call] of calls) {
    const target = ids.get(checker.getResolvedSignature(call)?.declaration);
    const key = caller + ":" + target;
    if (target === undefined || seen.has(key)) continue;
    seen.add(key);
    edges.push([caller, target]);
  }
  return { nodes, edges };
}
parentPort.postMessage({root, stamps, ...extractGraph(ts, root, files), built: Date.now()});
