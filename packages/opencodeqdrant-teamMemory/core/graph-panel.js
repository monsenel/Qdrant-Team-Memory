// Serialized into the standalone dashboard. Keep all dependencies local.
export function graphPanel(el, api) {
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = make("div","graph-view");
  el.replaceChildren(box);
  const controls = make("form","card row");
  const repo = make("input","grow mono");
  repo.placeholder = "Absolute path to an allowed repository";
  repo.setAttribute("aria-label","Repository path");
  const roots = make("datalist","");
  roots.id = "graph-roots";
  repo.setAttribute("list", roots.id);
  const query = make("input","mono");
  query.placeholder = "Function or method";
  query.setAttribute("aria-label","Symbol search");
  const search = make("button","btn primary","Search");
  const back = make("button","btn","← Back");
  back.type = "button";
  back.disabled = true;
  controls.append(repo,roots,query,search,back);
  const status = make("p","muted","Loading local graphs…");
  const body = make("div","");
  box.append(controls,status,body);
  const history = [];
  let current, serial = 0;
  async function run(action,id,remember=true) {
    const request = ++serial;
    const watching = action === "watch";
    if (!watching) status.textContent = "Checking sources and updating the graph…";
    search.disabled = true;
    try {
      const path = repo.value.trim();
      const selected = current && [...current.matches,...current.callers,...current.callees,current.focus].find(n => n?.id === id);
      const term = query.value.trim();
      const d = await api("/graph",{method:"POST",body:{action,repo_path:path,query:term,id,
        built:current?.built, symbol:selected?.name, sourceFile:selected?.file}});
      if (d.unchanged || term !== query.value.trim() || path !== repo.value.trim()) return;
      if (request !== serial) return;
      if (current?.root !== d.root || current?.built !== d.built) history.length = 0;
      else if (remember && current.focus) history.push([current.query,current.focus.id]);
      current = {...d,query:query.value};
      repo.value = d.root;
      back.disabled = !history.length;
      render(d);
    } catch(e) {
      if (request !== serial) return;
      current = undefined;
      status.textContent = e.message;
      body.replaceChildren();
    } finally { if (request === serial) search.disabled = false; }
  }
  function render(d) {
    status.textContent = "JS / TS  ·  Updated " + new Date(d.built).toLocaleString() + " · " + d.ms + " ms · Automatic refresh";
    const strip = make("div","kpis");
    for (const [label,value] of [["Source files",d.files],["Symbols",d.symbols],["Direct call links",d.edges],["Upstream symbols",d.impact]]) {
      const tile = make("div","card");
      tile.append(make("div","muted",label),make("strong","graph-count",value.toLocaleString()));
      strip.append(tile);
    }
    body.replaceChildren(strip);
    if (!d.focus) { body.append(make("p","card","No matching functions. Try part of a symbol name.")); return; }
    const area = make("div","graph-area");
    const node = (n,selected=false) => {
      const btn = make("button","btn graph-node" + (n.id === d.focus.id ? " selected" : ""));
      btn.title = n.file + ":" + n.line;
      const location = btn.title.replace(/^packages\/([a-z]+)qdrant-teamMemory\/core\//,"$1 · ")
        .replace(/^packages\/shared-core\//,"shared · ");
      btn.append(make("b","mono",n.name),make("small","muted mono",location));
      btn.onclick = () => {
        if (n.id === d.focus.id) return source.scrollIntoView({block:"nearest"});
        if (!selected) query.value = n.name;
        run("search",n.id);
      };
      return btn;
    };
    function column(title,items,match=false) {
      const col = make("div","graph-col");
      col.append(make("div","eyebrow",title));
      items.forEach(n => col.append(node(n,match)));
      if (!items.length) col.append(make("p","muted","None resolved"));
      return col;
    }
    const chart = make("div","card graph-chart");
    chart.append(column("Callers · "+d.callers.length,d.callers),make("span","graph-arrow","→"),
      column("Selected symbol",[d.focus]),make("span","graph-arrow","→"),column("Callees · "+d.callees.length,d.callees));
    area.append(column("Matches · "+d.matches.length+" of "+d.total,d.matches,true),chart);
    const source = make("div","card");
    source.append(make("div","card-title mono",d.focus.file+" · lines "+d.focus.line+"–"+d.focus.end),
      make("pre","mono",d.source.split("\n").map((line,i) => String(i+d.focus.line).padStart(5)+"   "+line).join("\n")));
    body.append(area,source);
    if (d.truncated) status.textContent += " Showing up to 60 links per side.";
  }
  const timer = setInterval(() => {
    if (!box.isConnected) return clearInterval(timer);
    if (document.hidden || !current || search.disabled || repo.value !== current.root || query.value !== current.query) return;
    run("watch", current.focus?.id, false);
  }, 15000);
  controls.onsubmit = e => { e.preventDefault(); run("search"); };

  back.onclick = () => { const prev = history.pop(); if (prev) {query.value = prev[0]; run("search",prev[1],false);} };
  api("/graph",{method:"POST",body:{action:"list"}}).then(({roots: paths}) => {
    paths.forEach(p => roots.append(new Option(p,p)));
    if (!paths.length) { status.textContent = "Enter an allowed checkout path. Search builds the graph automatically."; return; }
    if (repo.value) return;
    repo.value = paths[0];
    if (repo.value.endsWith("/team-memory")) query.value = "searchCode";
    run("search");
  }).catch(e => { status.textContent = e.message; });
}
