  /* ========== Управление с телефона ========== */

  const remote = {
    enabled: false,
    url: "",
    version: 0,
    cid: `desktop-${Math.random().toString(16).slice(2, 8)}`,
    lastCommand: 0,
    lastNav: 0,
    docVersion: 0,
    publishTimer: null,
    polling: false,
    applying: false,
    origin: "",
    deferred: null,
    deferredOrigin: "",
    clients: [],
    deskLocked: false,
    deskBeat: 0,
    ngrokTokens: [],
    ngrokActiveId: "",
    ngrokActiveLabel: "",
    ngrokUsageTimer: 0,
    ngrokUsagePolling: false,
  };

  const NET_KIND = {
    session: "сессия",
    client: "клиент",
    sync: "синхр.",
    command: "команда",
    nav: "навиг.",
    http: "http",
    telegram: "telegram",
    ngrok: "ngrok",
    disk: "диск",
  };

  const CONSOLE_VIEWS = { net: "Сеть", log: "Лог", tg: "Мост TG", ngrok: "Мост Ngrok", disk: "Диск", edge: "WebView", perf: "Производительность" };
  const CONSOLE_EMPTY = {
    net: "Пока нет событий. Включите доступ — здесь появятся подключения, синхронизация, Telegram и ngrok.",
    log: "Пока нет записей. Здесь появятся правки отчёта, открытие файла и изменения настроек: что, где и когда.",
    tg: "Пока нет обмена с Telegram. Слева вопрос бота, справа ответ компьютера. Строку можно раскрыть.",
    ngrok: "Пока нет запросов через ngrok. Слева запрос, справа ответ компьютера. Служебные опросы сюда не пишутся.",
    disk: "Пока роста нет. Здесь папки кэша окна и файлы, которые программа сама записала: путь и сколько байт прибавилось.",
    edge: "Процессов msedgewebview2.exe не видно. Когда процесс пишет на диск, строка показывает pid, сколько байт прибавилось, всего записано и прочитано.",
    perf: "Оставьте этот раздел открытым, воспроизведите торможение на большом отчёте и скопируйте собранную диагностику.",
  };
  const netConsole = {
    view: "net",
    last: { net: 0, log: 0, tg: 0, ngrok: 0, disk: 0, edge: 0 },
    timer: 0,
    stick: true,
    drag: null,
  };
  const NET_CONSOLE_MIN_W = 360;
  const NET_CONSOLE_MIN_H = 220;

  function netConsoleOpen() {
    return !!$("net-console") && !$("net-console").hidden;
  }

  function loadNetConsoleSize() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_NET_CONSOLE) || "null");
      const w = Number(raw?.w);
      const h = Number(raw?.h);
      if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
      if (Math.round(w) === 440) w = 880;
      return { w, h };
    } catch {
      return null;
    }
  }

  function clampNetConsoleSize(w, h) {
    const maxW = Math.max(NET_CONSOLE_MIN_W, window.innerWidth - 24);
    const maxH = Math.max(NET_CONSOLE_MIN_H, window.innerHeight - 24);
    return {
      w: Math.min(maxW, Math.max(NET_CONSOLE_MIN_W, Math.round(w))),
      h: Math.min(maxH, Math.max(NET_CONSOLE_MIN_H, Math.round(h))),
    };
  }

  function applyNetConsoleSize(box) {
    const el = box || $("net-console");
    if (!el) return;
    const saved = loadNetConsoleSize();
    if (!saved) return;
    const { w, h } = clampNetConsoleSize(saved.w, saved.h);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  }

  function persistNetConsoleSize(box) {
    const el = box || $("net-console");
    if (!el) return;
    const r = el.getBoundingClientRect();
    const { w, h } = clampNetConsoleSize(r.width, r.height);
    try {
      localStorage.setItem(LS_NET_CONSOLE, JSON.stringify({ w, h }));
    } catch {
      /* ignore */
    }
  }

  function toggleNetConsole(force) {
    const show = force == null ? !netConsoleOpen() : !!force;
    if (show) openNetConsole();
    else closeNetConsole();
  }

  function openNetConsole() {
    const box = $("net-console");
    if (!box) return;
    box.hidden = false;
    applyNetConsoleSize(box);
    $("remote-console-open")?.classList.add("on");
    if (!netConsole.timer) netConsole.timer = setInterval(() => pollNetConsole(), 800);
    if (netConsole.view === "perf") { perfStart(); renderPerfDiagnostics(); }
    else pollNetConsole(true);
  }

  function closeNetConsole() {
    perfStop();
    const box = $("net-console");
    const foldButton = $("net-console-fold");
    if (box) {
      box.hidden = true;
      box.classList.remove("is-collapsed");
    }
    if (foldButton) {
      foldButton.setAttribute("aria-expanded", "true");
      foldButton.setAttribute("title", "Свернуть консоль");
      foldButton.textContent = "—";
    }
    $("remote-console-open")?.classList.remove("on");
    if (netConsole.timer) clearInterval(netConsole.timer);
    netConsole.timer = 0;
  }

  function toggleNetConsoleFold() {
    const box = $("net-console");
    const button = $("net-console-fold");
    if (!box || !button) return;
    const collapsed = box.classList.toggle("is-collapsed");
    button.setAttribute("aria-expanded", collapsed ? "false" : "true");
    button.setAttribute("title", collapsed ? "Развернуть консоль" : "Свернуть консоль");
    button.textContent = collapsed ? ">_" : "—";
    closeConsoleMenu();
  }

  function formatNetTime(ts) {
    const d = new Date((Number(ts) || 0) * 1000);
    if (!Number.isFinite(d.getTime())) return "—";
    return d.toLocaleTimeString("ru-RU", { hour12: false });
  }

  function consolePane() {
    return document.querySelector(`[data-console-pane="${netConsole.view}"]`);
  }

  function consoleMenuOpen() {
    const menu = $("nc-switch-menu");
    return !!menu && !menu.hidden;
  }

  function closeConsoleMenu() {
    const menu = $("nc-switch-menu");
    const btn = $("nc-switch-btn");
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function paintConsoleChrome() {
    const view = netConsole.view;
    document.querySelectorAll("[data-console-pane]").forEach((el) => {
      el.hidden = el.dataset.consolePane !== view;
    });
    document.querySelectorAll("[data-console-only]").forEach((el) => {
      let show = el.dataset.consoleOnly === view;
      if (show && el.classList.contains("bridge-legend")) {
        const pane = document.querySelector(`[data-console-pane="${el.dataset.consoleOnly}"]`);
        show = !!(pane && pane.children.length);
      }
      el.hidden = !show;
    });
    const label = $("nc-switch-label");
    if (label) label.textContent = CONSOLE_VIEWS[view] || "Сеть";
    document.querySelectorAll("#nc-switch-menu [data-console-view]").forEach((btn) => {
      btn.setAttribute("aria-selected", btn.dataset.consoleView === view ? "true" : "false");
    });
    const empty = $("net-console-empty");
    const pane = consolePane();
    if (empty) {
      empty.hidden = !!(pane && pane.children.length);
      empty.textContent = CONSOLE_EMPTY[view] || CONSOLE_EMPTY.net;
    }
  }

  function stickConsole() {
    const body = $("net-console-body");
    if (netConsole.stick && body) body.scrollTop = body.scrollHeight;
  }

  function scrollConsoleEnd() {
    const body = $("net-console-body");
    if (!body) return;
    netConsole.stick = true;
    body.scrollTop = body.scrollHeight;
  }

  function appendNetConsoleEvents(events) {
    const log = $("net-console-log");
    if (!log || !events.length) return;
    const body = $("net-console-body");
    const stick = netConsole.stick || (body && body.scrollHeight - body.scrollTop - body.clientHeight < 28);
    events.forEach((ev) => {
      const row = document.createElement("div");
      row.className = `nc-row ${ev.level || "info"}`;
      const src = ev.source ? ` <span class="nc-src">${esc(ev.source)}</span>` : "";
      row.innerHTML = `<span class="nc-time">${esc(formatNetTime(ev.ts))}</span><span class="nc-kind">${esc(
        NET_KIND[ev.kind] || ev.kind || ""
      )}</span><span class="nc-text">${esc(ev.text || "")}${src}</span>`;
      log.appendChild(row);
    });
    while (log.children.length > 500) log.removeChild(log.firstChild);
    netConsole.stick = stick;
    paintConsoleChrome();
    if (stick) stickConsole();
  }

  function appendAppLog(events) {
    const log = $("app-console-log");
    if (!log || !events.length) return;
    events.forEach((ev) => {
      const row = document.createElement("div");
      row.className = "log-row";
      row.innerHTML = `<span class="log-time">${esc(formatNetTime(ev.ts))}</span><span class="log-where">${esc(
        ev.where || "программа"
      )}</span><span class="log-what">${esc(ev.what || "")}</span><span class="log-actor">${esc(ev.actor || "")}</span>`;
      log.appendChild(row);
    });
    while (log.children.length > 400) log.removeChild(log.firstChild);
    paintConsoleChrome();
    stickConsole();
  }

  function appendDisk(events, view) {
    const log = $(view === "edge" ? "edge-console-log" : "disk-console-log");
    if (!log || !events.length) return;
    const body = $("net-console-body");
    const stick = netConsole.stick || (body && body.scrollHeight - body.scrollTop - body.clientHeight < 28);
    events.forEach((ev) => {
      const row = document.createElement("div");
      row.className = "log-row";
      const plus = `+${fmtBytes(ev.bytes)}`;
      const now = ev.note || (ev.fresh ? "новый файл" : `сейчас ${fmtBytes(ev.total)}`);
      row.innerHTML = `<span class="log-time">${esc(formatNetTime(ev.ts))}</span><span class="log-where">${esc(ev.path || "")}</span><span class="log-what">${esc(plus)} · ${esc(now)}</span>`;
      log.appendChild(row);
    });
    while (log.children.length > 400) log.removeChild(log.firstChild);
    netConsole.stick = stick;
    paintConsoleChrome();
    if (stick) stickConsole();
  }

  function fmtBytes(n) {
    n = Math.max(0, Number(n) || 0);
    if (n < 1024) return `${Math.round(n)} Б`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} КБ`;
    if (n < 1073741824) return `${(n / 1048576).toFixed(1)} МБ`;
    return `${(n / 1073741824).toFixed(2)} ГБ`;
  }


  function renderEdgeSnapshot(data) {
    const summary = $("edge-console-summary");
    const tableBox = $("edge-console-log");
    if (!summary || !tableBox) return;
    const totals = data.totals || {};
    const processes = Array.isArray(data.processes) ? data.processes : [];
    summary.replaceChildren();
    [
      ["Процессов FinMaster", String(totals.process_count || 0)],
      ["Скорость записи", fmtBytes(totals.write_rate) + "/с"],
      ["Записано процессами", fmtBytes(totals.written)],
      ["Прочитано процессами", fmtBytes(totals.read)],
    ].forEach(([label, value]) => {
      const card = document.createElement("div"); card.className = "edge-kpi";
      const caption = document.createElement("span"); caption.textContent = label;
      const number = document.createElement("strong"); number.textContent = value;
      card.append(caption, number); summary.appendChild(card);
    });
    tableBox.replaceChildren();
    if (!processes.length) {
      const empty = document.createElement("div"); empty.className = "edge-empty";
      empty.textContent = "Процессы WebView2, принадлежащие FinMaster, не обнаружены.";
      tableBox.appendChild(empty); return;
    }
    const wrap = document.createElement("div"); wrap.className = "edge-table-scroll";
    const table = document.createElement("table"); table.className = "edge-process-table";
    const thead = document.createElement("thead"), headRow = document.createElement("tr");
    ["Процесс / назначение","PID / родитель","Запись сейчас","Записано всего","Прочитано","Куда пишет"].forEach((label) => {
      const th = document.createElement("th"); th.textContent = label; headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    const tbody = document.createElement("tbody");
    const addCell = (row, primary, secondary, className) => {
      const td = document.createElement("td"); if (className) td.className = className;
      const strong = document.createElement("strong"); strong.textContent = primary; td.appendChild(strong);
      if (secondary) { const small = document.createElement("small"); small.textContent = secondary; td.appendChild(small); }
      row.appendChild(td); return td;
    };
    processes.forEach((item) => {
      const row = document.createElement("tr");
      addCell(row,item.exe || "msedgewebview2.exe",item.role || "Процесс WebView2");
      addCell(row,"PID " + item.pid,"родитель: " + (item.parent || "—") + " · " + (item.ppid || "—"));
      const cls=item.write_rate>=1048576?"edge-rate hot":item.write_rate>=262144?"edge-rate warm":"edge-rate";
      addCell(row,fmtBytes(item.write_rate)+"/с","+"+fmtBytes(item.write_delta)+" за замер",cls);
      addCell(row,fmtBytes(item.write_bytes),(item.write_ops||0)+" операций записи");
      addCell(row,fmtBytes(item.read_bytes),(item.read_ops||0)+" операций чтения");
      const location=addCell(row,item.where_kind||"Путь",item.where||"Путь не определён","edge-location");
      location.title=item.command_line||item.where||"";
      tbody.appendChild(row);
    });
    table.append(thead,tbody); wrap.appendChild(table); tableBox.appendChild(wrap);
    const note=document.createElement("p"); note.className="edge-footnote";
    note.textContent="Счётчики показывают I/O каждого процесса. Путь — папка профиля или кэша из параметров запуска; Windows не предоставляет этим счётчикам точную разбивку по каждому открытому файлу.";
    tableBox.appendChild(note);
  }

  function bridgeText(value) {
    if (value == null || value === "") return "—";
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }

  function appendBridge(view, events) {
    const board = $(view === "tg" ? "bridge-tg" : "bridge-ngrok");
    if (!board || !events.length) return;
    events.forEach((ev) => {
      const card = document.createElement("article");
      card.className = "bridge-card";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "bridge-toggle";
      toggle.innerHTML = `<span>${esc(formatNetTime(ev.ts))}</span><span class="bridge-who">${esc(
        ev.who || ""
      )}</span><span class="bridge-chevron" aria-hidden="true"></span>`;
      const cols = document.createElement("div");
      cols.className = "bridge-cols";
      const reply = document.createElement("p");
      reply.className = "bridge-col bridge-col-pc";
      reply.textContent = ev.reply || "Без ответа";
      const ask = document.createElement("p");
      ask.className = "bridge-col bridge-col-ask";
      ask.textContent = ev.ask || "—";
      cols.append(ask, reply);
      const raw = document.createElement("div");
      raw.className = "bridge-raw";
      raw.hidden = true;
      const rawCols = document.createElement("div");
      rawCols.className = "bridge-cols";
      const replyPre = document.createElement("pre");
      replyPre.textContent = bridgeText(ev.reply_body);
      const askPre = document.createElement("pre");
      askPre.textContent = bridgeText(ev.ask_body);
      rawCols.append(askPre, replyPre);
      raw.append(rawCols);
      toggle.addEventListener("click", () => {
        const open = card.classList.toggle("is-open");
        raw.hidden = !open;
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      toggle.setAttribute("aria-expanded", "false");
      card.append(toggle, cols, raw);
      board.appendChild(card);
    });
    while (board.children.length > 250) board.removeChild(board.firstChild);
    paintConsoleChrome();
    stickConsole();
  }

  function clearConsolePane(view) {
    const pane = document.querySelector(`[data-console-pane="${view}"]`);
    if (pane) pane.replaceChildren();
    if (view === "edge") $("edge-console-summary")?.replaceChildren();
  }

  async function setConsoleView(view) {
    if (!CONSOLE_VIEWS[view]) view = "net";
    netConsole.view = view;
    try {
      localStorage.setItem("finmaster.console.view", view);
    } catch {
      /* ignore */
    }
    closeConsoleMenu();
    paintConsoleChrome();
    if (view === "perf") { perfStart(); renderPerfDiagnostics(); }
    else { perfStop(); if (!consolePane()?.children.length) await pollNetConsole(true); }
    scrollConsoleEnd();
    requestAnimationFrame(scrollConsoleEnd);
  }

  async function pollNetConsole(reset) {
    if (!netConsoleOpen() || document.hidden) return;
    const view = netConsole.view;
    if (view === "perf") return;
    try {
      if (reset) {
        netConsole.last[view] = 0;
        clearConsolePane(view);
        paintConsoleChrome();
      }
      const data = await apiGet(`/api/console?view=${encodeURIComponent(view)}&since=${netConsole.last[view] || 0}`);
      const events = data.events || [];
      if (view === "edge") renderEdgeSnapshot(data);
      else if (events.length) {
        if (view === "log") appendAppLog(events);
        else if (view === "tg" || view === "ngrok") appendBridge(view, events);
        else if (view === "disk") appendDisk(events, view);
        else appendNetConsoleEvents(events);
      }
      if (typeof data.last_id === "number") netConsole.last[view] = data.last_id;
      paintConsoleChrome();
    } catch {
      /* консоль только с компьютера */
    }
  }


  const perfDiagnostics = { active:false, startedAt:0, lastTick:0, timer:0, systemTimer:0, systemPending:false, generation:0, observersPrimed:false, observer:null, observers:[], samples:[], tasks:[], frames:[], events:[], shifts:[], errors:[], unsupported:[], system:[], mutationObserver:null, rafId:0, lastFrame:0, mutationCounts:{added:0,removed:0} };
  function perfSample() {
    const now=performance.now(), memory=performance.memory||null;
    let orderNodes=0,lineNodes=0,tableRows=0;
    try{
      document.querySelectorAll("[data-order-id],.order-card,.order-row,[data-line-id],.order-line,.line-row,tbody tr").forEach(node=>{
        if(node.matches("[data-order-id],.order-card,.order-row"))orderNodes++;
        if(node.matches("[data-line-id],.order-line,.line-row"))lineNodes++;
        if(node.matches("tbody tr"))tableRows++;
      });
    }catch{}
    perfDiagnostics.samples.push({
      at_ms:Math.round(now),
      event_loop_lag_ms:perfDiagnostics.lastTick?Math.round(Math.max(0,now-perfDiagnostics.lastTick-1000)):0,
      dom_elements:document.getElementsByTagName("*").length,
      order_nodes:orderNodes,
      line_nodes:lineNodes,
      table_rows:tableRows,
      js_heap_used_bytes:memory?memory.usedJSHeapSize:null,
      js_heap_total_bytes:memory?memory.totalJSHeapSize:null,
      js_heap_limit_bytes:memory?memory.jsHeapSizeLimit:null,
      dom_added_nodes:perfDiagnostics.mutationCounts.added,
      dom_removed_nodes:perfDiagnostics.mutationCounts.removed
    });
    perfDiagnostics.mutationCounts={added:0,removed:0};
    perfDiagnostics.lastTick=now;
    if(perfDiagnostics.samples.length>180)perfDiagnostics.samples.shift();
  }
  function perfObserve(type,callback,options){
    if(typeof PerformanceObserver==="undefined")return false;
    try{const observer=new PerformanceObserver(list=>{if(perfDiagnostics.active)callback(list.getEntries());});observer.observe({type,...options});perfDiagnostics.observers.push(observer);return true;}catch{return false;}
  }
  async function perfSystemSample(){
    if(!perfDiagnostics.active||perfDiagnostics.systemPending)return;
    const generation=perfDiagnostics.generation;
    perfDiagnostics.systemPending=true;
    try{const data=await apiGet("/api/console?view=perf-system");if(data&&data.ok&&generation===perfDiagnostics.generation){perfDiagnostics.system.push(data);if(perfDiagnostics.system.length>120)perfDiagnostics.system.shift();}}
    catch{if(generation===perfDiagnostics.generation&&!perfDiagnostics.unsupported.includes("Системные счётчики недоступны"))perfDiagnostics.unsupported.push("Системные счётчики недоступны");}
    finally{if(generation===perfDiagnostics.generation)perfDiagnostics.systemPending=false;}
  }
  function perfStart(){
    if(perfDiagnostics.active)return;
    perfDiagnostics.active=true;
    if(!perfDiagnostics.startedAt){
      perfDiagnostics.startedAt=Date.now();
      window.addEventListener("error",e=>{perfDiagnostics.errors.push({type:"error",error_name:String(e.error?.name||"Error")});if(perfDiagnostics.errors.length>30)perfDiagnostics.errors.shift();});
      window.addEventListener("unhandledrejection",e=>{perfDiagnostics.errors.push({type:"unhandledrejection",error_name:String(e.reason?.name||"PromiseRejection")});if(perfDiagnostics.errors.length>30)perfDiagnostics.errors.shift();});
      document.addEventListener("visibilitychange",()=>{perfDiagnostics.lastTick=performance.now();perfDiagnostics.lastFrame=0;});
    }
    perfDiagnostics.lastTick=performance.now();
    perfDiagnostics.lastFrame=0;
    const buffered=!perfDiagnostics.observersPrimed;
    const add=(list,item,limit=120)=>{list.push(item);if(list.length>limit)list.shift();};
    if(!perfObserve("longtask",entries=>entries.forEach(e=>add(perfDiagnostics.tasks,{start_ms:Math.round(e.startTime),duration_ms:Math.round(e.duration*100)/100,attribution_types:(e.attribution||[]).slice(0,4).map(a=>String(a.containerType||"unknown"))})),{buffered}))perfDiagnostics.unsupported.push("Long Tasks API недоступен");
    if(!perfObserve("long-animation-frame",entries=>entries.forEach(e=>add(perfDiagnostics.frames,{start_ms:Math.round(e.startTime),duration_ms:Math.round(e.duration*100)/100,blocking_duration_ms:Math.round(e.blockingDuration||0),render_start_ms:Math.round(e.renderStart||0),style_layout_start_ms:Math.round(e.styleAndLayoutStart||0),scripts:(e.scripts||[]).slice(0,5).map(s=>({duration_ms:Math.round(s.duration*100)/100,execution_start_ms:Math.round(s.executionStart||0),invoker_type:String(s.invokerType||""),function_name:String(s.sourceFunctionName||"").slice(0,80)}))})),{buffered}))perfDiagnostics.unsupported.push("Long Animation Frames API недоступен");
    if(!perfObserve("event",entries=>entries.forEach(e=>add(perfDiagnostics.events,{event:String(e.name||"").slice(0,32),start_ms:Math.round(e.startTime),duration_ms:Math.round(e.duration*100)/100,input_delay_ms:Math.max(0,Math.round((e.processingStart-e.startTime)*100)/100),processing_ms:Math.max(0,Math.round((e.processingEnd-e.processingStart)*100)/100)})),{buffered,durationThreshold:16}))perfDiagnostics.unsupported.push("Event Timing API недоступен");
    if(!perfObserve("layout-shift",entries=>entries.forEach(e=>add(perfDiagnostics.shifts,{start_ms:Math.round(e.startTime),value:Math.round(e.value*10000)/10000,had_recent_input:!!e.hadRecentInput})),{buffered}))perfDiagnostics.unsupported.push("Layout Shift API недоступен");
    perfDiagnostics.observersPrimed=true;
    if(typeof MutationObserver!=="undefined"){
      try{perfDiagnostics.mutationObserver=new MutationObserver(records=>records.forEach(r=>{perfDiagnostics.mutationCounts.added+=r.addedNodes?.length||0;perfDiagnostics.mutationCounts.removed+=r.removedNodes?.length||0;}));perfDiagnostics.mutationObserver.observe(document.documentElement,{subtree:true,childList:true});}catch{perfDiagnostics.unsupported.push("MutationObserver недоступен");}
    }
    perfDiagnostics.lastFrame=0;
    const frame=ts=>{if(!perfDiagnostics.active)return;if(perfDiagnostics.lastFrame&&ts-perfDiagnostics.lastFrame>50)add(perfDiagnostics.frames,{kind:"frame_gap",start_ms:Math.round(perfDiagnostics.lastFrame),duration_ms:Math.round((ts-perfDiagnostics.lastFrame)*100)/100,blocking_duration_ms:0,scripts:[]});perfDiagnostics.lastFrame=ts;perfDiagnostics.rafId=requestAnimationFrame(frame);};
    perfDiagnostics.rafId=requestAnimationFrame(frame);
    perfSample();perfSystemSample();
    perfDiagnostics.timer=setInterval(()=>{if(!perfDiagnostics.active||document.hidden)return;perfSample();renderPerfDiagnostics();},1000);
    perfDiagnostics.systemTimer=setInterval(()=>{if(!document.hidden)perfSystemSample();},2000);
  }
  async function perfReset(){
    perfDiagnostics.generation++;
    perfDiagnostics.systemPending=false;
    for(const key of ["samples","tasks","frames","events","shifts","errors","system"])perfDiagnostics[key].length=0;
    perfDiagnostics.startedAt=Date.now();
    perfDiagnostics.lastTick=performance.now();
    perfDiagnostics.lastFrame=0;
    perfDiagnostics.mutationCounts={added:0,removed:0};
    try{performance.clearResourceTimings();}catch{}
    try{await apiPost("/api/console/clear",{view:"perf"});}catch{}
    if(perfDiagnostics.active)await perfSystemSample();
    renderPerfDiagnostics();
  }

  function perfStop(){
    perfDiagnostics.active=false;
    if(perfDiagnostics.timer)clearInterval(perfDiagnostics.timer);
    if(perfDiagnostics.systemTimer)clearInterval(perfDiagnostics.systemTimer);
    perfDiagnostics.timer=perfDiagnostics.systemTimer=0;
    if(perfDiagnostics.rafId)cancelAnimationFrame(perfDiagnostics.rafId);
    perfDiagnostics.rafId=0;
    if(perfDiagnostics.mutationObserver){perfDiagnostics.mutationObserver.disconnect();perfDiagnostics.mutationObserver=null;}
    perfDiagnostics.observers.forEach(o=>{try{o.disconnect();}catch{}});
    perfDiagnostics.observers=[];
  }
  function perfReport(){
    const s=perfDiagnostics.samples,max=k=>s.reduce((m,x)=>Math.max(m,Number(x[k])||0),0);
    const latest=s[s.length-1]||{},sys=perfDiagnostics.system||[];
    const resources=performance.getEntriesByType("resource").filter(x=>x.duration>=30&&!/^(data:|blob:)/i.test(x.name)).map(x=>{
      let resource="resource";
      try{const u=new URL(x.name,location.href);resource=u.protocol==="file:"?"локальный ресурс":(u.origin===location.origin?u.pathname.split("/").map(p=>/^\d{3,}$/.test(p)?":id":p).join("/").slice(0,180):u.hostname);}catch{}
      return {resource,duration_ms:Math.round(x.duration*100)/100,dns_ms:Math.round(Math.max(0,x.domainLookupEnd-x.domainLookupStart)*100)/100,connect_ms:Math.round(Math.max(0,x.connectEnd-x.connectStart)*100)/100,request_wait_ms:Math.round(Math.max(0,x.responseStart-x.requestStart)*100)/100,download_ms:Math.round(Math.max(0,x.responseEnd-x.responseStart)*100)/100,transfer_bytes:x.transferSize||null,decoded_bytes:x.decodedBodySize||null,initiator:x.initiatorType||""};
    }).sort((a,b)=>b.duration_ms-a.duration_ms).slice(0,40);
    const nav=performance.getEntriesByType("navigation")[0];
    const navigation=nav?{dns_ms:Math.round(nav.domainLookupEnd-nav.domainLookupStart),connect_ms:Math.round(nav.connectEnd-nav.connectStart),server_wait_ms:Math.round(nav.responseStart-nav.requestStart),download_ms:Math.round(nav.responseEnd-nav.responseStart),dom_interactive_ms:Math.round(nav.domInteractive),dom_content_loaded_ms:Math.round(nav.domContentLoadedEventEnd),load_ms:Math.round(nav.loadEventEnd)}:null;
    const peaks={event_loop_lag_ms:max("event_loop_lag_ms"),dom_elements:max("dom_elements"),order_nodes:max("order_nodes"),line_nodes:max("line_nodes"),table_rows:max("table_rows"),js_heap_used_bytes:max("js_heap_used_bytes"),mutation_added_nodes:s.reduce((n,x)=>n+(x.dom_added_nodes||0),0),mutation_removed_nodes:s.reduce((n,x)=>n+(x.dom_removed_nodes||0),0)};
    return {
      format:"FinMaster.PerformanceDiagnostics",schema_version:2,captured_at:new Date().toISOString(),
      duration_seconds:perfDiagnostics.startedAt?Math.round((Date.now()-perfDiagnostics.startedAt)/1000):0,
      privacy:{report_contents:false,customer_and_order_names:false,report_file_paths:false,network_query_strings:false,dom_text_and_selectors:false,process_command_lines:false},
      environment:{browser_engine:"WebView2 / Chromium",hardware_concurrency:navigator.hardwareConcurrency||null,device_memory_gb:navigator.deviceMemory||null,viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio||1},visibility:document.visibilityState},
      current:{dom_elements:latest.dom_elements??document.getElementsByTagName("*").length,order_nodes:latest.order_nodes??0,line_nodes:latest.line_nodes??0,table_rows:latest.table_rows??0,js_heap_used_bytes:latest.js_heap_used_bytes??null,js_heap_total_bytes:latest.js_heap_total_bytes??null,js_heap_limit_bytes:latest.js_heap_limit_bytes??null,system:sys[sys.length-1]||null},
      peaks,long_tasks:perfDiagnostics.tasks.slice().sort((a,b)=>b.duration_ms-a.duration_ms).slice(0,40),
      long_frames:perfDiagnostics.frames.slice().sort((a,b)=>b.duration_ms-a.duration_ms).slice(0,50),
      slow_interactions:perfDiagnostics.events.slice().sort((a,b)=>b.duration_ms-a.duration_ms).slice(0,50),
      layout_shifts:perfDiagnostics.shifts.slice().sort((a,b)=>b.value-a.value).slice(0,40),
      dom_mutations:{samples:s.map(x=>({at_ms:x.at_ms,added:x.dom_added_nodes,removed:x.dom_removed_nodes})),totals:{added:peaks.mutation_added_nodes,removed:peaks.mutation_removed_nodes}},
      system_samples:sys.slice(-90),navigation,slow_resources:resources,samples:s,runtime_errors:perfDiagnostics.errors,
      unsupported:[...new Set(perfDiagnostics.unsupported)],
      limitations:["Long Tasks и Long Animation Frames показывают длительность блокировки, но не полный CPU call stack.","Процессные CPU/RAM и системные счётчики доступны только в Windows и могут отсутствовать при ограничении прав."]
    };
  }
  function renderPerfDiagnostics(){
    if(netConsole.view!=="perf")return;
    const pane=$("perf-console-pane");if(!pane)return;
    const r=perfReport(),v=r.current,t=v.system?.totals||{};
    const cards=[["DOM",v.dom_elements],["Заказы",v.order_nodes],["Строки",v.line_nodes+v.table_rows],["JS Heap",v.js_heap_used_bytes==null?"—":fmtBytes(v.js_heap_used_bytes)],["CPU системы",t.cpu_percent==null?"—":t.cpu_percent+"%"],["RAM системы",t.ram_used_bytes==null?"—":fmtBytes(t.ram_used_bytes)],["CPU FinMaster",t.app_cpu_percent==null?"—":t.app_cpu_percent+"%"],["RAM процессов",t.process_working_set_bytes==null?"—":fmtBytes(t.process_working_set_bytes)],["I/O чтение",t.read_bytes_per_sec==null?"—":fmtBytes(t.read_bytes_per_sec)+"/с"],["I/O запись",t.write_bytes_per_sec==null?"—":fmtBytes(t.write_bytes_per_sec)+"/с"],["Задержка",r.peaks.event_loop_lag_ms+" мс"],["Long Tasks",perfDiagnostics.tasks.length],["Долгие кадры",perfDiagnostics.frames.length],["Медленные действия",perfDiagnostics.events.length]];
    pane.replaceChildren();
    const grid=document.createElement("div");grid.className="perf-summary";
    cards.forEach(([label,value])=>{const card=document.createElement("div");card.className="perf-kpi";const a=document.createElement("span"),b=document.createElement("strong");a.textContent=label;b.textContent=String(value);card.append(a,b);grid.appendChild(card);});
    pane.appendChild(grid);
    const note=document.createElement("p");note.className="perf-note";note.textContent="Сбор активен: "+(perfDiagnostics.active?"да":"нет")+". Системные показатели обновляются раз в 2 секунды.";pane.appendChild(note);
  }
  function perfFormatNumber(value, digits=1) {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    return Number(value).toLocaleString("ru-RU", { maximumFractionDigits: digits });
  }

  function perfFormatDiagnostics(report) {
    const lines = [];
    const add = (...items) => lines.push(...items);
    const bytes = value => value == null ? "—" : fmtBytes(value);
    const duration = value => value == null ? "—" : perfFormatNumber(value, 2) + " мс";
    const current = report.current || {};
    const peaks = report.peaks || {};
    const system = report.system_samples || [];
    const totals = system.map(x => x.totals || {});
    const maxOf = key => totals.reduce((max, x) => Math.max(max, Number(x[key]) || 0), 0);
    const latestTotals = totals[totals.length - 1] || {};
    const tasks = (report.long_tasks || []).slice().sort((a,b) => b.duration_ms-a.duration_ms);
    const frames = (report.long_frames || []).filter(x => x.kind !== "frame_gap").slice().sort((a,b) => b.duration_ms-a.duration_ms);
    const gaps = (report.long_frames || []).filter(x => x.kind === "frame_gap").slice().sort((a,b) => b.duration_ms-a.duration_ms);
    const events = (report.slow_interactions || []).slice().sort((a,b) => b.duration_ms-a.duration_ms);
    const resources = report.slow_resources || [];
    const issues = [];
    if ((peaks.event_loop_lag_ms || 0) >= 1000) issues.push("Критическая задержка интерфейса: " + duration(peaks.event_loop_lag_ms));
    else if ((peaks.event_loop_lag_ms || 0) >= 200) issues.push("Заметные задержки интерфейса: " + duration(peaks.event_loop_lag_ms));
    if ((peaks.dom_elements || 0) >= 100000) issues.push("Очень большой DOM: " + perfFormatNumber(peaks.dom_elements, 0) + " элементов");
    if (tasks.some(x => x.duration_ms >= 1000)) issues.push("Обнаружены задачи JavaScript длительностью более 1 секунды");
    if (frames.some(x => x.duration_ms >= 500)) issues.push("Обнаружены длительные кадры отрисовки");
    if (maxOf("process_private_bytes") >= 2 * 1024 * 1024 * 1024) issues.push("Высокое потребление приватной памяти деревом процессов: " + bytes(maxOf("process_private_bytes")));
    add(
      "ОТЧЁТ ДИАГНОСТИКИ ПРОИЗВОДИТЕЛЬНОСТИ FINMASTER",
      "Сформирован: " + new Date(report.captured_at || Date.now()).toLocaleString("ru-RU"),
      "Длительность записи: " + perfFormatNumber(report.duration_seconds, 0) + " с",
      "Формат: человекочитаемый отчёт (полные структурированные данные доступны отдельной кнопкой JSON)",
      "",
      "1. КРАТКИЙ ИТОГ"
    );
    if (issues.length) issues.forEach((item, index) => add((index + 1) + ". " + item));
    else add("Автоматически выделенных критических признаков по заданным порогам нет.");
    add(
      "",
      "2. СОСТОЯНИЕ ИНТЕРФЕЙСА",
      "DOM сейчас: " + perfFormatNumber(current.dom_elements, 0) + " элементов",
      "Максимум DOM: " + perfFormatNumber(peaks.dom_elements, 0),
      "Заказы в DOM (максимум): " + perfFormatNumber(peaks.order_nodes, 0),
      "Строки позиций (максимум): " + perfFormatNumber(peaks.line_nodes, 0),
      "Строки таблиц (максимум): " + perfFormatNumber(peaks.table_rows, 0),
      "Максимальная задержка event loop: " + duration(peaks.event_loop_lag_ms),
      "Изменения DOM за запись: добавлено " + perfFormatNumber(report.dom_mutations?.totals?.added || 0, 0) + ", удалено " + perfFormatNumber(report.dom_mutations?.totals?.removed || 0, 0),
      "",
      "3. ПАМЯТЬ"
    );
    add(
      "JS Heap сейчас: " + bytes(current.js_heap_used_bytes),
      "JS Heap максимум: " + bytes(peaks.js_heap_used_bytes),
      "JS Heap всего выделено сейчас: " + bytes(current.js_heap_total_bytes),
      "Лимит JS Heap: " + bytes(current.js_heap_limit_bytes),
      "Память процессов сейчас (Working Set): " + bytes(latestTotals.process_working_set_bytes),
      "Приватная память процессов сейчас: " + bytes(latestTotals.process_private_bytes),
      "RAM системы сейчас: " + bytes(latestTotals.ram_used_bytes) + " из " + bytes(latestTotals.ram_total_bytes),
      "RAM системы доступно: " + bytes(latestTotals.ram_available_bytes),
      "Максимум Working Set дерева процессов: " + bytes(maxOf("process_working_set_bytes")),
      "Максимум приватной памяти дерева процессов: " + bytes(maxOf("process_private_bytes")),
      "",
      "4. CPU И ДИСКОВЫЙ I/O",
      "Максимальная загрузка CPU системы: " + perfFormatNumber(maxOf("cpu_percent"), 2) + "%",
      "Максимальная загрузка CPU дерева FinMaster/WebView2: " + perfFormatNumber(maxOf("app_cpu_percent"), 2) + "%",
      "Максимальная скорость чтения процессов: " + bytes(maxOf("read_bytes_per_sec")) + "/с",
      "Максимальная скорость записи процессов: " + bytes(maxOf("write_bytes_per_sec")) + "/с",
      "Количество процессов в последнем замере: " + perfFormatNumber(latestTotals.process_count, 0),
      "Примечание: CPU нормирован на все логические процессоры. Процессный I/O — счётчики процессов, а не физическая загрузка или задержка накопителя.",
      "",
      "5. ДЛИТЕЛЬНЫЕ ЗАДАЧИ JAVASCRIPT (" + tasks.length + ")"
    );
    if (tasks.length) tasks.slice(0, 12).forEach((x,i) => add((i+1)+". " + duration(x.duration_ms) + " · начало " + perfFormatNumber(x.start_ms,0) + " мс · источники: " + ((x.attribution_types||[]).join(", ") || "не определены")));
    else add("Длительных задач не зафиксировано.");
    add("", "6. ДЛИТЕЛЬНЫЕ КАДРЫ (" + frames.length + ")");
    if (frames.length) frames.slice(0, 10).forEach((x,i) => {
      add((i+1)+". " + duration(x.duration_ms) + " · блокировка " + duration(x.blocking_duration_ms) + " · начало " + perfFormatNumber(x.start_ms,0) + " мс");
      (x.scripts || []).slice(0,3).forEach(script => add("   Скрипт: " + (script.function_name || "имя функции неизвестно") + " · " + duration(script.duration_ms) + " · " + (script.invoker_type || "тип вызова неизвестен")));
    });
    else add("Длительных кадров по Long Animation Frames API не зафиксировано.");
    add("", "Пропуски кадров по rAF: " + gaps.length);
    gaps.slice(0,5).forEach((x,i) => add((i+1)+". " + duration(x.duration_ms) + " · начало " + perfFormatNumber(x.start_ms,0) + " мс"));
    add("", "7. МЕДЛЕННЫЕ ДЕЙСТВИЯ ПОЛЬЗОВАТЕЛЯ (" + events.length + ")");
    if (events.length) events.slice(0,10).forEach((x,i) => add((i+1)+". " + (x.event || "событие") + " · всего " + duration(x.duration_ms) + " · ожидание " + duration(x.input_delay_ms) + " · обработчик " + duration(x.processing_ms)));
    else add("Медленные действия не зафиксированы.");
    add("", "8. СЕТЕВЫЕ ЗАПРОСЫ");
    if (resources.length) resources.slice(0,12).forEach((x,i) => add(
      (i+1)+". " + (x.resource || "ресурс") + " · всего " + duration(x.duration_ms) +
      " · ожидание ответа " + duration(x.request_wait_ms) +
      " · загрузка " + duration(x.download_ms) +
      " · передано " + bytes(x.transfer_bytes) +
      " · инициатор " + (x.initiator || "неизвестен")
    ));
    else add("Медленных сетевых ресурсов не зафиксировано.");
    if (report.navigation) add("", "Навигация: DNS " + duration(report.navigation.dns_ms) + ", соединение " + duration(report.navigation.connect_ms) + ", ожидание сервера " + duration(report.navigation.server_wait_ms) + ", загрузка " + duration(report.navigation.download_ms) + ".");
    add("", "9. СДВИГИ МАКЕТА И ОШИБКИ");
    add("Сдвигов макета: " + (report.layout_shifts || []).length);
    (report.layout_shifts || []).slice(0,8).forEach((x,i) => add((i+1)+". значение " + perfFormatNumber(x.value,4) + " · " + perfFormatNumber(x.start_ms,0) + " мс"));
    add("Ошибок выполнения: " + (report.runtime_errors || []).length);
    (report.runtime_errors || []).slice(0,10).forEach(x => add("· " + (x.type || "ошибка") + " (" + (x.error_name || "тип неизвестен") + ")"));
    if ((report.unsupported || []).length) add("Недоступные API: " + report.unsupported.join("; "));
    add(
      "",
      "10. СРЕДА",
      "Движок: " + (report.environment?.browser_engine || "—"),
      "Логических процессоров: " + (report.environment?.hardware_concurrency ?? "—"),
      "Экран: " + (report.environment?.viewport ? report.environment.viewport.width + "×" + report.environment.viewport.height + " @ " + report.environment.viewport.dpr + "x" : "—"),
      "Состояние окна: " + (report.environment?.visibility || "—"),
      "",
      "ОГРАНИЧЕНИЯ И ПРИВАТНОСТЬ",
      "Содержимое отчёта, имена заказчиков и заказов, локальные пути, текст DOM и параметры запросов в отчёт не включаются.",
      ...(report.limitations || []).map(x => "· " + x)
    );
    return lines.join("\n");
  }

  async function copyPerfFormattedDiagnostics() {
    const status = $("perf-copy-status");
    const text = perfFormatDiagnostics(perfReport());
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch {
      const area = document.createElement("textarea");
      area.value = text; area.style.position = "fixed"; area.style.opacity = "0";
      document.body.appendChild(area); area.select();
      try { ok = document.execCommand("copy"); } catch {}
      area.remove();
    }
    if (status) status.textContent = ok ? "Отчёт скопирован." : "Не удалось скопировать: проверьте разрешение буфера обмена.";
  }

  async function copyPerfDiagnostics(){
    const data=JSON.stringify(perfReport(),null,2),status=$("perf-copy-status");
    try{await navigator.clipboard.writeText(data);if(status)status.textContent="Скопировано в буфер обмена.";}
    catch{const area=document.createElement("textarea");area.value=data;area.style.position="fixed";area.style.opacity="0";document.body.appendChild(area);area.select();let ok=false;try{ok=document.execCommand("copy");}catch{}area.remove();if(status)status.textContent=ok?"Скопировано в буфер обмена.":"Не удалось скопировать: проверьте разрешение буфера обмена.";}
  }

  function bindNetConsole() {
    try {
      const saved = localStorage.getItem("finmaster.console.view");
      if (CONSOLE_VIEWS[saved]) netConsole.view = saved;
    } catch {
      /* ignore */
    }
    paintConsoleChrome();
    $("nc-switch")?.addEventListener("click", (e) => e.stopPropagation());
    $("nc-switch-btn")?.addEventListener("click", () => {
      const menu = $("nc-switch-menu");
      const btn = $("nc-switch-btn");
      if (!menu || !btn) return;
      const open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    $("nc-switch-menu")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-console-view]");
      if (!btn) return;
      setConsoleView(btn.dataset.consoleView);
    });
    document.addEventListener("click", () => closeConsoleMenu());
    const perfJsonButton = $("perf-copy");
    if (perfJsonButton) {
      perfJsonButton.textContent = "Копировать JSON";
      const formattedButton = document.createElement("button");
      formattedButton.type = "button";
      formattedButton.className = "net-console-tool";
      formattedButton.id = "perf-copy-formatted";
      formattedButton.textContent = "Копировать отчёт";
      perfJsonButton.after(formattedButton);
      formattedButton.addEventListener("click", () => copyPerfFormattedDiagnostics());
      perfJsonButton.addEventListener("click", () => copyPerfDiagnostics());
    }
    $("remote-console-open")?.addEventListener("click", () => toggleNetConsole(true));
    $("net-console-close")?.addEventListener("click", () => closeNetConsole());
    $("net-console-fold")?.addEventListener("click", () => toggleNetConsoleFold());
    $("net-console-cal-next")?.addEventListener("click", () => applyClockOffset(clockOffsetDays + 1));
    $("net-console-cal-reset")?.addEventListener("click", () => applyClockOffset(0));
    paintClockOffset();
    $("net-console-clear")?.addEventListener("click", async () => {
      const view = netConsole.view;
      if (view === "perf") {
        await perfReset();
        return;
      }
      try {
        await apiPost("/api/console/clear", { view });
      } catch {
        /* ignore */
      }
      pollNetConsole(true);
    });
    $("net-console-body")?.addEventListener("scroll", () => {
      const body = $("net-console-body");
      if (!body) return;
      netConsole.stick = body.scrollHeight - body.scrollTop - body.clientHeight < 36;
    });
    const box = $("net-console");
    const head = $("net-console-head");
    const grip = $("net-console-resize");
    if (!box || !head) return;
    applyNetConsoleSize(box);
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      const r = box.getBoundingClientRect();
      netConsole.drag = { kind: "move", dx: e.clientX - r.left, dy: e.clientY - r.top };
      head.setPointerCapture(e.pointerId);
    });
    grip?.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const r = box.getBoundingClientRect();
      netConsole.drag = { kind: "resize", x: e.clientX, y: e.clientY, w: r.width, h: r.height };
      grip.setPointerCapture(e.pointerId);
    });
    const onMove = (e) => {
      const drag = netConsole.drag;
      if (!drag) return;
      if (drag.kind === "move") {
        const x = Math.max(8, Math.min(window.innerWidth - 80, e.clientX - drag.dx));
        const y = Math.max(8, Math.min(window.innerHeight - 40, e.clientY - drag.dy));
        box.style.left = `${x}px`;
        box.style.top = `${y}px`;
        box.style.right = "auto";
        box.style.bottom = "auto";
      } else {
        const next = clampNetConsoleSize(drag.w + e.clientX - drag.x, drag.h + e.clientY - drag.y);
        box.style.width = `${next.w}px`;
        box.style.height = `${next.h}px`;
      }
    };
    const onUp = () => {
      if (netConsole.drag?.kind === "resize") persistNetConsoleSize(box);
      netConsole.drag = null;
    };
    head.addEventListener("pointermove", onMove);
    head.addEventListener("pointerup", onUp);
    grip?.addEventListener("pointermove", onMove);
    grip?.addEventListener("pointerup", onUp);
  }

  function updateNgrokProcessStatus(running) {
    const status = $("ngrok-process-status");
    const button = $("ngrok-force-stop");
  
    const accessEnabled = !!$("remote-autostart")?.checked;
    const ngrokEnabled = !!$("remote-ngrok")?.checked;
  
    if (status) {
      status.textContent = running
        ? "Процесс запущен"
        : "Процесс не запущен";
  
      status.classList.toggle("running", running);
      status.classList.toggle("stopped", !running);
    }
  
    if (button) {
      button.hidden = !(running && (!accessEnabled || !ngrokEnabled));
    }
  }
  
  
  // Обработчик кнопки принудительного завершения ngrok
  $("ngrok-force-stop")?.addEventListener("click", async () => {
    const button = $("ngrok-force-stop");
    if (!button || button.disabled) return;
  
    button.disabled = true;
  
    try {
      await apiPost("/api/ngrok/force-stop", {});
      toast("Запущено принудительное завершение ngrok");
    } catch (err) {
      toast(`Не удалось запустить завершение: ${err.message || err}`);
    } finally {
      button.disabled = false;
    }
  });

  
  function remoteWatchStart() {
    if (remote.watch) return;
  
    const tick = async () => {
      if (!$("remote-modal")?.classList.contains("open")) {
        remoteWatchStop();
        return;
      }
  
      if (!state.desktop) return;
  
      // Локальная проверка процесса ngrok.exe через pywebview.
      try {
        const running = await window.pywebview.api.ngrok_process_running();
        updateNgrokProcessStatus(!!running);
      } catch {
        // Если локальный мост временно недоступен, сохраняем последнее состояние.
      }
  
      try {
        const probe = $("remote-ngrok")?.checked ? "?probe=1" : "";
        applyRemotePayload(await apiGet(`/api/remote/info${probe}`));
        if ($("ngrok-manager-modal")?.classList.contains("open")) {
          renderNgrokManager(remote.ngrokTokens);
        }
        if ($("ngrok-usage-modal")?.classList.contains("open") && ngrokUsageTokenId) {
          renderNgrokUsageHistory(ngrokUsageTokenId);
        }
  
        // Синхронизация переключателей с актуальным состоянием сервера.
        const accessChk = $("remote-autostart");
        if (accessChk) {
          accessChk.checked = !!remote.autostart;
        }
  
        const ngrokChk = $("remote-ngrok");
        if (ngrokChk) {
          ngrokChk.checked = !!remote.ngrok;
        }
  
        const ngrokCheck = $("remote-ngrok-check");
        if (ngrokCheck) {
          ngrokCheck.disabled = !remote.ngrok;
        }
  
        renderRemoteLive();
        renderRemoteSignals();
      } catch {
        renderRemoteLive();
      }
    };
  
    remote.watch = setInterval(tick, 2000);
    startNgrokUsageWatch();
    tick();
  }

  function remoteWatchStop() {
    if (remote.watch) clearInterval(remote.watch);
    remote.watch = 0;
  }

  function remoteBadge() {
    const phones = remote.clients?.filter((c) => c.kind === "mobile" || c.kind === "bank" || c.kind === "desk").length || 0;
    document.querySelectorAll(".phone-live").forEach((live) => {
      live.hidden = !remote.enabled;
      live.textContent = phones ? String(phones) : "";
      live.classList.toggle("idle", remote.enabled && !phones);
    });
    document.querySelectorAll(".phone-btn").forEach((btn) => btn.classList.toggle("on", remote.enabled));
    paintTelegramAsk();
  }

  function paintTelegramAsk() {
    const count = remote.telegramPending?.length || 0;
    document.querySelectorAll(".phone-ask").forEach((mark) => {
      mark.hidden = !count;
      mark.textContent = count > 1 ? String(count) : "";
    });
  }

  function telegramNick(person) {
    if (person?.username) return `@${String(person.username).replace(/^@/, "")}`;
    if (person?.name) return person.name;
    return person?.id || "";
  }

  function renderTelegramPeople() {
    const pending = $("remote-tg-pending");
    const users = $("remote-tg-users");
  
    if (pending) {
      const rows = remote.telegramPending || [];
  
      pending.innerHTML = rows.length ? rows.map((person) => {
        const requested = person.requested_at
          ? new Date(person.requested_at * 1000).toLocaleString("ru-RU")
          : "Время неизвестно";
  
        return `
          <div class="remote-tg-person">
            <span>
              <b>${esc(telegramNick(person))}</b>
              <small>id ${esc(person.id || "")}</small>
              <small>${esc(requested)}</small>
            </span>
            <button
              type="button"
              class="btn small"
              data-tg-info="${esc(person.id || "")}"
              title="Информация о заявителе"
              aria-label="Информация о заявителе"
            >ⓘ</button>
            <button
              type="button"
              class="btn small"
              data-tg-hide="${esc(person.id || "")}"
              title="Скрыть заявку"
            >Скрыть</button>
            <button type="button" class="btn small" data-tg-decline="${esc(person.id || "")}">Отклонить</button>
            <button type="button" class="btn small primary" data-tg-approve="${esc(person.id || "")}">Добавить</button>
          </div>
        `;
      }).join("") : "";
    }
  
    if (users) {
      const rows = remote.telegramUsers || [];
  
      users.innerHTML = rows.length ? rows.map((person) => `
        <div class="remote-tg-person">
          <span>
            <b>${esc(telegramNick(person))}</b>
            <small>id ${esc(person.id || "")}</small>
          </span>
          <button
            type="button"
            class="btn small remote-tg-log"
            data-tg-log="${esc(person.id || "")}"
            title="Действия пользователя"
            aria-label="Действия пользователя"
          >&gt;_</button>
          <button type="button" class="btn small danger" data-tg-remove="${esc(person.id || "")}">Удалить</button>
        </div>
      `).join("") : '<p class="report-settings-hint">Подтверждённых пользователей пока нет. Пусть человек напишет боту.</p>';
    }
  
    renderTelegramHidden();
  }

  function renderTelegramHidden() {
    const fold = $("remote-tg-hidden-fold");
    const count = $("remote-tg-hidden-count");
    const box = $("remote-tg-hidden");

    if (!fold || !box) return;

    const rows = remote.telegramHiddenPending || [];

    fold.hidden = !rows.length;

    if (count) {
      count.textContent = String(rows.length);
    }

    box.innerHTML = rows.map((person) => `
      <div class="remote-tg-person">
        <span>
          <b>${esc(telegramNick(person))}</b>
          <small>id ${esc(person.id || "")}</small>
        </span>
        <button
          type="button"
          class="btn small"
          data-tg-info="${esc(person.id || "")}"
          title="Информация о заявителе"
        >ⓘ</button>
        <button
          type="button"
          class="btn small primary"
          data-tg-restore="${esc(person.id || "")}"
        >Вернуть</button>
      </div>
    `).join("");
}

  function openTelegramApplicant(id) {
    const person = [
      ...(remote.telegramPending || []),
      ...(remote.telegramHiddenPending || []),
    ].find((item) => String(item.id) === String(id));

    const modal = $("telegram-applicant-modal");
    const title = $("telegram-applicant-title");
    const box = $("telegram-applicant-info");

    if (!person || !modal || !title || !box) return;

    const requested = person.requested_at
      ? new Date(person.requested_at * 1000).toLocaleString("ru-RU")
      : "Время неизвестно";

    const rows = [
      ["Имя", person.first_name],
      ["Фамилия", person.last_name],
      [
        "Username",
        person.username
          ? `@${String(person.username).replace(/^@/, "")}`
          : "",
      ],
      ["Telegram ID", person.id],
      ["Язык", person.language_code],
      ["Заявка отправлена", requested],
    ];

    title.textContent = `Заявитель · ${telegramNick(person)}`;

    box.innerHTML = rows.map(([label, value]) => `
      <div class="telegram-applicant-row">
        <span>${esc(label)}</span>
        <b>${esc(value || "—")}</b>
      </div>
    `).join("");

    modal.classList.add("open");
}

  async function openTelegramUserLog(id, nick) {
    const modal = $("telegram-user-log-modal");
    const title = $("telegram-user-log-title");
    const box = $("telegram-user-log");
    if (!modal || !title || !box) return;
    title.textContent = `Действия · ${nick}`;
    box.innerHTML = '<p class="report-settings-hint">Загружаю журнал…</p>';
    modal.classList.add("open");
    try {
      const data = await apiGet(`/api/telegram/users/log?id=${encodeURIComponent(id)}`);
      const events = Array.isArray(data.events) ? data.events : [];
      box.innerHTML = events.length ? events.map((event) => `
        <article class="telegram-user-log-item">
          <time>${esc(formatNetTime(event.ts))}</time>
          <b>${esc(event.ask || "—")}</b>
          <span>${esc(event.reply || "Без ответа")}</span>
        </article>
      `).join("") : '<p class="report-settings-hint">Действий в текущем журнале пока нет.</p>';
    } catch (err) {
      box.innerHTML = `<p class="report-settings-hint">${esc(err.message || "Не удалось загрузить журнал.")}</p>`;
    }
  }

  function applyRemotePayload(data) {
    if (!data) return;
    if (typeof data.enabled === "boolean") remote.enabled = data.enabled;
    if (data.url) remote.url = data.url;
    if (data.ip) remote.ip = data.ip;
    if (data.ips) remote.ips = data.ips;
    if (Array.isArray(data.clients)) remote.clients = data.clients;
    if (Array.isArray(data.devices)) remote.devices = data.devices;
    if (typeof data.autostart === "boolean") remote.autostart = data.autostart;
    if (typeof data.windows_login === "boolean") {
      remote.windowsLogin = data.windows_login;
      paintWindowsLogin();
    }
    if (data.qr) remote.qr = data.qr;
    if (data.lan_url) remote.lan_url = data.lan_url;
    if ("public_url" in data) remote.public_url = data.public_url || "";
    if (data.via) remote.via = data.via;
    if (typeof data.ngrok === "boolean") remote.ngrok = data.ngrok;
    if (typeof data.ngrok_ready === "boolean") remote.ngrokReady = data.ngrok_ready;
    if (Array.isArray(data.ngrok_tokens)) {
      const managerOpen = $("ngrok-manager-modal")?.classList.contains("open");
      const hasUsage = data.ngrok_tokens.some((item) => item && item.monthly_stats && item.limits);
      if (!managerOpen || hasUsage) remote.ngrokTokens = data.ngrok_tokens;
    }
    if ("ngrok_active_id" in data) remote.ngrokActiveId = data.ngrok_active_id || "";
    if ("ngrok_active_label" in data) remote.ngrokActiveLabel = data.ngrok_active_label || "";
    if (typeof data.ngrok_installed === "boolean") remote.ngrokInstalled = data.ngrok_installed;
    if (data.tunnel) remote.tunnel = data.tunnel;
    if (typeof data.telegram_ready === "boolean") remote.telegramReady = data.telegram_ready;
    if (Array.isArray(data.telegram_users)) remote.telegramUsers = data.telegram_users;
    if (Array.isArray(data.telegram_pending)) {
      const next = data.telegram_pending.length;
      if (remote.pendingReady && next > (remote.telegramPending || []).length) toast("Запрос доступа к боту");
      remote.telegramPending = data.telegram_pending;
      if (Array.isArray(data.telegram_hidden_pending)) {
        remote.telegramHiddenPending = data.telegram_hidden_pending;
        if ($("remote-modal")?.classList.contains("open")) {
          renderTelegramPeople();
        }
      }
      remote.pendingReady = true;
      paintTelegramAsk();
      if ($("remote-modal")?.classList.contains("open")) renderTelegramPeople();
    }
    if (typeof data.telegram_listening === "boolean") remote.telegramListening = data.telegram_listening;
    if ("telegram_error" in data) remote.telegramError = data.telegram_error || "";
    if (data.desk) applyPcDeskLock(data.desk);
  }

  function renderRemoteIps() {
    const box = $("remote-ips");
    if (!box) return;
    const list = remote.ips || [];
    const chips = [];
    if (remote.public_url) {
      chips.push(`<button type="button" data-via="ngrok" class="${remote.via === "ngrok" ? "active" : ""}">Интернет</button>`);
    }
    list.forEach((ip) => {
      chips.push(`<button type="button" data-ip="${ip}" class="${remote.via !== "ngrok" && ip === remote.ip ? "active" : ""}">${ip}</button>`);
    });
    box.hidden = chips.length < 2 && !remote.public_url;
    box.innerHTML = chips.join("");
  }

  function mobileClients() {
    return (remote.clients || []).filter((c) => c.kind === "mobile" || c.kind === "bank" || c.kind === "desk");
  }

  function renderRemoteLive() {
    const phones = mobileClients();
    const stateText = $("remote-state-text");
    const stateBox = $("remote-state");
    if (stateBox && stateText) {
      if (remote.enabled) {
        stateBox.classList.add("on");
        if (phones.length) {
          const names = phones.map((c) => c.name || "Телефон").slice(0, 3).join(", ");
          stateText.textContent =
            phones.length === 1 ? `В сети: ${names}` : `В сети ${phones.length}: ${names}`;
        } else {
          stateText.textContent = "Доступ включён — устройств в сети нет";
        }
      } else {
        stateBox.classList.remove("on");
        stateText.textContent = "Доступ выключен";
      }
    }
    if (remote.enabled) {
      $("remote-start") && ($("remote-start").hidden = true);
      $("remote-stop") && ($("remote-stop").hidden = false);
    } else {
      $("remote-start") && ($("remote-start").hidden = false);
      $("remote-stop") && ($("remote-stop").hidden = true);
    }
    renderRemoteDevices();
    remoteBadge();
  }

  function setTokenDot(id, { state: mark, title }) {
    const dot = $(id);
    if (!dot) return;
    dot.className = `token-dot${mark ? ` ${mark}` : ""}`;
    dot.setAttribute("title", title);
  }

  function renderTokenDots() {
    if (!remote.ngrokReady) {
      setTokenDot("ngrok-token-dot", { state: "", title: "Токен ngrok не сохранён" });
    } else if (remote.ngrok && remote.tunnel?.error) {
      setTokenDot("ngrok-token-dot", { state: "err", title: remote.tunnel.error });
    } else if (remote.ngrok && remote.public_url && remote.tunnel?.online !== false) {
      setTokenDot("ngrok-token-dot", { state: "live", title: "Туннель выходит в интернет" });
    } else if (remote.ngrok) {
      setTokenDot("ngrok-token-dot", { state: "on", title: "Токен сохранён, туннель ещё не открыт" });
    } else {
      setTokenDot("ngrok-token-dot", { state: "on", title: "Токен сохранён, туннель выключен" });
    }

    if (!remote.telegramReady && !remote.telegramListening) {
      setTokenDot("tg-token-dot", { state: "", title: "Токен Telegram-бота не сохранён" });
    } else if (remote.telegramError) {
      setTokenDot("tg-token-dot", { state: "err", title: `Нет связи: ${remote.telegramError}` });
    } else if (remote.telegramListening) {
      setTokenDot("tg-token-dot", { state: "live", title: "Бот слушает сообщения" });
    } else {
      setTokenDot("tg-token-dot", { state: "on", title: "Токен сохранён, бот сейчас не слушает" });
    }
  }

  function renderRemoteSignals() {
    renderTokenDots();
    renderRemoteNgrokUsage();
    const tgStatus = $("remote-tg-status");
    if (tgStatus && !tgStatus.dataset.hold) {
      tgStatus.className = "remote-ngrok-status";
      if (remote.telegramError) {
        tgStatus.classList.add("err");
        tgStatus.textContent = remote.telegramError;
      } else if (remote.telegramListening) {
        tgStatus.classList.add("ok");
        tgStatus.textContent = "Бот слушает. Напишите /start — отчёты, заказы, снимки и ссылка на телефон.";
      } else if (remote.telegramReady) {
        tgStatus.textContent = "Токен сохранён. Нажмите «Проверить связь», если бот не отвечает.";
      } else {
        tgStatus.textContent = "Вставьте токен от @BotFather и нажмите «Запомнить токен».";
      }
    }
    const activeLabel = $("remote-ngrok-current");
    if (activeLabel) activeLabel.textContent = remote.ngrokActiveLabel
      ? `Активный токен: ${remote.ngrokActiveLabel}`
      : "Активный токен: не выбран";
    const ngrokStatus = $("remote-ngrok-status");
    if (ngrokStatus && !ngrokStatus.dataset.hold) {
      const tun = remote.tunnel || {};
      ngrokStatus.className = "remote-ngrok-status";
      if (!remote.ngrok && !remote.ngrokReady) ngrokStatus.textContent = "";
      else if (!remote.ngrok) ngrokStatus.textContent = "Туннель выключен. Токен сохранён.";
      else if (tun.error) {
        ngrokStatus.classList.add("err");
        ngrokStatus.textContent = tun.error;
      } else if (remote.public_url && tun.online !== false) {
        ngrokStatus.classList.add("ok");
        ngrokStatus.textContent = "Туннель открыт. Сканируйте QR или сохраните ссылку в закладки — работает из любой сети.";
      } else if (!remote.ngrokInstalled) {
        ngrokStatus.classList.add("err");
        ngrokStatus.textContent = "ngrok не установлен. Скачайте с ngrok.com и добавьте в PATH.";
      } else {
        ngrokStatus.textContent = "Туннель ещё не поднят — выберите токен и включите доступ.";
      }
    }
  }

  function renderRemoteDevices() {
    const box = $("remote-clients");
    if (!box) return;
    const live = new Map(mobileClients().map((client) => [client.id, client]));
    const devices = remote.devices || [];
    const knownIds = new Set(devices.map((device) => device.id));
    const orphanRevoked = (remote.revoked_devices || []).filter((id) => !knownIds.has(id));
    const online = devices.filter((device) => {
      const client = live.get(device.id);
      return !device.revoked_at && client && (client.surfaces || []).length;
    }).length;
    const title = $("remote-devices-title");
    if (title) {
      if (!devices.length) title.textContent = "Устройства";
      else if (online) title.textContent = `Устройства · ${devices.length} · в сети ${online}`;
      else title.textContent = `Устройства · ${devices.length}`;
    }
    if (!devices.length && !orphanRevoked.length) {
      box.innerHTML = `<div class="remote-empty">Запомненных устройств нет. Откройте ссылку с телефона, хранилище или интерфейс ПК в браузере.</div>`;
      return;
    }
    const surfaceNames = { desk: "ПК", bank: "Хранилище", mobile: "Телефон" };
    box.innerHTML = devices.map((device) => {
      const revoked = !!device.revoked_at;
      const client = live.get(device.id);
      const active = new Set(revoked ? [] : (client?.surfaces || []));
      const on = active.size > 0;
      const when = device.seen_at ? new Date(device.seen_at).toLocaleString("ru-RU") : "";
      const model = device.info?.model && device.info.model !== device.name ? device.info.model : "";
      const via = device.via === "ngrok" ? "интернет" : device.via === "lan" ? "локально" : "";
      const indicators = ["desk", "bank", "mobile"].map((surface) =>
        `<span class="rd-surface ${active.has(surface) ? "active" : ""}" title="${surfaceNames[surface]}">${surfaceNames[surface]}</span>`
      ).join("");
      return `<div class="remote-device ${on ? "is-on" : "is-off"}">
        <span class="rd-dot" title="${revoked ? "доступ закрыт" : on ? "в сети" : "не в сети"}"></span>
        <div class="rd-body">
          <strong>${esc(device.name || "Устройство")}</strong>
          <div class="rd-surfaces">${indicators}</div>
          <small>${revoked ? '<span class="offline">доступ закрыт для всех интерфейсов</span>' : on ? '<span class="online">в сети</span>' : '<span class="offline">не в сети</span>'}${via ? ` · ${esc(via)}` : ""}${device.ip ? ` · ${esc(device.ip)}` : ""}${model ? ` · ${esc(model)}` : ""}${when ? ` · ${esc(when)}` : ""}</small>
        </div>
        <button type="button" class="btn small rd-info" data-device-info="${esc(device.id)}" title="Сведения об устройстве" aria-label="Сведения об устройстве">i</button>
        <button type="button" class="btn small" data-device-history="${esc(device.id)}">История</button>
        ${revoked
          ? `<button type="button" class="btn small" data-restore="${esc(device.id)}">Разблокировать</button>`
          : `<button type="button" class="btn small" data-forget="${esc(device.id)}">Заблокировать</button>`}
        <button type="button" class="btn small danger" data-device-delete="${esc(device.id)}">Удалить</button>
      </div>`;
    }).join("") + orphanRevoked.map((id) => `
      <div class="remote-device is-off">
        <span class="rd-dot" title="доступ закрыт"></span>
        <div class="rd-body">
          <strong>Удалённая запись устройства</strong>
          <small><span class="offline">доступ закрыт для всех интерфейсов</span> · ID ${esc(String(id).slice(0, 16))}… · запись истории отсутствует</small>
        </div>
        <button type="button" class="btn small" data-restore="${esc(id)}">Разблокировать</button>
      </div>`).join("");
  }

  function deviceSurfaceLabel(surface) {
    if (surface === "desk") return "Интерфейс ПК";
    if (surface === "bank") return "Хранилище";
    return "Телефон";
  }

  function deviceInfoRows(device, online) {
    const info = device.info || {};
    const when = device.seen_at ? new Date(device.seen_at).toLocaleString("ru-RU") : "—";
    const first = device.first_seen ? new Date(device.first_seen).toLocaleString("ru-RU") : "";
    const via = device.via === "ngrok" ? "Интернет" : device.via === "lan" ? "Локальная сеть" : "";
    return [
      ["Имя", device.name || "Устройство"],
      ["Интерфейсы", (device.surfaces || [device.surface]).map((surface) => ({ desk: "ПК", bank: "Хранилище", mobile: "Телефон" }[surface] || surface)).join(", ")],
      ["Статус", device.revoked_at ? "доступ закрыт" : online ? "в сети" : "не в сети"],
      ["Канал", via],
      ["Адрес", device.ip],
      ["Был в сети", when],
      ["Первый визит", first],
      ["Модель", info.model || info.sec_model],
      ["Система", [info.platform, info.platform_version].filter(Boolean).join(" ")],
      ["Браузер", info.brands],
      ["Версия браузера", info.full_version],
      ["Архитектура", [info.architecture, info.bitness].filter(Boolean).join(" ")],
      ["Язык", info.language],
      ["Языки", info.languages],
      ["Экран", info.screen],
      ["Окно", info.viewport],
      ["Плотность", info.pixel_ratio],
      ["Глубина цвета", info.color_depth],
      ["Касания", info.touch],
      ["Ядра", info.cores],
      ["Память", info.memory],
      ["Сеть устройства", info.connection],
      ["Оформление", info.prefers],
      ["Часовой пояс", info.timezone],
      ["Пояс UTC", info.utc],
      ["Хост", info.host],
      ["Вход", info.entry === "ngrok" ? "ngrok" : ""],
      ["Accept-Language", info.accept_language],
      ["Client Hints", [info.sec_ch_ua, info.sec_ch_platform, info.sec_ch_mobile].filter(Boolean).join(" · ")],
      ["Производитель", info.vendor],
      ["Куки", info.cookies],
      ["На связи в браузере", info.online],
      ["User-Agent", info.user_agent],
    ].filter(([, value]) => value);
  }

  function openDeviceInfo(id) {
    const device = (remote.devices || []).find((d) => d.id === id);
    if (!device) return;
    const online = mobileClients().some((c) => c.id === id);
    const body = $("device-info-body");
    const title = $("device-info-title");
    if (title) title.textContent = device.name || "Устройство";
    if (body) {
      body.innerHTML = deviceInfoRows(device, online)
        .map(([label, value]) => `<div class="device-info-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>`)
        .join("");
    }
    $("device-info-modal")?.classList.add("open");
  }

  async function openDeviceHistory(id) {
    const device = (remote.devices || []).find((item) => item.id === id);
    if (!device) return;
    const title = $("device-info-title");
    const body = $("device-info-body");
    if (title) title.textContent = `История · ${device.name || "Устройство"}`;
    if (body) body.innerHTML = '<div class="remote-empty">Загружаю историю…</div>';
    $("device-info-modal")?.classList.add("open");
    try {
      const response = await fetch(`/api/remote/device/history?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось получить историю");
      const names = { desk: "Интерфейс ПК", bank: "Хранилище", mobile: "Телефон" };
      const items = Array.isArray(data.history) ? data.history.slice().reverse() : [];
      if (body) body.innerHTML = items.length ? items.map((item) => {
        const at = item.at ? new Date(item.at).toLocaleString("ru-RU") : "Время неизвестно";
        const surface = names[item.surface] || item.surface || "Интерфейс";
        const via = item.via === "ngrok" ? "Интернет" : "Локальная сеть";
        return `<div class="device-info-row"><span>${esc(at)}<br><small>${esc(via)} · ${esc(item.ip || "адрес неизвестен")}</small></span><b>${esc(surface)}</b></div>`;
      }).join("") : '<div class="remote-empty">История подключений пока пуста.</div>';
    } catch (err) {
      if (body) body.innerHTML = `<div class="remote-empty">${esc(err.message || err)}</div>`;
    }
  }

  function remoteDeskUrl() {
    return String(remote.url || "").includes("/m?") ? remote.url.replace("/m?", "/desk?") : "";
  }

  function remoteBankUrl() {
    return String(remote.url || "").includes("/m?") ? remote.url.replace("/m?", "/bank?") : "";
  }

  function paintRemoteUrl(el, url, caption) {
    if (!el) return;
    el.replaceChildren();
    if (!url) {
      el.textContent = el.id === "remote-url" ? "—" : "";
      return;
    }
    const label = document.createElement("span");
    label.className = "remote-url-k";
    label.textContent = caption;
    el.append(label, document.createTextNode(" "));
    String(url).split(/([/?&=.:_\-])/).forEach((part) => {
      el.append(document.createTextNode(part));
      if (/^[/?&=.:_\-]$/.test(part)) el.append(document.createElement("wbr"));
    });
  }

  function paintRemoteLink(rowId, buttonId, urlId, url, caption) {
    const row = $(rowId);
    const button = $(buttonId);
    const on = !!url;
    if (row && rowId !== "remote-phone-row") row.hidden = !on;
    if (button) button.hidden = !on;
    paintRemoteUrl($(urlId), url, caption);
  }

  async function copyRemoteLink(text, okText) {
    if (!text) return;
    try {
      if (state.desktop) await apiPost("/api/clipboard-text", { text });
      else await navigator.clipboard.writeText(text);
      toast(okText);
    } catch {
      toast("Не удалось скопировать ссылку");
    }
  }

  function paintWindowsLogin() {
    const login = $("remote-windows-login");
    if (login && typeof remote.windowsLogin === "boolean") login.checked = remote.windowsLogin;
  }

  function renderRemoteModal(data) {
    applyRemotePayload(data);
    const qrBox = $("remote-qr");
    if (remote.qr) qrBox.innerHTML = remote.qr;
    else if (!remote.enabled) qrBox.innerHTML = '<div class="remote-qr-empty">Сессия не запущена</div>';
    paintRemoteLink("remote-phone-row", "remote-copy", "remote-url", remote.url || "", "Телефон");
    paintRemoteLink("remote-desk-row", "remote-copy-desk", "remote-desk-url", remoteDeskUrl(), "Интерфейс ПК");
    paintRemoteLink("remote-bank-row", "remote-copy-bank", "remote-bank-url", remoteBankUrl(), "Хранилище");
    renderRemoteIps();
    const auto = $("remote-autostart");
    if (auto) auto.checked = !!remote.autostart;
    paintWindowsLogin();
    const ngrokChk = $("remote-ngrok");
    if (ngrokChk) ngrokChk.checked = !!remote.ngrok;
    const ngrokCheck = $("remote-ngrok-check");
    if (ngrokCheck) ngrokCheck.disabled = !remote.ngrok;
    const tgToken = $("remote-tg-token");
    if (tgToken && remote.telegramReady && !tgToken.value) tgToken.placeholder = "токен сохранён — можно не вводить заново";
    renderTelegramPeople();
    renderRemoteSignals();
    renderRemoteLive();
  }

  async function remoteStart() {
    if (!state.desktop) {
      toast("Удалённый доступ работает только в приложении на компьютере");
      return;
    }
    try {
      const data = await apiPost("/api/remote/start", { document: state.doc, path: state.path, dirty: state.dirty });
      renderRemoteModal(data);
      toast("Доступ с телефона включён — ссылка постоянная");
      if (!remote.polling) remotePoll();
    } catch (err) {
      toast(`Не удалось включить доступ: ${err.message || err}`);
    }
  }

  async function persistRemoteSecrets() {
    const tgToken = $("remote-tg-token")?.value?.trim() || "";
    try {
      if (tgToken) await apiPost("/api/remote/telegram", { token: tgToken });
    } catch {
      /* токены уже на диске или поля пустые */
    }
  }

  async function remoteStop() {
    await persistRemoteSecrets();
    try {
      const data = await apiPost("/api/remote/stop", {});
      renderRemoteModal(data);
    } catch {
      remote.enabled = false;
      renderRemoteModal();
    }
    toast("Доступ с телефона выключен");
  }

  function remotePublish() {
    if (window.FM_DESK) return;
    if (remote.deskLocked) return;
    if (!remote.enabled || !state.desktop || !state.doc || remote.applying) return;
    clearTimeout(remote.publishTimer);
    remote.publishTimer = setTimeout(async () => {
      try {
        const res = await apiPost("/api/remote/publish", {
          document: state.doc,
          path: state.path,
          dirty: state.dirty,
          history: historyMeta(),
        });
        if (res.version) remote.version = res.version;
      } catch {
        /* телефон переподключится сам */
      }
    }, 250);
  }

  function watchRemoteAccess() {
    if (window.FM_DESK) return;
    if (remote.accessWatch) return;
    remote.accessWatch = true;
    const tick = async () => {
      if (!state.desktop) return;
      try {
        const data = await apiGet("/api/remote/info");
        const was = !!remote.enabled;
        applyRemotePayload(data);
        if (!!remote.enabled !== was) {
          const auto = $("remote-autostart");
          if (auto) auto.checked = !!remote.enabled;
          if ($("remote-modal")?.classList.contains("open")) renderRemoteLive();
          else remoteBadge();
          if (remote.enabled) remotePublish();
        }
        if (remote.enabled && !remote.polling) remotePoll();
      } catch {
        /* сервер ещё поднимается */
      }
      if (state.desktop) setTimeout(tick, 2500);
    };
    setTimeout(tick, 2500);
  }

  async function remotePoll() {
    if (window.FM_DESK) return;
    if (remote.polling) return;
    remote.polling = true;
    while (remote.enabled) {
      try {
        const data = await apiGet(`/api/remote/pull?since=${remote.version}&cid=${remote.cid}&kind=desktop`);
        if (data.enabled === false) break;
        applyRemoteHidePause(data);
        if (typeof data.version === "number") remote.version = data.version;
        if (Array.isArray(data.clients)) remote.clients = data.clients;
        if (Array.isArray(data.devices)) remote.devices = data.devices;
        if ($("remote-modal")?.classList.contains("open")) renderRemoteLive();
        else remoteBadge();
        if (typeof data.doc_version === "number" && data.origin === "desktop") remote.docVersion = data.doc_version;
        if (data.command && data.command.id > remote.lastCommand) {
          remote.lastCommand = data.command.id;
          await runRemoteCommand(data.command);
        } else if (
          data.changed &&
          data.document &&
          data.origin &&
          data.origin !== "desktop" &&
          (data.doc_version || 0) > remote.docVersion
        ) {
          remote.docVersion = data.doc_version || 0;
          applyRemoteDoc(data.document, data.origin);
        }
        if (data.desk) applyPcDeskLock(data.desk);
        if (typeof data.autosave === "boolean") applyRemoteAutosave(data.autosave);
        if (data.nav && data.nav.seq > remote.lastNav) {
          remote.lastNav = data.nav.seq;
          applyRemoteNav(data.nav);
        }
        applyRemoteLists(data);
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    remote.polling = false;
  }

  function applyRemoteHidePause(data) {
    if (typeof data?.cal_hide_pause !== "boolean") return;
    if (typeof data.version === "number" && data.version < remote.version) return;
    const cal = calendarState();
    const next = data.cal_hide_pause;
    if ((cal.hidePause !== false) === next) return;
    cal.hidePause = next;
    persistPref(LS_CAL_HIDE_PAUSE, JSON.stringify(next), { now: true });
    if (state.view === "calendar" && state.doc) renderCalendar();
    if (state.phoneCalNav && $("phone-cal-modal")?.classList.contains("open")) applyPhoneCalendar(state.phoneCalNav);
  }

  function applyRemoteAutosave(enabled) {
    if (window.FM_DESK) return;
    if (typeof enabled !== "boolean") return;
    const el = $("autosave");
    if (el) el.checked = enabled;
    if (state.autosave === enabled) return;
    state.autosave = enabled;
    if (enabled) scheduleAutosave();
    else clearTimeout(state.autosaveTimer);
  }

  function revealRemoteWorkspace() {
    if (!state.doc) return false;
    if ($("app-shell")?.hidden) showApp();
    return true;
  }

  function pcDeskNote(text) {
    ensurePcDeskLock();
    const el = $("fm-pc-sync");
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || "";
    clearTimeout(pcDeskNote.timer);
    if (text) pcDeskNote.timer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function applyPcDeskLock() {
    remote.deskLocked = false;
    document.documentElement.classList.remove("fm-pc-locked");
    const card = $("fm-pc-lock");
    if (card) card.hidden = true;
    stopPcDeskBeat();
  }

  function ensurePcDeskLock() {
    if ($("fm-pc-lock")) return;
    const lock = document.createElement("div");
    lock.id = "fm-pc-lock";
    lock.hidden = true;
    lock.innerHTML = `<div class="fm-pc-card"><h2>Управление заблокировано</h2><p id="fm-pc-lock-text"></p><button type="button" id="fm-pc-take">Перехватить управление</button></div>`;
    const note = document.createElement("div");
    note.id = "fm-pc-sync";
    note.hidden = true;
    document.body.append(lock, note);
    $("fm-pc-take")?.addEventListener("click", () => {
      pcDeskTake().catch((err) => toast(err.message || "Не удалось перехватить управление"));
    });
    document.addEventListener("keydown", (e) => {
      if (!remote.deskLocked) return;
      if (e.target && e.target.closest && e.target.closest("#fm-pc-lock")) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  function startPcDeskBeat() {
    if (remote.deskBeat) return;
    const beat = () => {
      fetch("/api/remote/desk/beat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-FM-Desk": "pc" },
        body: JSON.stringify({ name: "Компьютер" }),
      }).catch(() => {});
    };
    beat();
    remote.deskBeat = setInterval(beat, 3000);
  }

  function stopPcDeskBeat() {
    if (!remote.deskBeat) return;
    clearInterval(remote.deskBeat);
    remote.deskBeat = 0;
  }

  async function pcDeskTake() {
    const res = await fetch("/api/remote/desk/take", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-FM-Desk": "pc" },
      body: JSON.stringify({ name: "Компьютер" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Не удалось перехватить управление");
    applyPcDeskLock(data);
  }

  function applyRemoteDoc(doc, origin) {
    if (state.preview) return;
    const active = document.activeElement;
    const typing = active && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName);
    if (typing) {
      remote.deferred = doc;
      remote.deferredOrigin = origin;
      return;
    }
    const fromBank = (remote.clients || []).some((c) => c.id === origin && c.kind === "bank");
    const fromDesk = String(origin || "").startsWith("web:") || origin === "desk" || (remote.clients || []).some((c) => c.id === origin && c.kind === "desk");
    if (fromDesk) {
      clearTimeout(state.autosaveTimer);
      remote.applying = true;
      remote.origin = origin || "";
      state.doc = doc;
      window.dispatchEvent(new Event("finmaster-report-changed"));
      showApp();
      renderAll();
      setClean();
      remote.applying = false;
      if (state.path) {
        apiPost("/api/history", { path: state.path, read: true }).then((res) => {
          if (res.history && Array.isArray(res.history.items) && res.history.items.length) {
            adoptHistory(res.history, res.history_limit);
          }
        }).catch(() => {});
      }
      pcDeskNote("Пришли изменения из WEB");
      return;
    }
    historyCommit();
    remote.applying = true;
    remote.origin = origin || "";
    state.doc = doc;
    window.dispatchEvent(new Event("finmaster-report-changed"));
    state.dirty = true;
    historyCommit("Правка", { source: "mobile", device: remoteDeviceName(origin) });
    showApp();
    renderAll();
    syncDirty();
    remote.applying = false;
    scheduleAutosave();
    toast(fromBank ? "Изменения из хранилища применены" : "Изменения с телефона применены");
  }

  function showCloudOverview() {
    state.focusOrderId = null;
    state.focusLineId = null;
    if (state.view !== "cloud" || !orderCloud) return;
    orderCloud.select(null);
    orderCloud.fit();
  }

  function closePhoneCal() {
    $("phone-cal-modal")?.classList.remove("open");
  }

  function phoneCalModal() {
    let el = $("phone-cal-modal");
    if (el) return el;
    el = document.createElement("div");
    el.id = "phone-cal-modal";
    el.className = "modal";
    el.innerHTML = `<div class="modal-card phone-cal-modal" role="dialog" aria-modal="true" aria-labelledby="phone-cal-title">
      <div class="modal-title-row">
        <h3 id="phone-cal-title">Календарь с телефона</h3>
        <button type="button" class="btn small" id="phone-cal-close">Закрыть</button>
      </div>
      <div class="phone-cal-sub" id="phone-cal-sub"></div>
      <div class="phone-cal-board" id="phone-cal-board"></div>
    </div>`;
    el.addEventListener("click", (e) => {
      if (e.target !== el && !e.target.closest("#phone-cal-close")) return;
      state.phoneCalDismissed = state.phoneCalSeq || 0;
      el.classList.remove("open");
    });
    document.body.appendChild(el);
    return el;
  }

  function phoneCalWindow(mode, day) {
    const anchor = dayStart(day || clockToday());
    const today = clockToday();
    if (mode === "classic") {
      const from = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      const to = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
      const gridFrom = mondayOf(from);
      let gridTo = addDays(gridFrom, 41);
      while (gridTo < to) gridTo = addDays(gridTo, 7);
      return {
        from,
        to,
        days: rangeDays(from, to),
        gridFrom,
        gridTo,
        today,
        title: `${RU_MONTHS_NOM[from.getMonth()]} ${from.getFullYear()}`,
      };
    }
    if (mode === "day") return { from: anchor, to: anchor, days: [anchor], today, title: calFmtDay(anchor) };
    const from = mondayOf(anchor);
    const to = addDays(from, 6);
    return { from, to, days: rangeDays(from, to), today, title: calFmtRange(from, to) };
  }

  function phoneCalLoad(orders, days) {
    const map = {};
    let peak = 0;
    days.forEach((day) => {
      const key = dayKey(day);
      const n = orders.filter((order) => boardCoversDay(order, day) && workStatus(order) !== "cancelled").length;
      map[key] = n;
      if (n > peak) peak = n;
    });
    return { map, peak, peakKey: "" };
  }

  function applyPhoneCalendar(nav) {
    if (!state.doc) return;
    const phoneMode = nav.cal_mode === "extended" || nav.cal_mode === "day" || nav.cal_mode === "classic" ? nav.cal_mode : "classic";
    const allowed = new Set(["all", "now", "planned", "done", "nodate"]);
    const filter = allowed.has(nav.cal_filter) ? nav.cal_filter : "all";
    const day = parseDay(nav.cal_day) || clockToday();
    const pick = /^\d{4}-\d{2}-\d{2}$/.test(String(nav.cal_pick || "")) ? nav.cal_pick : "";
    const seq = Number(nav.seq) || 0;
    state.phoneCalSeq = seq;
    state.phoneCalNav = nav;
    const win = phoneCalWindow(phoneMode, day);
    const list = calendarOrders(filter);
    const span = phoneMode === "classic" ? rangeDays(win.gridFrom, win.gridTo) : win.days;
    const load = phoneCalLoad(list, span);
    const cal = calendarState();
    cal.mirrorPick = pick;
    cal.mirrorHidePause = true;
    let board = "";
    try {
      if (filter === "nodate") {
        board = list.length
          ? list.map((order) => `<div class="phone-cal-row"><b>${esc(order.number || "—")}</b> ${esc(order.name || "без названия")}</div>`).join("")
          : `<div class="empty">Нет заказов без дат.</div>`;
      } else if (phoneMode === "classic") board = renderClassicCalendar(win, list, load);
      else board = renderExtendedCalendar(win, list, load);
    } finally {
      delete cal.mirrorPick;
      delete cal.mirrorHidePause;
    }
    const modal = phoneCalModal();
    const modeLabel = phoneMode === "day" ? "День" : phoneMode === "extended" ? "Неделя" : "Месяц";
    const filterLabel = (CALENDAR_FILTERS.find(([id]) => id === filter) || CALENDAR_FILTERS[0])[1];
    const picked = pick ? ` · выделен ${calFmtDay(parseDay(pick))}` : "";
    $("phone-cal-sub").textContent = `${modeLabel} · ${win.title}${picked} · ${filterLabel}`;
    const boardEl = $("phone-cal-board");
    boardEl.classList.toggle("is-day", phoneMode === "day");
    boardEl.innerHTML = board;
    if (state.phoneCalDismissed !== seq) modal.classList.add("open");
  }

  function applyRemoteNav(nav) {
    if (!nav || !nav.view) return;
    if (nav.view !== "calendar") closePhoneCal();
    if (nav.view === "files") {
      showGalaxyCatalog();
      if (!state.doc || $("app-shell")?.hidden) renderStartLists();
      return;
    }
    if (!revealRemoteWorkspace()) return;
    if (nav.view === "order" && nav.order_id) {
      const order = (state.doc.orders || []).find((o) => o.id === nav.order_id);
      if (!order) return;
      state.remoteStats = null;
      const sameOrder = state.focusOrderId === order.id;
      setFocusOrder(order.id, nav.line_id || "");
      if (!sameOrder) toast(`Телефон открыл заказ ${order.number || "—"}`);
      return;
    }
    const hadFocus = !!state.focusOrderId;
    if (nav.view === "calendar") {
      state.remoteStats = null;
      if (state.view !== "calendar") setView("calendar");
      applyPhoneCalendar(nav);
      return;
    }
    if (nav.view === "stats") {
      state.focusOrderId = null;
      state.focusLineId = null;
      const next = {
        period: nav.period || "all",
        filter: nav.filter || "all",
        status: nav.status || "",
      };
      const changed = JSON.stringify(state.remoteStats) !== JSON.stringify(next);
      state.remoteStats = next;
      if (state.view === "dashboard") renderDashboard();
      else setView("dashboard");
      if (changed && remoteStatsActive()) toast(`Сводка с телефона: ${remoteStatsLabel()}`);
      return;
    }
    if (state.view === "cloud") {
      if (cloudState().catalog) {
        cloudState().catalog = false;
        renderCloud();
      }
      showCloudOverview();
      state.remoteStats = null;
      return;
    }
    state.focusOrderId = null;
    state.focusLineId = null;
    state.remoteStats = null;
    if (nav.view === "orders") setView("orders");
    else if (nav.view === "snapshot") setView("dashboard");
    else if (hadFocus && state.view === "dashboard") renderDashboard();
    else if (state.view === "dashboard") renderDashboard();
  }

  function flushRemoteDoc() {
    if (!remote.deferred) return;
    const doc = remote.deferred;
    remote.deferred = null;
    const origin = remote.deferredOrigin;
    remote.deferredOrigin = "";
    applyRemoteDoc(doc, origin);
  }

  async function runRemoteCommand(cmd) {
    if (cmd.type === "save") {
      const ok = await save({ silent: true });
      toast(ok ? "Отчёт сохранён с телефона" : "Телефон просил сохранить — укажите файл на компьютере");
      if (!ok) await save();
    } else if (cmd.type === "open" && cmd.path) {
      await openPath(cmd.path, { keepView: true });
      toast("Отчёт открыт по команде с телефона");
    } else if (cmd.type === "undo" || cmd.type === "redo") {
      const back = cmd.type === "undo";
      const ok = historyGo(back ? -1 : 1);
      if (ok) toast(back ? "Действие отменено с телефона" : "Действие возвращено с телефона");
    } else if (cmd.type === "history_jump") {
      const ok = historyJump(String(cmd.id || ""));
      if (ok) toast("Снимок восстановлен с телефона");
    } else if (cmd.type === "history_limit") {
      history.limit = clampHistoryLimit(cmd.limit);
      historyTrim();
      updateHistoryButtons();
      persistHistorySoon();
      toast(`Хранить снимков: ${history.limit}`);
    } else if (cmd.type === "new") {
      if (state.dirty) await revertHistoryToLastSave();
      const stay = !!state.view && $("app-shell") && !$("app-shell").hidden;
      const view = stay ? state.view : "dashboard";
      state.doc = emptyDoc();
      state.focusOrderId = null;
      state.focusLineId = null;
      persistCloudPrefs();
      persistChartPrefs();
      state.path = "";
      historyReset("Новый отчёт");
      setClean();
      showApp();
      setView(view);
      if (view === "cloud") showCloudOverview();
      toast("Новый отчёт создан с телефона");
    } else if (cmd.type === "delete") {
      applyRemoteLists(cmd);
      if (cmd.closed || samePath(state.path, cmd.path)) {
        discardOpenReport();
        applyRemoteLists(cmd);
        toast("Отчёт удалён");
      }
      return;
    } else if (cmd.type === "close") {
      discardOpenReport();
      toast("Отчёт удалён");
      return;
    }
    remotePublish();
  }

  function fileListsSig(library, recent) {
    const lib = (library?.items || []).map((item) => `${item.path}|${item.modified_at}|${item.bytes}|${item.orders}`).join("\n");
    const rec = (recent || []).map((item) => `${item.path}|${item.exists}|${item.opened_at}`).join("\n");
    return `${lib}#${rec}`;
  }

  function pathInLibraryFolder(path, folder) {
    if (!path || !folder) return false;
    const file = String(path).replace(/\//g, "\\").toLowerCase();
    const root = String(folder).replace(/\//g, "\\").toLowerCase().replace(/\\+$/, "");
    return file.startsWith(`${root}\\`) && file.endsWith(".fmaster");
  }

  function noteMissingOpenFile(library) {
    if (!state.path || !state.doc) return;
    const folder = library?.path || "";
    if (!pathInLibraryFolder(state.path, folder)) return;
    const there = (library?.items || []).some((item) => samePath(item.path, state.path));
    if (there) {
      state.missingFileNoted = false;
      return;
    }
    if (state.missingFileNoted) return;
    state.missingFileNoted = true;
    toast("Файл отчёта удалён или перемещён — при необходимости сохраните копию");
  }

  function applyRemoteLists(data) {
    if (!data) return false;
    const hasLib = !!data.library;
    const hasRecent = Array.isArray(data.recent);
    if (!hasLib && !hasRecent) return false;
    const library = hasLib ? data.library : state.library;
    const recent = hasRecent ? data.recent : state.recentItems || [];
    const sig = fileListsSig(library, recent);
    if (sig === state.listsSig) return false;
    state.listsSig = sig;
    if (hasLib) {
      state.library = library;
      renderLibrary(library);
    }
    if (hasRecent) {
      state.recentItems = recent;
      renderRecentItems(recent);
    }
    noteMissingOpenFile(state.library);
    refreshHistoryLibrary();
    if (cloudState().catalog && state.view === "cloud") renderGalaxyCloud();
    if ($("start-screen") && !$("start-screen").classList.contains("hidden") && startViewMode() === "galaxies") {
      renderStartGalaxies();
    }
    return true;
  }

  async function libraryWatchLoop() {
    if (!state.desktop || state.libraryWatching) return;
    state.libraryWatching = true;
    if (window.FM_DESK) return;
    let version = 0;
    while (state.desktop) {
      try {
        const data = await apiGet(`/api/library/watch?since=${version}`);
        if (typeof data.version === "number") version = data.version;
        applyRemoteLists(data);
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  let settingsPackTimer = 0;
  let settingsPackMode = "";
  let settingsPackPath = "";
  let settingsPackBusy = false;
  let settingsPackSettled = false;

  function settingsPackIds() {
    return [...document.querySelectorAll("#settings-pack-list input[data-pack-id]:checked")].map((input) => input.dataset.packId);
  }

  function paintSettingsPack(parts) {
    const list = $("settings-pack-list");
    if (!list) return;
    const rows = parts || [];
    list.innerHTML = rows.map((part) => `
      <label class="report-settings-check settings-pack-check"${part.title ? ` title="${esc(part.title)}"` : ""}>
        <input type="checkbox" data-pack-id="${esc(part.id)}"${part.on ? " checked" : ""}>
        <span>${esc(part.label)}${part.detail ? `<small>${esc(part.detail)}</small>` : ""}</span>
        <small>${esc(part.size || "")}</small>
      </label>
    `).join("");
    if (!rows.length) {
      list.innerHTML = '<p class="report-settings-hint">В папке настроек нечего упаковывать.</p>';
    }
    const go = $("settings-pack-go");
    if (go) go.disabled = !settingsPackIds().length;
  }

  function settingsPackProgress(on, percent, text) {
    const box = $("settings-pack-progress");
    if (box) box.hidden = !on;
    const bar = $("settings-pack-bar");
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, percent || 0))}%`;
    const pct = $("settings-pack-pct");
    if (pct) pct.textContent = `${Math.max(0, Math.min(100, percent || 0))}%`;
    const status = $("settings-pack-status");
    if (status && text) status.textContent = text;
  }

  function closeSettingsPack() {
    if (settingsPackBusy) return;
    clearInterval(settingsPackTimer);
    settingsPackTimer = 0;
    settingsPackMode = "";
    settingsPackPath = "";
    $("settings-pack-modal")?.classList.remove("open");
  }

  function openSettingsPack(mode, parts, path) {
    settingsPackMode = mode;
    settingsPackPath = path || "";
    settingsPackBusy = false;
    const importing = mode === "import";
    const title = $("settings-pack-title");
    if (title) title.textContent = importing ? "Импорт настроек" : "Экспорт настроек";
    const lead = $("settings-pack-lead");
    if (lead) {
      lead.hidden = importing;
      lead.textContent = "Отмеченное попадёт в архив .fms. Python и модели речи выключены, пока галочка не стоит.";
    }
    const warn = $("settings-pack-warn");
    if (warn) {
      warn.hidden = !importing;
      warn.textContent = "Если в файле есть токен с тем же значением, его запись и название будут обновлены. Ниже показано число совпадений.";
    }
    const go = $("settings-pack-go");
    if (go) go.textContent = importing ? "Импортировать" : "Упаковать";
    const cancel = $("settings-pack-cancel");
    if (cancel) {
      cancel.disabled = false;
      cancel.textContent = "Отмена";
    }
    paintSettingsPack(parts);
    settingsPackProgress(false, 0, importing ? "Распаковка…" : "Упаковка…");
    $("settings-pack-modal")?.classList.add("open");
  }

  async function finishSettingsPack(job) {
    if (settingsPackSettled) return;
    settingsPackSettled = true;
    settingsPackBusy = false;
    clearInterval(settingsPackTimer);
    settingsPackTimer = 0;
    const cancel = $("settings-pack-cancel");
    if (cancel) cancel.disabled = false;
    const go = $("settings-pack-go");
    if (go) go.disabled = !settingsPackIds().length;
    if (job.error) {
      settingsPackProgress(true, job.progress || 0, job.text || "Ошибка");
      toast(job.error);
      return;
    }
    settingsPackProgress(true, 100, "Готово");
    if (cancel) cancel.textContent = "Закрыть";
    if (settingsPackMode === "import") {
      if (job.config) {
        try {
          const bootData = await apiGet("/api/bootstrap");
          state.autosave = window.FM_DESK ? false : !!bootData.autosave;
          const box = $("autosave");
          if (box) box.checked = state.autosave;
          hydratePrefs(bootData.ui_prefs);
          applyTheme(bootData.theme || "light", false);
          if (bootData.history_limit) history.limit = clampHistoryLimit(bootData.history_limit);
          await renderStartLists(bootData);
        } catch {
          /* файл уже записан */
        }
      }
      if (job.dictionary) {
        try { await loadDictionary(); } catch { /* словарь уже на диске */ }
      }
      toast("Настройки импортированы");
    } else {
      toast("Настройки экспортированы");
    }
    settingsPackMode = "";
    settingsPackPath = "";
  }

  function watchSettingsPack() {
    clearInterval(settingsPackTimer);
    settingsPackTimer = setInterval(async () => {
      try {
        const job = await apiGet("/api/settings/job");
        settingsPackProgress(true, job.progress, job.text || (settingsPackMode === "import" ? "Распаковка…" : "Упаковка…"));
        if (job.running) return;
        await finishSettingsPack(job);
      } catch (err) {
        settingsPackSettled = true;
        settingsPackBusy = false;
        clearInterval(settingsPackTimer);
        settingsPackTimer = 0;
        const go = $("settings-pack-go");
        const cancel = $("settings-pack-cancel");
        if (go) go.disabled = false;
        if (cancel) cancel.disabled = false;
        toast(err.message || "Не удалось дождаться окончания");
      }
    }, 200);
  }

  async function runSettingsPack() {
    const ids = settingsPackIds();
    if (!ids.length || settingsPackBusy) return;
    const go = $("settings-pack-go");
    const cancel = $("settings-pack-cancel");
    if (go) go.disabled = true;
    if (cancel) cancel.disabled = true;
    settingsPackBusy = true;
    settingsPackSettled = false;
    try {
      if (settingsPackMode === "export") {
        const data = await apiPost("/api/settings/export", { ids });
        if (data.cancelled) {
          settingsPackBusy = false;
          if (go) go.disabled = !settingsPackIds().length;
          if (cancel) cancel.disabled = false;
          return;
        }
        settingsPackProgress(true, data.progress || 0, data.text || "Упаковка…");
        if (!data.running) {
          await finishSettingsPack(data);
          return;
        }
        watchSettingsPack();
        return;
      }
      const data = await apiPost("/api/settings/import", { path: settingsPackPath, ids });
      settingsPackProgress(true, data.progress || 0, data.text || "Распаковка…");
      if (!data.running) {
        await finishSettingsPack(data);
        return;
      }
      watchSettingsPack();
    } catch (err) {
      settingsPackBusy = false;
      settingsPackSettled = true;
      if (go) go.disabled = !settingsPackIds().length;
      if (cancel) cancel.disabled = false;
      settingsPackProgress(false, 0, "");
      toast(err.message || "Не удалось обработать архив");
    }
  }

  function bindSettingsPack() {
    $("btn-settings-export")?.addEventListener("click", async () => {
      if (!state.desktop) {
        toast("Только на этом компьютере");
        return;
      }
      try {
        const data = await apiGet("/api/settings/bundle");
        openSettingsPack("export", data.parts || []);
      } catch (err) {
        toast(err.message || "Не удалось прочитать настройки");
      }
    });
    $("btn-settings-import")?.addEventListener("click", async () => {
      if (!state.desktop) {
        toast("Только на этом компьютере");
        return;
      }
      const ok = await askConfirm({
        title: "Импорт настроек",
        text: "Старые настройки потеряются. Отмеченные файлы из архива заменят текущие, остальные останутся.",
        ok: "Выбрать архив",
        cancel: "Отмена",
        danger: true,
      });
      if (!ok) return;
      try {
        const data = await apiPost("/api/settings/import/pick", {});
        if (data.cancelled) return;
        if (!data.parts || !data.parts.length) {
          toast("В архиве нет настроек");
          return;
        }
        openSettingsPack("import", data.parts, data.path);
      } catch (err) {
        toast(err.message || "Не удалось открыть архив");
      }
    });
    $("settings-pack-list")?.addEventListener("change", () => {
      const go = $("settings-pack-go");
      if (go && !settingsPackBusy) go.disabled = !settingsPackIds().length;
    });
    $("settings-pack-cancel")?.addEventListener("click", closeSettingsPack);
    $("settings-pack-go")?.addEventListener("click", () => { runSettingsPack(); });
    $("settings-pack-modal")?.addEventListener("click", (e) => {
      if (e.target === $("settings-pack-modal")) closeSettingsPack();
    });
  }

  let tokenPackMode = "";
  let tokenPackPath = "";

  function tokenPackIds() {
    return [...document.querySelectorAll("#token-pack-list input[data-pack-id]:checked")].map((input) => input.dataset.packId);
  }

  function paintTokenPack(parts) {
    const list = $("token-pack-list");
    if (!list) return;
    const rows = parts || [];
    list.innerHTML = rows.map((part) => `
      <label class="report-settings-check settings-pack-check">
        <input type="checkbox" data-pack-id="${esc(part.id)}"${part.on ? " checked" : ""}>
        <span>${esc(part.label)}${part.detail ? `<small>${esc(part.detail)}</small>` : ""}</span>
      </label>
    `).join("") || '<p class="report-settings-hint">В файле нечего брать.</p>';
    const go = $("token-pack-go");
    if (go) go.disabled = !tokenPackIds().length;
  }

  function closeTokenPack() {
    tokenPackMode = "";
    tokenPackPath = "";
    $("token-pack-modal")?.classList.remove("open");
  }

  function openTokenPack(mode, parts, path) {
    tokenPackMode = mode;
    tokenPackPath = path || "";
    const importing = mode === "import";
    const title = $("token-pack-title");
    if (title) title.textContent = importing ? "Импорт токенов" : "Экспорт токенов";
    const lead = $("token-pack-lead");
    if (lead) lead.textContent = importing ? "Совпадающие токены будут обновлены данными из файла, включая месячную статистику и лимиты. Перед импортом можно сохранить уникальные токены этого компьютера." : "Один файл .fmt. В него попадут токены ngrok, названия, активный выбор, месячная статистика и лимиты.";
    const warn = $("token-pack-warn");
    if (warn) warn.hidden = !importing;
    const go = $("token-pack-go");
    if (go) go.textContent = importing ? "Импортировать" : "Сохранить";
    paintTokenPack(parts);
    $("token-pack-modal")?.classList.add("open");
  }

  async function runTokenPack() {
    const ids = tokenPackIds();
    if (!ids.length) return;
    try {
      if (tokenPackMode === "export") {
        const data = await apiPost("/api/tokens/export", { ids });
        if (data.cancelled) return;
        toast("Токены экспортированы");
        closeTokenPack();
        return;
      }
      let keepUniqueNgrok = true;
      if (ids.includes("ngrok")) {
        const keep = await askConfirm({
          title: "Сохранить остальные токены?",
          text: "Совпадающие токены из файла обновят существующие записи и их названия. Сохранить уникальные токены, которые уже есть на этом компьютере?",
          ok: "Сохранить уникальные",
          cancel: "Другой вариант",
        });
        if (!keep) {
          const replace = await askConfirm({
            title: "Заменить список токенов?",
            text: "Все уникальные токены, которые есть только на этом компьютере, будут удалены. Совпадающие записи обновятся данными из файла.",
            ok: "Заменить список",
            cancel: "Отмена",
            danger: true,
          });
          if (!replace) return;
          keepUniqueNgrok = false;
        }
      }
      const payload = { path: tokenPackPath, ids, keep_unique_ngrok: keepUniqueNgrok };
      let data;
      try {
        data = await apiPost("/api/tokens/import", payload);
      } catch (err) {
        if (!ids.includes("ngrok") || !String(err.message || err).includes("ngrok.exe")) throw err;
        const force = await askConfirm({
          title: "Не удалось остановить ngrok",
          text: "Процесс ngrok.exe продолжает работать. Завершить его принудительно через ngrok_stop.bat? Батник остановит все процессы ngrok.exe, включая запущенные отдельно от FinMaster.",
          ok: "Завершить принудительно",
          cancel: "Отмена",
          danger: true,
        });
        if (!force) return;
        await apiPost("/api/ngrok/force-stop", {});
        for (let i = 0; i < 12; i++) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          try {
            if (!(await window.pywebview.api.ngrok_process_running())) break;
          } catch { break; }
        }
        data = await apiPost("/api/tokens/import", payload);
      }
      renderRemoteModal(data);
      toast("Токены импортированы");
      closeTokenPack();
    } catch (err) {
      toast(err.message || "Не удалось обработать токены");
    }
  }

  function stopNgrokUsageWatch() {
    if (remote.ngrokUsageTimer) clearInterval(remote.ngrokUsageTimer);
    remote.ngrokUsageTimer = 0;
    remote.ngrokUsagePolling = false;
  }

  function startNgrokUsageWatch() {
    if (remote.ngrokUsageTimer) return;
    remote.ngrokUsageTimer = setInterval(async () => {
      const remoteOpen = $("remote-modal")?.classList.contains("open");
      const managerOpen = $("ngrok-manager-modal")?.classList.contains("open");
      if (!remoteOpen && !managerOpen) {
        stopNgrokUsageWatch();
        return;
      }
      if (remote.ngrokUsagePolling) return;
      remote.ngrokUsagePolling = true;
      try {
        const data = await apiGet("/api/remote/ngrok/tokens");
        remote.ngrokTokens = data.tokens || remote.ngrokTokens;
        if (managerOpen) renderNgrokManager(remote.ngrokTokens);
        renderRemoteNgrokUsage();
      } catch {
        /* Следующая проверка повторит запрос. */
      } finally {
        remote.ngrokUsagePolling = false;
      }
    }, 5000);
  }

  function closeNgrokManager() {
    $("ngrok-manager-modal")?.classList.remove("open");
    if (!$("remote-modal")?.classList.contains("open")) stopNgrokUsageWatch();
  }

  async function openNgrokManager() {
    try {
      const data = await apiGet("/api/remote/ngrok/tokens");
      remote.ngrokTokens = data.tokens || [];
      renderNgrokManager(remote.ngrokTokens);
      $("ngrok-manager-modal")?.classList.add("open");
      startNgrokUsageWatch();
    } catch (err) {
      toast(err.message || "Не удалось загрузить токены");
    }
  }

  let ngrokUsageTokenId = "";

  function formatNgrokBytes(value) {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(2).replace(".", ",")} ГБ`;
    if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} МБ`;
    if (bytes >= 1000) return `${(bytes / 1000).toFixed(1).replace(".", ",")} КБ`;
    return `${Math.round(bytes)} Б`;
  }

  function ngrokUsageColor(percent) {
    if (percent >= 90) return "#dc4545";
    if (percent >= 70) return "#e58a32";
    if (percent >= 50) return "#d7ad32";
    return "#3baf72";
  }

  function ngrokUsagePercent(value, limit) {
    return Math.max(0, Number(limit) > 0 ? (Number(value || 0) / Number(limit)) * 100 : 0);
  }

  function renderNgrokUsageBar(label, value, limit, format) {
    const percent = ngrokUsagePercent(value, limit);
    const width = Math.min(100, percent);
    const color = ngrokUsageColor(percent);
    return `<div class="ngrok-usage-meter">
      <div class="ngrok-usage-meter-label"><span>${label}</span><b>${format(value)} / ${format(limit)}</b></div>
      <div class="ngrok-usage-track"><span style="width:${width.toFixed(2)}%;background:${color}"></span></div>
    </div>`;
  }

  function renderNgrokManager(tokens) {
    const box = $("ngrok-token-list");
    if (!box) return;
    box.innerHTML = (tokens || []).map((item) => {
      const title = item.name || "Без названия";
      const stats = item.monthly_stats || {};
      const now = new Date();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const current = stats[monthKey] || { requests: 0, traffic_bytes: 0 };
      const limits = item.limits || { requests: 20000, traffic_bytes: 1_000_000_000 };
      return `<div class="ngrok-token-row" data-ngrok-row="${esc(item.id)}">
        <div class="ngrok-token-head">
          <span class="ngrok-token-main">
            <strong>${esc(title)}</strong>
            <small>${esc(item.prefix)}… ${item.active ? "· используется" : ""}</small>
          </span>
          <span class="ngrok-token-actions">
            <button type="button" class="btn small ngrok-info-btn" data-ngrok-info="${esc(item.id)}" title="Статистика и лимиты" aria-label="Статистика и лимиты">i</button>
            ${item.active ? '<span class="online">Активен</span>' : `<button type="button" class="btn small" data-ngrok-select="${esc(item.id)}">Выбрать</button>`}
            <button type="button" class="btn small" data-ngrok-rename="${esc(item.id)}">Название</button>
            <button type="button" class="btn small danger" data-ngrok-delete="${esc(item.id)}">Удалить</button>
          </span>
        </div>
        <div class="ngrok-token-meters">
          ${renderNgrokUsageBar("Запросы", current.requests, limits.requests, (v) => Math.round(Number(v) || 0).toLocaleString("ru-RU"))}
          ${renderNgrokUsageBar("Трафик", current.traffic_bytes, limits.traffic_bytes, formatNgrokBytes)}
        </div>
      </div>`;
    }).join("") || '<p class="report-settings-hint">Токены ещё не добавлены.</p>';
  }

  function renderRemoteNgrokUsage() {
    const box = $("remote-ngrok-usage");
    if (!box) return;
    const item = (remote.ngrokTokens || []).find((x) => x.id === remote.ngrokActiveId);
    if (!item) {
      box.innerHTML = "";
      box.hidden = true;
      return;
    }
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const current = (item.monthly_stats || {})[monthKey] || { requests: 0, traffic_bytes: 0 };
    const limits = item.limits || { requests: 20000, traffic_bytes: 1_000_000_000 };
    box.innerHTML = `<div class="ngrok-token-meters remote-ngrok-meters">
      ${renderNgrokUsageBar("Запросы", current.requests, limits.requests, (v) => Math.round(Number(v) || 0).toLocaleString("ru-RU"))}
      ${renderNgrokUsageBar("Трафик", current.traffic_bytes, limits.traffic_bytes, formatNgrokBytes)}
    </div>`;
    box.hidden = false;
  }

  function openNgrokUsage(id) {
    const item = (remote.ngrokTokens || []).find((x) => x.id === id);
    if (!item) return;
    ngrokUsageTokenId = id;
    const stats = item.monthly_stats || {};
    const limits = item.limits || { requests: 20000, traffic_bytes: 1_000_000_000 };
    const title = $("ngrok-usage-title");
    if (title) title.textContent = `Статистика · ${item.name || item.prefix + "…"}`;
    const requestsLimit = $("ngrok-usage-requests-limit");
    const trafficLimit = $("ngrok-usage-traffic-limit");
    if (requestsLimit) requestsLimit.value = String(limits.requests || 20000);
    if (trafficLimit) trafficLimit.value = String(((limits.traffic_bytes || 1_000_000_000) / (1_000_000_000)).toFixed(3)).replace(/0+$/, "").replace(/\.$/, "");
    renderNgrokUsageHistory(id);
    $("ngrok-usage-modal")?.classList.add("open");
  }

  function renderNgrokUsageHistory(id) {
    const item = (remote.ngrokTokens || []).find((x) => x.id === id);
    if (!item) return;
    const rows = Object.entries(item.monthly_stats || {}).sort(([a], [b]) => b.localeCompare(a));
    const body = $("ngrok-usage-history");
    if (body) body.innerHTML = rows.length ? rows.map(([month, value]) => `
      <div class="ngrok-usage-history-row">
        <b>${esc(month)}</b>
        <span>${Math.max(0, Number(value.requests) || 0).toLocaleString("ru-RU")} запросов</span>
        <span>${formatNgrokBytes(value.traffic_bytes)}</span>
      </div>`).join("") : '<div class="ngrok-usage-empty">Статистика пока не накоплена.</div>';
  }

  async function saveNgrokUsageLimits() {
    const requests = Number($("ngrok-usage-requests-limit")?.value);
    const trafficGb = Number($("ngrok-usage-traffic-limit")?.value);
    if (!ngrokUsageTokenId || !Number.isSafeInteger(requests) || requests < 1 || !Number.isFinite(trafficGb) || trafficGb <= 0 || trafficGb > 1000) {
      toast("Проверьте значения лимитов");
      return;
    }
    const button = $("ngrok-usage-save");
    if (button) button.disabled = true;
    try {
      const data = await apiPost("/api/remote/ngrok/tokens", {
        action: "limits", id: ngrokUsageTokenId,
        requests_limit: requests, traffic_limit: Math.round(trafficGb * 1_000_000_000),
      });
      remote.ngrokTokens = data.tokens || remote.ngrokTokens;
      renderNgrokManager(remote.ngrokTokens);
      openNgrokUsage(ngrokUsageTokenId);
      toast("Лимиты сохранены");
    } catch (err) {
      toast(err.message || "Не удалось сохранить лимиты");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function clearNgrokUsageHistory() {
    if (!ngrokUsageTokenId) return;
    const ok = await askConfirm({
      title: "Очистить историю статистики?",
      text: "Будет удалена вся история, кроме текущего календарного месяца. Его счётчики останутся нетронутыми.",
      ok: "Очистить старую историю", cancel: "Отмена", danger: true,
    });
    if (!ok) return;
    try {
      const data = await apiPost("/api/remote/ngrok/tokens", { action: "clear_history", id: ngrokUsageTokenId });
      remote.ngrokTokens = data.tokens || remote.ngrokTokens;
      renderNgrokManager(remote.ngrokTokens);
      openNgrokUsage(ngrokUsageTokenId);
      toast("История старых месяцев очищена");
    } catch (err) {
      toast(err.message || "Не удалось очистить статистику");
    }
  }

  async function ngrokManagerPost(body) {
    try {
      return await apiPost("/api/remote/ngrok/tokens", body);
    } catch (err) {
      if (!String(err.message || err).includes("ngrok.exe")) throw err;
      const force = await askConfirm({
        title: "Не удалось остановить ngrok",
        text: "Процесс ngrok.exe продолжает работать. Завершить его принудительно через ngrok_stop.bat? Батник остановит все процессы ngrok.exe, включая запущенные отдельно от FinMaster.",
        ok: "Завершить принудительно",
        cancel: "Не менять токен",
        danger: true,
      });
      if (!force) throw err;
      await apiPost("/api/ngrok/force-stop", {});
      for (let i = 0; i < 12; i++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        try {
          if (!(await window.pywebview.api.ngrok_process_running())) break;
        } catch {
          break;
        }
      }
      return apiPost("/api/remote/ngrok/tokens", body);
    }
  }

  async function handleNgrokTokenClick(event) {
    const button = event.target.closest("[data-ngrok-info], [data-ngrok-select], [data-ngrok-rename], [data-ngrok-delete]");
    if (!button) return;
    const id = button.dataset.ngrokInfo || button.dataset.ngrokSelect || button.dataset.ngrokRename || button.dataset.ngrokDelete;
    try {
      if (button.dataset.ngrokInfo) {
        openNgrokUsage(id);
        return;
      }
      if (button.dataset.ngrokRename) {
        const item = (remote.ngrokTokens || []).find((x) => x.id === id);
        const modal = $("ngrok-rename-modal");
        const input = $("ngrok-rename-value");
        if (!modal || !input) return;
        modal.dataset.tokenId = id;
        input.value = item?.name || "";
        modal.classList.add("open");
        input.focus();
        input.select();
        return;
      }

      let body;
      if (button.dataset.ngrokDelete) {
        const ok = await askConfirm({
          title: "Удалить токен?",
          text: "Токен будет удалён из FinMaster. Если он используется, активным станет первый оставшийся токен.",
          ok: "Удалить",
          cancel: "Отмена",
          danger: true,
        });
        if (!ok) return;
        body = { action: "delete", id };
      } else {
        body = { action: "select", id };
      }
      const data = await ngrokManagerPost(body);
      renderRemoteModal(data);
      remote.ngrokTokens = data.tokens || remote.ngrokTokens;
      renderNgrokManager(remote.ngrokTokens);
      toast(body.action === "select" ? "Активный токен изменён" : "Токен удалён");
    } catch (err) {
      toast(err.message || "Не удалось изменить токен");
    }
  }

  async function saveNgrokTokenName() {
    const modal = $("ngrok-rename-modal");
    const input = $("ngrok-rename-value");
    const id = modal?.dataset.tokenId || "";
    if (!modal || !id || !input) return;
    const save = $("ngrok-rename-save");
    if (save) save.disabled = true;
    try {
      const data = await ngrokManagerPost({ action: "rename", id, name: input.value.trim() });
      renderRemoteModal(data);
      remote.ngrokTokens = data.tokens || remote.ngrokTokens;
      renderNgrokManager(remote.ngrokTokens);
      modal.classList.remove("open");
      delete modal.dataset.tokenId;
      toast("Название изменено");
    } catch (err) {
      toast(err.message || "Не удалось переименовать токен");
    } finally {
      if (save) save.disabled = false;
    }
  }

  function bindTokenPack() {
    $("btn-tokens-export")?.addEventListener("click", async () => {
      try {
        const data = await apiGet("/api/tokens/bundle");
        if (!data.parts?.length) {
          toast("Сохранённых токенов пока нет");
          return;
        }
        openTokenPack("export", data.parts);
      } catch (err) {
        toast(err.message || "Не удалось прочитать токены");
      }
    });
    $("btn-tokens-import")?.addEventListener("click", async () => {
      try {
        const data = await apiPost("/api/tokens/import/pick", {});
        if (data.cancelled) return;
        if (!data.parts?.length) {
          toast("В файле нет токенов");
          return;
        }
        openTokenPack("import", data.parts, data.path);
      } catch (err) {
        toast(err.message || "Не удалось открыть файл");
      }
    });
    $("token-pack-list")?.addEventListener("change", () => {
      const go = $("token-pack-go");
      if (go) go.disabled = !tokenPackIds().length;
    });
    $("token-pack-cancel")?.addEventListener("click", closeTokenPack);
    $("token-pack-go")?.addEventListener("click", () => { runTokenPack(); });
    $("token-pack-modal")?.addEventListener("click", (e) => {
      if (e.target === $("token-pack-modal")) closeTokenPack();
    });
  }

  async function telegramUserAction(action, id, nick) {
    let rotate = false;
  
    if (action === "remove") {
      const ok = await askConfirm({
        title: "Удалить пользователя?",
        text: `${nick} больше не сможет писать боту. Снова попасть можно только новым запросом через /start.`,
        ok: "Удалить",
        cancel: "Отмена",
        danger: true,
      });
      if (!ok) return;
  
      rotate = await askConfirm({
        title: "Сбросить ссылку?",
        text: "Сбросить ссылку — новая ссылка будет отправлена на все устройства с действующим доступом. Это полезно, если вы хотите обновить ссылку для безопасности. Если оставить старую, повторно настраивать устройства не потребуется.",
        ok: "Сбросить ссылку",
        cancel: "Оставить ссылку",
        danger: true,
      });
    }
  
    try {
      renderRemoteModal(
        await apiPost("/api/telegram/users", { action, id, rotate })
      );
  
      toast(
        action === "approve"
          ? "Пользователь добавлен"
          : action === "decline"
            ? "Запрос отклонён"
            : rotate
              ? "Пользователь удалён, ссылка обновлена"
              : "Пользователь удалён"
      );
    } catch (err) {
      toast(err.message || "Не удалось изменить доступ");
    }
  }

  function bindTelegramPeople() {
    const onClick = async (e) => {
      const info = e.target.closest("[data-tg-info]");
      const approve = e.target.closest("[data-tg-approve]");
      const decline = e.target.closest("[data-tg-decline]");
      const remove = e.target.closest("[data-tg-remove]");
      const log = e.target.closest("[data-tg-log]");
      const hide = e.target.closest("[data-tg-hide]");
      const restore = e.target.closest("[data-tg-restore]");
  
      const node = info || approve || decline || remove || log || hide || restore;
      if (!node) return;
  
      const id =
        node.dataset.tgInfo ||
        node.dataset.tgApprove ||
        node.dataset.tgDecline ||
        node.dataset.tgRemove ||
        node.dataset.tgLog ||
        node.dataset.tgHide ||
        node.dataset.tgRestore;
  
      const nick =
        node.closest(".remote-tg-person")?.querySelector("b")?.textContent || id;
  
      if (info) {
        openTelegramApplicant(id);
        return;
      }
  
      if (log) {
        await openTelegramUserLog(id, nick);
        return;
      }
  
      if (hide || restore) {
        const action = hide ? "hide" : "restore";
  
        try {
          renderRemoteModal(
            await apiPost("/api/telegram/users", { action, id })
          );
  
          toast(hide ? "Заявка скрыта" : "Заявка возвращена");
        } catch (err) {
          toast(err.message || "Не удалось изменить заявку");
        }
  
        return;
      }
  
      const action = approve ? "approve" : decline ? "decline" : "remove";
      await telegramUserAction(action, id, nick);
    };
  
    $("remote-tg-pending")?.addEventListener("click", onClick);
    $("remote-tg-hidden")?.addEventListener("click", onClick);
    $("remote-tg-users")?.addEventListener("click", onClick);
  
    $("telegram-user-log-close")?.addEventListener("click", () =>
      $("telegram-user-log-modal")?.classList.remove("open")
    );
  
    $("telegram-user-log-modal")?.addEventListener("click", (e) => {
      if (e.target === $("telegram-user-log-modal")) {
        $("telegram-user-log-modal")?.classList.remove("open");
      }
    });
  
    $("telegram-applicant-close")?.addEventListener("click", () =>
      $("telegram-applicant-modal")?.classList.remove("open")
    );
  
    $("telegram-applicant-modal")?.addEventListener("click", (e) => {
      if (e.target === $("telegram-applicant-modal")) {
        $("telegram-applicant-modal")?.classList.remove("open");
      }
    });
  
    if (!state.desktop || window.FM_DESK) return;
  
    setInterval(async () => {
      try {
        applyRemotePayload(await apiGet("/api/telegram/access"));
      } catch {
        /* запрос повторится */
      }
    }, 5000);
  }

  function bindRemote() {
    bindSettingsPack();
    bindTokenPack();
    bindTelegramPeople();
    bindNetConsole();
    document.querySelectorAll(".js-open-remote").forEach((btn) => {
      btn.addEventListener("click", async () => {
        $("remote-modal").classList.add("open");
        if (state.desktop) {
          try {
            renderRemoteModal(await apiGet("/api/remote/info"));
          } catch {
            renderRemoteModal();
          }
        } else {
          renderRemoteModal();
        }
        remoteWatchStart();
      });
    });
    const closeRemoteModal = () => {
      remoteWatchStop();
      $("remote-guide-modal")?.classList.remove("open");
      $("remote-modal")?.classList.remove("open");
    };
    $("remote-close")?.addEventListener("click", closeRemoteModal);
    $("remote-modal")?.addEventListener("click", (e) => {
      if (e.target === $("remote-modal")) closeRemoteModal();
      const head = e.target.closest(".remote-fold-head");
      if (head) head.closest(".remote-fold")?.classList.toggle("collapsed");
    });
    $("remote-ips")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-ip], [data-via]");
      if (!btn) return;
      try {
        const data = await apiPost("/api/remote/address", btn.dataset.via === "ngrok" ? { via: "ngrok" } : { ip: btn.dataset.ip });
        renderRemoteModal(data);
        toast(btn.dataset.via === "ngrok" ? "QR ведёт в интернет" : `Адрес переключён на ${data.ip}`);
      } catch (err) {
        toast(`Не удалось сменить адрес: ${err.message || err}`);
      }
    });
    $("remote-ngrok")?.addEventListener("change", async (e) => {
      const on = e.target.checked;
      const ngrokCheck = $("remote-ngrok-check");
      if (ngrokCheck) ngrokCheck.disabled = !on;
      if (on) $("remote-ngrok-box")?.closest(".remote-fold")?.classList.remove("collapsed");
      const body = { enabled: on };
      try {
        if (on && !remote.enabled) await remoteStart();
        renderRemoteModal(await apiPost("/api/remote/ngrok", body));
        const tun = remote.tunnel || {};
        toast(
          on
            ? remote.public_url
              ? "Интернет-туннель включён"
              : tun.error || "Туннель включён, ссылка пока локальная"
            : "Интернет-туннель выключен, токен сохранён"
        );
      } catch (err) {
        e.target.checked = !on;
        if (ngrokCheck) ngrokCheck.disabled = on;
        toast(err.message || String(err));
      }
    });
    const postTelegram = async (send) => {
      const status = $("remote-tg-status");
      const token = $("remote-tg-token")?.value?.trim() || "";
      if (status) {
        status.dataset.hold = "1";
        status.className = "remote-ngrok-status";
        status.textContent = send ? "Отправляю…" : "Сохраняю токен…";
      }
      try {
        if (send && !remote.enabled) await remoteStart();
        const payload = { send };
        if (token) payload.token = token;
        const data = await apiPost("/api/remote/telegram", payload);
        renderRemoteModal(data);
        toast(send ? "Ссылка отправлена в Telegram" : "Токен запомнен — бот будет отвечать сам");
      } catch (err) {
        if (status) {
          status.className = "remote-ngrok-status err";
          status.textContent = err.message || String(err);
        }
        toast(`Telegram: ${err.message || err}`);
      } finally {
        if (status) delete status.dataset.hold;
      }
    };
    const checkRemoteLink = async (kind) => {
      if (kind === "ngrok" && !$("remote-ngrok")?.checked) return;
      const status = $(kind === "ngrok" ? "remote-ngrok-status" : "remote-tg-status");
      const btn = $(kind === "ngrok" ? "remote-ngrok-check" : "remote-tg-check");
      if (status) {
        status.dataset.hold = "1";
        status.className = "remote-ngrok-status";
        status.textContent = "Проверяю связь…";
      }
      if (btn) btn.disabled = true;
      try {
        const body = { kind };
        if (kind === "telegram") {
          const token = $("remote-tg-token")?.value?.trim();
          if (token) body.token = token;
        }
        const data = await apiPost("/api/remote/check", body);
        renderRemoteModal(data);
        if (status) {
          status.className = `remote-ngrok-status ${data.ok ? "ok" : "err"}`;
          status.textContent = data.check || (data.ok ? "Связь есть" : "Нет связи");
        }
        toast(data.check || (data.ok ? "Связь есть" : "Нет связи"));
      } catch (err) {
        if (status) {
          status.className = "remote-ngrok-status err";
          status.textContent = err.message || String(err);
        }
        toast(`Проверка связи: ${err.message || err}`);
      } finally {
        if (status) delete status.dataset.hold;
        if (btn) btn.disabled = false;
      }
    };
    $("remote-ngrok-check")?.addEventListener("click", () => checkRemoteLink("ngrok"));
    $("remote-tg-check")?.addEventListener("click", () => checkRemoteLink("telegram"));
    $("remote-tg-save")?.addEventListener("click", () => postTelegram(false));
    $("remote-tg-send")?.addEventListener("click", () => postTelegram(true));
    $("ngrok-manage-open")?.addEventListener("click", openNgrokManager);
    $("ngrok-manager-close")?.addEventListener("click", closeNgrokManager);
    $("ngrok-usage-close")?.addEventListener("click", () => $("ngrok-usage-modal")?.classList.remove("open"));
    $("ngrok-usage-save")?.addEventListener("click", saveNgrokUsageLimits);
    $("ngrok-usage-clear")?.addEventListener("click", clearNgrokUsageHistory);
    $("ngrok-usage-modal")?.addEventListener("click", (e) => {
      if (e.target === $("ngrok-usage-modal")) $("ngrok-usage-modal").classList.remove("open");
    });
    $("ngrok-rename-close")?.addEventListener("click", () => $("ngrok-rename-modal")?.classList.remove("open"));
    $("ngrok-rename-cancel")?.addEventListener("click", () => $("ngrok-rename-modal")?.classList.remove("open"));
    $("ngrok-rename-save")?.addEventListener("click", saveNgrokTokenName);
    $("ngrok-rename-value")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") saveNgrokTokenName();
      if (e.key === "Escape") $("ngrok-rename-modal")?.classList.remove("open");
    });
    $("ngrok-rename-modal")?.addEventListener("click", (e) => {
      if (e.target === $("ngrok-rename-modal")) $("ngrok-rename-modal").classList.remove("open");
    });
    $("ngrok-manager-modal")?.addEventListener("click", (e) => {
      if (e.target === $("ngrok-manager-modal")) closeNgrokManager();
    });
    $("ngrok-token-add")?.addEventListener("click", async () => {
      const token = $("ngrok-token-value")?.value?.trim() || "";
      const name = $("ngrok-token-name")?.value?.trim() || "";
      if (!token) { toast("Вставьте Authtoken"); return; }
      try {
        const data = await apiPost("/api/remote/ngrok/tokens", { action: "add", token, name });
        $("ngrok-token-value").value = "";
        $("ngrok-token-name").value = "";
        renderRemoteModal(data);
        remote.ngrokTokens = data.tokens || remote.ngrokTokens;
        renderNgrokManager(remote.ngrokTokens);
        toast("Токен добавлен");
      } catch (err) { toast(err.message || "Не удалось добавить токен"); }
    });
    $("ngrok-token-list")?.addEventListener("click", handleNgrokTokenClick);
    $("remote-guide-open")?.addEventListener("click", () => $("remote-guide-modal")?.classList.add("open"));
    $("remote-guide-close")?.addEventListener("click", () => $("remote-guide-modal")?.classList.remove("open"));
    $("remote-guide-modal")?.addEventListener("click", (e) => {
      if (e.target === $("remote-guide-modal")) $("remote-guide-modal").classList.remove("open");
    });
    $("remote-start")?.addEventListener("click", remoteStart);
    $("remote-stop")?.addEventListener("click", remoteStop);
    $("remote-rotate")?.addEventListener("click", async () => {
      const ok = await askConfirm({
        title: "Новая ссылка",
        text: "Старая закладка на телефоне перестанет работать. Бот останется на связи, кнопка «Открыть» обновится сама.",
        ok: "Создать ссылку",
        cancel: "Отмена",
        danger: true,
      });
      if (!ok) return;
      try {
        const data = await apiPost("/api/remote/rotate", {});
        renderRemoteModal(data);
        toast("Ссылка обновлена — в боте нажмите «Открыть»");
      } catch (err) {
        toast(`Не удалось сменить ссылку: ${err.message || err}`);
      }
    });
    $("remote-autostart")?.addEventListener("change", async (e) => {
      if (e.target.checked) await remoteStart();
      else await remoteStop();
    });
    $("remote-windows-login")?.addEventListener("change", async (e) => {
      const want = !!e.target.checked;
      try {
        const data = await apiPost("/api/remote/windows-login", { enabled: want });
        remote.windowsLogin = !!data.windows_login;
        e.target.checked = remote.windowsLogin;
        toast(remote.windowsLogin ? "FinMaster откроется вместе с Windows" : "Автозагрузка выключена");
      } catch (err) {
        e.target.checked = !want;
        toast(err.message || "Не удалось изменить автозагрузку");
      }
    });
    $("device-info-close")?.addEventListener("click", () => $("device-info-modal")?.classList.remove("open"));
    $("device-info-modal")?.addEventListener("click", (e) => {
      if (e.target === $("device-info-modal")) $("device-info-modal").classList.remove("open");
    });
    $("remote-clients")?.addEventListener("click", async (e) => {
      const info = e.target.closest("[data-device-info]");
      if (info) {
        openDeviceInfo(info.dataset.deviceInfo);
        return;
      }
      const history = e.target.closest("[data-device-history]");
      if (history) {
        openDeviceHistory(history.dataset.deviceHistory);
        return;
      }
    
      const deleteBtn = e.target.closest("[data-device-delete]");
      if (deleteBtn) {
        const device = (remote.devices || []).find((item) => item.id === deleteBtn.dataset.deviceDelete);
        const name = device?.name || "устройства";
        const ok = await askConfirm({
          title: "Удалить устройство из списка?",
          text: `Запись «${name}» и история подключений будут удалены. Если устройство заблокировано, запрет сохранится отдельной строкой — его можно будет снять кнопкой «Разблокировать». Если доступ открыт и устройство остаётся подключённым, оно появится в списке снова.`,
          ok: "Удалить",
          cancel: "Отмена",
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await apiPost("/api/remote/device/delete", { id: deleteBtn.dataset.deviceDelete });
          renderRemoteModal(res);
          toast("Устройство удалено из списка");
        } catch (err) {
          toast(`Не удалось удалить устройство: ${err.message || err}`);
        }
        return;
      }

      const restoreBtn = e.target.closest("[data-restore]");
      if (restoreBtn) {
        try {
          const device = (remote.devices || []).find(
            (item) => item.id === restoreBtn.dataset.restore
          );
          const name = device?.name || "устройства";
          const restoreText = device
            ? `У «${name}» снова появится доступ. История устройства сохранится.`
            : `Для устройства с ID ${String(restoreBtn.dataset.restore).slice(0, 16)}… будет снята старая блокировка. При следующем подключении оно появится в списке заново.`;
    
          const ok = await askConfirm({
            title: "Восстановить доступ?",
            text: restoreText,
            ok: "Восстановить",
            cancel: "Отмена",
          });
    
          if (!ok) return;
    
          const res = await apiPost("/api/remote/restore", {
            id: restoreBtn.dataset.restore,
          });
    
          renderRemoteModal(res);
          toast("Доступ устройства восстановлен");
        } catch (err) {
          toast(`Не удалось восстановить доступ: ${err.message || err}`);
        }
        return;
      }
    
      const btn = e.target.closest("[data-forget]");
      if (!btn) return;
    
      try {
        const device = (remote.devices || []).find(
          (item) => item.id === btn.dataset.forget
        );
        const name = device?.name || "устройства";
    
        const ok = await askConfirm({
          title: "Закрыть доступ?",
          text: `У «${name}» закроется доступ. Запись останется в истории устройств.`,
          ok: "Продолжить",
          cancel: "Отмена",
          danger: true,
        });
    
        if (!ok) return;
    
        const rotate = await askConfirm({
          title: "Сбросить ссылку?",
          text: "Сброс удалит доступ у всех, кто открывал старую ссылку. Если оставить ссылку, остальные устройства продолжат работу.",
          ok: "Сбросить ссылку",
          cancel: "Оставить ссылку",
          danger: true,
        });
    
        const res = await apiPost("/api/remote/forget", {
          id: btn.dataset.forget,
          rotate,
        });
    
        renderRemoteModal(res);
        toast(
          rotate
            ? "Доступ закрыт, ссылка обновлена"
            : "Доступ устройства закрыт"
        );
      } catch (err) {
        toast(`Не удалось закрыть доступ: ${err.message || err}`);
      }
    });
    $("remote-copy")?.addEventListener("click", () => copyRemoteLink(remote.url, "Ссылка на телефон скопирована"));
    $("remote-copy-desk")?.addEventListener("click", () => copyRemoteLink(remoteDeskUrl(), "Ссылка на интерфейс ПК скопирована"));
    $("remote-copy-bank")?.addEventListener("click", () => copyRemoteLink(remoteBankUrl(), "Ссылка на хранилище скопирована"));
    document.addEventListener("focusout", () => setTimeout(flushRemoteDoc, 150));
  }

  let externalOpenBusy = false;

  async function acceptExternalOpens() {
    if (window.FM_DESK) return;
    if (!state.desktop || externalOpenBusy) return;
    externalOpenBusy = true;
    try {
      const data = await apiGet("/api/instance/pending");
      for (const path of data.paths || []) {
        if (!path || /\.(fmwb|fms)$/i.test(path)) continue;
        if (samePath(path, state.path) && state.doc) continue;
        const choice = await confirmSwitchReport();
        if (!choice || choice === "cancel") continue;
        if (choice === "save") {
          const ok = await save();
          if (!ok) continue;
        } else if (choice === "discard") {
          await revertHistoryToLastSave();
        }
        await openPath(path);
      }
    } catch {
      /* окно ещё поднимается */
    } finally {
      externalOpenBusy = false;
    }
  }

  async function openStartupReport(recent) {
    try {
      const pending = await apiGet("/api/instance/pending");
      const queued = (pending.paths || []).filter(Boolean);
      if (queued.length) {
        for (const path of queued) {
          if (/\.(fmwb|fms)$/i.test(path)) continue;
          await openPath(path);
        }
        return;
      }
    } catch {
      /* окно ещё поднимается */
    }
    if (state.doc) return;
    const last = (recent || []).find((item) => item?.path && item.exists !== false);
    if (last) await openPath(last.path);
  }

  async function boot() {
    try {
      bind();
      bindRemote();
    } catch (err) {
      console.error(err);
    }
    window.FM_DESK_READY?.();
    try {
      const bootData = await apiGet("/api/bootstrap");
      state.desktop = true;
      refreshUpdateButton();
      state.autosave = window.FM_DESK ? false : !!bootData.autosave;
      hydratePrefs(bootData.ui_prefs);
      applyTheme(bootData.theme || "light", false);
      await renderStartLists(bootData);
      await openStartupReport(bootData.recent);
      libraryWatchLoop();
      await apiPost("/api/dirty", { dirty: false });
      if (bootData.remote) {
        applyRemotePayload(bootData.remote);
        remoteBadge();
        if (remote.enabled && !remote.polling) remotePoll();
      }
      watchRemoteAccess();
      watchDesktopPdfJobs();
      if (!window.FM_DESK) setInterval(acceptExternalOpens, 800);
    } catch {
      state.desktop = false;
      state.autosave = window.FM_DESK ? false : localStorage.getItem(LS_AUTOSAVE) === "true";
      applyTheme(localStorage.getItem(LS_THEME) || "light", false);
      await renderRecent();
    }
    $("autosave") && ($("autosave").checked = state.autosave);
  }

  window.finmasterNew = createNew;
  window.finmasterOpen = openFromDialog;

  boot();
