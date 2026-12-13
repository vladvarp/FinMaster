  /* ==== Касса: платёжный календарь и дебиторка ==== */

  const DAY_MS = 86400000;
  const CASH_HORIZONS = [14, 30, 60, 90];
  const CASH_BUCKETS = [
    { id: "future", label: "Срок не наступил", color: "#0f766e" },
    { id: "d7", label: "Просрочка 1–7 дней", color: "#f59e0b" },
    { id: "d30", label: "Просрочка 8–30 дней", color: "#f97316" },
    { id: "d60", label: "Просрочка 31–60 дней", color: "#dc2626" },
    { id: "d60p", label: "Просрочка больше 60 дней", color: "#7f1d1d" },
    { id: "nodate", label: "Без даты заказа и оплаты", color: "#64748b" },
  ];
  const CASH_PIE_COLORS = ["#0f766e", "#2563eb", "#c9a227", "#7c3aed", "#0891b2", "#db2777", "#94a3b8"];
  const dayShortFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });
  const dayLongFmt = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short" });

  const CASH_TABLE_PAGE_SIZE = 50;

  function cashPaginationHtml(page, pageCount) {
    if (pageCount <= 1) return "";
    const button = (target, label, disabled = false) =>
      `<button type="button" class="btn small" data-cash-page="${target}" ${disabled ? "disabled" : ""}>${label}</button>`;
    const pageButtons = Array.from({ length: pageCount }, (_, index) => {
      const number = index + 1;
      return `<button type="button" class="btn small${number === page ? " primary" : ""}" data-cash-page="${number}" aria-current="${number === page ? "page" : "false"}">${number}</button>`;
    }).join("");
    return `<div class="table-pagination" style="display:flex;align-items:center;justify-content:flex-end;gap:5px;margin:0 0 0 auto;white-space:nowrap">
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

  function cashState() {
    if (!state.cash) state.cash = { filter: "all", day: "", bucket: "", customer: "", tableSort: { key: "", direction: 1 }, tablePage: 1 };
    if (!state.cash.tableSort) state.cash.tableSort = { key: "", direction: 1 };
    if (!Number.isFinite(Number(state.cash.tablePage))) state.cash.tablePage = 1;
    return state.cash;
  }

  function cashTerms() {
    const v = Number(ensureUi().payment_terms);
    if (!Number.isFinite(v) || v < 0) return 14;
    return Math.min(365, Math.round(v));
  }

  function cashHorizon() {
    const v = Number(ensureUi().cash_horizon);
    return CASH_HORIZONS.includes(v) ? v : 30;
  }

  function dayStart(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function parseDay(iso) {
    if (!iso) return null;
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : dayStart(d);
  }

  function addDays(d, n) {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }

  function dayDiff(from, to) {
    return Math.round((to.getTime() - from.getTime()) / DAY_MS);
  }

  function dayKey(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  let clockOffsetDays = 0;

  function clockNow() {
    const d = new Date();
    const n = Number(clockOffsetDays) || 0;
    if (n) d.setDate(d.getDate() + n);
    return d;
  }

  function clockToday() {
    return dayStart(clockNow());
  }

  function paintClockOffset() {
    const el = $("net-console-cal-day");
    if (!el) return;
    const n = Number(clockOffsetDays) || 0;
    if (!n) {
      el.textContent = "";
      el.removeAttribute("title");
      return;
    }
    el.textContent = clockToday().toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
    el.title = `Тестовая «сегодня»: +${n} дн.`;
  }

  function applyClockOffset(days) {
    clockOffsetDays = Math.max(0, Math.round(Number(days) || 0));
    paintClockOffset();
    if (state.doc) {
      goTimelineToday();
      renderCalendar();
    }
  }

  function keyToDay(key) {
    const [y, m, d] = String(key).split("-").map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function daysWord(n) {
    const abs = Math.abs(Math.round(n)) % 100;
    const tail = abs % 10;
    if (abs > 10 && abs < 20) return "дней";
    if (tail === 1) return "день";
    if (tail >= 2 && tail <= 4) return "дня";
    return "дней";
  }

  function posWord(n) {
    const abs = Math.abs(Math.round(n)) % 100;
    const tail = abs % 10;
    if (abs > 10 && abs < 20) return "позиций";
    if (tail === 1) return "позиция";
    if (tail >= 2 && tail <= 4) return "позиции";
    return "позиций";
  }

  function ordWord(n) {
    const abs = Math.abs(Math.round(n)) % 100;
    const tail = abs % 10;
    if (abs > 10 && abs < 20) return "заказов";
    if (tail === 1) return "заказ";
    if (tail >= 2 && tail <= 4) return "заказа";
    return "заказов";
  }

  function cashCancelled(line) {
    return /отмен|аннул|черн/i.test(line.status || "");
  }

  function cashDue(line, terms) {
    const planned = parseDay(line.payment_date);
    if (planned) return { day: planned, planned: true };
    const ordered = parseDay(line.order_date);
    if (!ordered) return { day: null, planned: false };
    return { day: addDays(ordered, terms), planned: false };
  }

  function cashDiscipline(terms) {
    const acc = new Map();
    let dsoSum = 0;
    let dsoWeight = 0;
    allRows().forEach(({ order, line, totals }) => {
      if (totals.paid <= 0.005) return;
      const ordered = parseDay(line.order_date);
      const paidDay = parseDay(line.payment_date);
      if (!ordered || !paidDay) return;
      const lead = Math.max(0, dayDiff(ordered, paidDay));
      dsoSum += lead * totals.paid;
      dsoWeight += totals.paid;
      const key = String(order.customer || "").trim() || "Без заказчика";
      const cur = acc.get(key) || { delaySum: 0, weight: 0, last: "" };
      cur.delaySum += (lead - terms) * totals.paid;
      cur.weight += totals.paid;
      if ((line.payment_date || "") > cur.last) cur.last = line.payment_date || "";
      acc.set(key, cur);
    });
    const delays = new Map();
    acc.forEach((cur, key) => delays.set(key, { delay: cur.weight ? cur.delaySum / cur.weight : 0, last: cur.last }));
    return { dso: dsoWeight ? dsoSum / dsoWeight : 0, known: dsoWeight > 0, delays };
  }

  function cashData() {
    const terms = cashTerms();
    const today = dayStart(new Date());
    const history = cashDiscipline(terms);
    const items = [];
    let receivable = 0;
    let after = 0;
    let paid = 0;
    let cancelledDebt = 0;
    allRows().forEach(({ order, line, totals }) => {
      after += totals.after;
      paid += totals.paid;
      if (totals.unpaid <= 0.005) return;
      if (cashCancelled(line)) {
        cancelledDebt += totals.unpaid;
        return;
      }
      const customer = String(order.customer || "").trim() || "Без заказчика";
      const due = cashDue(line, terms);
      const delay = Math.round(history.delays.get(customer)?.delay || 0);
      const overdue = due.day ? dayDiff(due.day, today) : null;
      const expected = due.day ? new Date(Math.max(addDays(due.day, Math.max(0, delay)).getTime(), today.getTime())) : null;
      items.push({ order, line, totals, customer, amount: totals.unpaid, due: due.day, planned: due.planned, overdue, expected, delay });
      receivable += totals.unpaid;
    });
    items.sort((a, b) => {
      if (!a.due && !b.due) return b.amount - a.amount;
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due - b.due || b.amount - a.amount;
    });
    return { terms, today, items, receivable, after, paid, cancelledDebt, history };
  }

  function cashSum(items) {
    return items.reduce((acc, it) => acc + it.amount, 0);
  }

  function cashBucketId(item) {
    if (item.overdue === null) return "nodate";
    if (item.overdue <= 0) return "future";
    if (item.overdue <= 7) return "d7";
    if (item.overdue <= 30) return "d30";
    if (item.overdue <= 60) return "d60";
    return "d60p";
  }

  function cashDateText(day) {
    return day ? dayShortFmt.format(day) : "не задан";
  }

  function cashDelayText(delay, known) {
    if (!known) return "нет истории оплат";
    const d = Math.round(delay);
    if (d > 1) return `+${d} ${daysWord(d)} к сроку`;
    if (d < -1) return `${Math.abs(d)} ${daysWord(d)} раньше срока`;
    return "платит в срок";
  }

  let cashRenderRevision = 0;

  function renderCashflow() {
    const renderRevision = ++cashRenderRevision;
    const filters = cashState();
    const filterKey = JSON.stringify([payFactOn("cash"), filters.filter, filters.day, filters.bucket, filters.customer]);
    if (filters.tableFilterKey !== filterKey) {
      filters.tableFilterKey = filterKey;
      filters.tablePage = 1;
    }
    paintPayFact("cash");
    const fact = payFactOn("cash");
    paintCashHorizonLabels(fact);
    paintCashTitles(fact);
    if (fact) {
      renderCashFact();
      return;
    }
    const data = cashData();
    const terms = $("cash-terms");
    if (terms && document.activeElement !== terms) terms.value = data.terms;
    $("cash-horizon").value = String(cashHorizon());
    $("cash-note").textContent =
      data.cancelledDebt > 0.005
        ? `Отменённые и аннулированные позиции на ${money(data.cancelledDebt)} в дебиторку не входят`
        : "В дебиторку входят неоплаченные позиции без отмен и аннулирований";
    renderCashKpi(data);
    scheduleCashVisualStages(renderRevision, [
      () => renderCashForecast(data),
      () => renderCashPie(data),
      () => renderCashCalendar(data),
      () => renderCashAging(data),
      () => renderCashChips(data),
      () => renderCashTable(data),
      () => renderCashDebtors(data),
    ]);
  }

  function renderCashKpi(data) {
    const soon = (n) => data.items.filter((it) => it.expected && dayDiff(data.today, it.expected) <= n);
    const week = soon(7);
    const month = soon(30);
    const overdue = data.items.filter((it) => it.overdue > 0);
    const worst = overdue.reduce((acc, it) => Math.max(acc, it.overdue), 0);
    const dso = Math.round(data.history.dso);
    const collect = data.after ? Math.round((data.paid / data.after) * 100) : 0;
    const orders = new Set(data.items.map((it) => it.order.id)).size;
    $("cash-kpi").innerHTML = `
      <div class="kpi ok">
        <div class="label">Поступит за 7 дней</div>
        <div class="value">${money(cashSum(week))}</div>
        <div class="sub">${week.length} ${posWord(week.length)} · за 30 дней ${money(cashSum(month))}</div>
      </div>
      <div class="kpi ${overdue.length ? "warn" : ""}">
        <div class="label">Просрочено</div>
        <div class="value">${money(cashSum(overdue))}</div>
        <div class="sub">${overdue.length ? `${overdue.length} ${posWord(overdue.length)} · максимум ${worst} ${daysWord(worst)}` : "просрочки нет"}</div>
      </div>
      <div class="kpi">
        <div class="label">Средний срок оплаты</div>
        <div class="value">${data.history.known ? `${dso} ${daysWord(dso)}` : "нет данных"}</div>
        <div class="sub">по договору ${data.terms} ${daysWord(data.terms)}${data.history.known && dso > data.terms ? ` · платят на ${dso - data.terms} ${daysWord(dso - data.terms)} позже` : ""}</div>
      </div>
      <div class="kpi">
        <div class="label">Дебиторка всего</div>
        <div class="value">${money(data.receivable)}</div>
        <div class="sub">${orders} ${ordWord(orders)} · собираемость ${collect}%</div>
      </div>
    `;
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

  let cashChartSnap = null;

  function openCashChartPoint(index, seriesIndex) {
    const snap = cashChartSnap;
    if (!snap || !snap.marks[index]) return;
    const mark = snap.marks[index];
    let items;
    let title;
    let seriesLabel;
    let cutoff;
    if (snap.mode === "forecast") {
      cutoff = addDays(snap.data.today, mark);
      const expected = seriesIndex === 1;
      seriesLabel = expected ? "С учётом платёжной дисциплины" : "Если платят в срок";
      items = snap.data.items.filter((item) => {
        const date = expected ? item.expected : item.due;
        return date && dayDiff(snap.data.today, date) <= mark;
      });
      title = `${seriesLabel} · ${mark === 0 ? "сегодня" : dayLongFmt.format(cutoff)}`;
    } else {
      cutoff = addDays(snap.data.today, -mark);
      items = snap.data.items.filter((item) => item.due >= snap.start && item.due <= cutoff);
      seriesLabel = "Фактически поступило";
      title = `${seriesLabel} · ${mark === 0 ? "сегодня" : dayLongFmt.format(cutoff)}`;
    }
    const total = cashSum(items);
    const body = items.length
      ? `<div class="table-wrap insight-table"><table><thead><tr><th>Заказчик</th><th>Заказ</th><th>Позиция</th><th>Срок</th><th>Ожидаемая дата</th><th class="num">Сумма</th></tr></thead><tbody>${items.slice().sort((a,b)=>a.due-b.due).map((item) => `<tr><td>${esc(item.customer)}</td><td>${esc(item.order.number || item.order.name || "—")}</td><td>${esc(item.line.product || "без продукта")}</td><td>${esc(cashDateText(item.due))}</td><td>${esc(cashDateText(item.expected))}</td><td class="num">${esc(money(item.amount))}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="insight-empty">Для этой точки нет позиций в выбранной группе.</p>`;
    const modal = insightModal();
    modal.querySelector(".modal-card").style.setProperty("--tint", seriesIndex === 1 ? "#c9a227" : "#0f766e");
    $("insight-modal-title").textContent = title;
    $("insight-modal-scope").textContent = snap.mode === "forecast"
      ? "Накопительный прогноз дебиторки · сумма неоплаченных позиций к выбранной дате"
      : `Фактические оплаты · последние ${snap.horizon} дней`;
    $("insight-modal-lead").textContent = `${items.length} позиций · ${money(total)}`;
    setInsightModalBody(body);
    modal.classList.add("open");
  }

  function renderCashForecast(data) {
    const horizon = cashHorizon();
    const step = horizon <= 30 ? 1 : 7;
    const marks = [];
    for (let i = 0; i <= horizon; i += step) marks.push(i);
    if (marks[marks.length - 1] !== horizon) marks.push(horizon);
    const labels = marks.map((i) => (i === 0 ? "сегодня" : dayShortFmt.format(addDays(data.today, i))));
    const plan = marks.map((i) => cashSum(data.items.filter((it) => it.due && dayDiff(data.today, it.due) <= i)));
    const real = marks.map((i) => cashSum(data.items.filter((it) => it.expected && dayDiff(data.today, it.expected) <= i)));
    cashChartSnap = { mode: "forecast", data, marks, labels, plan, real, horizon };
    FinCharts.line($("chart-cash-line"), {
      labels,
      datasets: [
        { values: plan, color: "#0f766e", label: "Если платят в срок", fill: true },
        { values: real, color: "#c9a227", label: "С учётом дисциплины", dashed: true },
      ],
      onPick: (index, label, seriesIndex) => openCashChartPoint(index, seriesIndex),
    });
  }

  function renderCashPie(data) {
    const map = new Map();
    data.items.forEach((it) => map.set(it.customer, (map.get(it.customer) || 0) + it.amount));
    const sorted = [...map.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 6).map(([label, value], i) => ({ label, value, color: CASH_PIE_COLORS[i] }));
    const rest = sorted.slice(6).reduce((acc, [, value]) => acc + value, 0);
    if (rest > 0.005) top.push({ label: "Прочие", value: rest, color: CASH_PIE_COLORS[6] });
    FinCharts.doughnut($("chart-cash-pie"), top);
  }

  function cashDayRow({ key, title, note, items, tone }) {
    const sum = cashSum(items);
    const names = unique(items.map((it) => it.customer)).slice(0, 3).join(", ");
    const active = cashState().day === key ? " active" : "";
    return `<button type="button" class="cash-day${tone ? ` ${tone}` : ""}${active}" data-cash-day="${esc(key)}">
      <span class="cash-day-main"><b>${esc(title)}</b><small>${esc(note)}${names ? ` · ${esc(names)}` : ""}</small></span>
      <span class="cash-day-sum">${esc(money(sum))}<small>${items.length} ${posWord(items.length)}</small></span>
    </button>`;
  }

  function renderCashCalendar(data) {
    const horizon = cashHorizon();
    const days = new Map();
    const overdue = [];
    const later = [];
    const nodate = [];
    data.items.forEach((it) => {
      if (!it.due) {
        nodate.push(it);
        return;
      }
      const diff = dayDiff(data.today, it.due);
      if (diff < 0) {
        overdue.push(it);
        return;
      }
      if (diff > horizon) {
        later.push(it);
        return;
      }
      const key = dayKey(it.due);
      if (!days.has(key)) days.set(key, { day: it.due, items: [] });
      days.get(key).items.push(it);
    });
    const rows = [];
    if (overdue.length) {
      const worst = overdue.reduce((acc, it) => Math.max(acc, it.overdue), 0);
      rows.push(cashDayRow({ key: "overdue", title: "Просрочено", note: `до ${worst} ${daysWord(worst)} задержки`, items: overdue, tone: "bad" }));
    }
    [...days.values()]
      .sort((a, b) => a.day - b.day)
      .forEach((g) => {
        const diff = dayDiff(data.today, g.day);
        const note = diff === 0 ? "сегодня" : diff === 1 ? "завтра" : `через ${diff} ${daysWord(diff)}`;
        rows.push(cashDayRow({ key: dayKey(g.day), title: dayLongFmt.format(g.day), note, items: g.items, tone: diff <= 3 ? "soon" : "" }));
      });
    if (later.length) rows.push(cashDayRow({ key: "later", title: `Дальше ${horizon} ${daysWord(horizon)}`, note: "за горизонтом прогноза", items: later, tone: "" }));
    if (nodate.length) rows.push(cashDayRow({ key: "nodate", title: "Срок не определён", note: "нет даты заказа и оплаты", items: nodate, tone: "" }));
    $("cash-calendar").innerHTML = rows.length
      ? `<div class="cash-days">${rows.join("")}</div>`
      : `<div class="empty">Долгов нет — платёжный календарь пуст.</div>`;
  }

  function renderCashAging(data) {
    const f = cashState();
    const groups = CASH_BUCKETS.map((b) => {
      const items = data.items.filter((it) => cashBucketId(it) === b.id);
      return { ...b, items, sum: cashSum(items) };
    });
    const total = data.receivable;
    if (total <= 0.005) {
      $("cash-aging").innerHTML = `<div class="empty">Вся дебиторка закрыта — старение считать не от чего.</div>`;
      return;
    }
    const stack = groups
      .filter((g) => g.sum > 0.005)
      .map((g) => `<span class="aging-seg" style="flex:${g.sum};background:${g.color}" title="${esc(g.label)}: ${esc(money(g.sum))}"></span>`)
      .join("");
    const rows = groups
      .map(
        (g) => `<button type="button" class="aging-row${f.bucket === g.id ? " active" : ""}${g.sum > 0.005 ? "" : " dim"}" data-cash-bucket="${g.id}">
          <i style="background:${g.color}"></i>
          <span class="aging-label">${esc(g.label)}</span>
          <span class="aging-share">${Math.round((g.sum / total) * 100)}%</span>
          <span class="aging-sum">${esc(money(g.sum))}</span>
        </button>`
      )
      .join("");
    const bad = groups.filter((g) => g.id === "d60" || g.id === "d60p").reduce((acc, g) => acc + g.sum, 0);
    const badShare = Math.round((bad / total) * 100);
    $("cash-aging").innerHTML = `<div class="aging-stack">${stack}</div><div class="aging-rows">${rows}</div>
      <p class="hint aging-hint">Безнадёжная зона (просрочка больше 30 дней): ${money(bad)} — ${badShare}% дебиторки.${badShare >= 20 ? " Портфель требует работы с должниками." : ""}</p>`;
  }

  const CASH_FACT_BUCKETS = [
    { id: "early", label: "Раньше срока", color: "#0f766e" },
    { id: "ontime", label: "В срок", color: "#059669" },
    { id: "d7", label: "Позже на 1–7 дней", color: "#f59e0b" },
    { id: "d30", label: "Позже на 8–30 дней", color: "#f97316" },
    { id: "d60", label: "Позже на 31–60 дней", color: "#dc2626" },
    { id: "d60p", label: "Позже больше 60 дней", color: "#7f1d1d" },
    { id: "nodue", label: "Нет даты заказа", color: "#64748b" },
  ];

  function cashFactBucket(item, terms) {
    if (item.lead == null) return "nodue";
    const late = item.lead - terms;
    if (late < -1) return "early";
    if (late <= 1) return "ontime";
    if (late <= 7) return "d7";
    if (late <= 30) return "d30";
    if (late <= 60) return "d60";
    return "d60p";
  }

  function cashFactData() {
    const terms = cashTerms();
    const today = dayStart(new Date());
    const history = cashDiscipline(terms);
    const items = [];
    allRows().forEach(({ order, line, totals }) => {
      if (totals.expense || totals.paid <= 0.005) return;
      const paidDay = parseDay(line.payment_date);
      if (!paidDay) return;
      const ordered = parseDay(line.order_date);
      const customer = String(order.customer || "").trim() || "Без заказчика";
      items.push({
        order,
        line,
        totals,
        customer,
        amount: totals.paid,
        due: paidDay,
        lead: ordered ? Math.max(0, dayDiff(ordered, paidDay)) : null,
      });
    });
    items.sort((a, b) => b.due - a.due || b.amount - a.amount);
    return { terms, today, items, received: cashSum(items), history };
  }

  function cashFactVisible(data) {
    const f = cashState();
    const horizon = cashHorizon();
    return data.items.filter((it) => {
      if (f.customer && it.customer !== f.customer) return false;
      if (f.bucket && cashFactBucket(it, data.terms) !== f.bucket) return false;
      const ago = dayDiff(it.due, data.today);
      const ahead = dayDiff(data.today, it.due);
      if (f.day === "earlier" && !(ago > horizon)) return false;
      if (f.day === "ahead" && !(ahead > horizon)) return false;
      if (f.day && f.day !== "earlier" && f.day !== "ahead" && dayKey(it.due) !== f.day) return false;
      if (f.filter === "week" && !(ago >= 0 && ago <= 7)) return false;
      if (f.filter === "earlier" && !(ago > horizon)) return false;
      if (f.filter === "ahead" && !(ahead > horizon)) return false;
      return true;
    });
  }

  function cashFactLateText(item, terms) {
    if (item.lead == null) return "нет даты заказа";
    const late = Math.round(item.lead - terms);
    if (late > 1) return `позже на ${late} ${daysWord(late)}`;
    if (late < -1) return `раньше на ${Math.abs(late)} ${daysWord(late)}`;
    return "в срок";
  }

  function paintCashHorizonLabels(fact) {
    const sel = $("cash-horizon");
    if (!sel) return;
    [...sel.options].forEach((opt) => {
      opt.textContent = fact ? `Факт за ${opt.value} дней` : `Прогноз на ${opt.value} дней`;
    });
  }

  function paintCashTitles(fact) {
    const set = (id, text) => {
      const el = $(id);
      if (el) el.textContent = text;
    };
    set("cash-line-title", fact ? "Поступления по факту" : "Прогноз поступлений");
    set("cash-line-sub", fact ? "накопительно за горизонт, по дате оплаты" : "накопительно: по сроку оплаты и с учётом платёжной дисциплины заказчиков");
    set("cash-pie-title", fact ? "Кто заплатил" : "Долг по заказчикам");
    set("cash-cal-sub", fact ? "дни, когда деньги уже пришли" : "нажмите день, чтобы отфильтровать реестр");
    set("cash-aging-title", fact ? "Когда платили относительно срока" : "Старение дебиторки");
    set("cash-table-title", fact ? "Реестр оплат" : "Реестр дебиторки");
    set("cash-table-sub", fact ? "только позиции с суммой и датой оплаты" : "оплата одной кнопкой, напоминание — в буфер обмена");
    set("cash-debtors-title", fact ? "Кто платил" : "Кто должен");
    set("cash-debtors-sub", fact ? "сумма оплат и средняя задержка относительно срока" : "дисциплина — средняя задержка оплаты относительно срока");
  }

  function renderCashFactChart(data) {
    const horizon = cashHorizon();
    const step = horizon <= 30 ? 1 : 7;
    const marks = [];
    for (let ago = horizon; ago >= 0; ago -= step) marks.push(ago);
    if (marks[marks.length - 1] !== 0) marks.push(0);
    const start = addDays(data.today, -horizon);
    const labels = marks.map((ago) => (ago === 0 ? "сегодня" : dayShortFmt.format(addDays(data.today, -ago))));
    const values = marks.map((ago) => cashSum(data.items.filter((it) => it.due >= start && it.due <= addDays(data.today, -ago))));
    cashChartSnap = { mode: "fact", data, marks, labels, values, horizon, start };
    FinCharts.line($("chart-cash-line"), {
      labels,
      datasets: [{ values, color: "#0f766e", label: "Поступило", fill: true }],
      onPick: (index) => openCashChartPoint(index, 0),
    });
  }

  function renderCashFactCalendar(data) {
    const horizon = cashHorizon();
    const days = new Map();
    const earlier = [];
    const ahead = [];
    data.items.forEach((it) => {
      const ago = dayDiff(it.due, data.today);
      const future = dayDiff(data.today, it.due);
      if (ago > horizon) {
        earlier.push(it);
        return;
      }
      if (future > horizon) {
        ahead.push(it);
        return;
      }
      const key = dayKey(it.due);
      if (!days.has(key)) days.set(key, { day: it.due, items: [] });
      days.get(key).items.push(it);
    });
    const rows = [];
    if (earlier.length) rows.push(cashDayRow({ key: "earlier", title: "Раньше", note: `дальше ${horizon} ${daysWord(horizon)} назад`, items: earlier, tone: "" }));
    [...days.values()]
      .sort((a, b) => a.day - b.day)
      .forEach((g) => {
        const ago = dayDiff(g.day, data.today);
        const note = ago === 0 ? "сегодня" : ago > 0 ? `${ago} ${daysWord(ago)} назад` : `через ${dayDiff(data.today, g.day)} ${daysWord(dayDiff(data.today, g.day))}`;
        rows.push(cashDayRow({ key: dayKey(g.day), title: dayLongFmt.format(g.day), note, items: g.items, tone: ago === 0 ? "soon" : "" }));
      });
    if (ahead.length) rows.push(cashDayRow({ key: "ahead", title: "Позже", note: "дата оплаты ещё впереди", items: ahead, tone: "" }));
    $("cash-calendar").innerHTML = rows.length
      ? `<div class="cash-days">${rows.join("")}</div>`
      : `<div class="empty">Оплат с датой пока нет.</div>`;
  }

  function renderCashFactAging(data) {
    const f = cashState();
    const groups = CASH_FACT_BUCKETS.map((b) => {
      const items = data.items.filter((it) => cashFactBucket(it, data.terms) === b.id);
      return { ...b, items, sum: cashSum(items) };
    });
    const total = data.received;
    if (total <= 0.005) {
      $("cash-aging").innerHTML = `<div class="empty">Нет оплат с датой — сравнивать со сроком нечего.</div>`;
      return;
    }
    const stack = groups
      .filter((g) => g.sum > 0.005)
      .map((g) => `<span class="aging-seg" style="flex:${g.sum};background:${g.color}" title="${esc(g.label)}: ${esc(money(g.sum))}"></span>`)
      .join("");
    const rows = groups
      .map(
        (g) => `<button type="button" class="aging-row${f.bucket === g.id ? " active" : ""}${g.sum > 0.005 ? "" : " dim"}" data-cash-bucket="${g.id}">
          <i style="background:${g.color}"></i>
          <span class="aging-label">${esc(g.label)}</span>
          <span class="aging-share">${Math.round((g.sum / total) * 100)}%</span>
          <span class="aging-sum">${esc(money(g.sum))}</span>
        </button>`
      )
      .join("");
    $("cash-aging").innerHTML = `<div class="aging-stack">${stack}</div><div class="aging-rows">${rows}</div>
      <p class="hint aging-hint">Срок здесь — дата заказа плюс ${data.terms} ${daysWord(data.terms)}. Клик по корзине фильтрует реестр оплат.</p>`;
  }

  function renderCashFactChips(data) {
    const f = cashState();
    const horizon = cashHorizon();
    const counts = {
      all: data.items.length,
      week: data.items.filter((it) => {
        const ago = dayDiff(it.due, data.today);
        return ago >= 0 && ago <= 7;
      }).length,
      earlier: data.items.filter((it) => dayDiff(it.due, data.today) > horizon).length,
      ahead: data.items.filter((it) => dayDiff(data.today, it.due) > horizon).length,
    };
    const chip = (id, label) =>
      `<button type="button" class="chip ${f.filter === id ? "active" : ""}" data-cash-filter="${id}">${label}<span class="chip-count">${counts[id]}</span></button>`;
    let html = chip("all", "Все") + chip("week", "7 дней") + chip("earlier", "Раньше") + chip("ahead", "Позже");
    if (f.day) html += `<button type="button" class="chip active" data-cash-clear="day" title="Убрать фильтр">День: ${esc(cashDayLabel(f.day))} ✕</button>`;
    if (f.bucket) {
      const bucket = CASH_FACT_BUCKETS.find((b) => b.id === f.bucket);
      html += `<button type="button" class="chip active" data-cash-clear="bucket" title="Убрать фильтр">${esc(bucket?.label || f.bucket)} ✕</button>`;
    }
    if (f.customer) html += `<button type="button" class="chip active" data-cash-clear="customer" title="Убрать фильтр">${esc(f.customer)} ✕</button>`;
    const rows = cashFactVisible(data);
    const pageCount = Math.max(1, Math.ceil(rows.length / CASH_TABLE_PAGE_SIZE));
    const page = Math.min(Math.max(1, Number(cashState().tablePage) || 1), pageCount);
    cashState().tablePage = page;
    html += cashPaginationHtml(page, pageCount, rows.length);
    $("cash-chips").innerHTML = html;
  }

  function renderCashFactTable(data) {
    const rows = cashFactVisible(data);
    const pageCount = Math.max(1, Math.ceil(rows.length / CASH_TABLE_PAGE_SIZE));
    const page = Math.min(Math.max(1, Number(cashState().tablePage) || 1), pageCount);
    cashState().tablePage = page;
    const pageRows = rows.slice((page - 1) * CASH_TABLE_PAGE_SIZE, page * CASH_TABLE_PAGE_SIZE);
    if (!rows.length) {
      $("cash-table").innerHTML = `<div class="empty">Под выбранный фильтр нет оплат.</div>`;
      return;
    }
    const body = pageRows
      .map((it) => {
        const bucket = CASH_FACT_BUCKETS.find((b) => b.id === cashFactBucket(it, data.terms));
        return `<tr data-cash-line="${esc(it.line.id)}" data-cash-order="${esc(it.order.id)}" data-cash-customer="${esc(it.customer)}">
          <td><button type="button" class="link-btn" data-cash-act="customer">${esc(it.customer)}</button></td>
          <td>${esc(it.order.number || "—")}${it.order.name ? `<small class="cash-sub">${esc(it.order.name)}</small>` : ""}</td>
          <td>${esc(it.line.product || "без продукта")}<small class="cash-sub">${esc(qtyText(qtyValue(it.line)))} ${esc(it.line.unit || "")}</small></td>
          <td class="num">${esc(money(it.amount))}</td>
          <td>${esc(cashDateText(it.due))}</td>
          <td><span class="pill" style="background:${bucket?.color || "#64748b"}">${esc(cashFactLateText(it, data.terms))}</span></td>
          <td><span class="pill" style="background:${statusMeta(it.line.status).color}">${esc(it.line.status)}</span></td>
          <td class="cash-acts"><button class="btn small" type="button" data-cash-act="open">Заказ</button></td>
        </tr>`;
      })
      .join("");
    $("cash-table").innerHTML = `<table class="data cash-table"><thead><tr>
        <th>Заказчик</th><th>Заказ</th><th>Позиция</th><th class="num">Оплачено</th><th>Дата оплаты</th><th>От срока</th><th>Статус</th><th></th>
      </tr></thead><tbody>${body}</tbody>
      <tfoot><tr>
        <td colspan="3">Итого ${rows.length} ${posWord(rows.length)}</td>
        <td class="num">${esc(money(cashSum(rows)))}</td>
        <td colspan="4"></td>
      </tr></tfoot></table>`;
  }

  function renderCashFactPayers(data) {
    const map = new Map();
    data.items.forEach((it) => {
      const cur = map.get(it.customer) || { paid: 0, count: 0, orders: new Set(), last: null, leadSum: 0, leadN: 0 };
      cur.paid += it.amount;
      cur.count += 1;
      cur.orders.add(it.order.id);
      if (!cur.last || it.due > cur.last) cur.last = it.due;
      if (it.lead != null) {
        cur.leadSum += it.lead;
        cur.leadN += 1;
      }
      map.set(it.customer, cur);
    });
    const list = [...map.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.paid - a.paid);
    if (!list.length) {
      $("cash-debtors").innerHTML = `<div class="empty">Оплат с датой пока нет.</div>`;
      return;
    }
    const body = list
      .map((c) => {
        const avg = c.leadN ? Math.round(c.leadSum / c.leadN - data.terms) : null;
        const delay = avg == null ? "нет даты заказа" : cashDelayText(avg, true);
        return `<tr data-cash-customer="${esc(c.name)}">
          <td><button type="button" class="link-btn" data-cash-dact="filter">${esc(c.name)}</button></td>
          <td class="num">${esc(money(c.paid))}</td>
          <td class="num">${c.count} / ${c.orders.size}</td>
          <td>${esc(cashDateText(c.last))}</td>
          <td>${esc(delay)}</td>
        </tr>`;
      })
      .join("");
    $("cash-debtors").innerHTML = `<table class="data cash-table"><thead><tr>
        <th>Заказчик</th><th class="num">Оплачено</th><th class="num">Поз. / зак.</th><th>Последняя оплата</th><th>От срока</th>
      </tr></thead><tbody>${body}</tbody></table>`;
  }

  function cashFactSummary(data) {
    const week = data.items.filter((it) => {
      const ago = dayDiff(it.due, data.today);
      return ago >= 0 && ago <= 7;
    });
    const month = data.items.filter((it) => {
      const ago = dayDiff(it.due, data.today);
      return ago >= 0 && ago <= 30;
    });
    const dso = Math.round(data.history.dso);
    const out = [
      `Касса по факту оплаты — ${state.doc.title || "отчёт"}`,
      `На дату: ${dayLongFmt.format(data.today)}`,
      "",
      `Поступило с датой оплаты: ${money(data.received)} (${data.items.length} ${posWord(data.items.length)})`,
      `За 7 дней: ${money(cashSum(week))}, за 30 дней: ${money(cashSum(month))}`,
      `Средний срок от заказа до оплаты: ${data.history.known ? `${dso} ${daysWord(dso)}` : "нет данных"}`,
      "",
      "Как платили относительно срока:",
    ];
    CASH_FACT_BUCKETS.forEach((b) => {
      const sum = cashSum(data.items.filter((it) => cashFactBucket(it, data.terms) === b.id));
      if (sum > 0.005) out.push(`  • ${b.label}: ${money(sum)}`);
    });
    return out.join("\n");
  }

  function scheduleCashVisualStages(revision, stages) {
    let stageIndex = 0;
    const renderNextStage = () => {
      if (revision !== cashRenderRevision || state.view !== "cashflow") return;
      stages[stageIndex++]();
      if (stageIndex < stages.length) requestAnimationFrame(renderNextStage);
    };
    requestAnimationFrame(renderNextStage);
  }
  function renderCashFact() {
    const data = cashFactData();
    const terms = $("cash-terms");
    if (terms && document.activeElement !== terms) terms.value = data.terms;
    $("cash-horizon").value = String(cashHorizon());
    $("cash-note").textContent = "В этом режиме только деньги с заполненной датой оплаты. Долги и кнопка «Оплата» вернутся, если выключить тумблер.";
    const week = data.items.filter((it) => {
      const ago = dayDiff(it.due, data.today);
      return ago >= 0 && ago <= 7;
    });
    const month = data.items.filter((it) => {
      const ago = dayDiff(it.due, data.today);
      return ago >= 0 && ago <= 30;
    });
    const dso = Math.round(data.history.dso);
    $("cash-kpi").innerHTML = `
      <div class="kpi ok">
        <div class="label">Поступило за 7 дней</div>
        <div class="value">${money(cashSum(week))}</div>
        <div class="sub">${week.length} ${posWord(week.length)} · за 30 дней ${money(cashSum(month))}</div>
      </div>
      <div class="kpi">
        <div class="label">Поступило за 30 дней</div>
        <div class="value">${money(cashSum(month))}</div>
        <div class="sub">${month.length} ${posWord(month.length)}</div>
      </div>
      <div class="kpi">
        <div class="label">Средний срок оплаты</div>
        <div class="value">${data.history.known ? `${dso} ${daysWord(dso)}` : "нет данных"}</div>
        <div class="sub">от даты заказа до даты оплаты</div>
      </div>
      <div class="kpi">
        <div class="label">Всего с датой оплаты</div>
        <div class="value">${money(data.received)}</div>
        <div class="sub">${data.items.length} ${posWord(data.items.length)}</div>
      </div>
    `;
    scheduleCashVisualStages(cashRenderRevision, [
      () => renderCashFactChart(data),
      () => renderCashPie(data),
      () => renderCashFactCalendar(data),
      () => renderCashFactAging(data),
      () => renderCashFactChips(data),
      () => renderCashFactTable(data),
      () => renderCashFactPayers(data),
    ]);
  }

  function cashDayLabel(key) {
    if (key === "overdue") return "просрочка";
    if (key === "nodate") return "без срока";
    if (key === "later") return "за горизонтом";
    if (key === "earlier") return "раньше";
    if (key === "ahead") return "позже";
    const day = keyToDay(key);
    return day ? dayShortFmt.format(day) : key;
  }

  function cashVisible(data) {
    const f = cashState();
    const horizon = cashHorizon();
    return data.items.filter((it) => {
      if (f.customer && it.customer !== f.customer) return false;
      if (f.bucket && cashBucketId(it) !== f.bucket) return false;
      if (f.day === "overdue" && !(it.overdue > 0)) return false;
      if (f.day === "nodate" && it.due) return false;
      if (f.day === "later" && !(it.due && dayDiff(data.today, it.due) > horizon)) return false;
      if (f.day && !["overdue", "nodate", "later"].includes(f.day) && (!it.due || dayKey(it.due) !== f.day)) return false;
      if (f.filter === "overdue" && !(it.overdue > 0)) return false;
      if (f.filter === "week" && !(it.due && dayDiff(data.today, it.due) <= 7)) return false;
      if (f.filter === "nodate" && it.due) return false;
      return true;
    });
  }

  function renderCashChips(data) {
    const f = cashState();
    const counts = {
      all: data.items.length,
      overdue: data.items.filter((it) => it.overdue > 0).length,
      week: data.items.filter((it) => it.due && dayDiff(data.today, it.due) <= 7).length,
      nodate: data.items.filter((it) => !it.due).length,
    };
    const chip = (id, label) =>
      `<button type="button" class="chip ${f.filter === id ? "active" : ""}" data-cash-filter="${id}">${label}<span class="chip-count">${counts[id]}</span></button>`;
    let html = chip("all", "Все") + chip("overdue", "Просрочено") + chip("week", "Срок ≤ 7 дней") + chip("nodate", "Без срока");
    if (f.day) html += `<button type="button" class="chip active" data-cash-clear="day" title="Убрать фильтр">День: ${esc(cashDayLabel(f.day))} ✕</button>`;
    if (f.bucket) {
      const bucket = CASH_BUCKETS.find((b) => b.id === f.bucket);
      html += `<button type="button" class="chip active" data-cash-clear="bucket" title="Убрать фильтр">${esc(bucket?.label || f.bucket)} ✕</button>`;
    }
    if (f.customer) html += `<button type="button" class="chip active" data-cash-clear="customer" title="Убрать фильтр">${esc(f.customer)} ✕</button>`;
    const rows = cashVisible(data);
    const pageCount = Math.max(1, Math.ceil(rows.length / CASH_TABLE_PAGE_SIZE));
    const page = Math.min(Math.max(1, Number(cashState().tablePage) || 1), pageCount);
    cashState().tablePage = page;
    html += cashPaginationHtml(page, pageCount, rows.length);
    $("cash-chips").innerHTML = html;
  }

  const cashTableCollator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

  function cashSortValue(item, key) {
    switch (key) {
      case "customer": return item.customer || "";
      case "order": return item.order.number || "";
      case "product": return item.line.product || "";
      case "debt": return Number(item.amount || 0);
      case "due": return item.due ? item.due.getTime() : null;
      case "overdue": return item.overdue == null ? null : Number(item.overdue);
      case "expected": return item.expected ? item.expected.getTime() : null;
      case "status": return item.line.status || "";
      default: return "";
    }
  }

  function sortCashRows(rows) {
    const { key, direction } = cashState().tableSort;
    if (!key) return rows;
    return [...rows].sort((a, b) => {
      const av = cashSortValue(a, key);
      const bv = cashSortValue(b, key);
      if (av == null) return bv == null ? 0 : 1;
      if (bv == null) return -1;
      const result = typeof av === "number" && typeof bv === "number"
        ? av - bv
        : cashTableCollator.compare(String(av), String(bv));
      return result * direction;
    });
  }

  function cashSortHead(key, label, numeric = false) {
    const sort = cashState().tableSort;
    const active = sort.key === key;
    const arrow = active ? (sort.direction > 0 ? "▲" : "▼") : "↕";
    return `<th class="${numeric ? "num" : ""}" aria-sort="${active ? (sort.direction > 0 ? "ascending" : "descending") : "none"}"><button type="button" class="table-sort${active ? " active" : ""}" data-cash-sort="${key}"><span>${label}</span><i aria-hidden="true">${arrow}</i></button></th>`;
  }

  function renderCashTable(data) {
    const rows = sortCashRows(cashVisible(data));
    const pageCount = Math.max(1, Math.ceil(rows.length / CASH_TABLE_PAGE_SIZE));
    const page = Math.min(Math.max(1, Number(cashState().tablePage) || 1), pageCount);
    cashState().tablePage = page;
    const pageRows = rows.slice((page - 1) * CASH_TABLE_PAGE_SIZE, page * CASH_TABLE_PAGE_SIZE);
    if (!rows.length) {
      $("cash-table").innerHTML = `<div class="empty">Под выбранный фильтр нет позиций.</div>`;
      return;
    }
    const body = pageRows
      .map((it) => {
        const bucket = CASH_BUCKETS.find((b) => b.id === cashBucketId(it));
        const overdueText = it.overdue === null ? "—" : it.overdue > 0 ? `${it.overdue} ${daysWord(it.overdue)}` : `в запасе ${Math.abs(it.overdue)} ${daysWord(it.overdue)}`;
        const dueHint = it.planned ? "дата оплаты указана в позиции" : `дата заказа + ${data.terms} ${daysWord(data.terms)}`;
        return `<tr data-cash-line="${esc(it.line.id)}" data-cash-order="${esc(it.order.id)}" data-cash-customer="${esc(it.customer)}">
          <td><button type="button" class="link-btn" data-cash-act="customer">${esc(it.customer)}</button></td>
          <td>${esc(it.order.number || "—")}${it.order.name ? `<small class="cash-sub">${esc(it.order.name)}</small>` : ""}</td>
          <td>${esc(it.line.product || "без продукта")}<small class="cash-sub">${esc(qtyText(qtyValue(it.line)))} ${esc(it.line.unit || "")}</small></td>
          <td class="num">${esc(money(it.amount))}<small class="cash-sub">из ${esc(money(it.totals.after))}</small></td>
          <td title="${esc(dueHint)}">${esc(cashDateText(it.due))}</td>
          <td><span class="pill" style="background:${bucket?.color || "#64748b"}">${esc(overdueText)}</span></td>
          <td>${it.expected ? esc(cashDateText(it.expected)) : "—"}${it.delay > 1 ? `<small class="cash-sub">клиент платит +${it.delay} ${daysWord(it.delay)}</small>` : ""}</td>
          <td><span class="pill" style="background:${statusMeta(it.line.status).color}">${esc(it.line.status)}</span></td>
          <td class="cash-acts">
            <button class="btn small" type="button" data-cash-act="open">Заказ</button>
            <button class="btn small" type="button" data-cash-act="remind">Напомнить</button>
            <button class="btn small primary" type="button" data-cash-act="pay">Оплата</button>
          </td>
        </tr>`;
      })
      .join("");
    $("cash-table").innerHTML = `<table class="data cash-table"><thead><tr>
        ${cashSortHead("customer", "Заказчик")}${cashSortHead("order", "Заказ")}${cashSortHead("product", "Позиция")}${cashSortHead("debt", "Долг", true)}${cashSortHead("due", "Срок оплаты")}${cashSortHead("overdue", "Просрочка")}${cashSortHead("expected", "Прогноз оплаты")}${cashSortHead("status", "Статус")}<th></th>
      </tr></thead><tbody>${body}</tbody>
      <tfoot><tr>
        <td colspan="3">Итого ${rows.length} ${posWord(rows.length)}</td>
        <td class="num">${esc(money(cashSum(rows)))}</td>
        <td colspan="5"></td>
      </tr></tfoot></table>`;
  }

  function renderCashDebtors(data) {
    const map = new Map();
    data.items.forEach((it) => {
      const cur = map.get(it.customer) || { debt: 0, overdue: 0, count: 0, orders: new Set(), worst: 0, next: null };
      cur.debt += it.amount;
      cur.count += 1;
      cur.orders.add(it.order.id);
      if (it.overdue > 0) {
        cur.overdue += it.amount;
        cur.worst = Math.max(cur.worst, it.overdue);
      }
      if (it.due && (!cur.next || it.due < cur.next)) cur.next = it.due;
      map.set(it.customer, cur);
    });
    const list = [...map.entries()]
      .map(([name, v]) => {
        const hist = data.history.delays.get(name);
        return { name, ...v, delay: hist?.delay || 0, known: !!hist, last: hist?.last || "" };
      })
      .sort((a, b) => b.overdue - a.overdue || b.debt - a.debt);
    if (!list.length) {
      $("cash-debtors").innerHTML = `<div class="empty">Должников нет — все позиции оплачены.</div>`;
      return;
    }
    const body = list
      .map(
        (c) => `<tr data-cash-customer="${esc(c.name)}">
          <td><button type="button" class="link-btn" data-cash-dact="filter">${esc(c.name)}</button></td>
          <td class="num">${esc(money(c.debt))}</td>
          <td class="num">${c.overdue > 0.005 ? `<b class="cash-bad">${esc(money(c.overdue))}</b><small class="cash-sub">до ${c.worst} ${daysWord(c.worst)}</small>` : "—"}</td>
          <td class="num">${c.count} / ${c.orders.size}</td>
          <td>${esc(cashDateText(c.next))}</td>
          <td>${esc(cashDelayText(c.delay, c.known))}</td>
          <td>${c.last ? esc(c.last.slice(0, 10)) : "—"}</td>
          <td class="cash-acts"><button class="btn small" type="button" data-cash-dact="remind">Напомнить</button></td>
        </tr>`
      )
      .join("");
    $("cash-debtors").innerHTML = `<table class="data cash-table"><thead><tr>
        <th>Заказчик</th><th class="num">Долг</th><th class="num">Просрочено</th><th class="num">Поз. / зак.</th><th>Ближайший срок</th><th>Дисциплина</th><th>Последняя оплата</th><th></th>
      </tr></thead><tbody>${body}</tbody></table>`;
  }

  function cashReminderText(customer, items, data) {
    const total = cashSum(items);
    const out = [`Здравствуйте, ${customer}!`, "", `Напоминаем об оплате по ${items.length > 1 ? "заказам" : "заказу"}:`];
    const byOrder = new Map();
    items.forEach((it) => {
      if (!byOrder.has(it.order.id)) byOrder.set(it.order.id, { order: it.order, items: [] });
      byOrder.get(it.order.id).items.push(it);
    });
    byOrder.forEach(({ order, items: lines }) => {
      const sum = cashSum(lines);
      const due = lines.reduce((acc, it) => (it.due && (!acc || it.due < acc) ? it.due : acc), null);
      const worst = lines.reduce((acc, it) => Math.max(acc, it.overdue || 0), 0);
      const dueText = due ? ` · срок оплаты ${cashDateText(due)}${worst > 0 ? `, просрочка ${worst} ${daysWord(worst)}` : ""}` : "";
      out.push("", `Заказ ${order.number || ""}${order.name ? ` «${order.name}»` : ""} — остаток ${money(sum)}${dueText}`);
      lines.forEach((it) => {
        out.push(`  • ${it.line.product || "позиция"} — ${qtyText(qtyValue(it.line))} ${it.line.unit || ""}: ${money(it.amount)}`.replace(/\s+:/, ":"));
      });
    });
    out.push("", `Итого к оплате: ${money(total)}`);
    if (data.terms) out.push(`Срок оплаты по договорённости — ${data.terms} ${daysWord(data.terms)} от даты заказа.`);
    return out.join("\n");
  }

  function cashSummaryText(data) {
    const soon = (n) => cashSum(data.items.filter((it) => it.expected && dayDiff(data.today, it.expected) <= n));
    const overdue = data.items.filter((it) => it.overdue > 0);
    const dso = Math.round(data.history.dso);
    const out = [
      `Касса и дебиторка — ${state.doc.title || "отчёт"}`,
      `На дату: ${dayLongFmt.format(data.today)}`,
      "",
      `Дебиторка: ${money(data.receivable)} (${data.items.length} ${posWord(data.items.length)} в ${new Set(data.items.map((it) => it.order.id)).size} ${ordWord(new Set(data.items.map((it) => it.order.id)).size)})`,
      `Просрочено: ${money(cashSum(overdue))} (${overdue.length} ${posWord(overdue.length)})`,
      `Ожидается за 7 дней: ${money(soon(7))}, за 30 дней: ${money(soon(30))}`,
      `Средний срок оплаты: ${data.history.known ? `${dso} ${daysWord(dso)}` : "нет данных"} (по договору ${data.terms} ${daysWord(data.terms)})`,
      "",
      "Старение дебиторки:",
    ];
    CASH_BUCKETS.forEach((b) => {
      const sum = cashSum(data.items.filter((it) => cashBucketId(it) === b.id));
      if (sum > 0.005) out.push(`  • ${b.label}: ${money(sum)}`);
    });
    const byCustomer = new Map();
    data.items.forEach((it) => byCustomer.set(it.customer, (byCustomer.get(it.customer) || 0) + it.amount));
    const top = [...byCustomer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (top.length) {
      out.push("", "Крупнейшие должники:");
      top.forEach(([name, sum], i) => out.push(`  ${i + 1}. ${name} — ${money(sum)}`));
    }
    return out.join("\n");
  }

  async function cashCopy(text, okMessage) {
    try {
      if (state.desktop) await apiPost("/api/clipboard-text", { text });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else throw new Error("clipboard");
      toast(okMessage);
    } catch {
      toast("Не удалось скопировать текст");
    }
  }

  function cashResetFilters() {
    const f = cashState();
    f.filter = "all";
    f.day = "";
    f.bucket = "";
    f.customer = "";
  }

  function cashMarkPaid(item) {
    historyCommit();
    const line = item.line;
    line.paid = item.totals.after;
    line.paid_expr = String(item.totals.after);
    if (!line.payment_date) line.payment_date = nowLocal();
    applyPaidIfCovered(line);
    markDirty();
    renderCashflow();
    undoToast(`Оплата ${money(item.amount)} по заказу ${item.order.number || ""}`.trim());
  }

  function onCashTableClick(e) {
    const btn = e.target.closest("[data-cash-act]");
    if (!btn) return;
    const tr = btn.closest("tr[data-cash-line]");
    if (!tr) return;
    const data = payFactOn("cash") ? cashFactData() : cashData();
    const item = data.items.find((it) => it.line.id === tr.dataset.cashLine);
    if (!item) return;
    const act = btn.dataset.cashAct;
    if (act === "open") {
      gotoOrder(item.order.id);
      return;
    }
    if (act === "customer") {
      const f = cashState();
      f.customer = f.customer === item.customer ? "" : item.customer;
      renderCashflow();
      return;
    }
    if (act === "remind") {
      const items = data.items.filter((it) => it.order.id === item.order.id);
      cashCopy(cashReminderText(item.customer, items, data), "Напоминание по заказу скопировано");
      return;
    }
    if (act === "pay") cashMarkPaid(item);
  }

  function onCashDebtorsClick(e) {
    const btn = e.target.closest("[data-cash-dact]");
    if (!btn) return;
    const tr = btn.closest("tr[data-cash-customer]");
    if (!tr) return;
    const customer = tr.dataset.cashCustomer;
    if (btn.dataset.cashDact === "filter") {
      const f = cashState();
      f.customer = f.customer === customer ? "" : customer;
      renderCashflow();
      return;
    }
    const data = cashData();
    const items = data.items.filter((it) => it.customer === customer);
    if (!items.length) return;
    cashCopy(cashReminderText(customer, items, data), `Напоминание для ${customer} скопировано`);
  }

  function bindCashflow() {
    $("cash-terms")?.addEventListener("change", (e) => {
      if (!state.doc) return;
      const v = Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0)));
      e.target.value = v;
      if (cashTerms() === v) return;
      ensureUi().payment_terms = v;
      markDirty();
      renderCashflow();
    });
    $("cash-horizon")?.addEventListener("change", (e) => {
      if (!state.doc) return;
      const v = Number(e.target.value) || 30;
      ensureUi().cash_horizon = CASH_HORIZONS.includes(v) ? v : 30;
      markDirty();
      renderCashflow();
    });
    $("cash-copy")?.addEventListener("click", () => {
      if (!state.doc) return;
      if (payFactOn("cash")) cashCopy(cashFactSummary(cashFactData()), "Сводка по оплатам скопирована");
      else cashCopy(cashSummaryText(cashData()), "Сводка по кассе скопирована");
    });
    $("cash-calendar")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cash-day]");
      if (!btn) return;
      const f = cashState();
      f.day = f.day === btn.dataset.cashDay ? "" : btn.dataset.cashDay;
      renderCashflow();
    });
    $("cash-aging")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cash-bucket]");
      if (!btn) return;
      const f = cashState();
      f.bucket = f.bucket === btn.dataset.cashBucket ? "" : btn.dataset.cashBucket;
      renderCashflow();
    });
    $("cash-chips")?.addEventListener("click", (e) => {
      const f = cashState();
      const filter = e.target.closest("[data-cash-filter]");
      if (filter) {
        f.filter = filter.dataset.cashFilter;
        renderCashflow();
        return;
      }
      const clear = e.target.closest("[data-cash-clear]");
      if (!clear) return;
      f[clear.dataset.cashClear] = "";
      renderCashflow();
    });
    $("cash-table")?.addEventListener("click", (e) => {
      const head = e.target.closest?.("[data-cash-sort]");
      if (!head) return;
      const sort = cashState().tableSort;
      const key = head.dataset.cashSort;
      if (sort.key === key) sort.direction *= -1;
      else cashState().tableSort = { key, direction: 1 };
      cashState().tablePage = 1;
      renderCashflow();
    });
    $("cash-table")?.addEventListener("click", onCashTableClick);
    $("cash-debtors")?.addEventListener("click", onCashDebtorsClick);
  }

