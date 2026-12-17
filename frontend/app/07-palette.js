  /* ==== Командная палитра ==== */
  const palette = { items: [], index: 0, drag: null };
  const ASSISTANT_KEY = "finmaster.assistant";
  const ASSISTANT_MIN_W = 540;
  const ASSISTANT_MIN_H = 280;

  function paletteCommands() {
    const items = [
      { group: "Разделы", ico: "⌂", title: "Дашборд", sub: "KPI, инсайты и графики", run: () => setView("dashboard") },
      { group: "Разделы", ico: "☰", title: "Заказы", sub: "таблицы заказов и позиций", run: () => setView("orders") },
      { group: "Разделы", ico: "◷", title: "Аналитика", sub: "фильтры, сравнение периодов", run: () => setView("analytics") },
      { group: "Разделы", ico: "₽", title: "Касса", sub: "долги, сроки оплат и дебиторка", keys: "касса платежи просрочка", run: () => setView("cashflow") },
      { group: "Разделы", ico: "↗", title: "Прогнозирование", sub: "выручка и прибыль на месяцы и годы", run: () => setView("forecast") },
      { group: "Разделы", ico: "▦", title: "Календарь", sub: "без фильтра", keys: "календарь работ", run: () => openCalendarView("", "all") },
      { group: "Разделы", ico: "∑", title: "Калькулятор", sub: "схемы из заказов, операторов и формул", run: () => setView("calculator") },
      { group: "Разделы", ico: "▣", title: "Презентация", sub: "инфографика из блоков и схем", run: () => setView("presentation") },
      { group: "Разделы", ico: "✣", title: "Облако заказов", sub: "живая карта заказов и позиций", run: () => setView("cloud") },
      { group: "Разделы", ico: "◈", title: "Хранилище", sub: "личный учёт денег и копилки", run: () => setView("vault") },
      { group: "Разделы", ico: "◉", title: "Заказчики", sub: "контакты и рейтинг", run: () => setView("customers") },
      { group: "Разделы", ico: "⌖", title: "Карта", sub: "адреса заказов и заказчиков, личные метки и маршруты", keys: "карта адреса метки маршрут 2гис", run: () => setView("map") },
      { group: "Разделы", ico: "⚙", title: "Справочники", sub: "статусы, единицы, продукты", run: () => setView("catalogs") },
      { group: "Мини-приложения", ico: "▦", title: "Классический калькулятор", sub: "отдельное плавающее окно", keys: "калькулятор обычный классический мини приложение", run: openTypescriptCalculator },
      { group: "Мини-приложения", ico: "💱", title: "Курсы валют", sub: "актуальные справочные курсы, избранное и конвертер", keys: "валюты валюта курс обменник конвертер доллар евро фунт крона", run: openCurrencyRates },
      { group: "Мини-приложения", ico: "✎", title: "Заметки", sub: "быстрые записи с автосохранением", keys: "заметки записи текст", run: () => openSimpleMiniApp("notes-tasks", "Заметки", "✎") },
      { group: "Мини-приложения", ico: "⇄", title: "Сравнение текста", sub: "поиск добавленных и удалённых строк", keys: "сравнить текст diff различия версии документы", run: () => openSimpleMiniApp("text-compare", "Сравнение текста", "⇄") },

      { group: "Действия", ico: "⚗", title: "Генератор тестовых отчётов", searchOnly: true, sub: "создать синтетический .fmaster с настраиваемыми данными", keys: "тестирование генератор тестовый отчёт нагрузка", run: () => { const api = window.pywebview?.api; if (api?.test_report_open) api.test_report_open(); else toast("Окно генератора недоступно в текущем режиме запуска"); } },
      {
        group: "Действия",
        ico: "+",
        title: "Новый заказ",
        sub: "добавить пустой заказ",
        run: () => {
          state.doc.orders.push(emptyOrder());
          markDirty();
          state.orderFilter = "all";
          setView("orders");
          const last = state.doc.orders[state.doc.orders.length - 1];
          requestAnimationFrame(() => flashOrder(last.id));
        },
      },
      { group: "Карта", ico: "▤", title: "Адреса заказов", sub: "группы адресов заказов", keys: "карта адреса заказов", run: () => { setView("map"); document.querySelector('[data-map-tab="orders"]')?.click(); } },
      { group: "Карта", ico: "♙", title: "Адреса заказчиков", sub: "сохранённые адреса клиентов", keys: "карта адреса заказчиков", run: () => { setView("map"); document.querySelector('[data-map-tab="customers"]')?.click(); } },
      { group: "Карта", ico: "⌖", title: "Мои адреса", sub: "личные метки и папки", keys: "карта мои адреса метки папки", run: () => { setView("map"); document.querySelector('[data-map-tab="addresses"]')?.click(); } },
      { group: "Карта", ico: "⇄", title: "Построение маршрута", sub: "выбор начальной и конечной точки", keys: "карта маршрут построить путь", run: () => { setView("map"); requestAnimationFrame(() => $("map-route-from-picker")?.querySelector(".map-combo-trigger")?.focus()); } },
      { group: "Карта", ico: "↗", title: "Сохранённые маршруты", sub: "список маршрутов и папки", keys: "карта сохранённые маршруты путь", run: () => { setView("map"); requestAnimationFrame(() => $("map-saved-routes")?.scrollIntoView({ block: "nearest" })); } },

      { group: "Действия", ico: "⤓", title: "Сохранить отчёт", right: "Ctrl+S", run: () => save() },
      {
        group: "Действия",
        ico: "▯",
        title: remote.enabled ? "Телефон: показать QR-код" : "Управление с телефона",
        sub: "работать с отчётом со смартфона",
        run: () => $("btn-remote")?.click(),
      },
      {
        group: "Действия",
        ico: "Aa",
        title: dictionaryIsOpen() ? "Скрыть словарь" : "Словарь запросов",
        sub: "синонимы, команды и ключевые слова",
        keys: "словари словарь",
        run: () => (dictionaryIsOpen() ? closeDictionary() : openDictionary()),
      },
      {
        group: "Действия",
        ico: ">_",
        title: netConsoleOpen() ? "Скрыть консоль" : "Консоль",
        sub: "сеть, журнал правок, мосты Telegram и ngrok",
        right: "Ctrl+Ё",
        run: () => toggleNetConsole(),
      },
      { group: "Действия", ico: "⤓", title: "Сохранить как…", right: "Ctrl+Shift+S", run: () => save({ as: true }) },
      { group: "Действия", ico: "⌸", title: "Открыть отчёт", right: "Ctrl+O", run: () => maybeOpen(openFromDialog) },
      { group: "Действия", ico: "✧", title: "Создать новый отчёт", right: "Ctrl+N", run: onNew },
      { group: "Действия", ico: "⛶", title: state.appFullscreen ? "Выйти из полного экрана" : "Полный экран", right: "F11", run: () => toggleAppFullscreen() },
      { group: "Действия", ico: "⎘", title: "Экспорт в CSV", sub: "все позиции отчёта", run: exportCsv },
      { group: "Действия", ico: "▣", title: "Снимок заказов", sub: "красивая картинка для заказчика", run: () => openShare(null) },
      { group: "Действия", ico: "↶", title: "Отменить действие", right: "Ctrl+Z", run: undo },
      { group: "Действия", ico: "↷", title: "Повторить действие", right: "Ctrl+Y", run: redo },
      {
        group: "Действия",
        ico: "◐",
        title: currentTheme() === "dark" ? "Включить светлую тему" : "Включить тёмную тему",
        run: () => applyTheme(currentTheme() === "dark" ? "light" : "dark", true),
      },
      {
        group: "Действия",
        ico: "⊏",
        title: ensureUi().sidebar_collapsed ? "Развернуть боковую панель" : "Свернуть боковую панель",
        run: () => {
          ensureUi().sidebar_collapsed = !ensureUi().sidebar_collapsed;
          applySidebar();
          markDirty();
        },
      },
      { group: "Действия", ico: "⌨", title: "Горячие клавиши", right: "F1", run: openHelp },
      { group: "Действия", ico: "?", title: "Справка", keys: "помощь руководство faq", run: openGuide },

      {
        group: "Фильтры",
        ico: "!",
        title: "Заказы с долгом",
        sub: "оставить только неоплаченные",
        run: () => {
          state.orderFilter = "debt";
          setView("orders");
        },
      },
      {
        group: "Фильтры",
        ico: "✓",
        title: "Полностью оплаченные заказы",
        run: () => {
          state.orderFilter = "paid";
          setView("orders");
        },
      },
      {
        group: "Фильтры",
        ico: "◷",
        title: "Заказы этого месяца",
        run: () => {
          state.orderFilter = "month";
          setView("orders");
        },
      },
      {
        group: "Фильтры",
        ico: "₽",
        title: "Касса: скопировать сводку",
        keys: "касса сводка",
        run: () => {
          if (!state.doc) return;
          cashCopy(cashSummaryText(cashData()), "Сводка по кассе скопирована");
        },
      },
      {
        group: "Облако",
        ico: "➤",
        title: "Облако: автотур по долгам",
        sub: "пролететь по самым крупным очагам",
        run: () => {
          setView("cloud");
          requestAnimationFrame(() => {
            if (!orderCloud?.startTour()) toast("Для автотура нужны заказы или долги");
          });
        },
      },
      {
        group: "Облако",
        ico: "♨",
        title: "Облако: тепловая карта долга",
        run: () => {
          cloudState().heat = true;
          persistCloudPrefs();
          setView("cloud");
          $("cloud-heat")?.setAttribute("aria-pressed", "true");
          $("cloud-heat")?.classList.add("active");
          syncCloudHeatScale();
        },
      },
      {
        group: "Облако",
        ico: "3D",
        title: "Облако: объёмное пространство",
        sub: "переключить карту в 3D",
        run: () => {
          cloudState().space3d = true;
          persistCloudPrefs();
          setView("cloud");
          $("cloud-3d")?.setAttribute("aria-pressed", "true");
          $("cloud-3d")?.classList.add("active");
          orderCloud?.setOptions({ space3d: true });
        },
      },
      {
        group: "Облако",
        ico: "✦",
        title: "Облако: созвездия работ",
        run: () => {
          cloudState().layout = "constellation";
          persistCloudPrefs();
          setView("cloud");
          cloudPickValue("layout", "constellation");
        },
      },
    ];
    return items.concat(paletteSmartItems());
  }

  function openCalendarView(mode, filter) {
    const cal = calendarState();
    if (mode) cal.mode = mode;
    cal.filter = filter || "all";
    persistCalendar();
    markDirty();
    setView("calendar");
  }

  function openCashView(filter) {
    cashResetFilters();
    cashState().filter = filter || "all";
    setView("cashflow");
  }

  function openForecastView(metric, horizon) {
    const metricEl = $("forecast-metric");
    const horizonEl = $("forecast-horizon");
    if (metricEl && metric) {
      metricEl.value = metric;
      metricEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (horizonEl && horizon) {
      horizonEl.value = String(horizon);
      horizonEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setView("forecast");
  }

  function openAnalyticsView({ unpaid, group } = {}) {
    setView("analytics");
    if (unpaid != null && $("f-unpaid")) $("f-unpaid").checked = !!unpaid;
    if (group && $("f-group")) $("f-group").value = group;
    renderAnalytics();
  }

  function openCloudView(patch) {
    Object.assign(cloudState(), patch);
    persistCloudPrefs();
    setView("cloud");
    syncCloudControls();
    orderCloud?.setOptions?.(patch);
  }

  function paletteSmartItems() {
    const items = [];
    const push = (item) => items.push(item);

    ORDER_FILTERS.forEach(([id, name]) => {
      push({
        group: "Фильтры",
        ico: "☰",
        title: id === "all" ? "Заказы · без фильтра" : `Заказы · ${name}`,
        sub: "список заказов",
        keys: `заказы ${name}`,
        run: () => {
          state.orderFilter = id;
          setView("orders");
        },
      });
    });

    const calModes = [
      ["timeline", "Таймлайн", "таймлайн гант диаграмма"],
      ["classic", "Месяц", "месяц классический сетка"],
      ["extended", "Неделя", "неделя старты финиш"],
    ];
    const calFilters = CALENDAR_FILTERS.filter(([id]) => id !== "all");
    calModes.forEach(([mode, name, keys]) => {
      push({
        group: "Календарь",
        ico: "▦",
        title: `Календарь · ${name}`,
        sub: "вид без фильтра",
        keys: `календарь ${keys}`,
        run: () => openCalendarView(mode, "all"),
      });
    });
    calFilters.forEach(([id, name]) => {
      push({
        group: "Календарь",
        ico: "▦",
        title: `Календарь · ${name}`,
        sub: "фильтр",
        keys: `календарь ${name}`,
        run: () => openCalendarView("", id),
      });
    });
    calModes.forEach(([mode, modeName, modeKeys]) => {
      calFilters.forEach(([id, filterName]) => {
        push({
          group: "Календарь",
          ico: "▦",
          title: `Календарь · ${modeName} · ${filterName}`,
          sub: "вид и фильтр",
          keys: `календарь ${modeKeys} ${filterName}`,
          rankBias: 28,
          run: () => openCalendarView(mode, id),
        });
      });
    });

    [
      ["all", "без фильтра", "все"],
      ["overdue", "Просрочено", "просрочка долги"],
      ["week", "Срок до 7 дней", "неделя срок"],
      ["nodate", "Без срока", "без даты"],
    ].forEach(([id, name, keys]) => {
      push({
        group: "Фильтры",
        ico: "₽",
        title: id === "all" ? "Касса · без фильтра" : `Касса · ${name}`,
        sub: "платежи и долги",
        keys: `касса ${keys}`,
        run: () => openCashView(id),
      });
    });

    push({
      group: "Фильтры",
      ico: "∑",
      title: "Аналитика · только долги",
      sub: "фильтр",
      keys: "аналитика долг неоплаченные",
      run: () => openAnalyticsView({ unpaid: true }),
    });
    push({
      group: "Фильтры",
      ico: "∑",
      title: "Аналитика · без фильтра",
      sub: "все позиции",
      keys: "аналитика все",
      run: () => openAnalyticsView({ unpaid: false }),
    });
    [
      ["day", "по дням"],
      ["week", "по неделям"],
      ["month", "по месяцам"],
    ].forEach(([id, name]) => {
      push({
        group: "Фильтры",
        ico: "∑",
        title: `Аналитика · ${name}`,
        sub: "группировка",
        keys: `аналитика ${name}`,
        run: () => openAnalyticsView({ group: id }),
      });
    });

    [
      ["revenue", "Выручка"],
      ["paid", "Оплаты"],
      ["cost", "Затраты"],
      ["net", "Чистыми"],
    ].forEach(([id, name]) => {
      push({
        group: "Прогноз",
        ico: "↗",
        title: `Прогноз · ${name}`,
        sub: "показатель",
        keys: `прогноз прогнозирование ${name}`,
        run: () => openForecastView(id, 0),
      });
    });
    [
      [6, "6 месяцев"],
      [12, "год"],
      [24, "2 года"],
      [36, "3 года"],
      [60, "5 лет"],
    ].forEach(([horizon, name]) => {
      push({
        group: "Прогноз",
        ico: "↗",
        title: `Прогноз · ${name}`,
        sub: "горизонт",
        keys: `прогноз горизонт ${name}`,
        run: () => openForecastView("", horizon),
      });
    });

    [
      ["galaxy", "Звёздные системы"],
      ["orbit", "Орбитальное кольцо"],
      ["timeline", "Финансовая ось"],
      ["constellation", "Созвездия работ"],
    ].forEach(([id, name]) => {
      push({
        group: "Облако",
        ico: "✣",
        title: `Облако · ${name}`,
        sub: "геометрия",
        keys: `облако ${name}`,
        run: () => openCloudView({ layout: id }),
      });
    });
    [
      ["status", "по статусу"],
      ["kind", "по виду"],
      ["customer", "по заказчику"],
      ["debt", "по оплате"],
      ["share", "по доле долга"],
      ["type", "по типу"],
      ["product", "по продукту"],
      ["month", "по месяцу"],
    ].forEach(([id, name]) => {
      push({
        group: "Облако",
        ico: "✣",
        title: `Облако · цвет ${name}`,
        sub: "раскраска",
        keys: `облако цвет ${name}`,
        run: () => openCloudView({ color: id }),
      });
    });
    [
      ["amount", "по сумме"],
      ["debt", "по долгу"],
      ["quantity", "по количеству"],
      ["equal", "одинаковый"],
    ].forEach(([id, name]) => {
      push({
        group: "Облако",
        ico: "✣",
        title: `Облако · размер ${name}`,
        sub: "размер точек",
        keys: `облако размер ${name}`,
        run: () => openCloudView({ size: id }),
      });
    });
    push({
      group: "Облако",
      ico: "✣",
      title: "Облако · только долги",
      sub: "фильтр",
      keys: "облако долг",
      run: () => openCloudView({ debtOnly: true }),
    });
    push({
      group: "Облако",
      ico: "✣",
      title: "Облако · без фильтра",
      sub: "все заказы",
      keys: "облако все",
      run: () => openCloudView({ debtOnly: false }),
    });
    return items;
  }

  function paletteDataItems() {
    const items = [];
    (state.doc.orders || []).forEach((order) => {
      const t = orderTotals(order);
      items.push({
        group: "Заказы",
        ico: "№",
        title: `${order.number || "—"} · ${order.name || "без названия"}`,
        sub: order.customer || "без заказчика",
        right: money(t.after),
        run: () => gotoOrder(order.id),
      });
    });
    (state.doc.customers || []).forEach((c) => {
      items.push({
        group: "Заказчики",
        ico: "◉",
        title: c.name || "без имени",
        sub: [c.organization, c.phone].filter(Boolean).join(" · "),
        right: `${(state.doc.orders || []).filter((o) => o.customer === c.name).length} зак.`,
        run: () => gotoCustomer(c.id),
      });
    });
    (state.doc.products || []).forEach((p) => {
      const entry = productEntry(p);
      const kindLabel = entry.kind === "tax" ? "налог" : entry.kind === "cost" ? "затрата" : "заказ";
      items.push({
        group: "Продукты",
        ico: "✦",
        title: entry.name,
        sub: `${kindLabel} · ед. ${entry.unit}${entry.kind === "tax" && entry.tax_percent ? ` · ${entry.tax_percent}%` : ""}`,
        run: () => {
          setView("catalogs");
          state.productCatalogTab = entry.kind;
          renderCatalogs();
        },
      });
    });
    return items;
  }

  function paletteWords(text) {
    return String(text || "")
      .toLowerCase()
      .split(/[^a-zа-яё0-9]+/i)
      .filter(Boolean);
  }

  function paletteTokenHit(token, word) {
    if (!token || !word) return 0;
    if (word === token) return 140;
    if (word.startsWith(token)) return 116;
    if (token.startsWith(word) && word.length >= 4) return 100;
    let shared = 0;
    const n = Math.min(token.length, word.length);
    while (shared < n && token[shared] === word[shared]) shared += 1;
    if (shared >= 4) return 92;
    if (word.includes(token)) return 36;
    return 0;
  }

  function paletteScore(item, tokens) {
    if (!tokens.length) return 0;
    const titleWords = paletteWords(`${item.title || ""} ${item.keys || ""}`);
    const groupWords = paletteWords(item.group);
    const subWords = paletteWords(item.sub);
    let total = 0;
    for (const token of tokens) {
      let best = 0;
      titleWords.forEach((word) => {
        best = Math.max(best, paletteTokenHit(token, word));
      });
      groupWords.forEach((word) => {
        best = Math.max(best, Math.round(paletteTokenHit(token, word) * 0.5));
      });
      subWords.forEach((word) => {
        best = Math.max(best, Math.round(paletteTokenHit(token, word) * 0.2));
      });
      if (!best) return 0;
      total += best;
    }
    return total - (item.rankBias || 0);
  }

  function renderPaletteList(query, keepIndex) {
    const tokens = String(query || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const all = [...paletteCommands(), ...paletteDataItems(), ...dictionaryPaletteItems(tokens.join(" "))];
    const limit = tokens.length ? 16 : 5;
    let ranked = all.filter((item) => tokens.length || !item.searchOnly).map((item, index) => ({ item, index, score: paletteScore(item, tokens) }));
    if (tokens.length) {
      ranked = ranked.filter((row) => row.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
    }
    const counts = {};
    const items = [];
    ranked.forEach((row) => {
      counts[row.item.group] = (counts[row.item.group] || 0) + 1;
      if (counts[row.item.group] <= limit) items.push(row.item);
    });
    palette.items = items.slice(0, 40);
    palette.index = keepIndex ? Math.min(palette.index, Math.max(0, palette.items.length - 1)) : 0;
    drawPalette();
  }

  function refreshAssistant() {
    if (palette.hold || !paletteIsOpen() || $("palette")?.classList.contains("is-min")) return;
    renderPaletteList($("palette-input")?.value || "", true);
  }

  function drawPalette() {
    const list = $("palette-list");
    if (!palette.items.length) {
      list.innerHTML = `<div class="palette-empty">Ничего не найдено. Попробуйте другое слово.</div>`;
      return;
    }
    let group = null;
    list.innerHTML = palette.items
      .map((item, i) => {
        let head = "";
        if (item.group !== group) {
          group = item.group;
          head = `<div class="palette-group">${esc(group)}</div>`;
        }
        return `${head}<button type="button" class="palette-item ${i === palette.index ? "active" : ""}" data-pi="${i}">
          <span class="pi-ico">${esc(item.ico || "•")}</span>
          <span><span class="pi-title">${esc(item.title)}</span>${item.sub ? `<span class="pi-sub"> — ${esc(item.sub)}</span>` : ""}</span>
          ${item.right ? `<span class="pi-right">${esc(item.right)}</span>` : ""}
        </button>`;
      })
      .join("");
    list.querySelector(".palette-item.active")?.scrollIntoView({ block: "nearest" });
  }

  function paletteMove(dir) {
    if (!palette.items.length) return;
    palette.index = (palette.index + dir + palette.items.length) % palette.items.length;
    drawPalette();
  }

  function paletteRun(index) {
    const item = palette.items[index];
    if (!item) return;
    const list = $("palette-list");
    const input = $("palette-input");
    const scroll = list?.scrollTop || 0;
    const value = input?.value ?? "";
    palette.hold = true;
    const finish = () => {
      palette.hold = false;
      const inside = $("palette")?.contains(document.activeElement);
      if (input && inside && !document.querySelector(".modal.open")) input.focus({ preventScroll: true });
      if (input && input.value !== value) input.value = value;
      if (list) list.scrollTop = scroll;
    };
    try {
      const result = item.run();
      if (result && typeof result.then === "function") {
        result.finally(() => requestAnimationFrame(finish));
        return;
      }
    } catch (err) {
      toast(String(err.message || err));
    }
    requestAnimationFrame(finish);
  }

  function assistantSaved() {
    try {
      return JSON.parse(localStorage.getItem(ASSISTANT_KEY) || "null");
    } catch {
      return null;
    }
  }

  function clampAssistantSize(w, h) {
    const maxW = Math.max(ASSISTANT_MIN_W, window.innerWidth - 16);
    const maxH = Math.max(ASSISTANT_MIN_H, window.innerHeight - 16);
    return {
      w: Math.min(maxW, Math.max(ASSISTANT_MIN_W, Math.round(w))),
      h: Math.min(maxH, Math.max(ASSISTANT_MIN_H, Math.round(h))),
    };
  }

  const ASSISTANT_ORB = 23;

  function syncAssistantMinButton() {
    const box = $("palette");
    const btn = $("palette-min");
    if (!box || !btn) return;
    const min = box.classList.contains("is-min");
    btn.textContent = "—";
    btn.title = "Свернуть";
    btn.setAttribute("aria-label", btn.title);
    box.removeAttribute("title");
    const orb = min && !box.classList.contains("is-morph-in") && !box.classList.contains("is-morph-out");
    if (orb) {
      box.removeAttribute("data-no-tip");
      box.setAttribute("data-tip", "Открыть ассистента");
    } else {
      box.removeAttribute("data-tip");
      box.setAttribute("data-no-tip", "1");
    }
  }

  function orbPoint() {
    const sidebar = $("app-shell")?.querySelector(".sidebar");
    const edge = sidebar?.getBoundingClientRect().right ?? 300;
    return {
      x: Math.max(0, Math.round(edge + 12)),
      y: Math.max(8, window.innerHeight - 22 - ASSISTANT_ORB),
      w: ASSISTANT_ORB,
      h: ASSISTANT_ORB,
      radius: ASSISTANT_ORB / 2,
    };
  }

  function windowPoint() {
    const saved = assistantSaved() || {};
    const size = clampAssistantSize(saved.w >= 540 ? saved.w : 560, saved.h || 520);
    const orb = orbPoint();
    let x = orb.x;
    let y = orb.y + ASSISTANT_ORB - size.h;
    if (saved.placed && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      x = saved.x;
      y = saved.y;
    }
    x = Math.max(8, Math.min(Math.max(8, window.innerWidth - size.w - 8), x));
    y = Math.max(8, Math.min(Math.max(8, window.innerHeight - size.h - 8), y));
    return { x, y, w: size.w, h: size.h, radius: 16 };
  }

  function assistantInputFocused() {
    return document.activeElement === $("palette-input");
  }

  function placeAssistant(frame) {
    const box = $("palette");
    if (!box || !frame) return;
    box.style.setProperty("left", `${Math.round(frame.x)}px`, "important");
    box.style.top = `${Math.round(frame.y)}px`;
    box.style.right = "auto";
    box.style.bottom = "auto";
    box.style.width = `${Math.round(frame.w)}px`;
    box.style.height = `${Math.round(frame.h)}px`;
    box.style.borderRadius = `${frame.radius}px`;
  }

  function cancelAssistantIdle() {
    clearTimeout(palette.idle);
    palette.idle = 0;
    clearTimeout(palette.dockTimer);
    palette.dockTimer = 0;
    $("palette")?.classList.remove("is-idle");
  }

  function finishAssistantIdle() {
    palette.idle = 0;
    const box = $("palette");
    if (!box?.classList.contains("open") || !box.classList.contains("is-idle") || box.classList.contains("is-min") || palette.pointerInside) return;
    if (assistantInputFocused()) return;
    setAssistantMin(true);
  }

  function beginAssistantIdle() {
    const box = $("palette");
    if (!box?.classList.contains("open") || box.classList.contains("is-min") || box.classList.contains("is-idle") || palette.drag) return;
    box.classList.add("is-idle");
    clearTimeout(palette.idle);
    palette.idle = setTimeout(finishAssistantIdle, 5000);
  }

  function wakeAssistant() {
    const box = $("palette");
    if (!box?.classList.contains("open") || box.classList.contains("is-min")) return;
    cancelAssistantIdle();
    if (!box.contains(document.activeElement)) $("palette-input")?.focus({ preventScroll: true });
  }

  function assistantContainsPoint(x, y) {
    const box = $("palette");
    if (!box) return false;
    const rect = box.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false;
    const hit = document.elementFromPoint(x, y);
    return !hit || hit === box || box.contains(hit);
  }

  function persistAssistantFrame(frame) {
    const box = $("palette");
    if (!box) return;
    const prev = assistantSaved() || {};
    const min = box.classList.contains("is-min");
    const rect = box.getBoundingClientRect();
    const size = frame
      ? { w: frame.w, h: frame.h }
      : min
        ? clampAssistantSize(prev.w >= 540 ? prev.w : 560, prev.h || 520)
        : clampAssistantSize(rect.width, rect.height);
    const x = frame ? frame.x : min && Number.isFinite(prev.x) ? prev.x : rect.left;
    const y = frame ? frame.y : min && Number.isFinite(prev.y) ? prev.y : rect.top;
    const placed = !!(frame?.placed || prev.placed);
    try {
      localStorage.setItem(
        ASSISTANT_KEY,
        JSON.stringify({ x, y, w: size.w, h: size.h, min, placed })
      );
    } catch {
      /* ignore */
    }
  }

  function setAssistantMin(min) {
    const box = $("palette");
    if (!box) return;
    const want = !!min;
    if (want && (box.classList.contains("is-min") || palette.morphTo === "min")) return;
    if (!want && box.classList.contains("open") && !box.classList.contains("is-min") && palette.morphTo !== "min") {
      $("palette-input")?.focus({ preventScroll: true });
      return;
    }
    cancelAssistantIdle();
    if (want && !box.classList.contains("is-min")) persistAssistantFrame();
    if (want && box.contains(document.activeElement)) document.activeElement.blur();
    const token = (palette.morphToken || 0) + 1;
    palette.morphToken = token;
    palette.morphTo = want ? "min" : "open";
    box.classList.add("open");
    box.classList.remove("is-morph-in", "is-morph-out");
    if (want) box.classList.add("is-morph-in");
    else box.classList.remove("is-min");
    if (!want) box.classList.add("is-morph-out");
    placeAssistant(want ? orbPoint() : windowPoint());
    if (!want && !$("palette-list")?.childElementCount) renderPaletteList($("palette-input")?.value || "");
    syncAssistantMinButton();
    let settled = false;
    const finish = (e) => {
      if (settled || palette.morphToken !== token) return;
      if (e && (e.target !== box || e.propertyName !== "width")) return;
      settled = true;
      palette.morphTo = "";
      box.removeEventListener("transitionend", finish);
      box.classList.remove("is-morph-in", "is-morph-out");
      if (want) {
        box.classList.add("is-min");
        palette.dockTimer = setTimeout(() => {
          palette.dockTimer = 0;
          if (palette.morphToken !== token || !box.classList.contains("is-min")) return;
          requestAnimationFrame(() => {
            if (palette.morphToken !== token || !box.classList.contains("is-min")) return;
            box.classList.remove("is-min");
            box.classList.add("is-dock");
            placeAssistant(assistantDockPoint());
          });
        }, 15000);
      }
      syncAssistantMinButton();
      if (!want) {
        persistAssistantFrame(windowPoint());
        $("palette-input")?.focus({ preventScroll: true });
      }
    };
    box.addEventListener("transitionend", finish);
    setTimeout(finish, 700);
  }

  function assistantDockPoint() {
    const sidebar = $("app-shell")?.querySelector(".sidebar");
    const edge = sidebar?.getBoundingClientRect().right ?? 300;
    return {
      x: Math.max(0, Math.round(edge)),
      y: Math.max(8, window.innerHeight - 22 - 44),
      w: 22,
      h: 44,
      radius: 0,
    };
  }

  let assistantSidebarTrackFrame = 0;

  function repositionAssistantDock() {
    const box = $("palette");
    if (!box) return;
    if (box.classList.contains("is-dock")) placeAssistant(assistantDockPoint());
    else if (box.classList.contains("is-min")) placeAssistant(orbPoint());
  }

  function trackAssistantSidebarTransition() {
    if (assistantSidebarTrackFrame) cancelAnimationFrame(assistantSidebarTrackFrame);
    const started = performance.now();
    let previousX = NaN;
    let stableFrames = 0;
    const track = () => {
      assistantSidebarTrackFrame = 0;
      repositionAssistantDock();
      const sidebar = $("app-shell")?.querySelector(".sidebar");
      const x = sidebar?.getBoundingClientRect().right ?? 300;
      if (Math.abs(x - previousX) < 0.1) stableFrames += 1;
      else stableFrames = 0;
      previousX = x;
      if (stableFrames < 4 && performance.now() - started < 1200) {
        assistantSidebarTrackFrame = requestAnimationFrame(track);
      }
    };
    assistantSidebarTrackFrame = requestAnimationFrame(track);
  }

  function showAssistantOrb() {
    if (!state.doc || $("app-shell").hidden) return;
    const box = $("palette");
    if (!box || box.classList.contains("is-dock") || (box.classList.contains("open") && box.classList.contains("is-min"))) return;
    cancelAssistantIdle();
    box.classList.add("is-drag");
    placeAssistant(assistantDockPoint());
    box.classList.add("open", "is-dock");
    box.classList.remove("is-min");
    requestAnimationFrame(() => box.classList.remove("is-drag"));
    syncAssistantMinButton();
  }

  function ensureAssistant() {
    if (!state.doc || $("app-shell").hidden) return;
    if (!$("palette")?.classList.contains("open")) showAssistantOrb();
  }

  function openAssistantFromDock() {
    const box = $("palette");
    if (!box?.classList.contains("is-dock")) return;
    cancelAssistantIdle();
    box.classList.remove("is-dock");
    box.classList.add("is-min");
    placeAssistant(orbPoint());
    window.setTimeout(() => {
      if (box.classList.contains("is-min") && !box.classList.contains("is-dock")) setAssistantMin(false);
    }, 560);
  }

  function bindAssistantWindow() {
    const box = $("palette");
    const head = $("palette-head");
    const grip = $("palette-resize");
    if (!box || !head || box.dataset.bound) return;
    box.dataset.bound = "1";
    window.addEventListener("resize", trackAssistantSidebarTransition);
    const shell = $("app-shell");
    if (shell && typeof MutationObserver !== "undefined") {
      const sidebarObserver = new MutationObserver(trackAssistantSidebarTransition);
      sidebarObserver.observe(shell, { attributes: true, attributeFilter: ["class"] });
    }
    $("palette-min")?.addEventListener("click", (e) => {
      e.stopPropagation();
      setAssistantMin(true);
    });
    box.addEventListener("click", (e) => {
      if (box.classList.contains("is-dock")) {
        e.preventDefault();
        openAssistantFromDock();
        return;
      }
      if (!box.classList.contains("is-min") || e.target.closest("button")) return;
      setAssistantMin(false);
    });
    box.addEventListener("pointerdown", () => wakeAssistant());
    box.addEventListener("focusin", () => {
      if (palette.pointerInside) cancelAssistantIdle();
    });
    box.addEventListener("focusout", () => {
      setTimeout(() => {
        if (palette.pointerInside) wakeAssistant();
        else if (assistantInputFocused()) return;
        else if (box.classList.contains("is-idle")) {
          clearTimeout(palette.idle);
          palette.idle = setTimeout(finishAssistantIdle, 2000);
        } else if (!box.contains(document.activeElement)) beginAssistantIdle();
      }, 0);
    });
    $("palette-input")?.addEventListener("input", (e) => {
      const input = $("palette-input");
      const removed = String(e.inputType || "").startsWith("delete");
      if (removed || !input?.value) return;
      cancelAssistantIdle();
    });
    $("palette-ask")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      runAssistantAsk();
    });
    $("ask-close")?.addEventListener("click", closeAskModal);
    $("ask-modal")?.addEventListener("click", (e) => {
      if (e.target === $("ask-modal")) closeAskModal();
    });
    $("ask-query")?.addEventListener("input", () => scheduleAsk(160));
    document.addEventListener("pointerdown", (e) => {
      if (!box.classList.contains("open") || box.classList.contains("is-min") || palette.drag) return;
      if (assistantContainsPoint(e.clientX, e.clientY)) {
        palette.pointerInside = true;
        wakeAssistant();
        return;
      }
      palette.pointerInside = false;
      beginAssistantIdle();
    }, true);
    document.addEventListener("pointermove", (e) => {
      if (!box.classList.contains("open") || box.classList.contains("is-min")) {
        palette.pointerInside = false;
        return;
      }
      if (palette.drag || box.classList.contains("is-drag")) {
        palette.pointerInside = true;
        return;
      }
      const inside = assistantContainsPoint(e.clientX, e.clientY);
      if (inside) {
        const entered = !palette.pointerInside;
        palette.pointerInside = true;
        if (entered || box.classList.contains("is-idle") || !box.contains(document.activeElement)) wakeAssistant();
      } else if (palette.pointerInside) {
        palette.pointerInside = false;
        beginAssistantIdle();
      }
    });
    head.addEventListener("dblclick", (e) => {
      if (e.target.closest("button")) return;
      setAssistantMin(!box.classList.contains("is-min"));
    });
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      const rect = box.getBoundingClientRect();
      palette.drag = { kind: "move", dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      box.classList.add("is-drag");
      head.setPointerCapture(e.pointerId);
    });
    grip?.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || box.classList.contains("is-min")) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = box.getBoundingClientRect();
      palette.drag = { kind: "resize", x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };
      box.classList.add("is-drag");
      grip.setPointerCapture(e.pointerId);
    });
    const onMove = (e) => {
      const drag = palette.drag;
      if (!drag) return;
      if (drag.kind === "move") {
        const x = Math.max(8, Math.min(window.innerWidth - 80, e.clientX - drag.dx));
        const y = Math.max(8, Math.min(window.innerHeight - 40, e.clientY - drag.dy));
        box.style.left = `${x}px`;
        box.style.top = `${y}px`;
        box.style.right = "auto";
      } else {
        const next = clampAssistantSize(drag.w + e.clientX - drag.x, drag.h + e.clientY - drag.y);
        box.style.width = `${next.w}px`;
        box.style.height = `${next.h}px`;
      }
    };
    const onUp = (e) => {
      const kind = palette.drag?.kind;
      if (palette.drag) {
        const rect = box.getBoundingClientRect();
        persistAssistantFrame(
          kind === "move"
            ? { x: rect.left, y: rect.top, w: rect.width, h: rect.height, placed: true }
            : undefined
        );
      }
      palette.drag = null;
      box.classList.remove("is-drag");
      if (!wasDrag || !box.classList.contains("open") || box.classList.contains("is-min")) return;
      if (assistantContainsPoint(e.clientX, e.clientY)) {
        palette.pointerInside = true;
        wakeAssistant();
      } else {
        palette.pointerInside = false;
        beginAssistantIdle();
      }
    };
    window.addEventListener("resize", () => {
      if (box.classList.contains("open") && box.classList.contains("is-min") && !palette.drag) placeAssistant(orbPoint());
    });
    head.addEventListener("pointermove", onMove);
    head.addEventListener("pointerup", onUp);
    head.addEventListener("pointercancel", onUp);
    grip?.addEventListener("pointermove", onMove);
    grip?.addEventListener("pointerup", onUp);
    grip?.addEventListener("pointercancel", onUp);
  }

  function summonAssistant() {
    if (!state.doc || $("app-shell").hidden) return;
    const box = $("palette");
    if (box.classList.contains("is-dock")) {
      openAssistantFromDock();
      return;
    }
    if (!box.classList.contains("open")) showAssistantOrb();
    setAssistantMin(!box.classList.contains("is-min"));
  }

  function openPalette() {
    summonAssistant();
  }

  function closePalette() {
    cancelAssistantIdle();
    const box = $("palette");
    if (!box) return;
    box.classList.remove("open", "is-min", "is-dock", "is-idle", "is-drag");
  }

  function paletteIsOpen() {
    return $("palette").classList.contains("open");
  }

  function assistantCapturesUndo() {
    const box = $("palette");
    return !!box && box.classList.contains("open") && !box.classList.contains("is-min") && box.contains(document.activeElement);
  }

  function pageFullscreenOn() {
    const el = document.fullscreenElement || document.webkitFullscreenElement;
    return el === document.documentElement;
  }

  function syncAppFullscreen(on) {
    state.appFullscreen = !!on;
    const btn = $("btn-fullscreen");
    if (!btn) return;
    btn.classList.toggle("on", !!on);
    btn.textContent = on ? "↙" : "⛶";
    btn.setAttribute("title", on ? "Выйти из полного экрана (F11)" : "Полный экран (F11)");
    btn.setAttribute("aria-label", on ? "Выйти из полного экрана" : "Полный экран");
  }

  async function toggleAppFullscreen(force) {
    const want = force == null ? !state.appFullscreen : !!force;
    if (state.desktop) {
      try {
        const res = await apiPost("/api/window/fullscreen", { on: want });
        if (res.ok) {
          syncAppFullscreen(!!res.fullscreen);
          return;
        }
      } catch {
        /* окно в браузере — ниже обычный полный экран страницы */
      }
    }
    try {
      if (!want && (pageFullscreenOn() || document.fullscreenElement || document.webkitFullscreenElement)) {
        if (cloudFullscreenOn()) {
          await toggleCloudFullscreen(false);
          return;
        }
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) await exit.call(document);
      } else if (want && !pageFullscreenOn()) {
        const el = document.documentElement;
        const enter = el.requestFullscreen || el.webkitRequestFullscreen;
        if (enter) await enter.call(el);
      }
    } catch {
      toast("Полноэкранный режим недоступен");
    }
    syncAppFullscreen(pageFullscreenOn());
  }

  function openHelp() {
    $("help-modal").classList.add("open");
  }

  async function openGuide() {
    try {
      const data = await apiPost("/api/guide/open", {});
      if (data && data.opened) return;
      window.open((data && data.url) || "/faq/", "finmaster-guide");
    } catch {
      window.open("/faq/", "finmaster-guide");
    }
  }

  function closeLineMenu() {
    const menu = $("line-menu");
    if (menu) menu.hidden = true;
  }

  function closePaidMenu() {
    const menu = $("paid-menu");
    if (menu) menu.hidden = true;
  }

  function linePayDay(line) {
    const day = dateDay(line?.payment_date);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
  }

  function ruDay(iso) {
    const day = dateDay(iso);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if (!match) return day;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString("ru-RU");
  }

  function paidExprNum(n) {
    return qtyText(round2(n));
  }

  function writePaidExpr(line, expr) {
    const next = stripLeadingZerosPlain(String(expr ?? "").replaceAll(",", "."));
    line.paid_expr = next;
    const value = evalExpr(next);
    if (Number.isFinite(value)) line.paid = Math.max(0, round2(value));
    applyPaidIfCovered(line);
  }

  function payLineToTotal(order, line) {
    if (calcLockFor(order.id, line.id, "paid")) return false;
    writePaidExpr(line, paidExprNum(lineTotals(line, order).after));
    if (!linePayDay(line)) line.payment_date = dayKey(clockToday());
    return true;
  }

  function addLineRemainder(order, line) {
    if (calcLockFor(order.id, line.id, "paid")) return false;
    const rest = round2(Math.max(0, lineTotals(line, order).unpaid));
    if (rest <= 0.005) return false;
    const raw = exprRaw(line, "paid_expr").trim().replaceAll(",", ".").replace(/\s+$/, "");
    const piece = paidExprNum(rest);
    const next = !raw ? piece : /[+\-*/]$/.test(raw) ? `${raw}${piece}` : `${raw}+${piece}`;
    writePaidExpr(line, next);
    return true;
  }

  function placeLineMenu(menu, x, y) {
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
  }

  function paidInputFromEvent(e) {
    const direct = e.target.closest?.('[data-lk="paid_expr"]');
    if (direct) return direct;
    const cell = e.target.closest?.("td");
    const input = cell?.querySelector?.('[data-lk="paid_expr"]');
    if (!input || !cell.contains(e.target)) return null;
    return input;
  }

  function openPaidMenu(e) {
    const input = paidInputFromEvent(e);
    if (!input) return false;
    const tr = input.closest("tr[data-line]");
    const card = tr?.closest("[data-order]");
    const order = findOrder(card?.dataset.order);
    const line = order?.lines?.find((item) => item.id === tr.dataset.line);
    const menu = $("paid-menu");
    if (!line || !order || !menu || isExpenseLine(line)) return false;
    e.preventDefault();
    e.stopPropagation();
    closeLineMenu();
    const lock = calcLockFor(order.id, line.id, "paid");
    if (lock) {
      if (lock.reason) toast(lock.reason);
      closePaidMenu();
      return true;
    }
    const rest = round2(Math.max(0, lineTotals(line, order).unpaid));
    const addBtn = $("paid-menu-add");
    if (addBtn) {
      const show = rest > 0.005;
      addBtn.hidden = !show;
      if (show) addBtn.textContent = `+ ${money(rest)}`;
    }
    menu.dataset.order = order.id;
    menu.dataset.line = line.id;
    placeLineMenu(menu, e.clientX, e.clientY);
    return true;
  }

  function applyPaidMenu(kind) {
    const menu = $("paid-menu");
    const order = findOrder(menu?.dataset.order);
    const line = order?.lines?.find((item) => item.id === menu?.dataset.line);
    closePaidMenu();
    if (!order || !line || isExpenseLine(line)) return;
    if (calcLockFor(order.id, line.id, "paid")) return;
    const changed = kind === "add" ? addLineRemainder(order, line) : payLineToTotal(order, line);
    if (!changed) return;
    markDirty();
    renderOrders();
  }

  let payDatesWait = null;

  function closePayDatesModal(result) {
    $("pay-dates-modal")?.classList.remove("open");
    const wait = payDatesWait;
    payDatesWait = null;
    if (wait) wait(result);
  }

  function confirmPayDatesModal() {
    const ids = new Set();
    $("pay-dates-list")?.querySelectorAll('input[type="checkbox"]:checked').forEach((box) => {
      if (box.dataset.line) ids.add(box.dataset.line);
    });
    closePayDatesModal(ids);
  }

  function askPayDates(lines, today) {
    const list = $("pay-dates-list");
    const modal = $("pay-dates-modal");
    if (!list || !modal) return Promise.resolve(null);
    if (payDatesWait) closePayDatesModal(null);
    list.innerHTML = lines
      .map((line) => {
        const name = String(line.product || "").trim() || String(line.order_type || "").trim() || "Позиция";
        return `<label class="pay-date-pick"><input type="checkbox" checked data-line="${esc(line.id)}" /><span><b>${esc(name)}</b><span class="pay-date-when">${esc(ruDay(line.payment_date))} → ${esc(ruDay(today))}</span></span></label>`;
      })
      .join("");
    modal.classList.add("open");
    return new Promise((resolve) => {
      payDatesWait = resolve;
    });
  }

  async function payAllLines(order) {
    const today = dayKey(clockToday());
    const targets = (order.lines || []).filter((line) => {
      if (isFrozenLine(line) || isExpenseLine(line)) return false;
      if (calcLockFor(order.id, line.id, "paid")) return false;
      return lineTotals(line, order).unpaid > 0.005;
    });
    if (!targets.length) return;
    const dated = targets.filter((line) => {
      const day = linePayDay(line);
      return day && day !== today;
    });
    let changeDates = null;
    if (dated.length) {
      changeDates = await askPayDates(dated, today);
      if (!changeDates) return;
    }
    targets.forEach((line) => {
      const day = linePayDay(line);
      writePaidExpr(line, paidExprNum(lineTotals(line, order).after));
      if (!day || day === today || !changeDates || changeDates.has(line.id)) line.payment_date = today;
    });
    markDirty();
    renderOrders();
  }

  function onLineContextMenu(e) {
    if (openPaidMenu(e)) return;
    const grip = e.target.closest(".line-drag");
    if (!grip) return;
    const tr = grip.closest("tr[data-line]");
    const card = tr?.closest("[data-order]");
    const order = findOrder(card?.dataset.order);
    const line = order?.lines?.find((item) => item.id === tr.dataset.line);
    const menu = $("line-menu");
    const btn = $("line-menu-freeze");
    if (!line || !menu || !btn) return;
    e.preventDefault();
    e.stopPropagation();
    closePaidMenu();
    menu.dataset.order = order.id;
    menu.dataset.line = line.id;
    btn.textContent = isFrozenLine(line) ? "Вернуть в заказ" : "Заморозить позицию";
    menu.hidden = false;
    const x = Math.min(e.clientX, window.innerWidth - 250);
    const y = Math.min(e.clientY, window.innerHeight - 60);
    menu.style.left = `${Math.max(8, x)}px`;
    menu.style.top = `${Math.max(8, y)}px`;
  }

  function toggleLineFrozen() {
    const menu = $("line-menu");
    const order = findOrder(menu?.dataset.order);
    const line = order?.lines?.find((item) => item.id === menu?.dataset.line);
    closeLineMenu();
    if (!line) return;
    historyCommit();
    line.frozen = !isFrozenLine(line);
    normalizeWorkDates(order);
    markDirty();
    renderOrders();
    toast(line.frozen ? "Позиция заморожена" : "Позиция снова в заказе");
  }

  const openOrderBulkActions = new Set();
  const ordersLinesCompactOverrides = new Map();
  let ordersLinesCompact = false;

  function onOrderClick(e) {
    const act = e.target.dataset.act || e.target.closest("button")?.dataset.act;
    if (!act) return;
    const card = e.target.closest("[data-order]");
    if (!card) return;
    const order = findOrder(card.dataset.order);
    if (!order) return;
    if (act === "toggle-order-lines") {
      const current = ordersLinesCompactOverrides.has(order.id)
        ? ordersLinesCompactOverrides.get(order.id)
        : ordersLinesCompact;
      const next = !current;
      ordersLinesCompactOverrides.set(order.id, next);
      if (next) openOrderBulkActions.delete(order.id);
      const scroller = document.querySelector(".content");
      const top = card.getBoundingClientRect().top;
      renderOrders();
      requestAnimationFrame(() => {
        const nextCard = orderCardBox(order.id);
        if (scroller && nextCard) scroller.scrollTop += nextCard.getBoundingClientRect().top - top;
      });
      return;
    }
    if (act === "toggle-bulk") {
      if (openOrderBulkActions.has(order.id)) openOrderBulkActions.delete(order.id);
      else openOrderBulkActions.add(order.id);
      const panel = card.querySelector(".order-globals");
      const button = card.querySelector('[data-act="toggle-bulk"]');
      if (panel) panel.hidden = !openOrderBulkActions.has(order.id);
      button?.setAttribute("aria-expanded", openOrderBulkActions.has(order.id) ? "true" : "false");
      return;
    }
    if (act === "toggle-frozen") {
      const open = openFrozenOrders.has(order.id);
      if (open) openFrozenOrders.delete(order.id);
      else openFrozenOrders.add(order.id);
      card.querySelector(".order-frozen")?.classList.toggle("collapsed", open);
      e.target.closest("[data-act='toggle-frozen']")?.setAttribute("aria-expanded", open ? "false" : "true");
      return;
    }
    if (act === "line-done-all") {
      const lines = masterLines(order);
      if (!lines.length) return;
      setAllLinesCalendarDone(order, !lines.every((line) => lineCalendarDone(order, line)), lineFilterActive() ? new Set(lines.map((line) => line.id)) : null);
      markDirty();
      renderOrders();
      return;
    }
    if (act === "line-done") {
      const tr = e.target.closest("[data-line]");
      const line = order.lines.find((item) => item.id === tr?.dataset.line);
      if (!line || isExpenseLine(line)) return;
      toggleLineCalendarDone(order, line);
      markDirty();
      renderOrders();
      return;
    }
    if (act === "linenotes") {
      const tr = e.target.closest("[data-line]");
      const id = tr?.dataset.line;
      if (!id) return;
      const open = openLineNotes.has(id);
      if (open) openLineNotes.delete(id);
      else openLineNotes.add(id);
      const noteRow = card.querySelector(`tr.line-note-row[data-line="${cssEscape(id)}"]`);
      tr.querySelector(".note-btn")?.classList.toggle("open", !open);
      noteRow?.classList.toggle("open", !open);
      if (!open) requestAnimationFrame(() => noteRow?.querySelector("textarea")?.focus());
      return;
    }
    if (act === "notes") {
      const panel = card.querySelector(".order-notes");
      const btn = card.querySelector(".note-btn");
      const open = !panel.classList.contains("open");
      panel.classList.toggle("open", open);
      btn.classList.toggle("open", open);
      if (open) requestAnimationFrame(() => panel.querySelector("textarea")?.focus());
      return;
    }
    if (act === "work-start-today" || act === "work-end-today") {
      if (act === "work-end-today" && orderPlacedOnCalendar(order)) {
        toast("Конечную дату меняют, пока заказа нет в календаре");
        return;
      }
      setWorkToday(order, act === "work-start-today" ? "start" : "end");
      if (act === "work-end-today" && !dateDay(order.work_end)) toast("Есть позиция в работе — у заказа нет конечной даты");
      markDirty();
      renderOrders();
      return;
    }
    if (act === "share") {
      openShare(order);
      return;
    }
    if (act === "payall") {
      void payAllLines(order);
      return;
    }
    if (act === "del") {
      historyCommit();
      window.FinCalc?.pruneOrderLinks?.(order.id);
      state.doc.orders = state.doc.orders.filter((o) => o.id !== order.id);
      markDirty();
      renderOrders();
      undoToast(`Заказ ${order.number || ""} удалён`.trim());
      return;
    }
    if (act === "dupline") {
      const tr = e.target.closest("[data-line]");
      const idx = order.lines.findIndex((l) => l.id === tr?.dataset.line);
      if (idx < 0) return;
      const copy = JSON.parse(JSON.stringify(order.lines[idx]));
      copy.id = uid();
      copy.frozen = false;
      order.lines.splice(idx + 1, 0, copy);
      markDirty();
      renderOrders();
      requestAnimationFrame(() => focusLineCell(copy.id, 2));
      return;
    }
    if (act === "dup") {
      const copy = JSON.parse(JSON.stringify(order));
      copy.id = uid();
      copy.number = order.number;
      const name = String(order.name || "").trim();
      copy.name = name ? `${name} - копия` : "копия";
      copy.lines.forEach((l) => (l.id = uid()));
      state.doc.orders.push(copy);
      markDirty();
      renderOrders();
      requestAnimationFrame(() => {
        flashOrder(copy.id);
        const nameInput = orderCardBox(copy.id)?.querySelector('input[data-k="name"]');
        if (!nameInput) return;
        nameInput.focus();
        const end = nameInput.value.length;
        try { nameInput.setSelectionRange(end, end); } catch { /* ignore */ }
      });
      return;
    }
    if (act === "addline") {
      addOrderLine(order);
      return;
    }
    if (act === "addcost") {
      addExpenseLine(order);
      return;
    }
    if (act === "delline") {
      const tr = e.target.closest("tr.line-row[data-line]");
      const id = tr?.dataset.line;
      if (!id) return;
      if (order.lines.length <= 1) {
        toast("У заказа должна остаться хотя бы одна позиция. Удалите заказ целиком, если он не нужен.");
        return;
      }
      historyCommit();
      const lastCopy = removeOneLine(order, tr);
      if (lastCopy == null) return;
      if (lastCopy) window.FinCalc?.pruneOrderLinks?.(order.id, id);
      markDirty();
      renderOrders();
      undoToast("Строка удалена");
    }
  }

  let askToken = 0;
  let askTimer = 0;

  function closeAskModal() {
    clearTimeout(askTimer);
    askToken += 1;
    $("ask-modal")?.classList.remove("open", "is-busy");
  }

  function openAskModal(query) {
    const input = $("ask-query");
    if (input) input.value = query || "";
    $("ask-modal")?.classList.add("open");
    input?.focus();
    const end = input?.value.length || 0;
    input?.setSelectionRange(end, end);
    scheduleAsk(0);
  }

  function scheduleAsk(delay) {
    clearTimeout(askTimer);
    askTimer = setTimeout(runAskQuery, delay);
  }

  function askRow(row) {
    if (row.kind === "fold") {
      const box = document.createElement("details");
      box.className = "ask-fold";
      const summary = document.createElement("summary");
      summary.textContent = row.label || "Показать ещё";
      box.appendChild(summary);
      (row.rows || []).forEach((child) => box.appendChild(askRow(child)));
      return box;
    }
    if (row.kind === "metrics") {
      const box = document.createElement("div");
      box.className = "ask-metrics";
      (row.items || []).forEach((item) => {
        const span = document.createElement("span");
        span.textContent = item;
        box.appendChild(span);
      });
      return box;
    }
    if (row.kind === "group") {
      const box = document.createElement("div");
      box.className = "ask-group";
      const title = document.createElement("b");
      title.textContent = row.title || "";
      box.appendChild(title);
      if (row.meta) {
        const meta = document.createElement("span");
        meta.textContent = row.meta;
        box.appendChild(meta);
      }
      return box;
    }
    if (row.kind === "note") {
      const note = document.createElement("p");
      note.className = "ask-note";
      if (row.label) {
        const tag = document.createElement("b");
        tag.textContent = row.label;
        note.appendChild(tag);
      }
      note.appendChild(document.createTextNode(row.text || ""));
      return note;
    }
    if (row.kind === "item") {
      const line = document.createElement("div");
      line.className = "ask-item";
      const name = document.createElement("b");
      name.textContent = row.text || "";
      line.appendChild(name);
      if (row.meta) {
        const meta = document.createElement("span");
        meta.textContent = row.meta;
        line.appendChild(meta);
      }
      return line;
    }
    const line = document.createElement("p");
    line.className = "ask-line";
    line.textContent = row.text || "";
    return line;
  }

  function fillAskModal(data) {
    $("ask-title").textContent = data.title || "Найти";
    const lead = $("ask-lead");
    lead.textContent = data.lead || "";
    lead.hidden = !data.lead;
    const chips = $("ask-chips");
    chips.replaceChildren();
    (data.chips || []).forEach((chip) => {
      const span = document.createElement("span");
      span.textContent = chip;
      chips.appendChild(span);
    });
    const body = $("ask-body");
    body.replaceChildren();
    (data.sections || []).forEach((section) => {
      const card = document.createElement("section");
      card.className = "ask-section";
      const heading = document.createElement("h4");
      heading.textContent = section.title || "Найти";
      card.appendChild(heading);
      (section.rows || []).forEach((row) => card.appendChild(askRow(row)));
      body.appendChild(card);
    });
  }

  async function runAskQuery() {
    const query = String($("ask-query")?.value || "").trim();
    const token = ++askToken;
    const modal = $("ask-modal");
    if (!query) {
      fillAskModal({
        title: "Найти",
        lead: "Введите запрос — долги, номер, имя или продукт.",
        chips: [],
        sections: [],
      });
      paintAskHints([]);
      modal?.classList.remove("is-busy");
      return;
    }
    modal?.classList.add("is-busy");
    try {
      const payload = { query, doc: state.doc || null };
      if (dictionaryBook) payload.book = dictionaryBook;
      const data = await apiPost("/api/ask", payload);
      if (token !== askToken) return;
      paintAskHints(data.hints || []);
      if (data.hintOnly) {
        fillAskModal({
          title: data.title || "Варианты",
          lead: data.lead || "",
          chips: [],
          sections: data.sections || [],
        });
        return;
      }
      fillAskModal(data);
    } catch (err) {
      if (token !== askToken) return;
      fillAskModal({
        title: "Найти",
        lead: "",
        chips: [],
        sections: [{ title: "Найти", rows: [{ kind: "text", text: err?.message || "Не удалось собрать ответ." }] }],
      });
    } finally {
      if (token === askToken) modal?.classList.remove("is-busy");
    }
  }

  function runAssistantAsk() {
    openAskModal(String($("palette-input")?.value || "").trim());
  }



  function initMiniAppWindowTooltips() {
    const tooltip = document.createElement("div");
    tooltip.className = "mini-app-window-tooltip";
    tooltip.setAttribute("role", "tooltip");
    document.body.appendChild(tooltip);

    let activeButton = null;

    const positionTooltip = (x, y) => {
      const left = Math.max(8, Math.min(
        window.innerWidth - tooltip.offsetWidth - 8,
        x
      ));
      const top = Math.max(8, Math.min(
        window.innerHeight - tooltip.offsetHeight - 8,
        y
      ));

      tooltip.style.left = left + "px";
      tooltip.style.top = top + "px";
    };

    const showTooltip = (button, x, y) => {
      if (!button) return;

      if (activeButton !== button) {
        hideTooltip();
        activeButton = button;
        button.dataset.miniAppTooltip = button.getAttribute("title") || "";
        button.removeAttribute("title");
        tooltip.textContent = button.dataset.miniAppTooltip;
      }

      if (!tooltip.textContent) return;

      positionTooltip(x, y);
      tooltip.classList.add("is-visible");
    };

    const hideTooltip = () => {
      if (activeButton?.dataset.miniAppTooltip !== undefined) {
        activeButton.setAttribute("title", activeButton.dataset.miniAppTooltip);
        delete activeButton.dataset.miniAppTooltip;
      }

      activeButton = null;
      tooltip.classList.remove("is-visible");
    };

    document.addEventListener("pointerover", (event) => {
      const button = event.target.closest?.(
        ".mini-app-float__close, .mini-app-float__maximize"
      );
      if (!button || button === activeButton) return;

      showTooltip(button, event.clientX + 12, event.clientY + 12);
    });

    document.addEventListener("pointermove", (event) => {
      if (!activeButton) return;
      positionTooltip(event.clientX + 12, event.clientY + 12);
    });

    document.addEventListener("pointerout", (event) => {
      if (!activeButton || activeButton.contains(event.relatedTarget)) return;
      hideTooltip();
    });

    document.addEventListener("focusin", (event) => {
      const button = event.target.closest?.(
        ".mini-app-float__close, .mini-app-float__maximize"
      );
      if (!button) return;

      const rect = button.getBoundingClientRect();
      showTooltip(button, rect.left, rect.bottom + 6);
    });

    document.addEventListener("focusout", (event) => {
      if (activeButton && !activeButton.contains(event.relatedTarget)) {
        hideTooltip();
      }
    });

    window.addEventListener("blur", hideTooltip);
  }

  const miniAppTooltipStyle = document.createElement("style");
  miniAppTooltipStyle.textContent = `
    .mini-app-window-tooltip {
      position: fixed;
      z-index: 2147483647;
      max-width: 260px;
      padding: 7px 10px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--card);
      color: var(--ink);
      font: 11px/1.35 Inter, "Segoe UI", sans-serif;
      box-shadow: 0 8px 24px #0004;
      pointer-events: none;
      opacity: 0;
      transform: translateY(3px);
      transition: opacity .12s, transform .12s;
    }

    .mini-app-window-tooltip.is-visible {
      opacity: 1;
      transform: translateY(0);
    }
  `;
  document.head.appendChild(miniAppTooltipStyle);
  initMiniAppWindowTooltips();

  let miniAppZIndex = 2147483000;
  function focusMiniApp(panel) {
    if (!panel || panel.hidden) return;
    miniAppZIndex = Math.min(2147483640, miniAppZIndex + 1);
    panel.style.zIndex = String(miniAppZIndex);
  }
  window.addEventListener("message", (event) => {
    if (event.data?.type !== "finmaster-mini-app-focus") return;
    const id = event.data.app === "currency-rates" ? "currency-rates-panel" : event.data.app === "typescript-calculator" ? "typescript-calculator-panel" : ["notes-tasks", "text-compare"].includes(event.data.app) ? event.data.app + "-panel" : "";
    const panel = id ? document.getElementById(id) : null;
    if (panel && event.source === panel.querySelector("iframe")?.contentWindow) focusMiniApp(panel);
  });

  function notesReportKey() {
    return state.doc ? String(state.doc.id || state.path || "") : "";
  }

  function syncNotesMiniApp() {
    const panel = $("notes-tasks-panel");
    const frame = panel?.querySelector("iframe");
    if (!frame?.contentWindow) return;

    frame.contentWindow.postMessage({
      type: "finmaster-notes-init",
      data: Array.isArray(state.doc?.notes_tasks) ? state.doc.notes_tasks : [],
      reportKey: notesReportKey(),
    }, "*");
  }

  window.addEventListener("finmaster-report-changed", syncNotesMiniApp);

  window.addEventListener("message", (event) => {
    if (!event.data) return;

    const sourceFrame = [...document.querySelectorAll(".mini-app-float iframe")]
      .find((frame) => frame.contentWindow === event.source);
    const sourcePanel = sourceFrame?.closest(".mini-app-float");

    if (!sourcePanel || sourcePanel.id !== "notes-tasks-panel") return;

    if (event.data.type === "finmaster-notes-request") {
      syncNotesMiniApp();
      return;
    }

    if (
      event.data.type === "finmaster-notes-save" &&
      Array.isArray(event.data.data) &&
      state.doc &&
      event.data.reportKey === notesReportKey()
    ) {
      state.doc.notes_tasks = event.data.data;
      markDirty("Заметки");
    }
  });

  function openTypescriptCalculator() {
    let panel = $("typescript-calculator-panel");
    if (!panel) {
      panel = document.createElement("section");
      panel.id = "typescript-calculator-panel";
      panel.className = "mini-app-float";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "Классический калькулятор");
      panel.innerHTML = `
        <header class="mini-app-float__bar">
          <span class="mini-app-float__title"><span class="mini-app-float__mark" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><rect x="7" y="5.5" width="10" height="4" rx=".8"/><path d="M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01"/></svg></span> Классический калькулятор</span>
          <button type="button" class="mini-app-float__close" aria-label="Закрыть калькулятор" title="Закрыть">×</button>
        </header>
        <iframe class="mini-app-float__content" src="/typescript-calculator" title="Классический калькулятор"></iframe>
      `;
      document.body.appendChild(panel);
      panel.addEventListener("pointerenter", () => focusMiniApp(panel));
      panel.addEventListener("pointerdown", () => focusMiniApp(panel), true);
      panel.querySelector(".mini-app-float__close")?.addEventListener("click", () => { panel.hidden = true; panel.style.display = "none"; });

      const bar = panel.querySelector(".mini-app-float__bar");
      let drag = null;
      bar?.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;
        const rect = panel.getBoundingClientRect();
        drag = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        bar.setPointerCapture(event.pointerId);
      });
      bar?.addEventListener("pointermove", (event) => {
        if (!drag) return;
        const left = Math.max(0, Math.min(window.innerWidth - panel.offsetWidth, event.clientX - drag.x));
        const top = Math.max(0, Math.min(window.innerHeight - 48, event.clientY - drag.y));
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
        panel.style.right = "auto";
      });
      const stopDrag = () => { drag = null; };
      bar?.addEventListener("pointerup", stopDrag);
      bar?.addEventListener("pointercancel", stopDrag);
    }
    panel.hidden = false;
    panel.style.display = "flex";
    focusMiniApp(panel);
  }

  function openSimpleMiniApp(app, title, mark) {
    const id = app + "-panel";
    let panel = $(id);
    if (!panel) {
      panel = document.createElement("section");
      panel.id = id;
      panel.className = "mini-app-float";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", title);
      panel.innerHTML = `
        <header class="mini-app-float__bar">
          <span class="mini-app-float__title">
            <span class="mini-app-float__mark" aria-hidden="true">${mark}</span>
            ${title}
          </span>
          <button type="button" class="mini-app-float__maximize" aria-label="Развернуть на весь экран" title="Развернуть на весь экран">⛶</button>
          <button type="button" class="mini-app-float__close" aria-label="Закрыть" title="Закрыть">×</button>
        </header>
        <iframe class="mini-app-float__content" src="/mini-apps/${app}/index.html" title="${title}"></iframe>
        <div class="mini-app-float__resize" role="separator" aria-label="Изменить размер окна"></div>
      `;

      document.body.appendChild(panel);
      panel.addEventListener("pointerenter", () => focusMiniApp(panel));
      panel.addEventListener("pointerdown", () => focusMiniApp(panel), true);
      panel.querySelector(".mini-app-float__close")?.addEventListener("click", () => {
        panel.hidden = true;
        panel.style.display = "none";
      });
      panel.querySelector(".mini-app-float__maximize")?.addEventListener("click", () => {
        panel.classList.toggle("mini-app-float--maximized");
      });

      panel.style.width = "1176px";
      panel.style.height = "768px";
      panel.style.maxWidth = "calc(100vw - 24px)";
      panel.style.maxHeight = "calc(100vh - 24px)";

      const bar = panel.querySelector(".mini-app-float__bar");
      const grip = panel.querySelector(".mini-app-float__resize");
      let drag = null;
      let resize = null;

      bar?.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;

        const rect = panel.getBoundingClientRect();
        drag = {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        };
        bar.setPointerCapture(event.pointerId);
      });

      bar?.addEventListener("pointermove", (event) => {
        if (!drag) return;

        panel.style.left = Math.max(
          0,
          Math.min(innerWidth - panel.offsetWidth, event.clientX - drag.x)
        ) + "px";
        panel.style.top = Math.max(
          0,
          Math.min(innerHeight - 48, event.clientY - drag.y)
        ) + "px";
        panel.style.right = "auto";
      });

      const stopDragging = () => {
        drag = null;
      };
      bar?.addEventListener("pointerup", stopDragging);
      bar?.addEventListener("pointercancel", stopDragging);

      grip?.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();

        const rect = panel.getBoundingClientRect();
        resize = {
          x: event.clientX,
          y: event.clientY,
          width: rect.width,
          height: rect.height,
        };
        grip.setPointerCapture(event.pointerId);
      });

      grip?.addEventListener("pointermove", (event) => {
        if (!resize) return;

        panel.style.width = Math.max(
          360,
          Math.min(innerWidth - 16, resize.width + event.clientX - resize.x)
        ) + "px";
        panel.style.height = Math.max(
          320,
          Math.min(innerHeight - 16, resize.height + event.clientY - resize.y)
        ) + "px";
      });

      const stopResizing = () => {
        resize = null;
      };
      grip?.addEventListener("pointerup", stopResizing);
      grip?.addEventListener("pointercancel", stopResizing);
    }
    panel.hidden=false;panel.style.display="flex";focusMiniApp(panel);
  }

  function openCurrencyRates() {
    let panel = $("currency-rates-panel");
    if (!panel) {
      panel = document.createElement("section");
      panel.id = "currency-rates-panel";
      panel.className = "mini-app-float";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "Курсы валют");
      panel.innerHTML = `
        <header class="mini-app-float__bar">
          <span class="mini-app-float__title"><span class="mini-app-float__mark" aria-hidden="true">💱</span> Курсы валют</span>
          <button type="button" class="mini-app-float__close" aria-label="Закрыть курсы валют" title="Закрыть">×</button>
        </header>
        <iframe class="mini-app-float__content" src="/currency-rates" title="Курсы валют"></iframe><div class="mini-app-float__resize" role="separator" aria-label="Изменить размер окна"></div>`;
      document.body.appendChild(panel);
      panel.addEventListener("pointerenter", () => focusMiniApp(panel));
      panel.addEventListener("pointerdown", () => focusMiniApp(panel), true);
      const frame = panel.querySelector("iframe");
      const grip = panel.querySelector(".mini-app-float__resize");
      const sizeKey = "finmaster.currency.window";
      try {
        const saved = JSON.parse(localStorage.getItem(sizeKey) || "null");
        if (saved && Number.isFinite(Number(saved.w)) && Number.isFinite(Number(saved.h))) {
          const maxW = Math.max(280, window.innerWidth - 24);
          panel.style.width = Math.min(maxW, Math.max(Math.min(680, maxW), Number(saved.w))) + "px";
          panel.style.height = Math.min(Math.max(360, window.innerHeight - 24), Math.max(360, Number(saved.h))) + "px";
        }
      } catch (_) {}
      let resize = null;
      grip?.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = panel.getBoundingClientRect();
        resize = { x: event.clientX, y: event.clientY, w: rect.width, h: rect.height };
        grip.setPointerCapture(event.pointerId);
        focusMiniApp(panel);
      });
      grip?.addEventListener("pointermove", event => {
        if (!resize) return;
        const maxW = Math.max(280, window.innerWidth - 24), maxH = Math.max(360, window.innerHeight - 24), minW = Math.min(680, maxW);
        panel.style.width = Math.min(maxW, Math.max(minW, resize.w + event.clientX - resize.x)) + "px";
        panel.style.height = Math.min(maxH, Math.max(360, resize.h + event.clientY - resize.y)) + "px";
      });
      const stopResize = () => {
        if (!resize) return;
        const rect = panel.getBoundingClientRect();
        try { localStorage.setItem(sizeKey, JSON.stringify({ w: Math.round(rect.width), h: Math.round(rect.height) })); } catch (_) {}
        resize = null;
      };
      grip?.addEventListener("pointerup", stopResize);
      grip?.addEventListener("pointercancel", stopResize);

      panel.querySelector(".mini-app-float__close")?.addEventListener("click", () => { panel.hidden = true; panel.style.display = "none"; });
      window.addEventListener("finmaster-currency-history-sync", () => {
        if (!state.doc || !frame.contentWindow) return;
        frame.contentWindow.postMessage({ type: "finmaster-currency-init", favorites: Array.isArray(state.doc.currency_favorites) ? state.doc.currency_favorites : ["USD", "GBP", "CZK", "RUB"], base: state.doc.currency_base || "EUR" }, "*");
      });
      window.addEventListener("message", (event) => {
        if (event.source !== frame.contentWindow || !event.data) return;
        if (event.data.type === "finmaster-currency-request" || event.data.type === "finmaster-currency-ready") {
          frame.contentWindow.postMessage({ type: "finmaster-currency-init", favorites: Array.isArray(state.doc?.currency_favorites) ? state.doc.currency_favorites : ["USD", "GBP", "CZK", "RUB"], base: state.doc?.currency_base || "EUR" }, "*");
        } else if (event.data.type === "finmaster-currency-preferences" && state.doc && Array.isArray(event.data.favorites)) {
          const clean = [...new Set(event.data.favorites.filter(code => typeof code === "string" && /^[A-Z]{3}$/.test(code)))].slice(0, 80);
          if (JSON.stringify(clean) !== JSON.stringify(state.doc.currency_favorites || []) || (event.data.base && event.data.base !== state.doc.currency_base)) {
            state.doc.currency_favorites = clean;
            if (/^[A-Z]{3}$/.test(event.data.base || "")) state.doc.currency_base = event.data.base;
            markDirty();
          }
        }
      });
      const bar = panel.querySelector(".mini-app-float__bar");
      let drag = null;
      bar?.addEventListener("pointerdown", (event) => { if (event.target.closest("button")) return; const rect=panel.getBoundingClientRect(); drag={x:event.clientX-rect.left,y:event.clientY-rect.top}; bar.setPointerCapture(event.pointerId); });
      bar?.addEventListener("pointermove", (event) => { if (!drag) return; panel.style.left=Math.max(0,Math.min(window.innerWidth-panel.offsetWidth,event.clientX-drag.x))+"px"; panel.style.top=Math.max(0,Math.min(window.innerHeight-48,event.clientY-drag.y))+"px"; panel.style.right="auto"; });
      const stop=()=>{drag=null}; bar?.addEventListener("pointerup",stop); bar?.addEventListener("pointercancel",stop);
    }
    panel.hidden=false; panel.style.display="flex"; focusMiniApp(panel);
  }

  function initSidebarQuickbar() {
    const host = $("sidebar-quickbar");
    const toggle = $("sidebar-quickbar-toggle");
    const popover = $("sidebar-quickbar-popover");
    if (!host || !toggle || !popover || host.dataset.bound) return;
    host.dataset.bound = "1";

    const actions = [...host.querySelectorAll("[data-quick-action]")];
    const popoverActions = actions.map((button) => {
      const clone = button.cloneNode(true);
      clone.removeAttribute("id");
      clone.setAttribute("tabindex", "0");
      popover.appendChild(clone);
      return clone;
    });


    const enableHorizontalWheel = (element) => {
      element.addEventListener("wheel", (event) => {
        if (element.scrollWidth <= element.clientWidth + 1) return;
        const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        if (!delta) return;
        event.preventDefault();
        element.scrollLeft += delta;
      }, { passive: false });
    };
    const quickbarItems = host.querySelector(".sidebar-quickbar-items");
    if (quickbarItems) enableHorizontalWheel(quickbarItems);
    enableHorizontalWheel(popover);

    popover.classList.add("is-portal");
    document.body.appendChild(popover);

    const placePopover = () => {
      const rect = toggle.getBoundingClientRect();
      const width = Math.min(popover.scrollWidth || 260, window.innerWidth - 88);
      const left = Math.max(8, Math.min(rect.right + 12, window.innerWidth - width - 8));
      const height = popover.offsetHeight || 74;
      const top = Math.max(8, rect.top - height - 10);
      popover.classList.toggle("has-overflow", popover.scrollWidth > popover.clientWidth + 1);
      popover.style.left = left + "px";
      popover.style.top = top + "px";
    };

    const close = () => {
      if (popover.hidden) return;
      popover.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "Открыть палитру быстрых действий");
      const finish = (event) => {
        if (event && event.target !== popover) return;
        popover.removeEventListener("transitionend", finish);
        if (!popover.classList.contains("is-open")) popover.hidden = true;
      };
      popover.addEventListener("transitionend", finish);
    };
    const open = () => {
      popover.hidden = false;
      placePopover();
      requestAnimationFrame(() => {
        placePopover();
        popover.classList.add("is-open");
      });
      toggle.setAttribute("aria-expanded", "true");
      toggle.setAttribute("aria-label", "Закрыть палитру быстрых действий");
    };
    const run = (button) => {
      const action = button?.dataset.quickAction;
      close();
      if (action === "console") $("remote-console-open")?.click();
      else if (action === "dictionary") $("dictionary-open")?.click();
      else if (action === "search") $("palette-ask")?.click();
      else if (action === "typescript-calculator") openTypescriptCalculator();
      else if (action === "currency-rates") openCurrencyRates();
      else if (action === "notes-tasks") openSimpleMiniApp("notes-tasks", "Заметки", "✎");
      else if (action === "text-compare") openSimpleMiniApp("text-compare", "Сравнение текста", "⇄");
    };

    actions.forEach((button) => button.addEventListener("click", () => run(button)));
    popoverActions.forEach((button) => button.addEventListener("click", () => run(button)));
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      if (popover.hidden || !popover.classList.contains("is-open")) open();
      else close();
    });
    document.addEventListener("pointerdown", (event) => {
      if (!host.contains(event.target) && !popover.contains(event.target)) close();
    });
    window.addEventListener("resize", () => {
      if (!popover.hidden) placePopover();
    });
    window.addEventListener("scroll", () => {
      if (!popover.hidden) placePopover();
    }, true);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !popover.hidden) {
        close();
        toggle.focus();
      }
    });
  }

  initSidebarQuickbar();

  const miniMaxStyle = document.createElement("style");
  miniMaxStyle.textContent = `
    .mini-app-float--maximized {
      position: fixed !important;
      inset: 20px !important;
      width: auto !important;
      height: auto !important;
      max-width: none !important;
      max-height: none !important;
      z-index: 2147483640 !important;
    }

    .mini-app-float--maximized .mini-app-float__content {
      flex: 1;
      min-height: 0;
    }
  `;
  document.head.appendChild(miniMaxStyle);
