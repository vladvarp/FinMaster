  /* ==== Типы заказа: обычные, «налог» и «затрата» ==== */

  function typeEntry(item) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const isTax = !!item.is_tax;
      return { id: String(item.id || item.name || ""), name: String(item.name || "").trim(), is_tax: isTax, is_cost: !isTax && !!item.is_cost };
    }
    return { id: String(item || ""), name: String(item || "").trim(), is_tax: false, is_cost: false };
  }

  function orderTypes() {
    return (state.doc?.order_types || []).map(typeEntry).filter((t) => t.name);
  }

  function typeMeta(name) {
    const key = String(name || "").trim();
    return orderTypes().find((t) => t.name === key) || { id: key, name: key, is_tax: false, is_cost: false };
  }

  /** "tax" | "cost" | "" — пустая строка означает обычную доходную позицию. */
  function typeKind(name) {
    const meta = typeMeta(name);
    return meta.is_tax ? "tax" : meta.is_cost ? "cost" : "";
  }

  function kindLabel(kind) {
    return kind === "tax" ? "налог" : kind === "cost" ? "затрата" : "";
  }

  function isExpenseLine(line) {
    return !!typeKind(line?.order_type);
  }

  function isFrozenLine(line) {
    return !!line?.frozen;
  }

  function typeNames(kind) {
    const list = orderTypes();
    if (kind === "expense") return list.filter((t) => t.is_tax || t.is_cost).map((t) => t.name);
    if (kind === "income") return list.filter((t) => !t.is_tax && !t.is_cost).map((t) => t.name);
    return list.map((t) => t.name);
  }

  function splitLines(lines) {
    const income = [];
    const expense = [];
    const frozen = [];
    (lines || []).forEach((line) => {
      if (isFrozenLine(line)) frozen.push(line);
      else if (isExpenseLine(line)) expense.push(line);
      else income.push(line);
    });
    return { income, expense, frozen };
  }

  function lineTableGroup(tr) {
    const frozen = !!tr?.closest(".order-frozen");
    const cost = !!tr?.classList.contains("cost-row");
    if (frozen && cost) return "frozen-expense";
    if (frozen) return "frozen-income";
    if (cost) return "expense";
    return "income";
  }

  function lineInTableGroup(line, group) {
    if (group === "income") return !isFrozenLine(line) && !isExpenseLine(line);
    if (group === "expense") return !isFrozenLine(line) && isExpenseLine(line);
    if (group === "frozen-income") return isFrozenLine(line) && !isExpenseLine(line);
    if (group === "frozen-expense") return isFrozenLine(line) && isExpenseLine(line);
    return false;
  }

  function applyLineGroupOrder(order, group, ids) {
    const pool = (order.lines || []).filter((line) => lineInTableGroup(line, group));
    if (!ids.length || ids.length !== pool.length) return false;
    const rest = pool.slice();
    const next = [];
    for (const id of ids) {
      const i = rest.findIndex((line) => line.id === id);
      if (i < 0) return false;
      next.push(rest.splice(i, 1)[0]);
    }
    let i = 0;
    order.lines = (order.lines || []).map((line) => (lineInTableGroup(line, group) ? next[i++] : line));
    return true;
  }

  function removeOneLine(order, tr) {
    const id = tr?.dataset.line;
    if (!id) return null;
    const group = lineTableGroup(tr);
    const rows = [...(tr.closest("tbody")?.querySelectorAll("tr.line-row[data-line]") || [])].filter((row) => row.dataset.line === id);
    const nth = Math.max(0, rows.indexOf(tr));
    let seen = 0;
    let removed = false;
    const next = [];
    for (const line of order.lines || []) {
      if (!removed && line.id === id && lineInTableGroup(line, group) && seen++ === nth) {
        removed = true;
        continue;
      }
      next.push(line);
    }
    if (!removed) return null;
    order.lines = next;
    return !next.some((line) => line.id === id);
  }

  /** Режим строки налога: «amount» — своя сумма, «gross» — % от выручки, «net» — % от выручки без затрат. */
  function taxMode(line) {
    const mode = String(line?.tax_mode || "amount");
    return mode === "gross" || mode === "net" ? mode : "amount";
  }

  function ownerOrder(line) {
    return (state.doc?.orders || []).find((o) => (o.lines || []).includes(line)) || null;
  }

  /**
   * База для процента налога: выручка заказа, при режиме «net» — за вычетом затрат.
   * Считается только по доходным строкам и затратам, поэтому налог никогда не зависит от налога.
   */
  function orderTaxBase(order, mode) {
    let gross = 0;
    let costs = 0;
    for (const item of order?.lines || []) {
      if (isFrozenLine(item)) continue;
      const kind = typeKind(item.order_type);
      if (!kind) gross += lineTotals(item).after;
      else if (kind === "cost") costs += lineTotals(item).cost;
    }
    return round2(mode === "net" ? gross - costs : gross);
  }

  function lineTotals(line, order) {
    const qty = qtyValue(line);
    const price = Math.max(0, numExpr(line, "price_expr", "price"));
    const kind = typeKind(line.order_type);
    if (kind) {
      const mode = kind === "tax" ? taxMode(line) : "amount";
      if (mode !== "amount") {
        const percent = Math.max(0, numExpr(line, "tax_percent_expr", "tax_percent"));
        const base = orderTaxBase(order || ownerOrder(line), mode);
        const cost = round2((base * percent) / 100);
        return { total: cost, after: 0, paid: 0, unpaid: 0, discount: 0, cost, kind, expense: true, mode, percent, base };
      }
      const cost = round2(qty * price);
      return { total: cost, after: 0, paid: 0, unpaid: 0, discount: 0, cost, kind, expense: true, mode: "amount", percent: 0, base: 0 };
    }
    const discount = Math.min(100, Math.max(0, numExpr(line, "discount_expr", "discount")));
    const total = round2(qty * price);
    const after = round2(total * (1 - discount / 100));
    const paid = Math.max(0, numExpr(line, "paid_expr", "paid"));
    const unpaid = round2(Math.max(0, after - paid));
    return { total, after, paid, unpaid, discount, cost: 0, kind: "", expense: false, mode: "amount", percent: 0, base: 0 };
  }

  function beforeDiscountNote(t) {
    if (!(Number(t?.discount) > 0)) return "";
    return `<div style="color:#94a3b8;font-weight:500;font-size:11px">до скидки ${esc(money(t.total))}</div>`;
  }

  function paidStatus() {
    const list = state.doc?.statuses || [];
    return list.find((s) => s.is_paid) || list.find((s) => s.id === "paid") || list.find((s) => /оплачен/i.test(s.name || ""));
  }

  function statusLocked(name) {
    return !!(state.doc.statuses || []).find((s) => s.name === name && s.locked);
  }

  function applyPaidIfCovered(line) {
    const ps = paidStatus();
    if (!ps || statusLocked(line.status) || isExpenseLine(line) || isFrozenLine(line)) return false;
    const t = lineTotals(line);
    if (t.after > 0 && t.paid + 0.005 >= t.after) {
      if (line.status !== ps.name) {
        line.status = ps.name;
        return true;
      }
    }
    return false;
  }

  function orderTotals(order) {
    const acc = (order.lines || []).reduce(
      (sum, line) => {
        if (isFrozenLine(line)) return sum;
        const t = lineTotals(line, order);
        if (t.expense) {
          sum.cost += t.cost;
          return sum;
        }
        sum.total += t.total;
        sum.after += t.after;
        sum.paid += t.paid;
        sum.unpaid += t.unpaid;
        return sum;
      },
      { total: 0, after: 0, paid: 0, unpaid: 0, cost: 0 }
    );
    acc.net = round2(acc.after - acc.cost);
    return acc;
  }

  function emptyDoc() {
    return {
      version: 2,
      title: "Новый отчёт",
      id: uid(),
      created_at: new Date().toISOString(),
      modified_at: new Date().toISOString(),
      currency: "₽",
      money_decimals: 2,
      statuses: [
        { id: "new", name: "Новый заказ", color: "#0284c7" },
        { id: "in_progress", name: "Выполняется", color: "#2563eb" },
        { id: "waiting", name: "Ожидание", color: "#d97706" },
        { id: "unpaid", name: "Не оплачено", color: "#dc2626" },
        { id: "paid", name: "Оплачено", color: "#059669", is_paid: true },
        { id: "cancelled", name: "Отменено", color: "#64748b" },
        { id: "annulled", name: "Аннулирован", color: "#475569" },
        { id: "blacklist", name: "Черный список", color: "#111827" },
      ],
      units: ["шт.", "м²", "м", "мин"],
      order_types: [
        { id: "production", name: "Производство", is_tax: false, is_cost: false },
        { id: "service", name: "Услуга", is_tax: false, is_cost: false },
        { id: "supply", name: "Поставка", is_tax: false, is_cost: false },
        { id: "install", name: "Монтаж", is_tax: false, is_cost: false },
      ],
      products: [],
      customers: [],
      orders: [],
      ui: { sidebar_collapsed: false, column_widths: {}, share_fields: [], share_theme: "teal", cloud: {}, line_series: {}, calculator: { active: "", blueprints: [] }, presentation: { active: "", pages: [] }, vault: { active: "", pages: [] } },
    };
  }

  function emptyLine() {
    return {
      id: uid(),
      order_type: typeNames("income")[0] || typeNames()[0] || "",
      product: "",
      quantity: 1,
      qty_expr: "1",
      unit: state.doc.units[0] || "шт.",
      price: 0,
      price_expr: "0",
      discount: 0,
      discount_expr: "0",
      order_date: nowLocal(),
      paid: 0,
      paid_expr: "0",
      payment_date: "",
      status: state.doc.statuses[0]?.name || "Новый заказ",
      tax_mode: "gross",
      tax_percent: 0,
      tax_percent_expr: "0",
      work_start: "",
      work_end: "",
      work_pauses: [],
      frozen: false,
      notes: "",
    };
  }

  function emptyOrder() {
    const n = (state.doc.orders?.length || 0) + 1;
    return {
      id: uid(),
      number: String(n).padStart(4, "0"),
      customer: "",
      name: "",
      notes: "",
      created_at: nowLocalDateTime(),
      calendar_dates_independent: true,
      work_start: "",
      work_end: "",
      work_pauses: [],
      lines: [emptyLine()],
    };
  }

  async function apiGet(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(res.statusText);
    return res.json();
  }

  async function apiPost(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }

  function prefValueFromRaw(raw) {
    if (raw == null) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  let prefChain = Promise.resolve();

  function sendPref(lsKey) {
    clearTimeout(prefTimers[lsKey]);
    delete prefTimers[lsKey];
    prefChain = prefChain.then(() => {
      let raw = null;
      try {
        raw = localStorage.getItem(lsKey);
      } catch {
        raw = null;
      }
      return apiPost("/api/ui-pref", { key: SYNCED_PREFS[lsKey], value: prefValueFromRaw(raw) }).catch(() => {});
    });
    return prefChain;
  }

  /** Пишет настройку в localStorage и (на компьютере) в config.json программы. */
  function persistPref(lsKey, raw, { now = false } = {}) {
    try {
      localStorage.setItem(lsKey, raw);
    } catch {
      /* ignore */
    }
    if (!state.desktop || !SYNCED_PREFS[lsKey]) return;
    clearTimeout(prefTimers[lsKey]);
    if (now) sendPref(lsKey);
    else prefTimers[lsKey] = setTimeout(() => sendPref(lsKey), 400);
  }

  function flushPrefs() {
    return Promise.all(Object.keys(prefTimers).map((lsKey) => sendPref(lsKey)));
  }

  function reportViewKey(path) {
    return String(path || "").replace(/\//g, "\\").toLowerCase();
  }

  function readReportViews() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_REPORT_VIEWS) || "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch {
      return {};
    }
  }

  function reportViewFor(path) {
    const view = readReportViews()[reportViewKey(path)];
    return REPORT_VIEWS.has(view) ? view : "";
  }

  function rememberReportView(path, view) {
    const key = reportViewKey(path);
    if (!key || !REPORT_VIEWS.has(view)) return;
    const map = readReportViews();
    if (map[key] === view) return;
    delete map[key];
    map[key] = view;
    const keys = Object.keys(map);
    while (keys.length > 40) delete map[keys.shift()];
    persistPref(LS_REPORT_VIEWS, JSON.stringify(map));
  }

  /** При запуске: значения из config.json главнее; то, чего там нет, переносится из localStorage. */
  function hydratePrefs(serverPrefs) {
    const prefs = serverPrefs && typeof serverPrefs === "object" ? serverPrefs : {};
    Object.entries(SYNCED_PREFS).forEach(([lsKey, key]) => {
      try {
        if (key in prefs && prefs[key] != null) {
          const value = prefs[key];
          localStorage.setItem(lsKey, typeof value === "string" ? value : JSON.stringify(value));
        } else if (localStorage.getItem(lsKey) != null) {
          sendPref(lsKey);
        }
      } catch {
        /* ignore */
      }
    });
    if (state.calendar) {
      state.calendar.followOrder = readCalFollow();
      state.calendar.hidePause = readCalHidePause();
    }
  }

  let dirtySyncChain = Promise.resolve();

  function syncDirty() {
    if (!state.desktop) return;
    const dirty = !!state.dirty;
    dirtySyncChain = dirtySyncChain
      .then(() => apiPost("/api/dirty", { dirty }))
      .catch(() => {});
  }

  async function flushPendingSaves() {
    rememberReportView(state.path, state.view);
    await flushPrefs();
    clearTimeout(state.autosaveTimer);
    clearTimeout(history.persistTimer);
    try {
      await Promise.resolve(history.saveChain);
    } catch {
      /* ignore */
    }
    // Only auto-write the document when autosave is on. Otherwise askClose keeps dirty
    // and shows save/discard — closing must not silently persist edits.
    if (state.autosave && state.dirty && state.doc && state.path) {
      try {
        await save({ silent: true });
      } catch {
        /* ignore */
      }
    }
    if (state.desktop && state.path) {
      try {
        await persistHistoryNow();
      } catch {
        /* ignore */
      }
    }
    try {
      await dirtySyncChain;
    } catch {
      /* ignore */
    }
  }

  function toast(text, action) {
    const el = $("toast");
    el.textContent = "";
    const span = document.createElement("span");
    span.textContent = text;
    el.appendChild(span);
    if (action) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-action";
      btn.textContent = action.label;
      btn.addEventListener("click", () => {
        el.classList.remove("show");
        action.run();
      });
      el.appendChild(btn);
    }
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), action ? 6000 : 2800);
  }

  function undoToast(text) {
    toast(text, { label: "Отменить", run: undo });
  }

  function localRecent() {
    try {
      const list = JSON.parse(localStorage.getItem(LS_RECENT) || "[]");
      const kept = list.filter((item) => !String(item?.path || "").toLowerCase().endsWith(".fbak"));
      if (kept.length !== list.length) localStorage.setItem(LS_RECENT, JSON.stringify(kept));
      return kept;
    } catch {
      return [];
    }
  }

  function pushLocalRecent(path, title) {
    if (String(path || "").toLowerCase().endsWith(".fbak")) return;
    const list = localRecent().filter((x) => x.path !== path);
    list.unshift({ path, title, opened_at: new Date().toISOString(), exists: true });
    localStorage.setItem(LS_RECENT, JSON.stringify(list.slice(0, 15)));
  }

  async function removeRecent(path) {
    if (!path) return;
    if (state.desktop) {
      try {
        const res = await apiPost("/api/recent/remove", { path });
        await renderRecent(res.recent || []);
        return;
      } catch {
        toast("Не удалось убрать из списка");
        return;
      }
    }
    localStorage.setItem(LS_RECENT, JSON.stringify(localRecent().filter((x) => x.path !== path)));
    await renderRecent();
  }

  const LS_THEME = "finmaster.theme";

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function themeIcon(theme) {
    if (theme === "dark") {
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M21 14.5A8.5 8.5 0 0 1 9.5 3 7 7 0 1 0 21 14.5z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      </svg>`;
    }
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.8"/>
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.05 5.05l1.56 1.56M17.39 17.39l1.56 1.56M18.95 5.05l-1.56 1.56M6.61 17.39l-1.56 1.56" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`;
  }

  function applyTheme(theme, persist) {
    const t = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", t);
    try {
      localStorage.setItem(LS_THEME, t);
    } catch {
      /* ignore */
    }
    document.querySelectorAll(".js-theme-toggle").forEach((btn) => {
      btn.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
      btn.innerHTML = themeIcon(t);
      btn.title = t === "dark" ? "Включить светлую тему" : "Включить тёмную тему";
      btn.setAttribute("aria-label", btn.title);
    });
    if (persist && state.desktop) {
      apiPost("/api/theme", { theme: t }).catch(() => {});
    }
    if (typeof applyCalColors === "function") applyCalColors();
    if (state.doc) renderAll();
  }

  function scheduleAutosave() {
    if (window.FM_DESK && !state.autosave) return;
    if (remote.deskLocked) return;
    if (!state.autosave || !state.doc) return;
    clearTimeout(state.autosaveTimer);
    state.autosaveTimer = setTimeout(() => {
      if (!state.autosave || !state.doc || !state.dirty) return;
      save({ silent: true });
    }, 800);
  }

  let previewHold = "";
  let previewLock = false;
  let previewReturn = "";

  function applyPreviewMode() {
    const on = !!state.preview;
    $("app-shell")?.classList.toggle("is-preview", on);
    const banner = $("preview-banner");
    if (banner) banner.hidden = !on;
    const back = $("preview-back");
    if (back) back.hidden = !on || !previewReturn;
    const title = $("report-title");
    if (title) title.readOnly = on;
    const fileSave = $("btn-save");
    if (fileSave) fileSave.textContent = on ? "Сохранить как отчёт" : "Сохранить";
    const quick = $("btn-q-save");
    if (quick) quick.title = on ? "Сохранить как отчёт" : "Сохранить (Ctrl+S)";
    previewHold = on && state.doc ? JSON.stringify(state.doc) : "";
  }

  function markDirty(label, opts = {}) {
    if (state.preview) {
      if (previewLock) return;
      previewLock = true;
      if (previewHold) {
        try {
          state.doc = JSON.parse(previewHold);
        } catch {
          /* снимок просмотра остаётся как есть */
        }
      }
      toast("Резервная копия только для просмотра. Сохраните её как отчёт.");
      renderAll();
      previewLock = false;
      return;
    }
    if (!state.doc || history.busy) return;
    state.dirty = true;
    state.doc.modified_at = new Date().toISOString();
    if (opts.history !== false) historySchedule(label);
    updateChrome();
    syncDirty();
    remotePublish();
    scheduleAutosave();
  }

  function setClean(opts = {}) {
    state.dirty = false;
    const at = history.savedId ? history.stack.findIndex((item) => item.id === history.savedId) : -1;
    if (opts.keepHistoryPin && at >= 0) {
      history.savedStack = history.stack.slice(0, at + 1);
      renderHistoryPanel();
    } else {
      markHistorySaved();
    }
    updateChrome();
    syncDirty();
    remotePublish();
  }

  function updateChrome() {
    const titleEl = $("report-title");
    if (titleEl && document.activeElement !== titleEl) {
      titleEl.value = state.doc?.title || "Отчёт";
    }
    const currencyEl = $("report-currency");
    const cur = String(state.doc?.currency || "₽").slice(0, 8) || "₽";
    if (currencyEl && document.activeElement !== currencyEl) {
      currencyEl.value = cur;
    }
    document.querySelectorAll(".report-currency-chip").forEach((btn) => {
      btn.classList.toggle("is-on", btn.dataset.currency === cur);
    });
    const dec = moneyDecimals();
    document.querySelectorAll(".report-decimals-chip").forEach((btn) => {
      btn.classList.toggle("is-on", Number(btn.dataset.decimals) === dec);
    });
    const preview = $("report-settings-preview");
    if (preview) preview.textContent = `Пример: ${formatMoneySample()}`;
    const pathEl = $("file-path");
    if (pathEl) pathEl.textContent = state.path || "Файл ещё не сохранён";
    $("dirty-dot")?.classList.toggle("hidden", !state.dirty);
    const saveBtn = $("btn-q-save");
    if (saveBtn) {
      saveBtn.classList.toggle("is-dirty", !!state.dirty);
      const tip = state.dirty
        ? "Сохранить (Ctrl+S) · есть несохранённые изменения"
        : state.path
          ? "Сохранить (Ctrl+S) · всё сохранено"
          : "Сохранить (Ctrl+S) · файл ещё не сохранён";
      saveBtn.setAttribute("data-tip", tip);
      saveBtn.setAttribute("aria-label", tip);
    }
    const autosaveEl = $("autosave");
    if (autosaveEl) autosaveEl.checked = !!state.autosave;
    document.title = `${state.dirty ? "• " : ""}${state.doc?.title || "FinMaster"} — FinMaster`;
    updateHistoryButtons();
    applySidebar();
  }

  function setCurrency(raw, opts = {}) {
    if (!state.doc) return;
    const refresh = opts.refresh !== false;
    let next = String(raw ?? "").slice(0, 8);
    if (refresh) next = next.trim() || "₽";
    if (state.doc.currency === next) {
      updateChrome();
      return;
    }
    state.doc.currency = next;
    markDirty("Валюта");
    if (refresh) renderAll();
    else {
      FinCharts?.setCurrency?.(next || "₽");
      updateChrome();
    }
  }

  function setMoneyDecimals(raw, opts = {}) {
    if (!state.doc) return;
    const refresh = opts.refresh !== false;
    const next = moneyDecimals({ money_decimals: raw });
    if (Number(state.doc.money_decimals) === next) {
      syncMoneyFmt(next);
      updateChrome();
      return;
    }
    state.doc.money_decimals = next;
    syncMoneyFmt(next);
    markDirty("Точность сумм");
    if (refresh) renderAll();
    else {
      FinCharts?.setMoneyDecimals?.(next);
      updateChrome();
    }
  }

  function openReportSettings() {
    updateChrome();
    openAppSettings("report");
  }

  function closeReportSettings() {
    $("app-settings-modal")?.classList.remove("open");
  }

  function showApp() {
    $("start-screen").classList.add("hidden");
    $("app-shell").hidden = false;
    ensureAssistant();
  }

  function showStart() {
    $("start-screen").classList.remove("hidden");
    $("app-shell").hidden = true;
    closePalette();
    renderStartLists();
  }

  async function discardOpenReport() {
    if (state.dirty) await revertHistoryToLastSave();
    state.preview = false;
    state.doc = emptyDoc();
    state.path = "";
    window.dispatchEvent(new Event("finmaster-report-changed"));
    historyReset("Отчёт закрыт");
    setClean();
    applyPreviewMode();
    showStart();
  }

  function samePath(a, b) {
    const norm = (p) => String(p || "").replace(/\//g, "\\").toLowerCase();
    return !!a && !!b && norm(a) === norm(b);
  }

  async function deleteLibraryFile(path) {
    const name = String(path || "").split(/[\\/]/).pop() || "отчёт";
    const ok = await askConfirm({
      title: "Удалить отчёт?",
      text: `«${name}» будет удалён из папки FinMaster. Файл попадёт в корзину — его можно будет восстановить оттуда.`,
      ok: "Удалить",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await apiPost("/api/library/delete", { path });
      if (res.library) renderLibrary(res.library);
      if (res.recent) renderRecentItems(res.recent);
      if (res.closed || samePath(state.path, path)) discardOpenReport();
      toast("Отчёт удалён");
    } catch (err) {
      toast(String(err.message || "Не удалось удалить файл"));
    }
  }

  function allRows() {
    const rows = [];
    for (const order of state.doc.orders || []) {
      for (const line of order.lines || []) {
        if (isFrozenLine(line)) continue;
        rows.push({ order, line, totals: lineTotals(line, order) });
      }
    }
    return rows;
  }

  function statusMeta(name) {
    return (state.doc.statuses || []).find((s) => s.name === name) || { name, color: "#64748b" };
  }

  function focusedOrder() {
    if (!state.focusOrderId) return null;
    return (state.doc?.orders || []).find((o) => o.id === state.focusOrderId) || null;
  }

  function dashPeriodMatch(iso, period) {
    if (!period || period === "all") return true;
    const stamp = String(iso || "");
    if (!stamp) return false;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const dayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (period === "today") return stamp.slice(0, 10) === dayKey;
    if (period === "week") {
      const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      return dateDay(stamp) >= `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}`;
    }
    if (period === "month") return stamp.startsWith(`${now.getFullYear()}-${pad(now.getMonth() + 1)}`);
    if (period === "year") return stamp.startsWith(String(now.getFullYear()));
    return true;
  }

  function remoteStatsActive() {
    const f = state.remoteStats;
    if (!f) return false;
    return (f.period && f.period !== "all") || (f.filter && f.filter !== "all") || !!f.status;
  }

  function remoteStatsLabel() {
    const f = state.remoteStats || {};
    const parts = [];
    const periods = { today: "сегодня", week: "7 дней", month: "этот месяц", year: "этот год" };
    const filters = { debt: "с долгом", paid: "оплаченные" };
    if (f.period && f.period !== "all") parts.push(periods[f.period] || f.period);
    if (f.filter && f.filter !== "all") parts.push(filters[f.filter] || f.filter);
    if (f.status) parts.push(f.status);
    return parts.join(" · ") || "все заказы";
  }

  const DASH_PERIOD_IDS = ["all", "month", "quarter", "half", "roll366"];

  function dashIso(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function dashPeriod() {
    let id = "all";
    try {
      id = localStorage.getItem("finmaster.dash.period") || "all";
    } catch {
      id = "all";
    }
    if (id.startsWith("y")) return dashYears().includes(id.slice(1)) ? id : "all";
    return DASH_PERIOD_IDS.includes(id) ? id : "all";
  }

  function dashYears() {
    const field = dashDateField();
    const years = new Set();
    allRows().forEach(({ line }) => {
      const dt = rowDateIso(line, field);
      if (dt.length >= 4) years.add(dt.slice(0, 4));
    });
    return [...years].sort((a, b) => b.localeCompare(a));
  }

  function dashPeriodWindow() {
    const id = dashPeriod();
    if (!id || id === "all") return null;
    const today = new Date();
    const end = dashIso(today);
    if (id.startsWith("y")) return { from: `${id.slice(1)}-01-01`, to: `${id.slice(1)}-12-31` };
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (id === "month") from.setMonth(from.getMonth() - 1);
    else if (id === "quarter") from.setMonth(from.getMonth() - 3);
    else if (id === "half") from.setMonth(from.getMonth() - 6);
    else if (id === "roll366") from.setDate(from.getDate() - 366);
    else return null;
    return { from: dashIso(from), to: end };
  }

  function dashPeriodName(id = dashPeriod()) {
    if (id === "month") return "последний месяц";
    if (id === "quarter") return "последний квартал";
    if (id === "half") return "последние полгода";
    if (id === "roll366") return "366 дней";
    if (id.startsWith("y")) return id.slice(1);
    return "";
  }

  function rowsInDashPeriod(rows) {
    const win = dashPeriodWindow();
    if (!win) return rows;
    const field = dashDateField();
    return rows.filter(({ line }) => {
      const dt = rowDateIso(line, field);
      if (!dt) return false;
      if (win.from && dt < win.from) return false;
      if (win.to && dt > win.to) return false;
      return true;
    });
  }

  function dashRows() {
    const order = focusedOrder();
    let rows = order
      ? (order.lines || []).filter((line) => !isFrozenLine(line)).map((line) => ({ order, line, totals: lineTotals(line, order) }))
      : allRows();
    const f = state.remoteStats;
    if (f && !focusedOrder()) {
      if (f.filter && f.filter !== "all") rows = rows.filter(({ order: o }) => orderFilterMatch(o, f.filter));
      if (f.status) rows = rows.filter(({ line }) => line.status === f.status);
      if (f.period && f.period !== "all") rows = rows.filter(({ line }) => dashPeriodMatch(rowDateIso(line, dashDateField()), f.period));
    }
    return rowsInDashPeriod(rows);
  }

  function matchesSearch(order, line, q) {
    if (!q) return true;
    const blob = [order.number, order.customer, order.name, order.notes, line?.product, line?.order_type, line?.status, line?.notes]
      .join(" ")
      .toLowerCase();
    return blob.includes(q);
  }

  function orderFilterMatch(order, filter) {
    if (!filter || filter === "all") return true;
    const t = orderTotals(order);
    if (filter === "debt") return t.unpaid > 0.005;
    if (filter === "paid") return t.after > 0.005 && t.unpaid <= 0.005;
    if (filter === "empty") return (order.lines || []).some((line) => !isFrozenLine(line) && !isExpenseLine(line) && lineTotals(line).after <= 0.005);
    if (filter === "month") {
      const now = new Date();
      const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      return (
        (order.lines || []).some((line) => !isFrozenLine(line) && String(line.order_date || "").slice(0, 7) === key) ||
        String(order.created_at || "").slice(0, 7) === key
      );
    }
    return true;
  }

  const ORDER_FILTERS = [
    ["all", "Все"],
    ["debt", "С долгом"],
    ["paid", "Оплаченные"],
    ["month", "Этот месяц"],
    ["empty", "Без цены"],
  ];

  function closeOrderFilter() {
    const menu = $("order-filter-menu");
    if (menu) menu.hidden = true;
    $("btn-order-filter")?.setAttribute("aria-expanded", "false");
  }

  function renderOrderChips() {
    const btn = $("btn-order-filter");
    const menu = $("order-filter-menu");
    const label = $("order-filter-label");
    if (!btn || !state.doc) return;
    const all = state.doc.orders || [];
    const meta = ORDER_FILTERS.find(([id]) => id === state.orderFilter) || ORDER_FILTERS[0];
    const n = all.filter((o) => orderFilterMatch(o, meta[0])).length;
    if (label) label.textContent = `${meta[1]} · ${n}`;
    btn.classList.toggle("active", state.orderFilter !== "all");
    btn.setAttribute("aria-expanded", "false");
    if (menu) {
      menu.hidden = true;
      menu.innerHTML = ORDER_FILTERS.map(([id, name]) => {
        const count = all.filter((o) => orderFilterMatch(o, id)).length;
        return `<button type="button" class="btn ${state.orderFilter === id ? "active" : ""}" data-order-filter="${id}" role="menuitem">${esc(name)}<span class="chip-count">${count}</span></button>`;
      }).join("");
    }
    syncLineFilterButton();
  }

  function filteredOrders() {
    let orders = ordersMatchingList();
    if (lineFilterActive()) orders = orders.filter((order) => (order.lines || []).some((line) => linePasses(order, line)));
    const sort = $("order-sort")?.value || "date-desc";
    orders.sort((a, b) => compareOrders(a, b, sort));
    return orders;
  }

  function ordersMatchingList() {
    const q = state.search.trim().toLowerCase();
    let orders = [...(state.doc.orders || [])];
    if (q) orders = orders.filter((o) => o.lines.some((l) => matchesSearch(o, l, q)) || matchesSearch(o, {}, q));
    return orders.filter((o) => orderFilterMatch(o, state.orderFilter));
  }

  function emptyLineFilter() {
    return {
      status: [],
      type: [],
      product: [],
      unit: [],
      customer: [],
      pay: [],
      discount: [],
      kind: [],
      dateFrom: "",
      dateTo: "",
      sumMin: "",
      sumMax: "",
      chipQ: "",
      more: {},
      exclude: false,
    };
  }

  function lineFilterState() {
    if (!state.lineFilter) state.lineFilter = emptyLineFilter();
    if (!state.lineFilter.more) state.lineFilter.more = {};
    return state.lineFilter;
  }

  function lineFilterActive(f = state.lineFilter) {
    if (!f) return false;
    return (
      f.status.length ||
      f.type.length ||
      f.product.length ||
      f.unit.length ||
      f.customer.length ||
      f.pay.length ||
      f.discount.length ||
      f.kind.length ||
      f.dateFrom ||
      f.dateTo ||
      f.sumMin !== "" ||
      f.sumMax !== ""
    );
  }

  function linePayKey(line, order) {
    const t = lineTotals(line, order);
    if (t.expense) return "";
    if (t.after <= 0.005) return "empty";
    if (t.unpaid <= 0.005) return "paid";
    if (t.paid > 0.005) return "partial";
    return "debt";
  }

  function lineKindKey(line) {
    if (isFrozenLine(line)) return "frozen";
    if (isExpenseLine(line)) return "expense";
    return "income";
  }

  function lineSum(line, order) {
    const t = lineTotals(line, order);
    return t.expense ? t.cost : t.after;
  }

  function linePasses(order, line) {
    const f = state.lineFilter;
    if (!lineFilterActive(f)) return true;
    const match = lineFilterMatch(order, line);
    return f.exclude ? !match : match;
  }

  function lineFilterMatch(order, line) {
    const f = state.lineFilter;
    const has = (arr, val) => !arr.length || arr.includes(val);
    if (f.status.length && (isExpenseLine(line) || !f.status.includes(line.status || ""))) return false;
    if (!has(f.type, line.order_type || "")) return false;
    if (!has(f.product, catalogNameKey(line.product))) return false;
    if (!has(f.unit, line.unit || "")) return false;
    if (!has(f.customer, catalogNameKey(order.customer))) return false;
    if (f.pay.length && !f.pay.includes(linePayKey(line, order))) return false;
    if (f.discount.length) {
      const on = Number(lineTotals(line, order).discount) > 0 ? "yes" : "no";
      if (!f.discount.includes(on)) return false;
    }
    if (f.kind.length && !f.kind.includes(lineKindKey(line))) return false;
    const dt = dateDay(line.order_date);
    if (f.dateFrom && (!dt || dt < f.dateFrom)) return false;
    if (f.dateTo && (!dt || dt > f.dateTo)) return false;
    const sum = lineSum(line, order);
    if (f.sumMin !== "" && sum < num(f.sumMin)) return false;
    if (f.sumMax !== "" && sum > num(f.sumMax)) return false;
    return true;
  }

  function masterLines(order) {
    return (order?.lines || []).filter((line) => {
      if (isExpenseLine(line) || isFrozenLine(line)) return false;
      if (!lineFilterActive()) return true;
      return linePasses(order, line);
    });
  }

  function lineFacetPool() {
    const rows = [];
    ordersMatchingList().forEach((order) => {
      (order.lines || []).forEach((line) => rows.push({ order, line }));
    });
    return rows;
  }

  function bumpFacet(map, id, label, extra) {
    const key = id || "";
    const row = map.get(key) || { id: key, label: label || "—", count: 0, ...extra };
    row.count += 1;
    if (!row.label && label) row.label = label;
    map.set(key, row);
    return row;
  }

  function facetList(rows, pick) {
    const map = new Map();
    rows.forEach((row) => {
      const item = pick(row);
      if (!item) return;
      bumpFacet(map, item.id, item.label, item.extra || {});
    });
    return [...map.values()];
  }

  function lineFilterChips(key, options) {
    const f = lineFilterState();
    const selected = new Set(f[key] || []);
    const q = String(f.chipQ || "").trim().toLocaleLowerCase("ru");
    const list = options
      .filter((item) => !q || selected.has(item.id) || String(item.label || "").toLocaleLowerCase("ru").includes(q))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return String(a.label).localeCompare(String(b.label), "ru");
      });
    if (!list.length) return "";
    const open = !!q || !!f.more[key];
    const shown = open ? list : list.slice(0, 12);
    const rest = list.length - shown.length;
    const chips = shown
      .map((item) => {
        const on = selected.has(item.id) ? " on" : "";
        const ex = on && f.exclude ? " exclude" : "";
        const dot = item.color ? `<i style="background:${esc(item.color)}"></i>` : "";
        return `<button type="button" class="lf-chip${on}${ex}" data-lf-key="${esc(key)}" data-lf-chip="${esc(item.id)}">${dot}<span>${esc(item.label || "—")}</span><b>${item.count}</b></button>`;
      })
      .join("");
    const more = rest > 0 ? `<button type="button" class="lf-more" data-lf-more="${esc(key)}">Ещё ${rest}</button>` : "";
    const picked = selected.size ? ` · ${selected.size}` : "";
    return `<section class="lf-sec"><h4>${esc(options.title || "")}${picked}</h4><div class="lf-chips">${chips}${more}</div></section>`;
  }

  function lineFilterHtml() {
    const rows = lineFacetPool();
    const f = lineFilterState();
    const matched = rows.filter(({ order, line }) => linePasses(order, line)).length;
    const statusColorOf = (name) => (state.doc?.statuses || []).find((s) => s.name === name)?.color || "";
    const status = facetList(rows.filter(({ line }) => !isExpenseLine(line)), ({ line }) => ({ id: line.status || "", label: line.status || "без статуса", extra: { color: statusColorOf(line.status) } }));
    const type = facetList(rows, ({ line }) => ({ id: line.order_type || "", label: line.order_type || "без типа" }));
    const product = facetList(rows, ({ line }) => {
      const label = String(line.product || "").trim();
      return { id: catalogNameKey(label), label: label || "без продукта" };
    });
    const unit = facetList(rows, ({ line }) => ({ id: line.unit || "", label: line.unit || "без единицы" }));
    const customer = facetList(rows, ({ order }) => {
      const label = String(order.customer || "").trim();
      return { id: catalogNameKey(label), label: label || "без заказчика" };
    });
    const payNames = { debt: "Долг", partial: "Частично", paid: "Оплачено", empty: "Без цены" };
    const pay = ["debt", "partial", "paid", "empty"].map((id) => ({
      id,
      label: payNames[id],
      count: rows.filter(({ order, line }) => linePayKey(line, order) === id).length,
    })).filter((item) => item.count);
    const discount = [
      { id: "yes", label: "Со скидкой", count: rows.filter(({ order, line }) => Number(lineTotals(line, order).discount) > 0).length },
      { id: "no", label: "Без скидки", count: rows.filter(({ order, line }) => !(Number(lineTotals(line, order).discount) > 0)).length },
    ].filter((item) => item.count);
    const kindNames = { income: "Доход", expense: "Расход", frozen: "Замороженные" };
    const kind = ["income", "expense", "frozen"].map((id) => ({
      id,
      label: kindNames[id],
      count: rows.filter(({ line }) => lineKindKey(line) === id).length,
    })).filter((item) => item.count);
    status.title = "Статус";
    type.title = "Тип";
    product.title = "Продукт";
    unit.title = "Единица";
    customer.title = "Заказчик";
    pay.title = "Оплата";
    discount.title = "Скидка";
    kind.title = "Строка";
    const sections = [
      lineFilterChips("status", status),
      lineFilterChips("type", type),
      lineFilterChips("product", product),
      lineFilterChips("unit", unit),
      lineFilterChips("customer", customer),
      lineFilterChips("pay", pay),
      lineFilterChips("discount", discount),
      lineFilterChips("kind", kind),
    ].join("");
    return `<div class="lf-head">
        <strong>Позиции</strong>
        <span>${matched} из ${rows.length}</span>
        <button type="button" class="lf-exclude${f.exclude ? " on" : ""}" data-lf="exclude" aria-pressed="${f.exclude ? "true" : "false"}">Исключение</button>
        <button type="button" class="btn small" data-lf="reset">Сбросить</button>
      </div>
      <p class="lf-hint">${f.exclude ? "Исключение включено: строка скрывается, если подходит под отмеченные фильтры." : "В одной группе — любое из отмеченных. Разные группы сужают список вместе."}</p>
      <input class="lf-search" data-lf="q" type="search" placeholder="Найти статус, тип, продукт…" value="${esc(f.chipQ || "")}" />
      <div class="lf-body">
        ${sections}
        ${!rows.length ? `<p class="lf-empty">В текущем списке заказов нет позиций.</p>` : !sections ? `<p class="lf-empty">Ничего не нашлось. Очистите поиск.</p>` : ""}
        <section class="lf-sec">
          <h4>Дата заказа</h4>
          <div class="lf-range">
            <input type="date" data-lf-field="dateFrom" value="${esc(f.dateFrom || "")}" aria-label="Дата заказа с" />
            <span>—</span>
            <input type="date" data-lf-field="dateTo" value="${esc(f.dateTo || "")}" aria-label="Дата заказа по" />
          </div>
        </section>
        <section class="lf-sec">
          <h4>Сумма позиции</h4>
          <div class="lf-range">
            <input type="number" step="0.01" placeholder="от" data-lf-field="sumMin" value="${esc(f.sumMin || "")}" aria-label="Сумма от" />
            <span>—</span>
            <input type="number" step="0.01" placeholder="до" data-lf-field="sumMax" value="${esc(f.sumMax || "")}" aria-label="Сумма до" />
          </div>
        </section>
      </div>`;
  }

  function syncLineFilterButton() {
    const btn = $("btn-line-filter");
    const label = $("line-filter-label");
    if (!btn) return;
    const on = lineFilterActive();
    btn.classList.toggle("active", on);
    if (!label) return;
    if (!on) {
      label.textContent = "Позиции";
      return;
    }
    const rows = lineFacetPool();
    const n = rows.filter(({ order, line }) => linePasses(order, line)).length;
    label.textContent = `Позиции · ${n}`;
  }

  function renderLineFilterPanel() {
    const menu = $("line-filter-menu");
    if (!menu) return;
    const prev = menu.querySelector(".lf-body");
    const scroll = prev?.scrollTop || 0;
    const qEl = menu.querySelector("[data-lf='q']");
    const keepFocus = document.activeElement === qEl;
    const caret = keepFocus ? qEl.selectionStart : null;
    menu.innerHTML = lineFilterHtml();
    const next = menu.querySelector(".lf-body");
    if (next) next.scrollTop = scroll;
    const q2 = menu.querySelector("[data-lf='q']");
    if (keepFocus && q2) {
      q2.focus();
      const pos = caret ?? q2.value.length;
      try { q2.setSelectionRange(pos, pos); } catch { /* ignore */ }
    }
    syncLineFilterButton();
  }

  function closeLineFilter() {
    const menu = $("line-filter-menu");
    if (menu) menu.hidden = true;
    $("btn-line-filter")?.setAttribute("aria-expanded", "false");
  }

  function toggleLineFacet(key, id) {
    const f = lineFilterState();
    const arr = f[key];
    if (!Array.isArray(arr)) return;
    const i = arr.indexOf(id);
    if (i >= 0) arr.splice(i, 1);
    else arr.push(id);
    renderLineFilterPanel();
    renderOrders();
  }

  function resetLineFilter() {
    state.lineFilter = emptyLineFilter();
    renderLineFilterPanel();
    renderOrders();
  }

  function updateOrdersSummary(orders = filteredOrders()) {
    const el = $("orders-summary");
    if (!el || !state.doc) return;
    if (state.view && state.view !== "orders") return;
    const summary = summarize(
      orders.flatMap((o) =>
        (o.lines || [])
          .filter((line) => !isFrozenLine(line) && linePasses(o, line))
          .map((line) => ({ order: o, line, totals: lineTotals(line, o) }))
      )
    );
    const hasCost = summary.cost > 0.005;
    const hasDebt = summary.unpaid > 0.005;
    const tip = [
      `Заказов: ${orders.length}`,
      `Выручка: ${money(summary.after)}`,
      hasCost ? `Расходы (налоги и затраты): −${money(summary.cost)}` : "",
      hasCost ? `Чистыми: ${money(summary.net)}` : "",
      `Долг: ${money(summary.unpaid)}`,
    ]
      .filter(Boolean)
      .join("\n");
    el.innerHTML = `<div class="os-line" data-tip="${esc(tip)}">
      <span class="os-count">${orders.length} зак.</span>
      <b>${esc(money(summary.after))}</b>${
        hasCost
          ? `<span class="os-op">−</span><b class="cost">${esc(money(summary.cost))}</b><span class="os-op">=</span><b class="os-net">${esc(money(summary.net))}</b>`
          : ""
      }${hasDebt ? `<span class="os-debt">долг ${esc(money(summary.unpaid))}</span>` : ""}
    </div>`;
  }

  function analyticsRows() {
    const q = state.search.trim().toLowerCase();
    const from = $("f-from").value;
    const to = $("f-to").value;
    const dateField = $("f-date-field").value;
    const status = $("f-status").value;
    const type = $("f-type").value;
    const customer = $("f-customer").value.trim().toLowerCase();
    const product = $("f-product").value.trim().toLowerCase();
    const unit = $("f-unit").value;
    const min = $("f-min").value === "" ? null : num($("f-min").value);
    const max = $("f-max").value === "" ? null : num($("f-max").value);
    const unpaidOnly = $("f-unpaid").checked;

    return allRows().filter(({ order, line, totals }) => {
      if (q && !matchesSearch(order, line, q)) return false;
      const dt = rowDateIso(line, dateField);
      if (from && dt && dt < from) return false;
      if (to && dt && dt > to) return false;
      if (from && !dt) return false;
      if (status && line.status !== status) return false;
      if (type && line.order_type !== type) return false;
      if (customer && !String(order.customer).toLowerCase().includes(customer)) return false;
      if (product && !String(line.product).toLowerCase().includes(product)) return false;
      if (unit && line.unit !== unit) return false;
      if (min != null && totals.after < min) return false;
      if (max != null && totals.after > max) return false;
      if (unpaidOnly && totals.unpaid <= 0) return false;
      return true;
    });
  }

  function periodStats(from, to, dateField = "order_date") {
    const rows = allRows().filter(({ line }) => {
      const dt = rowDateIso(line, dateField);
      if (from && (!dt || dt < from)) return false;
      if (to && (!dt || dt > to)) return false;
      return true;
    });
    return { ...summarize(rows), rows, from, to, dateField };
  }

  function summarize(rows) {
    const s = { count: 0, costCount: 0, orders: new Set(), after: 0, paid: 0, unpaid: 0, total: 0, cost: 0 };
    rows.forEach(({ order, totals }) => {
      s.orders.add(order.id);
      if (totals.expense) {
        s.cost += totals.cost;
        s.costCount += 1;
        return;
      }
      s.count += 1;
      s.after += totals.after;
      s.paid += totals.paid;
      s.unpaid += totals.unpaid;
      s.total += totals.total;
    });
    s.orderCount = s.orders.size;
    s.net = round2(s.after - s.cost);
    return s;
  }

  function groupKey(iso, mode) {
    if (!iso) return "без даты";
    const d = parseDay(iso);
    if (!d) return dateDay(iso) || String(iso);
    const p = (n) => String(n).padStart(2, "0");
    if (mode === "month") return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
    if (mode === "week") {
      const tmp = new Date(d);
      tmp.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return `нед. ${tmp.getFullYear()}-${p(tmp.getMonth() + 1)}-${p(tmp.getDate())}`;
    }
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function renderKpis() {
    const rows = dashScopedRows();
    const s = summarize(rows);
    const active = rows.filter(({ line }) => !/отмен|аннул|черн/i.test(line.status));
    const as = summarize(active);
    const costTiles = s.cost
      ? `<div class="kpi cost"><div class="label">Расходы</div><div class="value">−${money(s.cost)}</div><div class="sub">${s.costCount} налогов и затрат</div></div>
      <div class="kpi ${s.net >= 0 ? "ok" : "warn"}"><div class="label">Чистыми</div><div class="value">${money(s.net)}</div><div class="sub">${
          s.after ? Math.round((s.net / s.after) * 100) : 0
        }% от выручки</div></div>`
      : "";
    $("kpi-row").innerHTML = `
      <div class="kpi"><div class="label">Заказов</div><div class="value">${s.orderCount}</div><div class="sub">${s.count} позиций</div></div>
      <div class="kpi ok"><div class="label">К оплате (после скидки)</div><div class="value">${money(s.after)}</div><div class="sub">без отмен: ${money(as.after)}</div></div>
      <div class="kpi"><div class="label">Оплачено</div><div class="value">${money(s.paid)}</div><div class="sub">${s.after ? Math.round((s.paid / s.after) * 100) : 0}% от суммы</div></div>
      <div class="kpi warn"><div class="label">Не оплачено</div><div class="value">${money(s.unpaid)}</div><div class="sub">долг по открытым позициям</div></div>
      ${costTiles}
    `;
  }

  function monthKeyOf(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function trendChip(current, previous) {
    if (!previous) return current ? { dir: "up", text: "новое" } : null;
    const diff = ((current - previous) / previous) * 100;
    if (!Number.isFinite(diff) || Math.abs(diff) < 1) return { dir: "", text: "без изменений" };
    return { dir: diff > 0 ? "up" : "down", text: `${diff > 0 ? "+" : "−"}${Math.abs(Math.round(diff))}%` };
  }

  function insightCard({ id, tint, ico, label, value, note, trend }) {
    return `<button type="button" class="insight" data-insight="${esc(id)}" style="--tint:${tint}" aria-label="${esc(label)}">
      <div class="insight-ico">${ico}</div>
      <div class="insight-body">
        <div class="insight-label">${esc(label)}</div>
        <div class="insight-value">${esc(value)}</div>
        <div class="insight-note">${esc(note)}</div>
      </div>
      ${trend ? `<span class="trend ${trend.dir}">${esc(trend.text)}</span>` : ""}
    </button>`;
  }

  function topBy(rows, keyFn, valueFn) {
    const map = new Map();
    rows.forEach((row) => {
      const key = String(keyFn(row) || "").trim();
      if (!key) return;
      map.set(key, (map.get(key) || 0) + valueFn(row));
    });
    let best = null;
    map.forEach((value, key) => {
      if (!best || value > best.value) best = { key, value };
    });
    return best;
  }

  function renderInsights() {
    const box = $("insights");
    if (!box) return;
    const rows = dashScopedRows();
    if (!rows.length) {
      insightSnap = null;
      box.innerHTML = `<div class="empty">Добавьте первый заказ — здесь появятся выводы по выручке, долгам и заказчикам.</div>`;
      return;
    }
    const now = new Date();
    const curKey = monthKeyOf(now.toISOString());
    const prevKey = monthKeyOf(new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString());
    const fact = payFactOn("dashboard");
    let curMonth = 0;
    let prevMonth = 0;
    let curMonthCost = 0;
    rows.forEach(({ line, totals }) => {
      const k = monthKeyOf(fact ? rowDateIso(line, "payment_date") : line.order_date);
      if (k === curKey) {
        if (totals.expense) curMonthCost += totals.cost;
        else curMonth += fact ? totals.paid : totals.after;
      }
      if (!totals.expense && k === prevKey) prevMonth += fact ? totals.paid : totals.after;
    });

    const s = summarize(rows);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const dayOfMonth = now.getDate();
    const forecast = curMonth ? (curMonth / dayOfMonth) * daysInMonth : 0;

    const orderSums = new Map();
    rows.forEach(({ order, totals }) => {
      const add = fact && !totals.expense ? totals.paid : totals.after;
      orderSums.set(order.id, (orderSums.get(order.id) || 0) + add);
    });
    const paidOrders = [...orderSums.values()].filter((v) => v > 0);
    const avgCheck = paidOrders.length ? paidOrders.reduce((a, b) => a + b, 0) / paidOrders.length : 0;

    const moneyOf = ({ totals }) => (fact && !totals.expense ? totals.paid : totals.after);
    const topCustomer = topBy(rows, ({ order }) => order.customer, moneyOf);
    const topProduct = topBy(rows, ({ line }) => line.product, moneyOf);

    const monthAgo = localStamp(new Date(now.getTime() - 30 * 86400000));
    const overdue = rows.filter(({ line, totals }) => totals.unpaid > 0.005 && line.order_date && dateDay(line.order_date) < monthAgo);
    const overdueSum = overdue.reduce((acc, r) => acc + r.totals.unpaid, 0);

    const twoMonthsAgo = localStamp(new Date(now.getTime() - 60 * 86400000));
    const recentOrders = new Set();
    const olderOrders = new Set();
    rows.forEach(({ order, line }) => {
      if (fact && isExpenseLine(line)) return;
      const d = fact ? dateDay(line.payment_date) : dateDay(line.order_date);
      if (!d) return;
      if (d >= monthAgo) recentOrders.add(order.id);
      else if (d >= twoMonthsAgo) olderOrders.add(order.id);
    });

    const paidShare = s.after ? Math.round((s.paid / s.after) * 100) : 0;

    const netCards = s.cost
      ? [
          insightCard({
            id: "cost",
            tint: "#b45309",
            ico: "▼",
            label: "Налоги и затраты",
            value: `−${money(s.cost)}`,
            note: `${s.costCount} строк расхода · за месяц ${money(curMonthCost)}`,
          }),
          insightCard({
            id: "net",
            tint: s.net >= 0 ? "#047857" : "#dc2626",
            ico: "=",
            label: "Чистая прибыль",
            value: money(s.net),
            note: `выручка ${money(s.after)} минус расходы`,
          }),
        ]
      : [];

    box.innerHTML = [
      insightCard({
        id: "month",
        tint: "#0f766e",
        ico: "▲",
        label: fact ? "Поступило за месяц" : "Выручка за месяц",
        value: money(curMonth),
        note: `прошлый месяц ${money(prevMonth)}`,
        trend: trendChip(curMonth, prevMonth),
      }),
      ...netCards,
      insightCard({
        id: "forecast",
        tint: "#2563eb",
        ico: "◈",
        label: "Прогноз до конца месяца",
        value: money(forecast),
        note: `по темпу за ${dayOfMonth} дн. из ${daysInMonth}`,
      }),
      insightCard({
        id: "check",
        tint: "#c9a227",
        ico: "≡",
        label: "Средний чек",
        value: money(avgCheck),
        note: `по ${paidOrders.length} заказам`,
      }),
      insightCard({
        id: "collect",
        tint: paidShare >= 80 ? "#059669" : "#d97706",
        ico: "%",
        label: "Собираемость оплат",
        value: `${paidShare}%`,
        note: `не оплачено ${money(s.unpaid)}`,
      }),
      insightCard({
        id: "customer",
        tint: "#7c3aed",
        ico: "★",
        label: "Лучший заказчик",
        value: topCustomer ? topCustomer.key : "нет данных",
        note: topCustomer ? `принёс ${money(topCustomer.value)}` : "укажите заказчиков в заказах",
      }),
      insightCard({
        id: "product",
        tint: "#0891b2",
        ico: "✦",
        label: "Хит продаж",
        value: topProduct ? topProduct.key : "нет данных",
        note: topProduct ? `выручка ${money(topProduct.value)}` : "укажите продукты в строках",
      }),
      insightCard({
        id: "overdue",
        tint: overdueSum > 0 ? "#dc2626" : "#64748b",
        ico: "!",
        label: "Долги старше 30 дней",
        value: money(overdueSum),
        note: overdue.length ? `${overdue.length} позиций ждут оплаты` : "просроченных долгов нет",
      }),
      insightCard({
        id: "pace",
        tint: "#0284c7",
        ico: "◐",
        label: fact ? "Оплат за 30 дней" : "Заказов за 30 дней",
        value: String(recentOrders.size),
        note: `предыдущие 30 дней: ${olderOrders.size}`,
        trend: trendChip(recentOrders.size, olderOrders.size),
      }),
    ].join("");
    insightSnap = {
      rows,
      fact,
      curKey,
      prevKey,
      curMonth,
      prevMonth,
      curMonthCost,
      s,
      daysInMonth,
      dayOfMonth,
      forecast,
      avgCheck,
      paidCount: paidOrders.length,
      orderSums,
      paidShare,
      overdue,
      overdueSum,
      recentOrders,
      olderOrders,
      monthAgo,
      twoMonthsAgo,
    };
    bindInsightClicks();
  }

  const INSIGHT_MONTHS_IN = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
  let insightSnap = null;
  let insightClicksBound = false;

  function insightMonthIn(key) {
    const [y, m] = String(key || "").split("-");
    const name = INSIGHT_MONTHS_IN[Number(m) - 1];
    return name ? `${name} ${y}` : "этом периоде";
  }

  function insightRank(rows, keyFn, valueFn, limit) {
    const map = new Map();
    rows.forEach((row) => {
      const raw = String(keyFn(row) || "").trim();
      if (!raw) return;
      const cur = map.get(raw) || { key: raw, value: 0 };
      cur.value += valueFn(row);
      map.set(raw, cur);
    });
    return [...map.values()].sort((a, b) => b.value - a.value).slice(0, limit);
  }

  function insightBars(items, textFn) {
    if (!items.length) return `<p class="insight-empty">В этом срезе нечего показать.</p>`;
    const max = Math.max(...items.map((item) => item.value), 0.01);
    return `<div class="insight-bars">${items
      .map((item) => {
        const width = Math.max(6, Math.round((item.value / max) * 100));
        return `<div class="insight-bar"><div class="insight-bar-top"><span>${esc(item.key)}</span><b>${esc(textFn(item))}</b></div><div class="insight-bar-track"><i style="width:${width}%"></i></div></div>`;
      })
      .join("")}</div>`;
  }

  function insightStats(items) {
    return `<div class="insight-stats">${items.map(([name, value]) => `<div><small>${esc(name)}</small><b>${esc(value)}</b></div>`).join("")}</div>`;
  }

  function insightSection(title, html) {
    return `<section class="insight-section"><h4>${esc(title)}</h4>${html}</section>`;
  }

  function insightShare(part, whole) {
    if (!whole || part <= 0) return "0%";
    const pct = (part / whole) * 100;
    if (pct < 1) return "<1%";
    return `${Math.round(pct)}%`;
  }

  function insightRows(n) {
    const n10 = n % 10;
    const n100 = n % 100;
    const word = n10 === 1 && n100 !== 11 ? "строка" : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? "строки" : "строк";
    return `${n} ${word}`;
  }

  function insightDayLabel(iso) {
    const parts = String(iso || "").split("-");
    const month = ZOOM_MONTHS_GEN[Number(parts[1]) - 1];
    if (!month || !parts[2]) return iso || "без даты";
    return `${Number(parts[2])} ${month}`;
  }

  function insightCount(n) {
    const n10 = n % 10;
    const n100 = n % 100;
    const word = n10 === 1 && n100 !== 11 ? "заказ" : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? "заказа" : "заказов";
    return `${n} ${word}`;
  }

  function insightAmount(row) {
    return insightSnap.fact && !row.totals.expense ? row.totals.paid : row.totals.after;
  }

  function insightWhen(line) {
    return insightSnap.fact ? rowDateIso(line, "payment_date") : dateDay(line.order_date) || "";
  }

  function insightOrderLabel(order) {
    const num = order.number || "—";
    const name = order.name || order.customer || "";
    return name ? `${num} · ${name}` : num;
  }

  function insightAge(iso) {
    const day = parseDay(dateDay(iso));
    if (!day) return "—";
    const days = Math.max(0, Math.round((Date.now() - day.getTime()) / 86400000));
    return `${days} дн.`;
  }

  function insightMedian(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function insightView(id) {
    const snap = insightSnap;
    const income = snap.rows.filter((row) => !row.totals.expense);
    const amount = insightAmount;
    const monthOf = (row) => monthKeyOf(insightWhen(row.line));
    if (id === "month") {
      const curRows = income.filter((row) => monthOf(row) === snap.curKey);
      const days = insightRank(curRows, (row) => insightDayLabel(insightWhen(row.line)), amount, 5);
      const people = insightRank(curRows, (row) => row.order.customer, amount, 5);
      const diff = snap.curMonth - snap.prevMonth;
      const where = insightMonthIn(snap.curKey);
      const prev = insightMonthIn(snap.prevKey);
      const verb = snap.fact ? "поступило" : "выручка";
      const change = Math.abs(diff) < 0.5 ? `столько же, сколько в ${prev}` : `${diff > 0 ? "на " + money(diff) + " больше" : "на " + money(Math.abs(diff)) + " меньше"}, чем в ${prev}`;
      const daily = snap.dayOfMonth ? snap.curMonth / snap.dayOfMonth : 0;
      return {
        tint: "#0f766e",
        title: snap.fact ? "Поступило за месяц" : "Выручка за месяц",
        lead: `В ${where} ${verb} ${money(snap.curMonth)}. Это ${change}.`,
        html:
          insightStats([
            ["Этот месяц", money(snap.curMonth)],
            ["Прошлый", money(snap.prevMonth)],
            ["Разница", Math.abs(diff) < 0.5 ? "0" : `${diff > 0 ? "+" : "−"}${money(Math.abs(diff))}`],
            ["В среднем за день", money(daily)],
          ]) +
          insightSection("Крупные дни", insightBars(days, (item) => money(item.value))) +
          insightSection("Кто принёс", insightBars(people, (item) => money(item.value))),
      };
    }
    if (id === "cost") {
      const expenses = snap.rows.filter((row) => row.totals.expense);
      const byKind = insightRank(expenses, (row) => (row.totals.kind === "tax" ? "Налоги" : "Затраты"), (row) => row.totals.cost, 2);
      const byType = insightRank(expenses, (row) => row.line.order_type || "без типа", (row) => row.totals.cost, 5);
      return {
        tint: "#b45309",
        title: "Налоги и затраты",
        lead: `${insightRows(snap.s.costCount)} на ${money(snap.s.cost)}. В ${insightMonthIn(snap.curKey)} из них ${money(snap.curMonthCost)}.`,
        html:
          insightStats([
            ["Всего", `−${money(snap.s.cost)}`],
            ["Этот месяц", `−${money(snap.curMonthCost)}`],
            ["Строк", String(snap.s.costCount)],
          ]) +
          insightSection("Налоги и затраты", insightBars(byKind, (item) => money(item.value))) +
          insightSection("По типам", insightBars(byType, (item) => money(item.value))),
      };
    }
    if (id === "net") {
      const margin = snap.s.net < 0 ? "убыток" : insightShare(snap.s.net, snap.s.after);
      return {
        tint: snap.s.net >= 0 ? "#047857" : "#dc2626",
        title: "Чистая прибыль",
        lead: `Из выручки ${money(snap.s.after)} вычтены расходы ${money(snap.s.cost)}. Остаётся ${money(snap.s.net)} — ${margin} от выручки.`,
        html: insightStats([
          ["Выручка", money(snap.s.after)],
          ["Расходы", `−${money(snap.s.cost)}`],
          ["Чистыми", money(snap.s.net)],
          ["Маржа", margin],
        ]),
      };
    }
    if (id === "forecast") {
      const daily = snap.dayOfMonth ? snap.curMonth / snap.dayOfMonth : 0;
      const left = Math.max(0, snap.daysInMonth - snap.dayOfMonth);
      const rest = daily * left;
      const verb = snap.fact ? "поступлений" : "выручки";
      const lead = snap.curMonth
        ? `За ${snap.dayOfMonth} дн. темп ${verb} ${money(daily)} в день. Если он сохранится, за оставшиеся ${left} дн. добавится ${money(rest)}, и месяц закроется на ${money(snap.forecast)}.`
        : `В ${insightMonthIn(snap.curKey)} ещё нет ${verb}, поэтому прогноз нулевой.`;
      return {
        tint: "#2563eb",
        title: "Прогноз до конца месяца",
        lead,
        html: insightStats([
          ["Уже есть", money(snap.curMonth)],
          ["В день", money(daily)],
          ["Осталось дней", String(left)],
          ["К концу месяца", money(snap.forecast)],
        ]),
      };
    }
    if (id === "check") {
      const checks = [...snap.orderSums.entries()].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
      const values = checks.map(([, value]) => value);
      const mid = insightMedian(values);
      const top = checks.slice(0, 5).map(([idOrder, value]) => {
        const order = snap.rows.find((row) => row.order.id === idOrder)?.order;
        return { key: order ? insightOrderLabel(order) : "заказ", value };
      });
      const biggest = values[0] || 0;
      return {
        tint: "#c9a227",
        title: "Средний чек",
        lead: snap.paidCount
          ? `Среднее по ${snap.paidCount} заказам — ${money(snap.avgCheck)}. Половина заказов не выше ${money(mid)}.`
          : "В этом срезе нет заказов с суммой.",
        html:
          insightStats([
            ["Среднее", money(snap.avgCheck)],
            ["Медиана", money(mid)],
            ["Самый крупный", money(biggest)],
            ["Заказов", String(snap.paidCount)],
          ]) + insightSection("Крупные заказы", insightBars(top, (item) => money(item.value))),
      };
    }
    if (id === "collect") {
      const debtors = insightRank(
        income.filter((row) => row.totals.unpaid > 0.005),
        (row) => row.order.customer || "без заказчика",
        (row) => row.totals.unpaid,
        5
      );
      let full = 0;
      let part = 0;
      let none = 0;
      income.forEach((row) => {
        if (row.totals.after <= 0.005) return;
        if (row.totals.unpaid <= 0.005) full += 1;
        else if (row.totals.paid > 0.005) part += 1;
        else none += 1;
      });
      return {
        tint: snap.paidShare >= 80 ? "#059669" : "#d97706",
        title: "Собираемость оплат",
        lead: snap.s.after
          ? `Собрано ${snap.paidShare}%: ${money(snap.s.paid)} из ${money(snap.s.after)}. Осталось ${money(snap.s.unpaid)}.`
          : "В этом срезе нет сумм к оплате.",
        html:
          insightStats([
            ["Собрано", `${snap.paidShare}%`],
            ["Оплачено", money(snap.s.paid)],
            ["Долг", money(snap.s.unpaid)],
            ["Закрыто позиций", String(full)],
          ]) +
          insightSection("Как платят", insightBars(
            [
              { key: "Оплачено целиком", value: full },
              { key: "Частично", value: part },
              { key: "Без оплаты", value: none },
            ].filter((item) => item.value > 0),
            (item) => String(item.value)
          )) +
          insightSection("Кто должен", insightBars(debtors, (item) => money(item.value))),
      };
    }
    if (id === "customer" || id === "product") {
      const keyFn = id === "customer" ? (row) => row.order.customer : (row) => row.line.product;
      const ranked = insightRank(income, keyFn, amount, 6);
      const pool = income.reduce((acc, row) => acc + (keyFn(row) ? amount(row) : 0), 0);
      const best = ranked[0];
      const title = id === "customer" ? "Лучший заказчик" : "Хит продаж";
      const noun = id === "customer" ? "заказчиков" : "позиций";
      return {
        tint: id === "customer" ? "#7c3aed" : "#0891b2",
        title,
        lead: best
          ? `${best.key} — ${money(best.value)}, это ${insightShare(best.value, pool)} суммы, где ${id === "customer" ? "указан заказчик" : "указана позиция"}.`
          : `В строках не заполнены ${noun}.`,
        html: insightSection(id === "customer" ? "Заказчики" : "Позиции", insightBars(ranked, (item) => `${money(item.value)} · ${insightShare(item.value, pool)}`)),
      };
    }
    if (id === "overdue") {
      const list = [...snap.overdue].sort((a, b) => b.totals.unpaid - a.totals.unpaid);
      const shown = list.slice(0, 8);
      const body = shown.length
        ? shown
            .map(({ order, line, totals }) => `<tr><td>${esc(order.number || "—")}</td><td>${esc(order.customer || "—")}</td><td>${esc(line.product || "—")}</td><td class="num">${esc(insightAge(line.order_date))}</td><td class="num">${esc(money(totals.unpaid))}</td></tr>`)
            .join("")
        : `<tr><td colspan="5">Просроченных долгов нет</td></tr>`;
      const more = list.length > shown.length ? `<p class="insight-empty">Показаны ${shown.length} из ${list.length}, сначала самые крупные.</p>` : "";
      const table = list.length
        ? insightStats([
            ["Сумма", money(snap.overdueSum)],
            ["Позиций", String(list.length)],
            ["Крупнейший", money(shown[0].totals.unpaid)],
          ]) +
          `<div class="table-wrap insight-table"><table class="data"><thead><tr><th>№</th><th>Заказчик</th><th>Позиция</th><th class="num">Возраст</th><th class="num">Долг</th></tr></thead><tbody>${body}</tbody></table></div>${more}`
        : "";
      return {
        tint: snap.overdueSum > 0 ? "#dc2626" : "#64748b",
        title: "Долги старше 30 дней",
        lead: list.length
          ? `${list.length} позиций на ${money(snap.overdueSum)}. Срок считается от даты заказа.`
          : "Позиций с долгом старше 30 дней нет.",
        html: table,
      };
    }
    if (id === "pace") {
      const inSpan = (from, to) =>
        income.filter((row) => {
          const day = insightWhen(row.line);
          if (!day || day < from) return false;
          if (to && day >= to) return false;
          return true;
        });
      const recentRows = inSpan(snap.monthAgo, "");
      const olderRows = inSpan(snap.twoMonthsAgo, snap.monthAgo);
      const recentSum = recentRows.reduce((acc, row) => acc + amount(row), 0);
      const olderSum = olderRows.reduce((acc, row) => acc + amount(row), 0);
      const recentRank = insightRank(recentRows, (row) => insightOrderLabel(row.order), amount, 5);
      return {
        tint: "#0284c7",
        title: snap.fact ? "Оплаты за 30 дней" : "Заказы за 30 дней",
        lead: `За последние 30 дней ${insightCount(snap.recentOrders.size)} на ${money(recentSum)}. За предыдущие 30 дней — ${insightCount(snap.olderOrders.size)} на ${money(olderSum)}.`,
        html:
          insightStats([
            ["Последние 30 дней", String(snap.recentOrders.size)],
            ["Предыдущие 30", String(snap.olderOrders.size)],
            ["Сумма сейчас", money(recentSum)],
            ["Сумма до этого", money(olderSum)],
          ]) + insightSection("Свежие заказы", insightBars(recentRank, (item) => money(item.value))),
      };
    }
    return null;
  }

  function insightModal() {
    let el = $("insight-modal");
    if (el) return el;
    el = document.createElement("div");
    el.id = "insight-modal";
    el.className = "modal";
    el.innerHTML = `<div class="modal-card insight-modal" role="dialog" aria-modal="true" aria-labelledby="insight-modal-title">
      <div class="modal-title-row">
        <h3 id="insight-modal-title"></h3>
        <button type="button" class="btn small" id="insight-modal-close">Закрыть</button>
      </div>
      <p class="insight-scope" id="insight-modal-scope"></p>
      <p class="insight-lead" id="insight-modal-lead"></p>
      <div class="insight-modal-body" id="insight-modal-body"></div>
    </div>`;
    const body = el.querySelector("#insight-modal-body");
    body.addEventListener("input", (e) => {
      if (!e.target.matches("[data-insight-filter]")) return;
      const query = e.target.value.trim().toLocaleLowerCase("ru");
      body.querySelectorAll(".insight-table tbody tr").forEach((row) => {
        row.hidden = query && !row.textContent.toLocaleLowerCase("ru").includes(query);
      });
    });
    el.addEventListener("click", (e) => {
      if (e.target === el || e.target.closest("#insight-modal-close")) el.classList.remove("open");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") el.classList.remove("open");
    });
    document.body.appendChild(el);
    return el;
  }

  function enhanceInsightTables(root) {
    root.querySelectorAll(".insight-table table, table.data").forEach((table) => {
      if (table.dataset.modalSortReady) return;
      table.dataset.modalSortReady = "1";
      table.querySelectorAll("thead th").forEach((th, index) => {
        const label = th.textContent.trim();
        if (!label) return;
        th.dataset.sortColumn = String(index);
        th.setAttribute("aria-sort", "none");
        th.innerHTML = `<button type="button" class="insight-sort-button" data-insight-sort="${index}"><span>${label}</span><i aria-hidden="true">↕</i></button>`;
      });
      table.addEventListener("click", (event) => {
        const button = event.target.closest("[data-insight-sort]");
        if (!button) return;
        const column = Number(button.dataset.insightSort);
        const direction = table.dataset.sortColumn === String(column) && table.dataset.sortDirection === "asc" ? "desc" : "asc";
        table.dataset.sortColumn = String(column);
        table.dataset.sortDirection = direction;
        const rows = [...table.tBodies].flatMap((body) => [...body.rows]);
        const cellValue = (row) => row.cells[column]?.textContent.trim() || "";
        const numeric = table.tHead.rows[0]?.cells[column]?.classList.contains("num");
        const parseNumber = (value) => {
          const cleaned = value.replace(/[^0-9,.-]/g, "").replace(/\s/g, "").replace(",", ".");
          const number = Number(cleaned);
          return Number.isFinite(number) ? number : null;
        };
        rows.sort((a, b) => {
          const av = cellValue(a), bv = cellValue(b);
          const an = parseNumber(av), bn = parseNumber(bv);
          let result;
          if (numeric || (an !== null && bn !== null)) result = (an ?? Number.NEGATIVE_INFINITY) - (bn ?? Number.NEGATIVE_INFINITY);
          else result = av.localeCompare(bv, "ru", { numeric: true, sensitivity: "base" });
          return direction === "asc" ? result : -result;
        });
        rows.forEach((row) => row.parentElement.appendChild(row));
        table.querySelectorAll("thead th").forEach((th) => {
          const active = th.dataset.sortColumn === String(column);
          th.setAttribute("aria-sort", active ? (direction === "asc" ? "ascending" : "descending") : "none");
          const icon = th.querySelector(".insight-sort-button i");
          if (icon) icon.textContent = active ? (direction === "asc" ? "↑" : "↓") : "↕";
        });
      });
    });
  }

  function setInsightModalBody(html) {
    const body = $("insight-modal-body");
    body.innerHTML = html;
    enhanceInsightTables(body);
    const table = body.querySelector(".insight-table");
    if (table) {
      const filter = document.createElement("label");
      filter.className = "insight-table-filter";
      filter.innerHTML = `<span aria-hidden="true">⌕</span><input type="search" data-insight-filter placeholder="Поиск по таблице…" autocomplete="off"></label>`;
      table.before(filter);
    }
  }

  function openInsight(id) {
    const view = insightSnap && insightView(id);
    if (!view) return;
    const modal = insightModal();
    modal.querySelector(".modal-card").style.setProperty("--tint", view.tint);
    $("insight-modal-title").textContent = view.title;
    $("insight-modal-scope").textContent = dashScopeNote();
    $("insight-modal-lead").textContent = view.lead;
    setInsightModalBody(view.html);
    modal.classList.add("open");
  }

  function bindInsightClicks() {
    if (insightClicksBound) return;
    insightClicksBound = true;
    document.addEventListener("click", (e) => {
      const card = e.target.closest?.("#insights .insight");
      if (!card || !insightSnap) return;
      openInsight(card.dataset.insight);
    });
  }

  const LINE_METRICS = [
    { id: "after", label: "Выручка", color: "#0f766e", fill: true, on: true },
    { id: "paid", label: "Оплачено", color: "#059669", on: true },
    { id: "unpaid", label: "Долг", color: "#dc2626", on: true },
    { id: "cost", label: "Расход", color: "#d97706", on: true },
    { id: "net", label: "Чистыми", color: "#6366f1", dashed: true, on: false },
  ];
  const LINE_CHARTS = ["dash", "analytics"];
  const LINE_LEGEND_ID = { dash: "dash-line-legend", analytics: "an-line-legend" };

  function defaultLineSeries() {
    const out = {};
    LINE_METRICS.forEach((m) => {
      out[m.id] = !!m.on;
    });
    return out;
  }

  function sanitizeLineSeries(raw) {
    const out = defaultLineSeries();
    if (raw && typeof raw === "object") {
      LINE_METRICS.forEach((m) => {
        if (typeof raw[m.id] === "boolean") out[m.id] = raw[m.id];
      });
    }
    if (LINE_METRICS.every((m) => !out[m.id])) out.after = true;
    return out;
  }

  function sanitizeChartSeries(raw) {
    const blank = () => ({ dash: defaultLineSeries(), analytics: defaultLineSeries() });
    if (!raw || typeof raw !== "object") return blank();
    const flat = LINE_METRICS.some((m) => typeof raw[m.id] === "boolean") && raw.dash == null && raw.analytics == null;
    if (flat) {
      const shared = sanitizeLineSeries(raw);
      return { dash: { ...shared }, analytics: { ...shared } };
    }
    return {
      dash: sanitizeLineSeries(raw.dash),
      analytics: sanitizeLineSeries(raw.analytics),
    };
  }

  function loadStoredChartSeries() {
    try {
      return sanitizeChartSeries(JSON.parse(localStorage.getItem(LS_CHARTS) || "null"));
    } catch {
      return sanitizeChartSeries(null);
    }
  }

  const chartPrefs = { series: loadStoredChartSeries() };

  function persistChartPrefs() {
    const payload = sanitizeChartSeries(chartPrefs.series);
    chartPrefs.series = payload;
    try {
      localStorage.setItem(LS_CHARTS, JSON.stringify(payload));
    } catch {
      /* ignore */
    }
    if (state.doc) ensureUi().line_series = payload;
  }

  function adoptChartsFromDocument() {
    const saved = state.doc?.ui?.line_series;
    if (saved && typeof saved === "object" && Object.keys(saved).length) {
      chartPrefs.series = sanitizeChartSeries(saved);
    }
    persistChartPrefs();
  }

  function lineChartId(canvas) {
    return canvas?.id === "chart-an-line" ? "analytics" : "dash";
  }

  function lineSeriesOn(chart) {
    const id = LINE_CHARTS.includes(chart) ? chart : "dash";
    return chartPrefs.series[id] || defaultLineSeries();
  }

  function renderLineLegend(chart) {
    const on = lineSeriesOn(chart);
    const el = $(LINE_LEGEND_ID[chart] || LINE_LEGEND_ID.dash);
    if (!el) return;
    el.innerHTML = LINE_METRICS.map(
      (m) =>
        `<button type="button" class="chart-leg ${on[m.id] ? "on" : ""}" data-line-chart="${chart}" data-line-series="${m.id}" title="${on[m.id] ? "Скрыть ряд" : "Показать ряд"}">
          <i style="background:${m.color}"></i>${m.label}
        </button>`
    ).join("");
  }

  function trendDatasets(rows, group, dateField, lastN, chart) {
    const map = new Map();
    rows.forEach(({ line, totals }) => {
      const iso = rowDateIso(line, dateField);
      if (dateField === "payment_date" && !iso) return;
      const k = groupKey(iso, group);
      let b = map.get(k);
      if (!b) {
        b = { after: 0, paid: 0, unpaid: 0, cost: 0 };
        map.set(k, b);
      }
      if (totals.expense) b.cost += totals.cost;
      else {
        b.after += totals.after;
        b.paid += totals.paid;
        b.unpaid += totals.unpaid;
      }
    });
    let labels = [...map.keys()].sort();
    if (lastN) labels = labels.slice(-lastN);
    const on = lineSeriesOn(chart);
    const datasets = LINE_METRICS.filter((m) => on[m.id]).map((m) => ({
      id: m.id,
      label: m.label,
      color: m.color,
      fill: !!m.fill,
      dashed: !!m.dashed,
      values: labels.map((k) => {
        const b = map.get(k) || { after: 0, paid: 0, unpaid: 0, cost: 0 };
        if (m.id === "net") return round2(b.after - b.cost);
        return b[m.id] || 0;
      }),
    }));
    return { labels, datasets };
  }

  let analyticsChartSnap = null;

  function paintTrendLine(canvas, rows, group, dateField, lastN) {
    const chart = lineChartId(canvas);
    renderLineLegend(chart);
    if (!canvas) return;
    const { labels, datasets } = trendDatasets(rows, group, dateField, lastN, chart);
    if (chart === "analytics") analyticsChartSnap = { rows: rows.slice(), group, dateField, datasets };
    lineZoomData[chart] = { canvas, labels, datasets };
    bindLineZoom(canvas, chart);
    paintLineZoomed(chart);
  }

  /* ---- Масштаб линейных графиков дашборда и аналитики ---- */

  const LINE_ZOOM_ID = { dash: "dash-line-zoom", analytics: "an-line-zoom" };
  const LINE_ZOOM_PRESETS = {
    dash: [
      ["all", "Всё"],
      ["365", "Год"],
      ["180", "6 мес"],
      ["90", "3 мес"],
      ["30", "Месяц"],
      ["14", "2 нед"],
    ],
    analytics: [
      ["all", "Всё"],
      ["365", "Год"],
      ["90", "3 мес"],
      ["30", "Месяц"],
    ],
  };
  const lineZoom = {
    dash: { preset: "all", fromKey: "", toKey: "" },
    analytics: { preset: "all", fromKey: "", toKey: "" },
  };
  const lineZoomData = {};

  function zoomKeyDate(key) {
    const m = /(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(key || ""));
    return m ? `${m[1]}-${m[2]}-${m[3] || "01"}` : "";
  }

  /** Видимый отрезок: индексы from..to включительно (минимум 3 точки). */
  function lineZoomRange(chart, labels) {
    const n = labels.length;
    const all = { from: 0, to: Math.max(0, n - 1) };
    const z = lineZoom[chart];
    if (n < 4 || !z) return all;
    if (z.preset) {
      const days = Number(z.preset);
      const dated = labels.map(zoomKeyDate);
      const last = [...dated].reverse().find(Boolean);
      if (!days || !last) return all;
      const d = new Date(`${last}T00:00:00`);
      d.setDate(d.getDate() - days);
      const edge = dayKey(d);
      let from = dated.findIndex((iso) => iso && iso > edge);
      if (from < 0) from = n - 3;
      return { from: Math.min(from, n - 3), to: n - 1 };
    }
    let from = labels.findIndex((k) => k >= z.fromKey);
    let to = labels.findLastIndex((k) => k <= z.toKey);
    if (from < 0) from = Math.max(0, n - 3);
    if (to < 0 || to < from) to = n - 1;
    if (to - from < 2) {
      to = Math.min(n - 1, from + 2);
      from = Math.max(0, to - 2);
    }
    return { from, to };
  }

  function setLineZoom(chart, labels, from, to) {
    const z = lineZoom[chart];
    if (from <= 0 && to >= labels.length - 1) {
      z.preset = "all";
      return;
    }
    z.preset = "";
    z.fromKey = labels[from];
    z.toKey = labels[to];
  }

  function renderLineZoomBar(chart, range, n) {
    const el = $(LINE_ZOOM_ID[chart]);
    if (!el) return;
    const data = lineZoomData[chart];
    const z = lineZoom[chart];
    el.hidden = n < 4;
    if (n < 4) return;
    const presets = LINE_ZOOM_PRESETS[chart]
      .map(
        ([id, label]) =>
          `<button type="button" class="chart-leg zoom-preset ${z.preset === id ? "on" : ""}" data-line-zoom="${chart}" data-zoom-preset="${id}">${label}</button>`
      )
      .join("");
    const custom = chart === "dash" && !z.preset && z.fromKey && z.toKey;
    const rangeBtn =
      chart === "dash"
        ? `<button type="button" class="chart-leg zoom-preset zoom-range-btn ${custom ? "on" : ""}" data-zoom-range="dash" title="Выбрать свои даты">${custom ? esc(zoomRangeButtonText(z)) : "Период"}</button>`
        : "";
    el.innerHTML = `<div class="chart-zoom-presets">${presets}${rangeBtn}</div>
      <span class="chart-zoom-range">${esc(data.labels[range.from])} — ${esc(data.labels[range.to])} · ${range.to - range.from + 1} из ${n}</span>
      <button type="button" class="info-btn chart-zoom-hint" title="Колесо — масштаб. Перетаскивание — сдвиг. Двойной клик — всё." aria-label="Как управлять графиком">i</button>`;
    ensureZoomRange();
    if (zoomRangeUi.open) {
      const btn = el.querySelector("[data-zoom-range]");
      if (btn) {
        zoomRangeUi.anchor = btn;
        positionZoomRange(btn, true);
      }
    }
  }

  const ZOOM_MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
  const ZOOM_MONTHS_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  const zoomRangeUi = { open: false, anchor: null, viewY: 0, viewM: 0, start: "", end: "", hover: "", span: 1 };
  let zoomRangeBound = false;
  let zoomRangeApplying = false;

  function zoomPad(n) {
    return String(n).padStart(2, "0");
  }

  function zoomIsoFromDate(d) {
    return `${d.getFullYear()}-${zoomPad(d.getMonth() + 1)}-${zoomPad(d.getDate())}`;
  }

  function zoomParseIso(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null;
  }

  function zoomShortDay(iso) {
    const p = zoomParseIso(iso);
    if (!p) return String(iso || "");
    const nowY = new Date().getFullYear();
    return p.y === nowY ? `${p.d} ${ZOOM_MONTHS_SHORT[p.m]}` : `${p.d} ${ZOOM_MONTHS_SHORT[p.m]} ${p.y}`;
  }

  function dashChartDates() {
    return (lineZoomData.dash?.labels || []).map(zoomKeyDate).filter(Boolean).sort();
  }

  function dashChartDateSet() {
    return new Set(dashChartDates());
  }

  function dashChartMonthIndex(iso) {
    const p = zoomParseIso(iso);
    return p ? p.y * 12 + p.m : null;
  }

  function dashChartMonthBounds() {
    const dates = dashChartDates();
    if (!dates.length) return null;
    return { min: dashChartMonthIndex(dates[0]), max: dashChartMonthIndex(dates[dates.length - 1]) };
  }
  function zoomRangeButtonText(z) {
    const a = zoomKeyDate(z.fromKey);
    const b = zoomKeyDate(z.toKey);
    if (!a || !b) return "Период";
    return `${zoomShortDay(a)} — ${zoomShortDay(b)}`;
  }

  function zoomOrdered(a, b) {
    return a <= b ? [a, b] : [b, a];
  }

  function zoomRangeCaption() {
    const { start, end, hover } = zoomRangeUi;
    if (start && !end) {
      if (hover && hover !== start) {
        const [a, b] = zoomOrdered(start, hover);
        return `Будет <b>${esc(zoomShortDay(a))} — ${esc(zoomShortDay(b))}</b>. Нажмите последний день.`;
      }
      return `Начало <b>${esc(zoomShortDay(start))}</b>. Теперь нажмите последний день.`;
    }
    return "Нажмите первый день, затем последний. Промежуток подсвечивается сразу.";
  }

  function zoomSpanClass(iso) {
    const { start, end, hover } = zoomRangeUi;
    if (!start) return "";
    const finish = end || hover;
    if (!finish || finish === start) return iso === start ? "is-edge is-start is-end" : "";
    const [a, b] = zoomOrdered(start, finish);
    if (iso < a || iso > b) return "";
    if (iso === a && iso === b) return "is-edge is-start is-end";
    if (iso === a) return "is-edge is-start";
    if (iso === b) return "is-edge is-end";
    return "in-range";
  }

  function zoomRangePop() {
    let pop = $("zoom-range-pop");
    if (pop) return pop;
    pop = document.createElement("div");
    pop.id = "zoom-range-pop";
    pop.className = "zoom-range-pop";
    pop.hidden = true;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Свой период");
    pop.addEventListener("click", (e) => {
      const spanBtn = e.target.closest("[data-zr-span]");
      if (spanBtn) {
        const size = Number(spanBtn.dataset.zrSpan);
        if (size === 1 || size === 3 || size === 6 || size === 12) {
          zoomRangeUi.span = size;
          renderZoomRangePop();
          if (zoomRangeUi.anchor) positionZoomRange(zoomRangeUi.anchor, true);
        }
        return;
      }
      const nav = e.target.closest("[data-zr]");
      if (nav?.dataset.zr === "prev") shiftZoomRangeMonth(-1);
      else if (nav?.dataset.zr === "next") shiftZoomRangeMonth(1);
      const day = e.target.closest("[data-zr-day]");
      if (day) pickZoomRangeDay(day.dataset.zrDay);
    });
    pop.addEventListener("pointerover", (e) => {
      const day = e.target.closest("[data-zr-day]");
      if (!day || day.disabled || !zoomRangeUi.start || zoomRangeUi.end) return;
      if (zoomRangeUi.hover === day.dataset.zrDay) return;
      zoomRangeUi.hover = day.dataset.zrDay;
      renderZoomRangePop();
    });
    document.body.appendChild(pop);
    return pop;
  }

  function zoomRangeSpan() {
    const size = zoomRangeUi.span;
    return size === 3 || size === 6 || size === 12 ? size : 1;
  }

  function zoomSnap(y, m, size) {
    if (size === 12) return { y, m: 0 };
    if (size === 6) return { y, m: m < 6 ? 0 : 6 };
    if (size === 3) return { y, m: Math.floor(m / 3) * 3 };
    return { y, m };
  }

  function zoomShiftMonths(y, m, delta) {
    const total = y * 12 + m + delta;
    const ny = Math.floor(total / 12);
    return { y: ny, m: total - ny * 12 };
  }

  function zoomWindowOverlaps(startIndex, size) {
    const bounds = dashChartMonthBounds();
    if (!bounds) return true;
    return startIndex + size - 1 >= bounds.min && startIndex <= bounds.max;
  }

  function zoomSpanSwitch() {
    const size = zoomRangeSpan();
    const items = [
      [1, "Месяц"],
      [3, "3 мес"],
      [6, "6 мес"],
      [12, "Год"],
    ];
    return `<div class="zr-spans">${items
      .map(([n, label]) => `<button type="button" class="zr-span${n === size ? " on" : ""}" data-zr-span="${n}">${label}</button>`)
      .join("")}</div>`;
  }

  function zoomWeekRow() {
    return `<div class="zr-week">${["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((name, i) => `<span class="${i >= 5 ? "wkend" : ""}">${name}</span>`).join("")}</div>`;
  }

  function zoomMonthGrid(y, m, bleed) {
    const onChart = dashChartDateSet();
    const today = zoomIsoFromDate(new Date());
    const first = (new Date(y, m, 1).getDay() + 6) % 7;
    const count = new Date(y, m + 1, 0).getDate();
    const cells = [];
    const pushDay = (d) => {
      const value = zoomIsoFromDate(d);
      const allowed = onChart.has(value);
      const cls = [
        "zr-day",
        d.getMonth() !== m ? "out" : "",
        (d.getDay() + 6) % 7 >= 5 ? "wkend" : "",
        value === today ? "today" : "",
        allowed ? "" : "is-off",
        zoomSpanClass(value),
      ]
        .filter(Boolean)
        .join(" ");
      cells.push(`<button type="button" class="${cls}" data-zr-day="${value}" ${allowed ? "" : "disabled"}>${d.getDate()}</button>`);
    };
    if (bleed) {
      for (let i = 0; i < 42; i += 1) pushDay(new Date(y, m, 1 - first + i));
    } else {
      for (let i = 0; i < first; i += 1) cells.push(`<span class="zr-day pad"></span>`);
      for (let day = 1; day <= count; day += 1) pushDay(new Date(y, m, day));
      for (let i = first + count; i < 42; i += 1) cells.push(`<span class="zr-day pad"></span>`);
    }
    return `<div class="zr-grid">${cells.join("")}</div>`;
  }

  function renderZoomRangePop() {
    const pop = zoomRangePop();
    const size = zoomRangeSpan();
    const start = zoomSnap(zoomRangeUi.viewY, zoomRangeUi.viewM, size);
    const startIndex = start.y * 12 + start.m;
    const prevOff = !zoomWindowOverlaps(startIndex - size, size);
    const nextOff = !zoomWindowOverlaps(startIndex + size, size);
    const end = zoomShiftMonths(start.y, start.m, size - 1);
    const label =
      size === 1
        ? `${ZOOM_MONTHS[zoomRangeUi.viewM]} ${zoomRangeUi.viewY}`
        : size === 12
          ? String(start.y)
          : start.y === end.y
            ? `${ZOOM_MONTHS_SHORT[start.m]} — ${ZOOM_MONTHS_SHORT[end.m]} ${start.y}`
            : `${ZOOM_MONTHS_SHORT[start.m]} ${start.y} — ${ZOOM_MONTHS_SHORT[end.m]} ${end.y}`;
    const prevTip = size === 12 ? "Предыдущий год" : size === 6 ? "Предыдущее полугодие" : size === 3 ? "Предыдущий квартал" : "Предыдущий месяц";
    const nextTip = size === 12 ? "Следующий год" : size === 6 ? "Следующее полугодие" : size === 3 ? "Следующий квартал" : "Следующий месяц";
    pop.classList.remove("span-3", "span-6", "span-12");
    if (size > 1) pop.classList.add(`span-${size}`);
    let boards = "";
    if (size === 1) {
      boards = `${zoomWeekRow()}${zoomMonthGrid(zoomRangeUi.viewY, zoomRangeUi.viewM, true)}`;
    } else {
      const blocks = [];
      for (let i = 0; i < size; i += 1) {
        const p = zoomShiftMonths(start.y, start.m, i);
        blocks.push(`<section class="zr-month"><div class="zr-month-name">${ZOOM_MONTHS[p.m]}</div>${zoomWeekRow()}${zoomMonthGrid(p.y, p.m, false)}</section>`);
      }
      boards = `<div class="zr-boards span-${size}">${blocks.join("")}</div>`;
    }
    pop.hidden = false;
    const scrollTop = pop.querySelector(".zr-scroll")?.scrollTop || 0;
    pop.innerHTML = `${zoomSpanSwitch()}
      <div class="zr-head">
        <button type="button" class="zr-nav" data-zr="prev" title="${prevTip}" ${prevOff ? "disabled" : ""}>‹</button>
        <b>${label}</b>
        <button type="button" class="zr-nav" data-zr="next" title="${nextTip}" ${nextOff ? "disabled" : ""}>›</button>
      </div>
      <div class="zr-scroll"><div class="zr-cap">${zoomRangeCaption()}</div>${boards}</div>`;
    const sc = pop.querySelector(".zr-scroll");
    if (sc) sc.scrollTop = scrollTop;
    if (zoomRangeUi.pinTop != null && zoomRangeUi.anchor) positionZoomRange(zoomRangeUi.anchor, true);
  }

  function positionZoomRange(anchor, keepTop) {
    const pop = $("zoom-range-pop");
    if (!pop || !anchor) return;
    const margin = 8;
    const rect = anchor.getBoundingClientRect();
    const w = pop.offsetWidth || 280;
    const left = Math.min(Math.max(margin, rect.left), Math.max(margin, window.innerWidth - w - margin));
    const place = (top) => {
      const limit = Math.max(160, window.innerHeight - top - margin);
      pop.style.maxWidth = `${window.innerWidth - margin * 2}px`;
      pop.style.maxHeight = `${limit}px`;
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
      zoomRangeUi.pinTop = top;
      const sc = pop.querySelector(".zr-scroll");
      if (!sc) return;
      let chrome = 0;
      for (const child of pop.children) {
        if (child !== sc) chrome += child.offsetHeight;
      }
      const cs = getComputedStyle(pop);
      const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      sc.style.maxHeight = `${Math.max(96, limit - chrome - pad)}px`;
    };
    if (keepTop && zoomRangeUi.pinTop != null) {
      place(Math.max(margin, zoomRangeUi.pinTop));
      return;
    }
    pop.style.maxHeight = `${window.innerHeight - margin * 2}px`;
    const h = Math.min(pop.offsetHeight || 340, window.innerHeight - margin * 2);
    let top = rect.bottom + 6;
    const below = window.innerHeight - margin - top;
    const above = rect.top - margin - 6;
    if (h > below && above > below) top = Math.max(margin, rect.top - 6 - h);
    if (top < margin) top = margin;
    place(top);
  }

  function shiftZoomRangeMonth(dir) {
    const size = zoomRangeSpan();
    const cur = zoomSnap(zoomRangeUi.viewY, zoomRangeUi.viewM, size);
    const next = zoomShiftMonths(cur.y, cur.m, dir * size);
    if (!zoomWindowOverlaps(next.y * 12 + next.m, size)) return;
    zoomRangeUi.viewY = next.y;
    zoomRangeUi.viewM = next.m;
    renderZoomRangePop();
    if (zoomRangeUi.anchor) positionZoomRange(zoomRangeUi.anchor, true);
  }

  function applyDashZoomRange(fromIso, toIso) {
    const chart = "dash";
    const data = lineZoomData[chart];
    if (!data?.labels?.length) return false;
    const [a, b] = zoomOrdered(fromIso, toIso);
    const hits = [];
    data.labels.forEach((key, i) => {
      const iso = zoomKeyDate(key);
      if (iso && iso >= a && iso <= b) hits.push(i);
    });
    if (!hits.length) return false;
    let from = hits[0];
    let to = hits[hits.length - 1];
    const n = data.labels.length;
    if (to - from < 2) {
      to = Math.min(n - 1, from + 2);
      from = Math.max(0, to - 2);
    }
    zoomRangeApplying = true;
    try {
      setLineZoom(chart, data.labels, from, to);
      paintLineZoomed(chart);
    } finally {
      zoomRangeApplying = false;
    }
    return true;
  }

  function pickZoomRangeDay(iso) {
    if (!dashChartDateSet().has(iso)) return;
    if (!zoomRangeUi.start || zoomRangeUi.end) {
      zoomRangeUi.start = iso;
      zoomRangeUi.end = "";
      zoomRangeUi.hover = "";
      renderZoomRangePop();
      return;
    }
    zoomRangeUi.end = iso;
    zoomRangeUi.hover = "";
    if (applyDashZoomRange(zoomRangeUi.start, iso)) closeZoomRange();
  }

  function openZoomRange(btn) {
    if (zoomRangeUi.open) {
      closeZoomRange();
      return;
    }
    const data = lineZoomData.dash;
    const endIso = data?.labels?.length ? zoomKeyDate(data.labels[lineZoomRange("dash", data.labels).to]) : "";
    const seed = zoomParseIso(endIso) || zoomParseIso(zoomIsoFromDate(new Date()));
    zoomRangeUi.open = true;
    zoomRangeUi.anchor = btn;
    zoomRangeUi.start = "";
    zoomRangeUi.end = "";
    zoomRangeUi.hover = "";
    zoomRangeUi.viewY = seed.y;
    zoomRangeUi.viewM = seed.m;
    zoomRangeUi.pinTop = null;
    renderZoomRangePop();
    positionZoomRange(btn);
  }

  function closeZoomRange() {
    zoomRangeUi.open = false;
    zoomRangeUi.anchor = null;
    zoomRangeUi.pinTop = null;
    const pop = $("zoom-range-pop");
    if (pop) pop.hidden = true;
  }

  function ensureZoomRange() {
    if (zoomRangeBound) return;
    zoomRangeBound = true;
    document.addEventListener("pointerdown", (e) => {
      if (!zoomRangeUi.open) return;
      const pop = $("zoom-range-pop");
      if (pop?.contains(e.target) || e.target.closest?.("[data-zoom-range]")) return;
      closeZoomRange();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && zoomRangeUi.open) closeZoomRange();
    });
    document.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-zoom-range]");
      if (!btn || btn.dataset.zoomRange !== "dash") return;
      e.preventDefault();
      openZoomRange(btn);
    });
  }

  function openAnalyticsChartPoint(label, seriesIndex) {
    if (!analyticsChartSnap) return;
    const { rows, group, dateField } = analyticsChartSnap;
    const selected = rows.filter(({ line }) => {
      const iso = rowDateIso(line, dateField);
      return !(dateField === "payment_date" && !iso) && groupKey(iso, group) === label;
    });
    const metricId = analyticsChartSnap.datasets?.[seriesIndex]?.id;
    const metric = LINE_METRICS.find((item) => item.id === metricId) || LINE_METRICS[0];
    const totals = selected.reduce((sum, row) => {
      if (row.totals.expense) sum.cost += row.totals.cost;
      else {
        sum.after += row.totals.after;
        sum.paid += row.totals.paid;
        sum.unpaid += row.totals.unpaid;
      }
      return sum;
    }, { after: 0, paid: 0, unpaid: 0, cost: 0 });
    const value = metric.id === "net" ? totals.after - totals.cost : metric.id === "cost" ? totals.cost : totals[metric.id] || 0;
    const body = selected.length
      ? `<div class="table-wrap insight-table"><table><thead><tr><th>Заказ</th><th>Позиция</th><th>Дата</th><th class="num">Сумма</th><th class="num">Оплачено</th><th class="num">Долг</th></tr></thead><tbody>${selected.map((row) => `<tr><td>${esc(insightOrderLabel(row.order))}</td><td>${esc(row.line.product || row.line.name || "—")}</td><td>${esc(rowDateIso(row.line, dateField) || "—")}</td><td class="num">${esc(money(row.totals.expense ? -row.totals.cost : row.totals.after))}</td><td class="num">${esc(money(row.totals.paid))}</td><td class="num">${esc(money(row.totals.unpaid))}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="insight-empty">За этот интервал нет строк.</p>`;
    const modal = insightModal();
    modal.querySelector(".modal-card").style.setProperty("--tint", metric.color || "#0f766e");
    $("insight-modal-title").textContent = `${metric.label} · ${label}`;
    $("insight-modal-scope").textContent = `${group === "day" ? "День" : group === "week" ? "Неделя" : group === "month" ? "Месяц" : "Интервал"} · ${dateField === "payment_date" ? "по дате оплаты" : "по дате заказа"}`;
    $("insight-modal-lead").textContent = `${selected.length} позиций · ${money(value)}`;
    setInsightModalBody(body);
    modal.classList.add("open");
  }

  function paintLineZoomed(chart, { instant = false } = {}) {
    const data = lineZoomData[chart];
    if (!data?.canvas) return;
    const n = data.labels.length;
    const range = lineZoomRange(chart, data.labels);
    FinCharts.line(data.canvas, {
      labels: data.labels.slice(range.from, range.to + 1),
      datasets: data.datasets.map((ds) => ({ ...ds, values: ds.values.slice(range.from, range.to + 1) })),
      instant,
      onPick: chart === "dash"
        ? (_index, label) => scheduleDashDay(data.canvas, label)
        : chart === "analytics"
          ? (_index, label, seriesIndex) => openAnalyticsChartPoint(label, seriesIndex)
          : null,
    });
    renderLineZoomBar(chart, range, n);
    if (chart === "dash" && zoomRangeUi.open && !zoomRangeApplying) closeZoomRange();
    if (chart === "dash") refreshDashScope();
  }

  /** Видимый отрезок графика «Выручка по дням». null — показан весь ряд. */
  function dashChartWindow() {
    const data = lineZoomData.dash;
    if (!data?.labels?.length) return null;
    const range = lineZoomRange("dash", data.labels);
    if (range.from <= 0 && range.to >= data.labels.length - 1) return null;
    const labels = data.labels.slice(range.from, range.to + 1);
    const dates = labels.map(zoomKeyDate).filter(Boolean).sort();
    return {
      from: dates[0] || "",
      to: dates[dates.length - 1] || "",
      undated: labels.some((key) => !zoomKeyDate(key)),
    };
  }

  function dashScopedRows() {
    const rows = dashRows();
    const win = dashChartWindow();
    if (!win) return rows;
    const field = dashDateField();
    return rows.filter(({ line }) => {
      const dt = rowDateIso(line, field);
      if (!dt) return win.undated;
      if (win.from && dt < win.from) return false;
      if (win.to && dt > win.to) return false;
      return true;
    });
  }

  function dashScopeNote() {
    const chart = dashChartWindow();
    const period = dashPeriodWindow();
    const range = chart?.from && chart?.to ? `${chart.from} — ${chart.to}` : period ? `${period.from} — ${period.to}` : "";
    const name = dashPeriodName();
    const order = focusedOrder();
    let text;
    if (order) {
      const base = `только заказ ${order.number || "—"}`;
      text = range ? `${base} · ${range}` : base;
    } else if (remoteStatsActive()) {
      const base = `фильтры сводки: ${remoteStatsLabel()}`;
      text = range ? `${base} · ${range}` : base;
    } else if (name) text = range ? `${name} · ${range}` : name;
    else text = range || "считаются по всем заказам отчёта";
    return payFactOn("dashboard") ? `${text} · по дате оплаты` : text;
  }

  function refreshDashScope() {
    const sub = $("insights-sub");
    if (sub && state.view === "dashboard") sub.textContent = dashScopeNote();
    renderKpis();
    renderInsights();
    const rows = dashScopedRows();
    const byStatus = {};
    rows.forEach(({ line, totals }) => {
      const name = line.status || "Без статуса";
      byStatus[name] = (byStatus[name] || 0) + totals.after;
    });
    FinCharts.doughnut(
      $("chart-dash-pie"),
      Object.entries(byStatus).map(([label, value]) => ({ label, value, color: statusMeta(label).color }))
    );

    const alerts = rows.filter(({ totals, line }) => totals.unpaid > 0 || /черн/i.test(line.status)).slice(0, 8);
    const alertsEl = $("alerts");
    if (alertsEl) {
      alertsEl.innerHTML = alerts.length
        ? alerts
            .map(({ order, line, totals }) => {
              const msg = /черн/i.test(line.status) ? "чёрный список" : `долг ${money(totals.unpaid)}`;
              return `<div class="alert-row"><span class="pill" style="background:${statusMeta(line.status).color}">${esc(line.status)}</span>
              <div><b>${esc(order.number)}</b> · ${esc(order.name) || "без названия"} · ${esc(line.product) || "без продукта"}</div>
              <div style="margin-left:auto;color:#dc2626">${esc(msg)}</div></div>`;
            })
            .join("")
        : `<div class="empty">Пока нет долгов и стоп-листов — отличный знак.</div>`;
    }

    const recentEl = $("recent-orders");
    if (!recentEl) return;
    const sums = new Map();
    rows.forEach(({ order, totals }) => {
      const cur = sums.get(order.id) || { order, after: 0 };
      if (!totals.expense) cur.after += totals.after;
      sums.set(order.id, cur);
    });
    const focus = focusedOrder();
    let last = [];
    if (focus) last = [{ order: focus, after: sums.get(focus.id)?.after ?? 0 }];
    else {
      const ids = new Set();
      for (const { order } of [...rows].reverse()) {
        if (ids.has(order.id)) continue;
        ids.add(order.id);
        last.push(sums.get(order.id));
        if (last.length >= 8) break;
      }
    }
    recentEl.innerHTML = last.length
      ? `<table class="data"><thead><tr><th>№</th><th>Заказчик</th><th>Название</th><th>Итог</th></tr></thead><tbody>${last
          .map(({ order: o, after }) => `<tr><td>${esc(o.number)}</td><td>${esc(o.customer)}</td><td>${esc(o.name)}</td><td class="num">${esc(money(after))}</td></tr>`)
          .join("")}</tbody></table>`
      : `<div class="empty">Заказов ещё нет</div>`;
  }

  /** Колесо, перетаскивание и двойной клик. Отступы — как у FinCharts.line. */
  function bindLineZoom(canvas, chart) {
    if (canvas.dataset.lineZoomBound) return;
    canvas.dataset.lineZoomBound = "1";
    const PAD_L = 58;
    const PAD_R = 18;
    canvas.addEventListener(
      "wheel",
      (e) => {
        const data = lineZoomData[chart];
        const n = data?.labels.length || 0;
        if (n < 4) return;
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const r = Math.min(1, Math.max(0, (e.clientX - rect.left - PAD_L) / Math.max(1, rect.width - PAD_L - PAD_R)));
        const { from, to } = lineZoomRange(chart, data.labels);
        const span = to - from;
        const next = Math.min(n - 1, Math.max(2, Math.round(span * (e.deltaY > 0 ? 1.25 : 0.8))));
        if (next === span) return;
        let nf = Math.round(from + r * span - r * next);
        nf = Math.max(0, Math.min(nf, n - 1 - next));
        setLineZoom(chart, data.labels, nf, nf + next);
        paintLineZoomed(chart, { instant: true });
      },
      { passive: false }
    );
    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
      const data = lineZoomData[chart];
      canvas._lineDown = { x: e.clientX, y: e.clientY };
      if (e.button !== 0 || !data || lineZoom[chart].preset === "all") return;
      drag = { x: e.clientX, y: e.clientY, ...lineZoomRange(chart, data.labels) };
      canvas.setPointerCapture?.(e.pointerId);
      canvas.classList.add("is-panning");
    });
    canvas.addEventListener("pointermove", (e) => {
      const data = lineZoomData[chart];
      if (!drag || !data) return;
      const n = data.labels.length;
      const rect = canvas.getBoundingClientRect();
      const span = drag.to - drag.from;
      const perPoint = Math.max(1, rect.width - PAD_L - PAD_R) / Math.max(1, span);
      const nf = Math.max(0, Math.min(drag.from + Math.round((drag.x - e.clientX) / perPoint), n - 1 - span));
      if (nf === lineZoomRange(chart, data.labels).from) return;
      setLineZoom(chart, data.labels, nf, nf + span);
      paintLineZoomed(chart, { instant: true });
    });
    const stop = (e) => {
      const down = canvas._lineDown;
      if (down && e && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) canvas._linePan = true;
      drag = null;
      canvas.classList.remove("is-panning");
    };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
    canvas.addEventListener("dblclick", () => {
      clearTimeout(dashDayTimer);
      lineZoom[chart].preset = "all";
      paintLineZoomed(chart, { instant: true });
    });
  }

  const ZOOM_MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  let dashDayTimer = 0;

  function scheduleDashDay(canvas, label) {
    if (canvas?._linePan) {
      canvas._linePan = false;
      return;
    }
    clearTimeout(dashDayTimer);
    dashDayTimer = setTimeout(() => openDashDay(label), 240);
  }

  function dashDayTitle(label) {
    const fact = payFactOn("dashboard");
    const p = zoomParseIso(zoomKeyDate(label));
    if (!p) return fact ? "Без даты оплаты" : "Без даты заказа";
    return `${p.d} ${ZOOM_MONTHS_GEN[p.m]} ${p.y}${fact ? " · оплата" : ""}`;
  }

  function dashRowsForLabel(label) {
    const field = dashDateField();
    const iso = zoomKeyDate(label);
    return dashRows().filter(({ line }) => {
      const dt = rowDateIso(line, field);
      return iso ? dt === iso : !dt;
    });
  }

  function dashDayModal() {
    let el = $("dash-day-modal");
    if (el) return el;
    el = document.createElement("div");
    el.id = "dash-day-modal";
    el.className = "modal";
    el.innerHTML = `<div class="modal-card dash-day-modal" role="dialog" aria-modal="true" aria-labelledby="dash-day-title">
      <div class="modal-title-row">
        <h3 id="dash-day-title"></h3>
        <button type="button" class="btn small" id="dash-day-close">Закрыть</button>
      </div>
      <div class="dash-day-sums" id="dash-day-sums"></div>
      <label class="insight-table-filter dash-day-filter" id="dash-day-filter"><span aria-hidden="true">⌕</span><input type="search" id="dash-day-search" placeholder="Поиск по таблице…" autocomplete="off"></label>
      <div class="table-wrap dash-day-table" id="dash-day-table"></div>
    </div>`;
    el.querySelector("#dash-day-search").addEventListener("input", (event) => {
      const query = event.target.value.trim().toLocaleLowerCase("ru");
      el.querySelectorAll("#dash-day-table tbody tr").forEach((row) => {
        row.hidden = query && !row.textContent.toLocaleLowerCase("ru").includes(query);
      });
    });
    el.addEventListener("click", (e) => {
      if (e.target === el || e.target.closest("#dash-day-close")) el.classList.remove("open");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") el.classList.remove("open");
    });
    document.body.appendChild(el);
    return el;
  }

  function openDashDay(label) {
    closeZoomRange();
    const rows = dashRowsForLabel(label);
    const s = summarize(rows);
    const modal = dashDayModal();
    $("dash-day-title").textContent = dashDayTitle(label);
    const chips = [
      ["Заказов", String(s.orderCount)],
      ["Позиций", String(s.count + s.costCount)],
      ["К оплате", money(s.after)],
      ["Оплачено", money(s.paid)],
      ["Долг", money(s.unpaid)],
    ];
    if (s.cost) chips.push(["Расход", `−${money(s.cost)}`], ["Чистыми", money(s.net)]);
    $("dash-day-sums").innerHTML = chips.map(([name, value]) => `<span><small>${esc(name)}</small><b>${esc(value)}</b></span>`).join("");
    const body = rows.length
      ? rows
          .map(({ order, line, totals }) => {
            const amount = totals.expense ? `−${money(totals.cost)}` : money(totals.after);
            const debt = totals.expense || totals.unpaid <= 0.005 ? "—" : money(totals.unpaid);
            const status = totals.expense
              ? kindLabel(totals.kind)
              : line.status || "—";
            return `<tr>
              <td>${esc(order.number || "—")}</td>
              <td>${esc(order.name || "—")}</td>
              <td>${esc(order.customer || "—")}</td>
              <td>${esc(line.product || line.order_type || "—")}</td>
              <td class="num">${esc(amount)}</td>
              <td class="num">${esc(debt)}</td>
              <td>${esc(status)}</td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="7">В этот день нет позиций</td></tr>`;
    $("dash-day-table").innerHTML = `<table class="data"><thead><tr><th>№</th><th>Название</th><th>Заказчик</th><th>Позиция</th><th class="num">Итог</th><th class="num">Долг</th><th>Статус</th></tr></thead><tbody>${body}</tbody></table>`;
    const dashTableWrap = $("dash-day-table");
    enhanceInsightTables(dashTableWrap);
    $("dash-day-search").value = "";
    modal.classList.add("open");
  }

  let dashPeriodBound = false;

  function paintDashPeriods() {
    const id = dashPeriod();
    const years = dashYears();
    const host = $("dash-year");
    const menu = $("dash-year-menu");
    const yearBtn = document.querySelector("[data-dash-years]");
    if (host) host.hidden = !years.length;
    if (menu) {
      if (!years.length) menu.hidden = true;
      menu.innerHTML = years
        .map((year) => `<button type="button" class="dash-year-item${id === `y${year}` ? " on" : ""}" data-dash-year="${year}" role="menuitem">${year}</button>`)
        .join("");
    }
    document.querySelectorAll("[data-dash-period]").forEach((btn) => {
      const on = btn.dataset.dashPeriod === id;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const yearOn = id.startsWith("y");
    if (yearBtn) {
      yearBtn.classList.toggle("on", yearOn);
      yearBtn.title = yearOn ? id.slice(1) : "Годы";
      yearBtn.setAttribute("aria-label", yearOn ? id.slice(1) : "Годы");
      yearBtn.setAttribute("aria-pressed", yearOn ? "true" : "false");
      yearBtn.setAttribute("aria-expanded", menu && !menu.hidden ? "true" : "false");
    }
    const label = $("dash-year-now");
    if (label) label.textContent = yearOn ? id.slice(1) : "";
  }

  function setDashPeriod(id) {
    const next = id || "all";
    try {
      localStorage.setItem("finmaster.dash.period", next);
    } catch {
      /* ignore */
    }
    if (lineZoom.dash) {
      lineZoom.dash.preset = "all";
      lineZoom.dash.fromKey = "";
      lineZoom.dash.toKey = "";
    }
    const menu = $("dash-year-menu");
    if (menu) menu.hidden = true;
    if (state.view === "dashboard") renderDashboard();
  }

  function bindDashPeriod() {
    if (dashPeriodBound) return;
    dashPeriodBound = true;
    document.addEventListener("click", (e) => {
      const preset = e.target.closest?.("[data-dash-period]");
      if (preset) {
        setDashPeriod(preset.dataset.dashPeriod);
        return;
      }
      const year = e.target.closest?.("[data-dash-year]");
      if (year) {
        setDashPeriod(`y${year.dataset.dashYear}`);
        return;
      }
      const toggle = e.target.closest?.("[data-dash-years]");
      if (toggle) {
        const menu = $("dash-year-menu");
        if (!menu || $("dash-year")?.hidden) return;
        menu.hidden = !menu.hidden;
        toggle.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
        return;
      }
      if (!e.target.closest?.("#dash-year-menu")) {
        const menu = $("dash-year-menu");
        if (menu && !menu.hidden) {
          menu.hidden = true;
          document.querySelector("[data-dash-years]")?.setAttribute("aria-expanded", "false");
        }
      }
    });
  }

  function renderDashboard() {
    bindDashPeriod();
    paintPayFact("dashboard");
    paintDashPeriods();
    const title = $("dash-line-title");
    if (title) title.textContent = payFactOn("dashboard") ? "По дате оплаты" : "Выручка по дням";
    renderDashFocus();
    paintTrendLine($("chart-dash-line"), dashRows(), "day", dashDateField());
    refreshDashScope();
  }

  function renderDashFocus() {
    const box = $("dash-focus");
    if (!box) return;
    const order = focusedOrder();
    const sub = $("insights-sub");
    if (!order && remoteStatsActive()) {
      box.hidden = false;
      box.innerHTML = `
        <div class="focus-head">
          <span class="focus-tag">с телефона</span>
          <b>Сводка</b>
          <span class="focus-name">${esc(remoteStatsLabel())}</span>
          <div class="focus-acts">
            <button class="btn small" type="button" id="focus-clear">Весь отчёт</button>
          </div>
        </div>`;
      if (sub) sub.textContent = `фильтры сводки: ${remoteStatsLabel()}`;
      return;
    }
    if (!order) {
      box.hidden = true;
      box.innerHTML = "";
      if (sub) sub.textContent = "считаются по всем заказам отчёта";
      return;
    }
    if (sub) sub.textContent = `только заказ ${order.number || "—"}`;
    const t = orderTotals(order);
    const lines = order.lines || [];
    box.hidden = false;
    box.innerHTML = `
      <div class="focus-head">
        <span class="focus-tag">с телефона</span>
        <b>${esc(order.number || "—")}</b>
        <span class="focus-name">${esc(order.name || "без названия")}</span>
        <span class="focus-cust">${esc(order.customer || "без заказчика")}</span>
        <div class="focus-acts">
          <button class="btn small" type="button" id="focus-open">Открыть в заказах</button>
          <button class="btn small" type="button" id="focus-clear">Весь отчёт</button>
        </div>
      </div>
      <div class="focus-sums">
        <div class="focus-sum"><span>Позиций</span><b>${lines.length}</b></div>
        <div class="focus-sum"><span>К оплате</span><b>${esc(money(t.after))}</b></div>
        <div class="focus-sum ok"><span>Оплачено</span><b>${esc(money(t.paid))}</b></div>
        <div class="focus-sum ${t.unpaid > 0.005 ? "warn" : ""}"><span>Долг</span><b>${esc(money(t.unpaid))}</b></div>
        ${
          t.cost > 0.005
            ? `<div class="focus-sum warn"><span>Расход</span><b>−${esc(money(t.cost))}</b></div>
        <div class="focus-sum ${t.net >= 0 ? "ok" : "warn"}"><span>Чистыми</span><b>${esc(money(t.net))}</b></div>`
            : ""
        }
      </div>
      <div class="table-wrap">
        <table class="data"><thead><tr><th>Тип</th><th>Позиция</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Итог</th><th class="num">Долг</th><th>Статус</th></tr></thead>
        <tbody>${
          lines.length
            ? lines
                .map((line) => {
                  const lt = lineTotals(line);
                  const label = lt.expense ? `${line.order_type || "—"} · ${kindLabel(lt.kind)}` : line.order_type || "—";
                  const rowCls = [lt.expense ? "is-expense" : "", isFrozenLine(line) ? "is-frozen" : ""].filter(Boolean).join(" ");
                  return `<tr class="${rowCls}"><td>${esc(label)}</td><td>${esc(line.product || "—")}</td>
                  <td class="num">${esc(`${qtyText(qtyValue(line))} ${line.unit || ""}`.trim())}</td>
                  <td class="num">${esc(money(numExpr(line, "price_expr", "price")))}</td>
                  <td class="num">${lt.expense ? `−${esc(money(lt.cost))}` : esc(money(lt.after))}</td>
                  <td class="num">${lt.unpaid > 0.005 ? esc(money(lt.unpaid)) : "—"}</td>
                  <td>${
                    lt.expense
                      ? `<span class="pill expense-pill">${esc(kindLabel(lt.kind))}</span>`
                      : `<span class="pill" style="background:${statusMeta(line.status).color}">${esc(line.status || "—")}</span>`
                  }</td></tr>`;
                })
                .join("")
            : `<tr><td colspan="7">В заказе нет позиций</td></tr>`
        }</tbody></table>
      </div>
      ${order.notes ? `<div class="focus-notes">${esc(order.notes)}</div>` : ""}`;
  }

  function setFocusOrder(id, lineId) {
    const nextOrder = id || null;
    const nextLine = nextOrder ? (lineId || null) : null;
    const same = state.focusOrderId === nextOrder && state.focusLineId === nextLine;
    state.focusOrderId = nextOrder;
    state.focusLineId = nextLine;
    if (state.view === "cloud") {
      if (nextOrder) {
        renderCloud();
        applyCloudFocus({ fly: !same });
      }
      return;
    }
    if (state.view === "dashboard") renderDashboard();
    else setView("dashboard");
  }

  function applyCloudFocus({ fly = false } = {}) {
    if (state.view !== "cloud" || !orderCloud || !state.focusOrderId || cloudState().catalog) return;
    const lineId = state.focusLineId ? `line:${state.focusOrderId}:${state.focusLineId}` : "";
    const orderId = `order:${state.focusOrderId}`;
    const node = (lineId && orderCloud.findNode(lineId)) || orderCloud.findNode(orderId);
    if (!node) return;
    if (fly) orderCloud.focus(node.data.id);
    else if (orderCloud.selected !== node) orderCloud.select(node);
  }

  const EXPR_MAP = {
    qty_expr: "quantity",
    price_expr: "price",
    discount_expr: "discount",
    paid_expr: "paid",
    tax_percent_expr: "tax_percent",
  };
  const DECIMAL_KEYS = new Set(["qty_expr", "price_expr", "discount_expr", "tax_percent_expr"]);

  function commaToDot(inp) {
    if (!DECIMAL_KEYS.has(inp?.dataset?.lk) || !inp.value.includes(",")) return;
    const start = inp.selectionStart;
    const end = inp.selectionEnd;
    inp.value = inp.value.replaceAll(",", ".");
    try {
      if (start != null) inp.setSelectionRange(start, end);
    } catch {
      /* ignore */
    }
  }

  function exprRaw(line, exprKey) {
    const numKey = EXPR_MAP[exprKey];
    const raw = line[exprKey];
    if (raw != null && String(raw).trim() !== "") return String(raw);
    return String(line[numKey] ?? "");
  }

  function formatQty(n) {
    return qtyText(n);
  }

  function isFormula(expr) {
    return /[+\-*/()×xX]/.test(String(expr || ""));
  }

  function isBareZeroExpr(value) {
    return /^0([.,]0+)?$/.test(String(value || "").trim());
  }

  function stripLeadingZerosPlain(raw) {
    const text = String(raw ?? "").replaceAll(",", ".");
    if (!text) return "";
    return text.replace(/(^|[^\d.])0+(?=\d)/g, "$1");
  }

  function shownExpr(line, exprKey) {
    const expr = exprRaw(line, exprKey);
    const v = evalExpr(expr);
    const tail = /\.\d{3,}/.test(String(expr).replaceAll(",", "."));
    if (Number.isFinite(v) && (isFormula(expr) || tail)) return formatQty(v);
    return expr;
  }

  function exprInput(line, exprKey, extra = "", lockReason = "") {
    const raw = exprRaw(line, exprKey);
    const formula = isFormula(raw);
    const locked = !!lockReason;
    const lockTitle = lockReason ? `${lockReason} Двойной клик — открыть ноду заказа в калькуляторе.` : "";
    const lockAttr = locked ? `readonly data-calc-lock="1"` : extra;
    return `<input data-lk="${exprKey}" class="expr-field${locked ? " is-calc-locked" : ""}" inputmode="decimal" placeholder="1+2*6" ${lockAttr}
      value="${esc(shownExpr(line, exprKey))}" data-expr="${esc(raw)}" data-showing="${formula ? "result" : "expr"}"
      title="${locked ? esc(lockTitle) : "Можно формулу. Клик — правка, вне фокуса — результат."}" />`;
  }

  function calcLockFor(orderId, lineId, fieldOrExpr) {
    try {
      return window.FinCalc?.orderFieldLock?.(orderId, lineId, fieldOrExpr) || null;
    } catch {
      return null;
    }
  }

  function statusColor(name) {
    return statusMeta(name).color || "#64748b";
  }

  function calendarLineIndicatorColor(order, line) {
    if (!order || !line || isFrozenLine(line) || isExpenseLine(line)) return "";
    const proxy = lineWorkProxy(order, line);
    const span = orderDrawSpan(proxy);
    if (!span) return "";
    const segments = splitWorkSegments(span.from, span.till, proxy);
    const pauses = orderPauseSegments(proxy, span.from, span.till);
    if (!segments.length && !pauses.length) return "";
    return calendarLineBarColor(order, line) || "";
  }

  function refreshCalendarLineIndicators() {
    document.querySelectorAll("[data-calendar-line-indicator]").forEach((indicator) => {
      const order = (state.doc?.orders || []).find((item) => item.id === indicator.dataset.orderId);
      const line = (order?.lines || []).find((item) => item.id === indicator.dataset.lineId);
      const color = calendarLineIndicatorColor(order, line);
      if (!color) {
        indicator.remove();
        return;
      }
      const status = workStatusMeta(lineWorkProxy(order, line)).label;
      indicator.style.setProperty("--line-indicator-color", color);
      indicator.title = `Состояние в календаре: ${status}`;
      indicator.setAttribute("aria-label", indicator.title);
    });
  }

  function applyRowStatus(tr, statusName) {
    if (!tr || tr.classList.contains("cost-row")) return;
    tr.style.setProperty("--status-color", statusColor(statusName));
    refreshCalendarLineIndicators();
  }

  function optionList(values, selected) {
    return values.map((v) => `<option ${v === selected ? "selected" : ""}>${esc(v)}</option>`).join("");
  }

  const openLineNotes = new Set();
  const openFrozenOrders = new Set();

  function lineHasNote(line) {
    return !!String(line?.notes || "").trim();
  }

  function lineNoteRow(line, cols) {
    const open = openLineNotes.has(line.id);
    return `<tr class="line-note-row${open ? " open" : ""}" data-line="${line.id}">
      <td colspan="${cols}"><div class="line-note">
        <textarea data-lk="notes" rows="2" maxlength="2000" placeholder="Комментарий к позиции">${esc(line.notes || "")}</textarea>
      </div></td>
    </tr>`;
  }

  const ORDER_COLS = [
    ["drag", "", 28],
    ["order_type", "Тип заказа", 130],
    ["product", "Продукт", 150],
    ["qty_expr", "Кол-во", 90],
    ["unit", "Ед.", 72],
    ["price", "Цена", 90],
    ["discount", "Скидка %", 80],
    ["order_date", "Дата заказа", 132],
    ["paid", "Оплачено", 90],
    ["payment_date", "Дата оплаты", 132],
    ["unpaid", "Не оплачено", 110],
    ["total", "Итог", 120],
    ["status", "Статус", 140],
    ["actions", "", 156],
  ];

  function payFactOn(section) {
    const box = state.doc?.ui?.pay_fact;
    return !!(box && box[section]);
  }

  function setPayFact(section, on) {
    if (!state.doc) return;
    const ui = ensureUi();
    if (!ui.pay_fact || typeof ui.pay_fact !== "object") ui.pay_fact = {};
    const next = !!on;
    if (!!ui.pay_fact[section] === next) return;
    ui.pay_fact[section] = next;
    if (section === "cash") cashResetFilters();
    markDirty("Факт оплаты");
  }

  function paintPayFact(section) {
    const on = payFactOn(section);
    document.querySelectorAll(`[data-pay-fact="${section}"]`).forEach((el) => {
      el.checked = on;
    });
  }

  function dashDateField() {
    return payFactOn("dashboard") ? "payment_date" : "order_date";
  }

  function rowDateIso(line, dateField) {
    if (dateField === "payment_date" && !isExpenseLine(line)) return dateDay(line.payment_date) || "";
    return dateDay(line.order_date) || "";
  }

  function bindPaginationNavigation() {
    if (document.documentElement.dataset.paginationNavigationBound) return;
    document.documentElement.dataset.paginationNavigationBound = "1";
    document.addEventListener("click", (e) => {
      const toggle = e.target.closest?.("[data-pagination-toggle]");
      if (toggle) {
        e.preventDefault();
        e.stopPropagation();
        const menu = toggle.parentElement?.querySelector("[data-pagination-menu]");
        const shouldOpen = menu?.hidden !== false;
        document.querySelectorAll("[data-pagination-menu]").forEach((item) => { item.hidden = true; item.style.display = "none"; });
        document.querySelectorAll("[data-pagination-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        if (menu && shouldOpen) {
          menu.hidden = false;
          menu.style.display = "grid";
          toggle.setAttribute("aria-expanded", "true");
        }
        return;
      }
      const pageItem = e.target.closest?.("[data-analytics-page], [data-orders-page], [data-cash-page]");
      if (!pageItem) {
        document.querySelectorAll("[data-pagination-menu]").forEach((item) => { item.hidden = true; item.style.display = "none"; });
        document.querySelectorAll("[data-pagination-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        return;
      }
      const analyticsButton = e.target.closest?.("[data-analytics-page]");
      if (analyticsButton && !analyticsButton.disabled) {
        e.preventDefault();
        e.stopPropagation();
        document.querySelectorAll("[data-pagination-menu]").forEach((item) => { item.hidden = true; item.style.display = "none"; });
        document.querySelectorAll("[data-pagination-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        analyticsCurrentPage = Math.max(1, Number(analyticsButton.dataset.analyticsPage) || 1);
        renderAnalytics();
        return;
      }
      const ordersButton = e.target.closest?.("[data-orders-page]");
      if (ordersButton && !ordersButton.disabled) {
        e.preventDefault();
        e.stopPropagation();
        document.querySelectorAll("[data-pagination-menu]").forEach((item) => { item.hidden = true; item.style.display = "none"; });
        document.querySelectorAll("[data-pagination-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        ordersCurrentPage = Math.max(1, Number(ordersButton.dataset.ordersPage) || 1);
        const filtered = filteredOrders();
        ordersAnchorId = filtered[(ordersCurrentPage - 1) * ORDERS_PAGE_SIZE]?.id || "";
        ordersAnchorTop = 12;
        ordersPreservedCard = null;
        ordersPageNavigationPending = true;
        renderOrders();
        return;
      }
      const cashButton = e.target.closest?.("[data-cash-page]");
      if (cashButton && !cashButton.disabled && typeof cashState === "function" && typeof renderCashflow === "function") {
        e.preventDefault();
        e.stopPropagation();
        document.querySelectorAll("[data-pagination-menu]").forEach((item) => { item.hidden = true; item.style.display = "none"; });
        document.querySelectorAll("[data-pagination-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        cashState().tablePage = Math.max(1, Number(cashButton.dataset.cashPage) || 1);
        renderCashflow();
      }
    }, true);
  }

  bindPaginationNavigation();

  function bindPayFact() {
    $("analytics-table")?.addEventListener("click", (e) => {
      const head = e.target.closest?.("[data-analytics-sort]");
      if (!head) return;
      const key = head.dataset.analyticsSort;
      if (analyticsTableSort.key === key) analyticsTableSort.direction *= -1;
      else analyticsTableSort = { key, direction: 1 };
      analyticsCurrentPage = 1;
      renderAnalytics();
    });
    document.addEventListener("change", (e) => {
      const input = e.target?.closest?.("[data-pay-fact]");
      if (!input || !state.doc) return;
      const section = input.dataset.payFact;
      if (!["dashboard", "analytics", "cash", "forecast"].includes(section)) return;
      setPayFact(section, input.checked);
      if (section === "analytics") {
        const field = $("f-date-field");
        if (field) field.value = payFactOn("analytics") ? "payment_date" : "order_date";
      }
      if (section === "dashboard") renderDashboard();
      else if (section === "analytics") renderAnalytics();
      else if (section === "cash") renderCashflow();
      else if (section === "forecast") renderForecast();
    });
  }

  function ensureUi() {
    if (!state.doc.ui || typeof state.doc.ui !== "object") state.doc.ui = { sidebar_collapsed: false, column_widths: {} };
    if (!state.doc.ui.column_widths || typeof state.doc.ui.column_widths !== "object") state.doc.ui.column_widths = {};
    if (!Array.isArray(state.doc.ui.share_fields)) state.doc.ui.share_fields = [];
    return state.doc.ui;
  }

  function colWidth(key, fallback) {
    const w = Number(ensureUi().column_widths[key]);
    const min = key === "drag" ? 24 : key === "actions" ? 140 : 52;
    return Math.max(min, Number.isFinite(w) && w > 0 ? w : fallback);
  }

  function colgroupHtml() {
    return `<colgroup>${ORDER_COLS.map(([key, , w]) => `<col data-col="${key}" style="width:${colWidth(key, w)}px">`).join("")}</colgroup>`;
  }

  function orderHeadHtml(order) {
    const lines = masterLines(order);
    const doneCount = lines.filter((line) => lineCalendarDone(order, line)).length;
    const allDone = lines.length > 0 && doneCount === lines.length;
    const someDone = doneCount > 0 && !allDone;
    const masterTitle = allDone ? "Снять завершение со всех позиций" : "Завершить все позиции";
    const masterCls = allDone ? " is-done" : someDone ? " is-plan" : "";
    return ORDER_COLS.map(([key, label]) => {
      const cal =
        key === "order_date" || key === "payment_date"
          ? `<span class="th-cal" title="Дата всем строкам заказа">
              <input type="date" data-g="${key}" />
            </span>`
          : "";
      const resize = key === "actions" || key === "drag" ? "" : `<span class="col-resizer" data-col="${key}"></span>`;
      const master =
        key === "actions" && lines.length
          ? `<div class="row-actions"><button type="button" class="done-btn${masterCls}" data-act="line-done-all" title="${esc(masterTitle)}" aria-label="${esc(masterTitle)}" aria-pressed="${allDone ? "true" : "false"}">✓</button><span class="head-done-pad" aria-hidden="true"></span></div>`
          : "";
      return `<th data-col="${key}"><span class="th-title">${label}</span>${cal}${master}${resize}</th>`;
    }).join("");
  }

  function bindNavFlyout() {
    const nav = $("nav");
    if (!nav || nav.dataset.flyout) return;
    nav.dataset.flyout = "1";
    const place = (btn, open) => {
      const label = btn.querySelector(".nav-label");
      if (!label) return;
      if (!open || !$("app-shell")?.classList.contains("sidebar-collapsed")) {
        label.classList.remove("is-out");
        label.style.left = "";
        label.style.top = "";
        label.style.height = "";
        return;
      }
      const rect = btn.getBoundingClientRect();
      label.style.left = `${Math.round(rect.right)}px`;
      label.style.top = `${Math.round(rect.top)}px`;
      label.style.height = `${Math.round(rect.height)}px`;
      label.classList.add("is-out");
    };
    nav.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("mouseenter", () => place(btn, true));
      btn.addEventListener("focus", () => place(btn, true));
      btn.addEventListener("mouseleave", () => place(btn, false));
      btn.addEventListener("blur", () => place(btn, false));
    });
  }

  function applySidebar() {
    const shell = $("app-shell");
    if (!shell || !state.doc) return;
    const collapsed = !!ensureUi().sidebar_collapsed;
    shell.classList.toggle("sidebar-collapsed", collapsed);
    bindNavFlyout();
    shell.querySelectorAll(".nav button").forEach((tab) => {
      tab.removeAttribute("title");
      tab.removeAttribute("data-tip");
      tab.setAttribute("data-no-tip", "1");
      if (!collapsed) tab.querySelector(".nav-label")?.classList.remove("is-out");
    });
    const btn = $("btn-toggle-sidebar");
    if (btn) {
      btn.title = collapsed ? "Развернуть панель" : "Свернуть панель";
      btn.setAttribute("aria-label", btn.title);
    }
  }

  function customerTenure(c) {
    const dates = [];
    for (const order of state.doc.orders || []) {
      if (order.customer !== c.name) continue;
      if (order.created_at) dates.push(order.created_at);
      for (const line of order.lines || []) {
        if (line.order_date) dates.push(line.order_date);
      }
    }
    if (!dates.length) return "нет заказов";
    dates.sort();
    const first = new Date(dates[0]);
    if (Number.isNaN(first.getTime())) return "нет заказов";
    const days = Math.max(0, Math.floor((Date.now() - first.getTime()) / 86400000));
    const years = Math.floor(days / 365);
    const months = Math.floor((days % 365) / 30);
    const started = first.toLocaleDateString("ru-RU");
    if (years) return `с ${started} · ${years} г. ${months} мес.`;
    if (months) return `с ${started} · ${months} мес.`;
    return `с ${started} · ${days} дн.`;
  }

  function customerIsBlank(c) {
    return !String(c.organization || "").trim()
      && !String(c.phone || "").trim()
      && !String(c.email || "").trim()
      && !String(c.address || "").trim()
      && !(Number(c.rating) > 0);
  }

  /** Обрывки вроде «Я», «Ян», если в заказах уже есть полное имя. */
  function pruneDraftCustomers() {
    const list = state.doc.customers || [];
    if (!list.length) return;
    const used = new Set();
    for (const order of state.doc.orders || []) {
      const key = catalogNameKey(order.customer);
      if (key) used.add(key);
    }
    const keys = list.map((c) => catalogNameKey(c.name));
    const next = list.filter((c, i) => {
      const key = keys[i];
      if (!key) return false;
      if (used.has(key)) return true;
      if (!customerIsBlank(c)) return true;
      return !keys.some((other, j) => j !== i && other.startsWith(key) && other.length > key.length);
    });
    if (next.length !== list.length) state.doc.customers = next;
  }

  function syncCustomersFromOrders() {
    const list = state.doc.customers || (state.doc.customers = []);
    list.forEach((c) => {
      if (!c.id) c.id = uid();
    });
    (state.doc.orders || []).forEach((order) => {
      const name = String(order.customer || "").trim();
      if (!name) return;
      if (!list.some((c) => catalogNameKey(c.name) === catalogNameKey(name))) {
        list.push({ id: uid(), name, organization: "", phone: "", email: "", address: "", rating: 0 });
      }
    });
    pruneDraftCustomers();
  }

  function starRatingHtml(value) {
    const n = Math.max(0, Math.min(5, Math.round(num(value))));
    return `<div class="star-rating" title="${n ? `${n} из 5` : "без оценки"}">${[5, 4, 3, 2, 1]
      .map((i) => `<button type="button" class="star${i <= n ? " on" : ""}" data-star="${i}" aria-label="${i} из 5">★</button>`)
      .join("")}</div>`;
  }

  function renderCustomers() {
    const box = $("customers-panel");
    if (!box || !state.doc) return;
    syncCustomersFromOrders();
    const list = state.doc.customers || [];
    $("customer-list").innerHTML = unique(list.map((c) => c.name)).map((c) => `<option value="${esc(c)}">`).join("");
    if (!list.length) {
      box.innerHTML = `<div class="empty">Нет заказчиков. Нажмите «+ Заказчик» или укажите имя в заказе.</div>`;
      return;
    }
    box.innerHTML = `<table class="data cust-table"><thead><tr>
        <th>Имя</th><th>Организация</th><th>Телефон</th><th>Почта</th><th>Адрес</th><th>Рейтинг</th><th>Совместная работа</th><th>Заказов</th><th></th>
      </tr></thead><tbody>${list
        .map((c) => {
          const n = (state.doc.orders || []).filter((o) => o.customer === c.name).length;
          return `<tr data-cid="${esc(c.id)}">
            <td><input data-cf="name" value="${esc(c.name || "")}" /></td>
            <td><input data-cf="organization" value="${esc(c.organization || "")}" /></td>
            <td><input data-cf="phone" value="${esc(c.phone || "")}" /></td>
            <td><input data-cf="email" value="${esc(c.email || "")}" /></td>
            <td><input data-cf="address" value="${esc(c.address || "")}" /></td>
            <td>${starRatingHtml(c.rating)}</td>
            <td class="meta">${esc(customerTenure(c))}</td>
            <td>${n}</td>
            <td><button class="btn small" type="button" data-cact="sheet">Сводка</button> <button class="btn small danger" type="button" data-cact="delcust">Удалить</button></td>
          </tr>`;
        })
        .join("")}</tbody></table>`;
  }

  function orderCardBox(orderId) {
    return [...($("orders-list")?.querySelectorAll(":scope > .order-card") || [])].find((el) => el.dataset.order === orderId) || null;
  }

  function orderInView(el) {
    const scroller = document.querySelector(".content");
    if (!el || !scroller) return false;
    const view = scroller.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return box.bottom > view.top + 12 && box.top < view.bottom - 12;
  }

  function revealOrderCard(orderId) {
    const card = orderCardBox(orderId);
    if (!card || orderInView(card)) return;
    const focus = document.activeElement;
    const target = focus && card.contains(focus) ? focus : card;
    target.scrollIntoView({ block: "nearest" });
  }

  /** Если правка сдвинула заказ в текущей сортировке — переставить карточку и догнать её прокруткой. */
  function followEditedOrder(orderId) {
    if (!orderId || state.view !== "orders") return;
    const list = $("orders-list");
    const cards = [...(list?.querySelectorAll(":scope > .order-card") || [])];
    const card = cards.find((el) => el.dataset.order === orderId);
    if (!card) return;
    const nextIndex = filteredOrders().findIndex((o) => o.id === orderId);
    if (nextIndex < 0) return;
    const nextPage = Math.floor(nextIndex / ORDERS_PAGE_SIZE) + 1;
    if (nextPage !== ordersCurrentPage) {
      ordersCurrentPage = nextPage;
      ordersAnchorId = orderId;
      ordersAnchorTop = 12;
      ordersPreservedCard = card;
      ordersPageNavigationPending = true;
      renderOrders();
      return;
    }
    const pageIndex = nextIndex - (ordersCurrentPage - 1) * ORDERS_PAGE_SIZE;
    const curIndex = cards.indexOf(card);
    if (curIndex === pageIndex) return;
    const others = cards.filter((el) => el !== card);
    list.insertBefore(card, others[pageIndex] || null);
    revealOrderCard(orderId);
  }

  function dayCountWord(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return "день";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дня";
    return "дней";
  }

  function lineDoneButton(order, line) {
    if (isFrozenLine(line) || isExpenseLine(line)) return "";
  
    const end = lineCalendarEnd(order, line);
    const today = dayKey(clockToday());
    const closedToday = end === today;
    const done = !!end && end < today;
    const planned = !!end && end > today;
    const ago = done ? dayDiff(parseDay(end), clockToday()) : 0;
    const left = planned ? dayDiff(clockToday(), parseDay(end)) : 0;
  
    const title = closedToday
      ? "Завершена сегодня"
      : done
        ? ago > 30
          ? `Завершена ${calFmtDay(parseDay(end), true)}`
          : `Завершена ${ago} ${dayCountWord(ago)} назад`
        : planned
          ? `До конечной даты ${left} ${dayCountWord(left)}`
          : "Завершить позицию";
  
    const cls = closedToday ? " is-today" : done ? " is-done" : planned ? " is-plan" : "";
    return `<button type="button" class="done-btn${cls}" data-act="line-done" title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${end ? "true" : "false"}">✓</button>`;
  }

  function renderOrders() {
    const ordersList = $("orders-list");
    if (!ordersList) return;
    const ordersContent = document.querySelector(".content");
    const restoreScrollTop = ordersList.children.length ? ordersContent?.scrollTop || 0 : viewScroll.orders || ordersContent?.scrollTop || 0;
    const existingCards = [...ordersList.querySelectorAll(":scope > .order-card")];
    const pageNavigationPending = ordersPageNavigationPending;
    if (!pageNavigationPending && existingCards.length && ordersContent) {
      const activeCard = document.activeElement?.closest?.(".order-card");
      const contentTop = ordersContent.getBoundingClientRect().top;
      const visibleCard = existingCards.find((card) => card.getBoundingClientRect().bottom > contentTop + 12) || existingCards[0];
      const anchorCard = activeCard && ordersList.contains(activeCard) ? activeCard : visibleCard;
      if (anchorCard) {
        ordersAnchorId = anchorCard.dataset.order || ordersAnchorId;
        ordersAnchorTop = anchorCard.getBoundingClientRect().top - contentTop;
      }
    }
    ordersPageNavigationPending = false;
    const ordersPager = $("orders-pagination");
    if (ordersPager) ordersPager.style.marginLeft = "10px";
    ordersList.dataset.renderRevision = String(Number(ordersList.dataset.renderRevision || 0) + 1);
    try {
      const savedSort = localStorage.getItem("finmaster.orders.sort");
      const sortSelect = $("order-sort");
      if (savedSort && sortSelect && [...sortSelect.options].some((option) => option.value === savedSort)) sortSelect.value = savedSort;
      const savedCompact = localStorage.getItem("finmaster.orders.linesCompact");
      if (savedCompact != null) ordersLinesCompact = savedCompact === "true";
    } catch { /* ignore */ }
    const selectedSort = $("order-sort")?.value || "date-desc";
    $("order-sort-menu")?.querySelectorAll("[data-order-sort]").forEach((item) => {
      const active = item.dataset.orderSort === selectedSort;
      item.classList.toggle("active", active);
      item.setAttribute("aria-current", active ? "true" : "false");
    });
    const compactButton = $("btn-orders-lines-compact");
    compactButton?.setAttribute("aria-pressed", ordersLinesCompact ? "true" : "false");
    if (compactButton) {
      compactButton.title = ordersLinesCompact ? "Развернуть позиции заказов" : "Свернуть позиции заказов";
      compactButton.setAttribute("aria-label", compactButton.title);
    }
    closeProductSuggest();
    (state.doc?.orders || []).forEach((order) => syncOrderEndWithPositions(order));
    const editingId = document.activeElement?.closest?.(".order-card")?.dataset.order || "";
    const orders = filteredOrders();
    const anchorIndex = ordersAnchorId ? orders.findIndex((order) => order.id === ordersAnchorId) : -1;
    if (anchorIndex >= 0 && !pageNavigationPending) ordersCurrentPage = Math.floor(anchorIndex / ORDERS_PAGE_SIZE) + 1;
    const pageCount = Math.max(1, Math.ceil(orders.length / ORDERS_PAGE_SIZE));
    ordersCurrentPage = Math.min(Math.max(1, ordersCurrentPage), pageCount);
    const pageOrders = orders.slice((ordersCurrentPage - 1) * ORDERS_PAGE_SIZE, ordersCurrentPage * ORDERS_PAGE_SIZE);
    renderOrderChips();
    updateOrdersSummary(orders);
    const ordersPagination = $("orders-pagination");
    if (ordersPagination) ordersPagination.innerHTML = ordersPaginationHtml(ordersCurrentPage, pageCount, orders.length);
    if (!orders.length) {
      const filtered = state.orderFilter !== "all" || state.search.trim() || lineFilterActive();
      ordersPreservedCard = null;
      ordersAnchorId = "";
      if ($("orders-pagination")) $("orders-pagination").innerHTML = "";
      ordersList.innerHTML = filtered
        ? `<div class="card empty">Под фильтр ничего не подошло. Сбросьте фильтр или поиск.</div>`
        : `<div class="card empty">Нет заказов. Нажмите «+ Заказ», чтобы добавить первый.</div>`;
      return;
    }
    const statusNames = (state.doc.statuses || []).map((s) => s.name);
    const units = state.doc.units || [];
    const types = typeNames();
    const canExpense = typeNames("expense").length > 0;
    const renderOrderCard = (order) => {
        const shown = (order.lines || []).filter((line) => linePasses(order, line));
        const tot = orderTotals({ lines: shown });
        const income = [];
        const expense = [];
        const frozen = [];
        const statusCountsMap = new Map();
        const typeCountsMap = new Map();
        let expenseCount = 0;
        for (const line of shown) {
          const frozenLine = isFrozenLine(line);
          const expenseLine = isExpenseLine(line);
          if (frozenLine) frozen.push(line);
          else if (expenseLine) expense.push(line);
          else income.push(line);
          if (expenseLine) expenseCount += 1;
          const status = String(line.status || "Без статуса");
          const type = String(line.order_type || "Без типа");
          statusCountsMap.set(status, (statusCountsMap.get(status) || 0) + 1);
          typeCountsMap.set(type, (typeCountsMap.get(type) || 0) + 1);
        }
        const statusCounts = [...statusCountsMap];
        const typeCounts = [...typeCountsMap];
        const orderMapAddress = (state.doc?.map_addresses || []).find((item) => (Array.isArray(item.order_ids) ? item.order_ids.map(String) : item.order_id != null ? [String(item.order_id)] : []).includes(String(order.id)) && Number.isFinite(Number(item.lon)) && Number.isFinite(Number(item.lat)));
        const cardLinesCompact = ordersLinesCompactOverrides.has(order.id)
          ? ordersLinesCompactOverrides.get(order.id)
          : ordersLinesCompact;
        const compactBreakdown = (items) => items.map(([name, count]) => `<span>${esc(name)}: <strong>${count}</strong></span>`).join("");
        const ctx = { statusNames, units, types, order };
        return `<article class="order-card${cardLinesCompact ? " lines-compact" : ""}" data-order="${order.id}">
          <div class="order-head">
            <div class="field"><label>Номер заказа</label><input data-k="number" value="${esc(order.number)}" /></div>
            <div class="field"><label>Заказчик</label><input data-k="customer" data-suggest="customer" autocomplete="off" spellcheck="false" value="${esc(order.customer)}" /></div>
            <div class="field"><label>Название заказа</label><input data-k="name" value="${esc(order.name)}" /></div>
            <div class="order-head-actions">
              <button type="button" class="btn icon small" data-act="share" title="Снимок" aria-label="Снимок">▣</button>
              <button type="button" class="btn icon small" data-act="dup" title="Дублировать" aria-label="Дублировать">⧉</button>
              <button type="button" class="btn icon small danger" data-act="del" title="Удалить" aria-label="Удалить">×</button>
            </div>
          </div>
          <div class="order-work">
            <div class="field"><label>Начало работ</label><input data-k="work_start" type="date" value="${esc(dateDay(order.work_start))}" /></div>
            <div class="field"><label>Конец работ</label><input data-k="work_end" type="date" value="${esc(dateDay(order.work_end))}" ${orderPlacedOnCalendar(order) ? "disabled" : ""} title="${esc(orderPlacedOnCalendar(order) ? (orderHasOpenPosition(order) ? "Есть позиция в работе — у заказа нет конечной даты" : "Пока заказ в календаре, конец правится там и не раньше последней позиции") : "")}" /></div>
            <span class="work-pill work-pill-${esc(workStatusMeta(order).id)}">${esc(workStatusMeta(order).label)}</span>
            <button class="btn small" type="button" data-act="work-start-today" title="Поставить начало на сегодня">Начать сегодня</button>
            <button class="btn small" type="button" data-act="work-end-today" ${orderPlacedOnCalendar(order) ? "disabled" : ""} title="${esc(orderPlacedOnCalendar(order) ? "Конечную дату меняют, пока заказа нет в календаре" : "Поставить конец на сегодня")}">Закончить сегодня</button>
            <button class="btn small primary" data-act="payall" title="Допишет оплату до итога. Если дата уже стоит, спросит, менять ли её на сегодня">Оплатить все</button>
            <button class="btn icon small order-lines-toggle" type="button" data-act="toggle-order-lines" title="${cardLinesCompact ? "Развернуть позиции заказа" : "Свернуть позиции заказа"}" aria-label="${cardLinesCompact ? "Развернуть позиции заказа" : "Свернуть позиции заказа"}" aria-pressed="${cardLinesCompact ? "true" : "false"}">${cardLinesCompact ? "▤" : "▥"}</button>
            ${cardLinesCompact ? "" : `<button class="btn icon small order-bulk-toggle" type="button" data-act="toggle-bulk" title="Массовые действия" aria-label="Массовые действия" aria-expanded="${openOrderBulkActions.has(order.id) ? "true" : "false"}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h7m4 0h5M4 12h3m4 0h9M4 18h9m4 0h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="13" cy="6" r="2" fill="var(--card)" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="12" r="2" fill="var(--card)" stroke="currentColor" stroke-width="1.8"/><circle cx="15" cy="18" r="2" fill="var(--card)" stroke="currentColor" stroke-width="1.8"/></svg></button>`}
            ${orderMapAddress ? `<button type="button" class="btn icon small order-map-open" data-act="open-order-map" data-order-id="${esc(order.id)}" title="Открыть заказ на карте" aria-label="Открыть заказ на карте"><svg class="lucide lucide-map" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15"/><path d="M15 6v15"/></svg></button>` : ""}
            <button type="button" class="note-btn ${order.notes ? "has-note" : ""}" data-act="notes" title="Заметки к заказу" aria-label="Заметки к заказу">i</button>
          </div>
          <div class="order-notes">
            <label>Заметки к заказу</label>
            <textarea data-k="notes" rows="3" placeholder="Комментарий, договорённости, детали…">${esc(order.notes || "")}</textarea>
          </div>
          <div class="order-globals" ${!cardLinesCompact && openOrderBulkActions.has(order.id) ? "" : "hidden"}>
            <div class="field"><label>Тип всем строкам</label>
              <select data-g="order_type"><option value="">— не менять —</option>${optionList(typeNames("income"), "")}</select>
            </div>
            <div class="field"><label>Скидка % всем</label>
              <input data-g="discount" type="number" min="0" max="100" step="0.01" placeholder="%" />
            </div>
            <div class="field"><label>Статус всем строкам</label>
              <select data-g="status"><option value="">— не менять —</option>${optionList(statusNames, "")}</select>
            </div>
          </div>
          <div class="order-lines-compact">
            <div class="compact-line-summary">
              <span>Всего: <strong>${shown.length}</strong></span>
              <span>Доходных: <strong>${income.length}</strong></span>
              <span>Расходных: <strong>${expenseCount}</strong></span>
              <span>Заморожено: <strong>${frozen.length}</strong> (доходных: ${frozen.filter((line) => !isExpenseLine(line)).length}, расходных: ${frozen.filter((line) => isExpenseLine(line)).length})</span>
            </div>
            <div class="compact-line-summary"><b>По статусам:</b>${compactBreakdown(statusCounts)}</div>
            <div class="compact-line-summary"><b>По типам:</b>${compactBreakdown(typeCounts)}</div>
            <div class="compact-line-summary">
              <span>Итог: <strong>${esc(money(tot.after))}</strong></span>
              <span>Оплачено: <strong>${esc(money(tot.paid))}</strong></span>
              <span>Долг: <strong>${esc(money(tot.unpaid))}</strong></span>
              <span>Расходы: <strong>${esc(money(tot.cost))}</strong></span>
              <span>Чистыми: <strong>${esc(money(tot.net))}</strong></span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data">
              ${colgroupHtml()}
              <thead>
                <tr>${orderHeadHtml(order)}</tr>
              </thead>
              <tbody>
                ${
                  income.length
                    ? income.map((line) => orderLineRow(line, ctx) + lineNoteRow(line, ORDER_COLS.length)).join("")
                    : `<tr><td colspan="${ORDER_COLS.length}" class="empty-cell">${lineFilterActive() && (order.lines || []).some((line) => !isFrozenLine(line) && !isExpenseLine(line)) ? "Нет позиций под этот фильтр." : frozen.length ? "Все позиции заморожены — они ниже, в отдельном блоке." : expense.length ? "Доходных позиций нет — только расходы. Нажмите «+ Тип заказа»." : "Нет позиций. Нажмите «+ Тип заказа»."}</td></tr>`
                }
              </tbody>
            </table>
          </div>
          ${orderExpensesHtml(expense, tot, { ...ctx, order })}
          ${orderFrozenHtml(frozen, { ...ctx, order })}
          <div class="order-foot">
            <button class="btn small" data-act="addline">+ Тип заказа</button>
            ${canExpense ? `<button class="btn small" data-act="addcost" title="Строка налога или затраты — вычитается из заказа">+ Расход</button>` : ""}
            <div class="totals">${orderTotalsHtml(tot)}</div>
          </div>
        </article>`;

    };
    const list = $("orders-list");
    const preservedCard = ordersPreservedCard && pageOrders.some((order) => order.id === ordersPreservedCard.dataset.order) ? ordersPreservedCard : null;
    ordersPreservedCard = null;
    list.replaceChildren();
    const renderRevision = Number(list.dataset.renderRevision || 0);
    let rendered = 0;
    const renderPage = () => {
      if (list.dataset.renderRevision !== String(renderRevision) || state.view !== "orders" || !state.doc) return;
      let html = "";
      do {
        const order = pageOrders[rendered++];
        if (preservedCard && order.id === preservedCard.dataset.order) {
          if (html) { list.insertAdjacentHTML("beforeend", html); html = ""; }
          const holder = document.createElement("div");
          holder.innerHTML = renderOrderCard(order);
          const freshCard = holder.firstElementChild;
          if (freshCard) {
            preservedCard.className = freshCard.className;
            preservedCard.innerHTML = freshCard.innerHTML;
          }
          list.append(preservedCard);
        } else {
          html += renderOrderCard(order);
        }
      } while (rendered < pageOrders.length);
      if (html) list.insertAdjacentHTML("beforeend", html);

      if (ordersAnchorId && ordersContent) {
        const anchor = orderCardBox(ordersAnchorId);
        if (anchor) {
          const currentTop = anchor.getBoundingClientRect().top - ordersContent.getBoundingClientRect().top;
          ordersContent.scrollTop += currentTop - ordersAnchorTop;
        } else {
          ordersContent.scrollTop = restoreScrollTop;
        }
      } else if (ordersContent) {
        ordersContent.scrollTop = restoreScrollTop;
      }
      if (!ordersAnchorId && pageOrders[0]) {
        ordersAnchorId = pageOrders[0].id;
        const firstCard = orderCardBox(ordersAnchorId);
        if (firstCard && ordersContent) ordersAnchorTop = firstCard.getBoundingClientRect().top - ordersContent.getBoundingClientRect().top;
      }
    };
    renderPage();

  }

  function orderTotalsHtml(tot) {
    const base = `Итог <b>${esc(money(tot.after))}</b> · оплачено <b>${esc(money(tot.paid))}</b> · не оплачено <b>${esc(money(tot.unpaid))}</b>`;
    if (tot.cost <= 0.005) return base;
    return `${base} · расход <b class="cost">−${esc(money(tot.cost))}</b> · чистыми <b>${esc(money(tot.net))}</b>`;
  }

  function orderLineRow(line, { statusNames, units, types, order }) {
    const t = lineTotals(line);
    const oid = order?.id || "";
    const indicatorColor = calendarLineIndicatorColor(order, line);
    const indicatorStatus = workStatusMeta(lineWorkProxy(order, line)).label;
    const calendarIndicator = indicatorColor
      ? `<i class="line-calendar-indicator" data-calendar-line-indicator data-order-id="${esc(oid)}" data-line-id="${esc(line.id)}" style="--line-indicator-color:${esc(indicatorColor)}" title="Состояние в календаре: ${esc(indicatorStatus)}" aria-label="Состояние в календаре: ${esc(indicatorStatus)}"></i>`
      : "";
    const lockQty = calcLockFor(oid, line.id, "qty");
    const lockPrice = calcLockFor(oid, line.id, "price");
    const lockDisc = calcLockFor(oid, line.id, "discount");
    const lockPaid = calcLockFor(oid, line.id, "paid");
    return `<tr data-line="${line.id}" class="line-row${isFrozenLine(line) ? " is-frozen" : ""}" style="--status-color:${esc(statusColor(line.status))}">
      <td class="line-drag" title="Перетащить строку. Правый клик — заморозить"><span></span></td>
      <td><select data-lk="order_type">${optionList(unique([line.order_type, ...types]), line.order_type)}</select></td>
      <td><input data-lk="product" data-suggest="product" autocomplete="off" spellcheck="false" value="${esc(line.product)}" /></td>
      <td class="num">${exprInput(line, "qty_expr", "", lockQty?.reason || "")}</td>
      <td><select data-lk="unit">${optionList(unique([line.unit, ...units]), line.unit)}</select></td>
      <td class="num">${exprInput(line, "price_expr", "", lockPrice?.reason || "")}</td>
      <td class="num">${exprInput(line, "discount_expr", "", lockDisc?.reason || "")}</td>
      <td><input data-lk="order_date" type="date" value="${esc(dateDay(line.order_date))}" /></td>
      <td class="num">${exprInput(line, "paid_expr", "", lockPaid?.reason || "")}</td>
      <td><input data-lk="payment_date" type="date" value="${esc(dateDay(line.payment_date))}" /></td>
      <td class="num computed">${esc(money(t.unpaid))}</td>
      <td class="num computed">${esc(money(t.after))}${beforeDiscountNote(t)}</td>
      <td><div class="line-status-cell"><select data-lk="status">${optionList(unique([line.status, ...statusNames]), line.status)}</select>${calendarIndicator}</div></td>
      <td><div class="row-actions">
        ${lineDoneButton(order, line)}
        <button type="button" class="note-btn ${lineHasNote(line) ? "has-note" : ""}" data-act="linenotes" title="Комментарий к позиции" aria-label="Комментарий к позиции">i</button>
        <button class="btn icon small" data-act="dupline" title="Дублировать строку (Ctrl+Alt+D)">⧉</button>
        <button class="btn icon small danger" data-act="delline" title="Удалить строку">✕</button>
      </div></td>
    </tr>`;
  }

  const TAX_MODES = [
    ["gross", "% от выручки"],
    ["net", "% от выручки − затраты"],
    ["amount", "своя сумма"],
  ];

  function orderCostRow(line, { units, types, order }) {
    const t = lineTotals(line, order);
    const oid = order?.id || "";
    const lockQty = calcLockFor(oid, line.id, "qty");
    const lockPrice = calcLockFor(oid, line.id, "price");
    const lockPercent = calcLockFor(oid, line.id, "percent");
    const calc =
      t.kind === "tax"
        ? `<select data-lk="tax_mode" title="Своя сумма или процент от заказа">${TAX_MODES.map(
            ([id, label]) => `<option value="${id}" ${id === t.mode ? "selected" : ""}>${esc(label)}</option>`
          ).join("")}</select>`
        : `<span class="cost-calc">своя сумма</span>`;
    const amount =
      t.mode === "amount"
        ? `<td class="num">${exprInput(line, "qty_expr", "", lockQty?.reason || "")}</td>
      <td><select data-lk="unit">${optionList(unique([line.unit, ...units]), line.unit)}</select></td>
      <td class="num">${exprInput(line, "price_expr", "", lockPrice?.reason || "")}</td>`
        : `<td class="num" colspan="3">
        <div class="tax-percent">${exprInput(line, "tax_percent_expr", "", lockPercent?.reason || "")}<span class="tax-of">% от ${esc(money(t.base))}</span></div>
      </td>`;
    return `<tr data-line="${line.id}" class="line-row cost-row${isFrozenLine(line) ? " is-frozen" : ""}">
      <td class="line-drag" title="Перетащить строку. Правый клик — заморозить"><span></span></td>
      <td><select data-lk="order_type">${optionList(unique([line.order_type, ...types]), line.order_type)}</select></td>
      <td><span class="cost-kind ${esc(t.kind)}">${esc(kindLabel(t.kind))}</span></td>
      <td><input data-lk="product" data-suggest="product" autocomplete="off" spellcheck="false" value="${esc(line.product)}" placeholder="за что" /></td>
      <td>${calc}</td>
      ${amount}
      <td><input data-lk="order_date" type="date" value="${esc(dateDay(line.order_date))}" /></td>
      <td class="num computed">−${esc(money(t.cost))}</td>
      <td><div class="row-actions">
        <button type="button" class="note-btn ${lineHasNote(line) ? "has-note" : ""}" data-act="linenotes" title="Комментарий к позиции" aria-label="Комментарий к позиции">i</button>
        <button class="btn icon small" data-act="dupline" title="Дублировать строку">⧉</button>
        <button class="btn icon small danger" data-act="delline" title="Удалить строку">✕</button>
      </div></td>
    </tr>`;
  }

  function orderExpensesHtml(expense, tot, ctx) {
    if (!expense.length) return "";
    return `<div class="order-expenses">
      <div class="oe-head"><span class="oe-title">Расходы заказа</span>
        <span class="oe-sum">−${esc(money(tot.cost))} · чистыми ${esc(money(tot.net))}</span>
      </div>
      <div class="table-wrap">
        <table class="data cost-table">
          <thead><tr>
            <th></th><th>Тип</th><th>Вид</th><th>За что</th><th>Расчёт</th><th class="num">Кол-во</th><th>Ед.</th>
            <th class="num">Сумма за ед.</th><th>Дата</th><th class="num">Итог</th><th></th>
          </tr></thead>
          <tbody>${expense.map((line) => orderCostRow(line, ctx) + lineNoteRow(line, 11)).join("")}</tbody>
        </table>
      </div>
    </div>`;
  }

  function orderFrozenHtml(frozen, ctx) {
    if (!frozen.length) return "";
    const open = openFrozenOrders.has(ctx.order?.id);
    const income = frozen.filter((line) => !isExpenseLine(line));
    const expense = frozen.filter((line) => isExpenseLine(line));
    return `<div class="order-frozen${open ? "" : " collapsed"}">
      <button type="button" class="oe-head" data-act="toggle-frozen" aria-expanded="${open ? "true" : "false"}">
        <span class="oe-title"><span class="frozen-ico" aria-hidden="true">▾</span>Замороженные позиции</span>
        <span class="oe-sum">${frozen.length} · не учитываются нигде</span>
      </button>
      <div class="order-frozen-body">
      ${
        income.length
          ? `<div class="table-wrap">
        <table class="data">
          ${colgroupHtml()}
          <thead><tr>${orderHeadHtml()}</tr></thead>
          <tbody>${income.map((line) => orderLineRow(line, ctx) + lineNoteRow(line, ORDER_COLS.length)).join("")}</tbody>
        </table>
      </div>`
          : ""
      }
      ${
        expense.length
          ? `<div class="table-wrap">
        <table class="data cost-table">
          <thead><tr>
            <th></th><th>Тип</th><th>Вид</th><th>За что</th><th>Расчёт</th><th class="num">Кол-во</th><th>Ед.</th>
            <th class="num">Сумма за ед.</th><th>Дата</th><th class="num">Итог</th><th></th>
          </tr></thead>
          <tbody>${expense.map((line) => orderCostRow(line, ctx) + lineNoteRow(line, 11)).join("")}</tbody>
        </table>
      </div>`
          : ""
      }
      </div>
    </div>`;
  }

  function productKind(item) {
    const k = String(item?.kind || "order").toLowerCase();
    return k === "cost" || k === "tax" ? k : "order";
  }

  function productKindOfLine(line) {
    const k = typeKind(line?.order_type);
    if (k === "tax") return "tax";
    if (k === "cost") return "cost";
    return "order";
  }

  function productEntry(item) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const kind = productKind(item);
      return {
        name: String(item.name || "").trim(),
        unit: String(item.unit || "").trim(),
        price: Math.max(0, round2(item.price)),
        kind,
        tax_percent: kind === "tax" ? Math.max(0, round2(item.tax_percent)) : 0,
      };
    }
    return { name: String(item || "").trim(), unit: "", price: 0, kind: "order", tax_percent: 0 };
  }

  function catalogNameKey(name) {
    return String(name || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
  }

  function catalogNameConflict(names, candidate, skipIndex) {
    const key = catalogNameKey(candidate);
    if (!key) return "empty";
    const dup = names.some((name, i) => i !== skipIndex && catalogNameKey(name) === key);
    return dup ? "dup" : "";
  }

  function uniqueCatalogName(names, base) {
    const root = String(base || "").trim() || "Без имени";
    if (!catalogNameConflict(names, root, -1)) return root;
    let n = 2;
    while (catalogNameConflict(names, `${root} ${n}`, -1)) n += 1;
    return `${root} ${n}`;
  }

  function catalogConflictMessage(conflict) {
    if (conflict === "dup") return "Такое имя уже есть в справочнике";
    if (conflict === "empty") return "Имя не может быть пустым";
    return "";
  }

  function setCatalogNameState(input, conflict) {
    input.classList.toggle("invalid", !!conflict);
    input.title = catalogConflictMessage(conflict);
  }

  /** Дубликат и пустое имя не пишутся в модель — можно дописать текст дальше. */
  function tryCatalogName(input, names, index) {
    const conflict = catalogNameConflict(names, input.value, index);
    setCatalogNameState(input, conflict);
    return conflict ? null : input.value;
  }

  function finishCatalogName(input, names, index, saved) {
    const trimmed = String(input.value || "").trim().replace(/\s+/g, " ");
    input.value = trimmed;
    const conflict = catalogNameConflict(names, trimmed, index);
    if (!conflict) {
      setCatalogNameState(input, "");
      return trimmed;
    }
    input.value = saved;
    setCatalogNameState(input, "");
    toast(catalogConflictMessage(conflict));
    return null;
  }

  function catalogNameAttrs(names, name, index) {
    const conflict = catalogNameConflict(names, name, index);
    return conflict ? ` class="invalid" title="${esc(catalogConflictMessage(conflict))}"` : "";
  }

  function normalizeProducts() {
    if (!state.doc) return;
    const units = state.doc.units || [];
    const fallback = units[0] || "шт.";
    const seen = new Set();
    const next = [];
    for (const item of state.doc.products || []) {
      const entry = productEntry(item);
      const key = `${entry.kind}:${catalogNameKey(entry.name)}`;
      if (!entry.name || !catalogNameKey(entry.name) || seen.has(key)) continue;
      seen.add(key);
      next.push({
        name: entry.name,
        unit: entry.unit || fallback,
        price: entry.price,
        kind: entry.kind,
        tax_percent: entry.tax_percent,
      });
    }
    state.doc.products = next;
  }

  function productsOfKind(kind) {
    const want = productKind({ kind });
    return (state.doc.products || []).filter((p) => productKind(p) === want);
  }

  function catalogProductNames(kind = "all") {
    const list = kind === "all" ? state.doc.products || [] : productsOfKind(kind);
    return list.map((p) => productEntry(p).name).filter(Boolean);
  }

  const textSuggest = { input: null, items: [], index: -1, picking: false, kind: "", mode: "browse", selectEl: null };
  const productSuggest = textSuggest;

  function customerSuggestNames() {
    const names = [];
    (state.doc?.customers || []).forEach((c) => {
      const name = String(c?.name || "").trim();
      if (name) names.push(name);
    });
    (state.doc?.orders || []).forEach((o) => {
      const name = String(o?.customer || "").trim();
      if (name) names.push(name);
    });
    return unique(names).sort((a, b) => a.localeCompare(b, "ru", { sensitivity: "base" }));
  }

  function productCatalogKindOf(input) {
    if (!input) return "all";
    if (input.id === "f-product" || input.dataset?.filterField === "product") return "all";
    const tr = input.closest?.("tr[data-line]");
    if (!tr) return "all";
    const typeSel = tr.querySelector?.('[data-lk="order_type"]');
    let typeName = typeSel?.value || "";
    if (!typeName) {
      const id = tr.dataset.line;
      for (const order of state.doc?.orders || []) {
        const line = (order.lines || []).find((l) => l.id === id);
        if (line) {
          typeName = line.order_type;
          break;
        }
      }
    }
    return productKindOfLine({ order_type: typeName });
  }

  function productSuggestNames(forInput) {
    const scope = productCatalogKindOf(forInput);
    const catalog = catalogProductNames(scope);
    const seen = new Set(catalog.map(catalogNameKey));
    const extra = [];
    for (const { line } of allRows()) {
      if (scope !== "all" && productKindOfLine(line) !== scope) continue;
      const name = String(line.product || "").trim();
      const key = catalogNameKey(name);
      if (!name || seen.has(key)) continue;
      seen.add(key);
      extra.push(name);
    }
    return catalog.concat(extra);
  }

  function suggestNames(kind, input) {
    if (kind === "customer") return customerSuggestNames();
    if (kind === "product") return productSuggestNames(input || textSuggest.input);
    return [];
  }

  function suggestItemLabel(item) {
    if (item == null) return "";
    return typeof item === "string" ? item : String(item.label ?? item.value ?? "");
  }

  function suggestItemValue(item) {
    if (item == null) return "";
    return typeof item === "string" ? item : String(item.value ?? "");
  }

  function filterSuggestNames(all, query, mode) {
    const q = String(query || "").trim().toLocaleLowerCase("ru");
    if (mode !== "filter" || !q) return all.slice();
    return all.filter((item) => suggestItemLabel(item).toLocaleLowerCase("ru").includes(q));
  }

  function filterProductSuggest(query) {
    return filterSuggestNames(productSuggestNames(textSuggest.input), query, "filter");
  }

  function suggestBoxEl() {
    return $("text-suggest") || $("product-suggest");
  }

  function textSuggestOpen() {
    const box = suggestBoxEl();
    return !!(box && !box.hidden);
  }

  function productSuggestOpen() {
    return textSuggestOpen();
  }

  function closeTextSuggest() {
    const box = suggestBoxEl();
    if (box) {
      box.hidden = true;
      box.innerHTML = "";
    }
    textSuggest.selectEl?.classList.remove("is-suggest-open");
    textSuggest.input = null;
    textSuggest.selectEl = null;
    textSuggest.items = [];
    textSuggest.index = -1;
    textSuggest.kind = "";
    textSuggest.mode = "browse";
  }

  function closeProductSuggest() {
    closeTextSuggest();
  }

  function positionTextSuggest() {
    const box = suggestBoxEl();
    const input = textSuggest.input || textSuggest.selectEl;
    if (!box || !input || box.hidden) return;
    const r = input.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const spaceAbove = r.top - 8;
    const openUp = spaceBelow < 140 && spaceAbove > spaceBelow;
    const maxH = Math.min(280, Math.max(120, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(r.width, 180);
    let left = Math.round(r.left);
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    box.style.left = `${left}px`;
    box.style.minWidth = `${Math.round(width)}px`;
    box.style.width = `${Math.round(width)}px`;
    box.style.maxHeight = `${Math.round(maxH)}px`;
    if (openUp) {
      box.style.top = "auto";
      box.style.bottom = `${Math.round(window.innerHeight - r.top + 4)}px`;
    } else {
      box.style.bottom = "auto";
      box.style.top = `${Math.round(r.bottom + 4)}px`;
    }
  }

  function positionProductSuggest() {
    positionTextSuggest();
  }

  function renderTextSuggestBox() {
    const box = suggestBoxEl();
    const input = textSuggest.input || textSuggest.selectEl;
    if (!box || !input) return;
    const { items, index } = textSuggest;
    if (!items.length) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.innerHTML = items
      .map((item, i) => {
        const label = suggestItemLabel(item);
        return `<button type="button" role="option" data-i="${i}" class="suggest-item${i === index ? " active" : ""}">${esc(label)}</button>`;
      })
      .join("");
    box.hidden = false;
    positionTextSuggest();
    box.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }

  function renderProductSuggestBox() {
    renderTextSuggestBox();
  }

  function openTextSuggest(input, kind, mode) {
    if (!input || (kind !== "customer" && kind !== "product")) return;
    textSuggest.selectEl?.classList.remove("is-suggest-open");
    textSuggest.selectEl = null;
    const openMode = mode === "filter" ? "filter" : "browse";
    const all = suggestNames(kind, input);
    const items = filterSuggestNames(all, input.value, openMode);
    const q = String(input.value || "").trim();
    const exact = items.findIndex((name) => catalogNameKey(suggestItemLabel(name)) === catalogNameKey(q));
    let index = textSuggest.index;
    if (textSuggest.input !== input || textSuggest.kind !== kind) {
      index = exact >= 0 ? exact : openMode === "filter" && q ? 0 : -1;
    } else {
      if (index >= items.length) index = items.length - 1;
      if (exact >= 0 && (index < 0 || catalogNameKey(suggestItemLabel(items[index]) || "") !== catalogNameKey(q))) index = exact;
    }
    textSuggest.input = input;
    textSuggest.items = items;
    textSuggest.index = index;
    textSuggest.kind = kind;
    textSuggest.mode = openMode;
    renderTextSuggestBox();
  }

  function openSelectSuggest(select) {
    if (!select || select.disabled || select.multiple) return;
    if (textSuggestOpen() && textSuggest.selectEl === select) {
      closeTextSuggest();
      return;
    }
    const items = [...select.options].map((opt) => ({
      value: opt.value,
      label: String(opt.textContent || "").trim() || opt.value,
    }));
    if (!items.length) return;
    textSuggest.input = null;
    textSuggest.selectEl?.classList.remove("is-suggest-open");
    textSuggest.selectEl = select;
    textSuggest.items = items;
    textSuggest.kind = "select";
    textSuggest.mode = "browse";
    const selected = Math.max(
      0,
      items.findIndex((item) => item.value === select.value)
    );
    textSuggest.index = selected;
    select.classList.add("is-suggest-open");
    select.focus({ preventScroll: true });
    renderTextSuggestBox();
  }

  function openProductSuggest(input, mode) {
    openTextSuggest(input, "product", mode || "filter");
  }

  function moveTextSuggest(delta) {
    const n = textSuggest.items.length;
    if (!n) return;
    let i = textSuggest.index;
    if (i < 0) i = delta > 0 ? 0 : n - 1;
    else i = (i + delta + n) % n;
    textSuggest.index = i;
    renderTextSuggestBox();
  }

  function moveProductSuggest(delta) {
    moveTextSuggest(delta);
  }

  function pickTextSuggest(item) {
    if (textSuggest.kind === "select" && textSuggest.selectEl) {
      const sel = textSuggest.selectEl;
      const value = suggestItemValue(item);
      sel.value = value;
      textSuggest.picking = true;
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      textSuggest.picking = false;
      closeTextSuggest();
      return;
    }
    const input = textSuggest.input;
    if (!input || item == null) return;
    const name = suggestItemLabel(item);
    textSuggest.picking = true;
    input.value = name;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    textSuggest.picking = false;
    closeTextSuggest();
  }

  function pickProductSuggest(name) {
    pickTextSuggest(name);
  }

  function suggestKindOf(el) {
    const kind = el?.dataset?.suggest;
    if (kind === "customer" || kind === "product") return kind;
    if (el?.dataset?.lk === "product") return "product";
    if (el?.dataset?.k === "customer") return "customer";
    if (el?.id === "f-customer") return "customer";
    if (el?.id === "f-product") return "product";
    if (el?.dataset?.filterField === "customer") return "customer";
    return "";
  }

  function bindTextSuggestKeys(e) {
    if (e.target?.tagName === "SELECT") {
      const open = textSuggestOpen() && textSuggest.selectEl === e.target;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (open) moveTextSuggest(e.key === "ArrowDown" ? 1 : -1);
        else openSelectSuggest(e.target);
        return true;
      }
      if ((e.key === "Enter" || e.key === " ") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (open && textSuggest.index >= 0) pickTextSuggest(textSuggest.items[textSuggest.index]);
        else openSelectSuggest(e.target);
        return true;
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        closeTextSuggest();
        return true;
      }
      if (e.key === "Tab") closeTextSuggest();
      return false;
    }
    const kind = suggestKindOf(e.target);
    if (!kind) return false;
    const open = textSuggestOpen() && textSuggest.input === e.target;
    if (e.key === "ArrowDown" && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (open) moveTextSuggest(1);
      else openTextSuggest(e.target, kind, "browse");
      return true;
    }
    if (e.key === "ArrowUp" && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (open) moveTextSuggest(-1);
      else openTextSuggest(e.target, kind, "browse");
      return true;
    }
    if (e.key === "Enter" && !e.ctrlKey && !e.altKey && open && textSuggest.index >= 0) {
      e.preventDefault();
      pickTextSuggest(textSuggest.items[textSuggest.index]);
      return true;
    }
    if (e.key === "Escape" && open) {
      e.preventDefault();
      closeTextSuggest();
      return true;
    }
    if (e.key === "Tab") closeTextSuggest();
    return false;
  }

  function catalogProduct(name, kind = "order") {
    const key = catalogNameKey(name);
    if (!key) return null;
    const want = productKind({ kind });
    return (state.doc.products || []).find((x) => productKind(x) === want && catalogNameKey(productEntry(x).name) === key) || null;
  }

  function applyLineUnit(tr, line, unit) {
    if (!unit) return;
    line.unit = unit;
    const sel = tr.querySelector('[data-lk="unit"]');
    if (!sel) return;
    if (![...sel.options].some((opt) => opt.value === unit || opt.textContent === unit)) {
      sel.insertAdjacentHTML("beforeend", `<option selected>${esc(unit)}</option>`);
    }
    sel.value = unit;
  }

  function applyLinePrice(tr, line, price) {
    const n = Math.max(0, round2(price));
    if (!n || num(line.price) > 0) return;
    line.price = n;
    line.price_expr = String(n);
    const inp = tr.querySelector('[data-lk="price_expr"]');
    if (!inp) return;
    inp.value = String(n);
    inp.dataset.expr = String(n);
    inp.dataset.showing = "expr";
    inp.classList.remove("invalid");
  }

  function applyLineTaxPercent(tr, line, percent) {
    const n = Math.max(0, round2(percent));
    if (!n) return;
    line.tax_percent = n;
    line.tax_percent_expr = String(n);
    const inp = tr.querySelector('[data-lk="tax_percent_expr"]');
    if (!inp) return;
    inp.value = String(n);
    inp.dataset.expr = String(n);
    inp.dataset.showing = "expr";
    inp.classList.remove("invalid");
  }

  function applyLineProductDefaults(tr, line) {
    const want = productKindOfLine(line);
    const p = catalogProduct(line.product, want);
    if (!p) return;
    applyLineUnit(tr, line, p.unit);
    applyLinePrice(tr, line, p.price);
    if (want === "tax" && p.tax_percent > 0) applyLineTaxPercent(tr, line, p.tax_percent);
  }

  function ensureProduct(name, unitHint, priceHint, kind = "order", taxPercentHint = 0) {
    const n = String(name || "").trim();
    if (!n) return;
    const want = productKind({ kind });
    const list = state.doc.products || (state.doc.products = []);
    if (list.some((p) => productKind(p) === want && catalogNameKey(p.name) === catalogNameKey(n))) return;
    const fallback = String(unitHint || "").trim() || (state.doc.units || [])[0] || "шт.";
    list.push({
      name: n,
      unit: fallback,
      price: Math.max(0, round2(priceHint)),
      kind: want,
      tax_percent: want === "tax" ? Math.max(0, round2(taxPercentHint)) : 0,
    });
  }

  /** Убрать обрывки вроде «т», «то», «тор», если в заказах уже есть полное имя. */
  function pruneDraftProducts() {
    const list = state.doc.products || [];
    if (list.length < 2) return;
    const used = new Set();
    for (const order of state.doc.orders || []) {
      for (const line of order.lines || []) {
        const key = catalogNameKey(line.product);
        if (key) used.add(`${productKindOfLine(line)}:${key}`);
      }
    }
    const keys = list.map((p) => `${productKind(p)}:${catalogNameKey(p.name)}`);
    const next = list.filter((p, i) => {
      const key = keys[i];
      if (!key.endsWith(":") && !catalogNameKey(p.name)) return false;
      if (!catalogNameKey(p.name)) return false;
      if (used.has(key)) return true;
      const kind = productKind(p);
      const nameKey = catalogNameKey(p.name);
      return !keys.some((other, j) => {
        if (j === i) return false;
        const [ok, on] = other.split(":");
        return ok === kind && on.startsWith(nameKey) && on.length > nameKey.length;
      });
    });
    if (next.length !== list.length) state.doc.products = next;
  }

  function syncProductsFromOrders() {
    const list = state.doc.products || (state.doc.products = []);
    (state.doc.orders || []).forEach((order) => {
      (order.lines || []).forEach((line) => {
        ensureProduct(line.product, line.unit, line.price, productKindOfLine(line), line.tax_percent);
      });
    });
    pruneDraftProducts();
  }

  /** Переименование в справочнике сразу подставляется во все заказы и строки. */
  function renameCatalogValue(field, oldName, nextName) {
    if (!oldName || oldName === nextName) return;
    for (const order of state.doc.orders || []) {
      if (field === "customer" && order.customer === oldName) order.customer = nextName;
      for (const line of order.lines || []) {
        if (line[field] === oldName) line[field] = nextName;
      }
    }
  }

  function catalogFieldUsage(field, name) {
    const key = catalogNameKey(name);
    if (!key) return 0;
    let count = 0;
    for (const order of state.doc?.orders || []) {
      for (const line of order.lines || []) {
        if (catalogNameKey(line[field]) === key) count += 1;
      }
    }
    return count;
  }

  function statusUsage(name) {
    return catalogFieldUsage("status", name);
  }

  function unitUsage(name) {
    let count = catalogFieldUsage("unit", name);
    for (const p of state.doc?.products || []) {
      if (catalogNameKey(p.unit) === catalogNameKey(name)) count += 1;
    }
    return count;
  }

  function orderTypeUsage(name) {
    return catalogFieldUsage("order_type", name);
  }

  function catalogDelBtn(attr, used, label = "поз.") {
    if (used > 0) {
      return `<button class="btn small danger" ${attr} disabled title="Нельзя удалить: используется в ${used} ${label}">Удалить</button>`;
    }
    return `<button class="btn small danger" ${attr} title="Удалить">Удалить</button>`;
  }

  function productTemplateUsage(name, kind = "order") {
    const key = catalogNameKey(name);
    if (!key) return 0;
    const want = productKind({ kind });
    let count = 0;
    for (const order of state.doc?.orders || []) {
      for (const line of order.lines || []) {
        if (productKindOfLine(line) === want && catalogNameKey(line.product) === key) count += 1;
      }
    }
    return count;
  }

  function renameProduct(oldName, nextName, kind = "order") {
    if (!oldName || oldName === nextName) return;
    const want = productKind({ kind });
    for (const order of state.doc.orders || []) {
      for (const line of order.lines || []) {
        if (line.product === oldName && productKindOfLine(line) === want) line.product = nextName;
      }
    }
  }

  function orderNewestStamp(order) {
    let best = "";
    for (const line of order.lines || []) {
      const d = dateDay(line.order_date);
      if (d && d > best) best = d;
    }
    if (best) return best;
    return dateDay(order.created_at) || "";
  }

  function orderCreatedStamp(order) {
    const raw = String(order?.created_at || "").trim();
    if (raw) return raw;
    return orderNewestStamp(order);
  }

  function compareOrders(a, b, sort) {
    if (sort === "date-asc") return orderNewestStamp(a).localeCompare(orderNewestStamp(b));
    if (sort === "created-desc") return orderCreatedStamp(b).localeCompare(orderCreatedStamp(a));
    if (sort === "created-asc") return orderCreatedStamp(a).localeCompare(orderCreatedStamp(b));
    if (sort === "number") return String(a.number || "").localeCompare(String(b.number || ""), "ru", { numeric: true });
    if (sort === "customer") return String(a.customer || "").localeCompare(String(b.customer || ""), "ru");
    if (sort === "amount-desc") return orderTotals(b).after - orderTotals(a).after;
    return orderNewestStamp(b).localeCompare(orderNewestStamp(a));
  }

  function unique(arr) {
    return [...new Set(arr.filter((x) => x != null && String(x).length))];
  }

  function fillFilterSelects() {
    const setSel = (id, values) => {
      const el = $(id);
      const cur = el.value;
      el.innerHTML = `<option value="">Все</option>` + values.map((v) => `<option ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
    };
    setSel("f-status", (state.doc.statuses || []).map((s) => s.name));
    setSel("f-type", typeNames());
    setSel("f-unit", state.doc.units || []);
    $("customer-list").innerHTML = unique((state.doc.orders || []).map((o) => o.customer)).map((c) => `<option value="${esc(c)}">`).join("");
  }

  let comparePeriodSnap = { A: null, B: null };
  let compareClicksBound = false;

  function openCompareMetric(_period, metric) {
    const a = comparePeriodSnap.A;
    const b = comparePeriodSnap.B;
    if (!a || !b) return;
    const labels = { after: "Выручка", paid: "Оплачено", unpaid: "Долг", count: "Позиции", cost: "Расход", net: "Чистыми" };
    const isExpense = (row) => !!row.totals.expense;
    const valueOf = (row) => {
      if (metric === "cost") return isExpense(row) ? Number(row.totals.cost || 0) : 0;
      if (metric === "paid") return isExpense(row) ? 0 : Number(row.totals.paid || 0);
      if (metric === "unpaid") return isExpense(row) ? 0 : Number(row.totals.unpaid || 0);
      if (metric === "net") return isExpense(row) ? -Number(row.totals.cost || 0) : Number(row.totals.after || 0);
      if (metric === "count") return isExpense(row) ? 0 : 1;
      return isExpense(row) ? 0 : Number(row.totals.after || 0);
    };
    const eligible = (row) => metric === "cost" ? isExpense(row)
      : metric === "count" ? !isExpense(row)
      : metric === "net" ? true
      : metric === "after" ? !isExpense(row) && row.totals.after > 0.005
      : metric === "paid" ? !isExpense(row) && row.totals.paid > 0.005
      : !isExpense(row) && row.totals.unpaid > 0.005;
    const keyOf = (row, index) => {
      const line = row.line || {};
      const order = row.order || {};
      return line.id != null
        ? `${order.id || order.number || order.name || "order"}::${line.id}`
        : `${order.id || order.number || order.name || "order"}::${line.product || line.name || "position"}::${index}`;
    };
    const makeMap = (snap) => {
      const map = new Map();
      (snap.rows || []).forEach((row, index) => {
        if (eligible(row)) map.set(keyOf(row, index), row);
      });
      return map;
    };
    const mapA = makeMap(a), mapB = makeMap(b);
    const keys = [...new Set([...mapA.keys(), ...mapB.keys()])];
    const rows = keys.map((key) => ({ a: mapA.get(key) || null, b: mapB.get(key) || null, key }));
    const totalA = rows.reduce((sum, row) => sum + (row.a ? valueOf(row.a) : 0), 0);
    const totalB = rows.reduce((sum, row) => sum + (row.b ? valueOf(row.b) : 0), 0);
    const fmt = (row) => row ? (metric === "count" ? "1" : money(valueOf(row))) : "—";
    const dateOf = (row, snap) => row ? (rowDateIso(row.line, snap.dateField || "order_date") || "—") : "—";
    const orderOf = (row) => row ? insightOrderLabel(row.order) : "—";
    const positionOf = (row) => row ? (row.line.product || row.line.name || "—") : "—";
    const rangeOf = (snap) => [snap.from, snap.to].filter(Boolean).join(" — ") || "весь период";
    const body = rows.length
      ? `<div class="table-wrap insight-table insight-compare-table"><table><thead><tr>
          <th>Заказ</th><th>Позиция</th><th>Дата A</th><th class="num">Период A</th><th>Дата B</th><th class="num">Период B</th><th class="num">Разница</th>
        </tr></thead><tbody>${rows.map(({a: ra,b: rb}) => {
          const ref = ra || rb;
          const av = ra ? valueOf(ra) : null, bv = rb ? valueOf(rb) : null;
          const delta = (bv ?? 0) - (av ?? 0);
          return `<tr><td>${esc(orderOf(ref))}</td><td>${esc(positionOf(ref))}</td><td>${esc(dateOf(ra,a))}</td><td class="num">${esc(fmt(ra))}</td><td>${esc(dateOf(rb,b))}</td><td class="num">${esc(fmt(rb))}</td><td class="num ${delta > 0.005 ? "positive" : delta < -0.005 ? "negative" : ""}">${esc(ra || rb ? money(delta) : "—")}</td></tr>`;
        }).join("")}</tbody></table></div>`
      : `<p class="insight-empty">Нет строк для выбранного показателя в обоих периодах.</p>`;
    const modal = insightModal();
    modal.querySelector(".modal-card").style.setProperty("--tint", "#0f766e");
    $("insight-modal-title").textContent = `${labels[metric] || "Показатель"} · сравнение периодов`;
    $("insight-modal-scope").textContent = `A: ${rangeOf(a)}  ·  B: ${rangeOf(b)}`;
    $("insight-modal-lead").textContent = metric === "count"
      ? `Период A: ${mapA.size} позиций  ·  Период B: ${mapB.size} позиций  ·  Разница: ${mapB.size - mapA.size} позиций`
      : `Период A: ${money(totalA)}  ·  Период B: ${money(totalB)}  ·  Разница: ${money(totalB - totalA)}`;
    setInsightModalBody(body);
    modal.classList.add("open");
  }

  function bindCompareClicks() {
    if (compareClicksBound) return;
    compareClicksBound = true;
    document.addEventListener("click", (e) => {
      const card = e.target.closest?.("[data-period-metric][data-period]");
      if (!card) return;
      openCompareMetric(null, card.dataset.periodMetric);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const card = e.target.closest?.("[data-period-metric][data-period]");
      if (!card) return;
      e.preventDefault();
      openCompareMetric(card.dataset.period, card.dataset.periodMetric);
    });
  }

  const ORDERS_PAGE_SIZE = 15;
  let ordersCurrentPage = 1;
  let ordersAnchorId = "";
  let ordersAnchorTop = 12;
  let ordersPreservedCard = null;
  let ordersPageNavigationPending = false;

  function paginationControlHtml(kind, page, pageCount, align = "center") {
    if (pageCount <= 1) return "";
    const attr = `data-${kind}-page`;
    const button = (target, label, disabled = false) =>
      `<button type="button" class="btn small" ${attr}="${target}" ${disabled ? "disabled" : ""}>${label}</button>`;
    const pageButtons = Array.from({ length: pageCount }, (_, index) => {
      const number = index + 1;
      return `<button type="button" class="btn small${number === page ? " primary" : ""}" ${attr}="${number}" aria-current="${number === page ? "page" : "false"}">${number}</button>`;
    }).join("");
    return `<div class="table-pagination" style="display:flex;align-items:center;justify-content:${align};gap:5px;margin:0;white-space:nowrap">
      ${button(1, "&laquo;", page <= 1)}
      ${button(page - 1, "&lsaquo;", page <= 1)}
      <span style="position:relative;display:inline-flex">
        <button type="button" class="btn small primary" data-pagination-toggle aria-expanded="false" aria-haspopup="true">${page}</button>
        <span data-pagination-menu hidden style="display:none;position:absolute;z-index:1000;top:calc(100% + 6px);left:50%;transform:translateX(-50%);grid-template-columns:repeat(5,minmax(32px,1fr));gap:4px;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--panel, var(--card));box-shadow:0 8px 24px rgba(0,0,0,.24);max-height:240px;overflow:auto">
          ${pageButtons}
        </span>
      </span>
      ${button(page + 1, "&rsaquo;", page >= pageCount)}
      ${button(pageCount, "&raquo;", page >= pageCount)}
    </div>`;
  }

  function ordersPaginationHtml(page, pageCount) {
    return paginationControlHtml("orders", page, pageCount);
  }

  function analyticsPaginationHtml(page, pageCount) {
    return paginationControlHtml("analytics", page, pageCount);
  }

  let analyticsTableSort = { key: "", direction: 1 };
  let analyticsCurrentPage = 1;
  const ANALYTICS_PAGE_SIZE = 100;
  const analyticsTableCollator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

  function analyticsSortValue(row, key, dateField) {
    const { order, line, totals } = row;
    switch (key) {
      case "number": return order.number || "";
      case "customer": return order.customer || "";
      case "name": return order.name || "";
      case "type": return line.order_type || "";
      case "product": return line.product || "";
      case "quantity": return Number(qtyValue(line)) || 0;
      case "total": return totals.expense ? -Number(totals.cost || 0) : Number(totals.after || 0);
      case "paid": return totals.expense ? null : Number(totals.paid || 0);
      case "debt": return totals.expense ? null : Number(totals.unpaid || 0);
      case "date": return rowDateIso(line, dateField) || null;
      case "status": return totals.expense ? kindLabel(totals.kind) : line.status || "";
      default: return "";
    }
  }

  function sortAnalyticsRows(rows, dateField) {
    const { key, direction } = analyticsTableSort;
    if (!key) return rows;
    return [...rows].sort((a, b) => {
      const av = analyticsSortValue(a, key, dateField);
      const bv = analyticsSortValue(b, key, dateField);
      if (av == null || av === "") return bv == null || bv === "" ? 0 : 1;
      if (bv == null || bv === "") return -1;
      const result = typeof av === "number" && typeof bv === "number"
        ? av - bv
        : analyticsTableCollator.compare(String(av), String(bv));
      return result * direction;
    });
  }

  function analyticsSortHead(key, label) {
    const active = analyticsTableSort.key === key;
    const arrow = active ? (analyticsTableSort.direction > 0 ? "▲" : "▼") : "↕";
    return `<th aria-sort="${active ? (analyticsTableSort.direction > 0 ? "ascending" : "descending") : "none"}"><button type="button" class="table-sort${active ? " active" : ""}" data-analytics-sort="${key}"><span>${label}</span><i aria-hidden="true">${arrow}</i></button></th>`;
  }

  function renderAnalytics() {
    paintPayFact("analytics");
    const fieldEl = $("f-date-field");
    if (fieldEl) fieldEl.value = payFactOn("analytics") ? "payment_date" : "order_date";
    fillFilterSelects();
    const rows = analyticsRows();
    const s = summarize(rows);
    const group = $("f-group").value;
    const dateField = fieldEl?.value === "payment_date" ? "payment_date" : "order_date";
    paintTrendLine($("chart-an-line"), rows, group, dateField);

    const a = periodStats($("c-a-from").value, $("c-a-to").value, dateField);
    const b = periodStats($("c-b-from").value, $("c-b-to").value, dateField);
    comparePeriodSnap = { A: a, B: b };
    $("cmp-a").innerHTML = cmpHtml(a, "A");
    $("cmp-b").innerHTML = cmpHtml(b, "B");
    bindCompareClicks();
    const withCost = a.cost > 0.005 || b.cost > 0.005;
    FinCharts.bar($("chart-an-bar"), {
      tinyLabels: true,
      labels: withCost ? ["Выручка", "Оплачено", "Долг", "Расход", "Чистыми", "Позиции"] : ["Выручка", "Оплачено", "Долг", "Позиции"],
      scale: "group",
      formats: withCost ? ["money", "money", "money", "money", "money", "count"] : ["money", "money", "money", "count"],
      legend: [
        { label: "Период A", color: "#0f766e" },
        { label: "Период B", color: "#c9a227" },
      ],
      datasets: [
        { values: withCost ? [a.after, a.paid, a.unpaid, a.cost, a.net, a.count] : [a.after, a.paid, a.unpaid, a.count], color: "#0f766e" },
        { values: withCost ? [b.after, b.paid, b.unpaid, b.cost, b.net, b.count] : [b.after, b.paid, b.unpaid, b.count], color: "#c9a227" },
      ],
      onPick: (index, label, seriesIndex) => {
        const metricByLabel = { "Выручка": "after", "Оплачено": "paid", "Долг": "unpaid", "Расход": "cost", "Чистыми": "net", "Позиции": "count" };
        const metric = metricByLabel[label];
        if (metric) openCompareMetric(seriesIndex === 1 ? "B" : "A", metric);
      },
    });

    const tableRows = sortAnalyticsRows(rows, dateField);
    const analyticsPageCount = Math.max(1, Math.ceil(tableRows.length / ANALYTICS_PAGE_SIZE));
    analyticsCurrentPage = Math.min(analyticsCurrentPage, analyticsPageCount);
    const pageRows = tableRows.slice((analyticsCurrentPage - 1) * ANALYTICS_PAGE_SIZE, analyticsCurrentPage * ANALYTICS_PAGE_SIZE);
    const analyticsPagination = $("analytics-pagination");
    if (analyticsPagination) analyticsPagination.innerHTML = analyticsPaginationHtml(analyticsCurrentPage, analyticsPageCount, rows.length);
    $("analytics-table").innerHTML = rows.length
      ? `<table class="data"><thead><tr>
          ${analyticsSortHead("number", "№")}${analyticsSortHead("customer", "Заказчик")}${analyticsSortHead("name", "Название")}${analyticsSortHead("type", "Тип")}${analyticsSortHead("product", "Продукт")}${analyticsSortHead("quantity", "Кол-во")}
          ${analyticsSortHead("total", "Итог")}${analyticsSortHead("paid", "Оплачено")}${analyticsSortHead("debt", "Долг")}${analyticsSortHead("date", dateField === "payment_date" ? "Дата оплаты" : "Дата")}${analyticsSortHead("status", "Статус")}
        </tr></thead><tbody>${pageRows
          .map(
            ({ order, line, totals }) => `<tr class="${totals.expense ? "is-expense" : ""}">
            <td>${esc(order.number)}</td><td>${esc(order.customer)}</td><td>${esc(order.name)}</td>
            <td>${esc(line.order_type)}</td><td>${esc(line.product)}</td>
            <td class="num">${esc(qtyText(qtyValue(line)))} ${esc(line.unit)}</td>
            <td class="num">${totals.expense ? `−${esc(money(totals.cost))}` : esc(money(totals.after))}</td>
            <td class="num">${totals.expense ? "—" : esc(money(totals.paid))}</td>
            <td class="num">${totals.expense ? "—" : esc(money(totals.unpaid))}</td>
            <td>${esc(rowDateIso(line, dateField))}</td>
            <td>${
              totals.expense
                ? `<span class="pill expense-pill">${esc(kindLabel(totals.kind))}</span>`
                : `<span class="pill" style="background:${statusMeta(line.status).color}">${esc(line.status)}</span>`
            }</td>
          </tr>`
          )
          .join("")}</tbody>
          <tfoot><tr>
            <td colspan="5">Итого</td>
            <td class="num">${rows.length} поз.</td>
            <td class="num">${esc(money(s.after))}</td>
            <td class="num">${esc(money(s.paid))}</td>
            <td class="num">${esc(money(s.unpaid))}</td>
            <td colspan="2">${s.orderCount} зак.</td>
          </tr>${
            s.cost
              ? `<tr><td colspan="5">Расход и чистыми</td>
            <td class="num">${s.costCount} поз.</td>
            <td class="num">−${esc(money(s.cost))}</td>
            <td colspan="2" class="num">чистыми ${esc(money(s.net))}</td>
            <td colspan="2"></td>
          </tr>`
              : ""
          }</tfoot>
          </table>
          <p class="hint">Найдено ${rows.length} позиций, ${s.orderCount} заказов, сумма ${money(s.after)}, долг ${money(s.unpaid)}${
            s.cost ? `, расход ${money(s.cost)}, чистыми ${money(s.net)}` : ""
          }</p>`
      : `<div class="empty">Ничего не найдено — ослабьте фильтры.</div>`;
  }

  function cmpHtml(s, period) {
    return `<div class="kpis" style="grid-template-columns:1fr 1fr;margin:12px 0 0">
      <div class="kpi" data-period-metric="after" data-period="${period}" role="button" tabindex="0"><div class="label">Выручка</div><div class="value" style="font-size:18px">${money(s.after)}</div></div>
      <div class="kpi" data-period-metric="paid" data-period="${period}" role="button" tabindex="0"><div class="label">Оплачено</div><div class="value" style="font-size:18px">${money(s.paid)}</div></div>
      <div class="kpi warn" data-period-metric="unpaid" data-period="${period}" role="button" tabindex="0"><div class="label">Долг</div><div class="value" style="font-size:18px">${money(s.unpaid)}</div></div>
      <div class="kpi" data-period-metric="count" data-period="${period}" role="button" tabindex="0"><div class="label">Позиции / заказы</div><div class="value" style="font-size:18px">${s.count} / ${s.orderCount}</div></div>
      ${
        s.cost
          ? `<div class="kpi cost" data-period-metric="cost" data-period="${period}" role="button" tabindex="0"><div class="label">Расход</div><div class="value" style="font-size:18px">−${money(s.cost)}</div></div>
      <div class="kpi ${s.net >= 0 ? "ok" : "warn"}" data-period-metric="net" data-period="${period}" role="button" tabindex="0"><div class="label">Чистыми</div><div class="value" style="font-size:18px">${money(s.net)}</div></div>`
          : ""
      }
    </div>`;
  }

