(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);
    const STORAGE_KEY = "finmaster.notesTasks.v1";

    let records = [];
    let currentTab = "notes";
    let selectedId = "";
    let saveTimer = 0;
    let reportStorage = false;

    const timestamp = () => new Date().toISOString();

    function escapeHtml(value) {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };

        return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
    }

    function updateCounters() {
        $("notes-count").textContent = records.filter((item) => item.type === "notes").length;
        $("tasks-count").textContent = records.filter((item) => item.type === "tasks" && !item.done).length;
        $("total").textContent = records.length + " записей";
    }

    function showToast(message) {
        $("toast").textContent = message;
        $("toast").classList.add("show");

        setTimeout(() => {
            $("toast").classList.remove("show");
        }, 1700);
    }

    function addHistory(item, action) {
        item.history = item.history || [];
        item.history.unshift({ at: timestamp(), action });
        item.history = item.history.slice(0, 40);
    }

    function loadRecords() {
        try {
            records = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");

            if (!Array.isArray(records)) {
                records = [];
            }
        } catch {
            records = [];
        }

        parent.postMessage({ type: "finmaster-notes-request" }, "*");
    }

    function saveRecords() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
        } catch {
            // Storage may be unavailable or full.
        }

        if (reportStorage) {
            parent.postMessage({
                type: "finmaster-notes-save",
                data: records
            }, "*");
        }

        $("status").textContent = "Сохранено · " + new Date().toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit"
        });

        updateCounters();
    }

    window.addEventListener("message", (event) => {
        if (event.data?.type !== "finmaster-notes-init" || !Array.isArray(event.data.data)) {
            return;
        }

        reportStorage = true;
        records = event.data.data;

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
        } catch {
            // Storage may be unavailable or full.
        }

        renderList();
        renderEditor();
    });

    function getFilteredRecords() {
        const query = $("search").value.toLowerCase();
        const filter = $("filter").value;
        const sort = $("sort").value;

        let result = records.filter((item) => {
            const text = (item.title + " " + item.body + " " + item.tags).toLowerCase();
            return item.type === currentTab && text.includes(query);
        });

        if (filter === "pinned") {
            result = result.filter((item) => item.pinned);
        } else if (filter === "active") {
            result = result.filter((item) => !item.done);
        } else if (filter === "done") {
            result = result.filter((item) => item.done);
        }

        result.sort((first, second) => {
            if (sort === "title") {
                return first.title.localeCompare(second.title, "ru");
            }

            if (sort === "due") {
                return (first.due || "9999").localeCompare(second.due || "9999");
            }

            if (sort === "priority") {
                return (second.priority || 0) - (first.priority || 0);
            }

            return (second.updated || "").localeCompare(first.updated || "");
        });

        return result;
    }

    function renderActivity() {
        const history = records
            .flatMap((item) => (item.history || []).map((entry) => ({ item, entry })))
            .sort((first, second) => second.entry.at.localeCompare(first.entry.at));

        if (!history.length) {
            $("list").innerHTML = `
                <div class="empty">
                    <b>История пока пуста</b>
                    <p>Здесь появятся записи о создании, изменении, закреплении и выполнении.</p>
                </div>
            `;
            updateCounters();
            return;
        }

        $("list").innerHTML = history.map(({ item, entry }) => `
            <div class="entry" data-id="${escapeHtml(item.id)}">
                <div class="summary">
                    <strong>${escapeHtml(entry.action)}</strong>
                    <p>${escapeHtml(item.title || "Без названия")}</p>
                    <small>${new Date(entry.at).toLocaleString("ru-RU")}</small>
                </div>
            </div>
        `).join("");

        updateCounters();
    }

    function renderList() {
        if (currentTab === "activity") {
            renderActivity();
            return;
        }

        const filteredRecords = getFilteredRecords();

        if (!filteredRecords.length) {
            $("list").innerHTML = `
                <div class="empty">
                    <b>Ничего не найдено</b>
                    <p>Создайте запись или измените фильтр.</p>
                </div>
            `;
            updateCounters();
            return;
        }

        $("list").innerHTML = filteredRecords.map((item) => `
            <div class="entry ${item.id === selectedId ? "active" : ""}" data-id="${escapeHtml(item.id)}">
                <input class="check" type="checkbox" ${item.done ? "checked" : ""} data-done="${escapeHtml(item.id)}">
                <div class="summary">
                    <strong>
                        ${escapeHtml(item.title || "Без названия")}
                        ${item.pinned ? '<span class="pin">◆</span>' : ""}
                    </strong>
                    <p>${escapeHtml(item.body.replace(/\s+/g, " ").slice(0, 95))}</p>
                    <small>
                        ${escapeHtml(item.tags || "Без меток")}
                        ${item.due ? " · " + escapeHtml(item.due) : ""}
                    </small>
                </div>
            </div>
        `).join("");

        updateCounters();
    }

    function renderEmptyEditor() {
        $("editor").innerHTML = `
            <div class="empty">
                <div>✦</div>
                <b>Освободите место в голове</b>
                <p>Создайте заметку или задачу — она сохранится автоматически.</p>
                <button class="primary" id="empty-new">Создать первую запись</button>
            </div>
        `;
    }

    function renderHistory(item) {
        const entries = (item.history || []).map((entry) => `
            <p>
                <small>${new Date(entry.at).toLocaleString("ru-RU")}</small>
                — ${escapeHtml(entry.action)}
            </p>
        `).join("");

        $("history-box").innerHTML = "<h4>История действий</h4>" + (entries || "История пока пуста");
    }

    function bindEditorEvents(item) {
        ["title", "body", "tags", "due", "priority", "done"].forEach((fieldId) => {
            $(fieldId).addEventListener("input", () => {
                clearTimeout(saveTimer);

                saveTimer = setTimeout(() => {
                    const previous = {
                        title: item.title,
                        body: item.body,
                        tags: item.tags,
                        due: item.due,
                        priority: item.priority,
                        done: item.done
                    };

                    item.title = $("title").value;
                    item.body = $("body").value;
                    item.tags = $("tags").value;
                    item.due = $("due").value;
                    item.priority = +$("priority").value;
                    item.done = $("done").checked;
                    item.updated = timestamp();

                    if (previous.title !== item.title) {
                        addHistory(item, "Изменено название");
                    } else if (previous.body !== item.body) {
                        addHistory(item, "Изменено содержимое заметки");
                    } else if (previous.tags !== item.tags) {
                        addHistory(item, "Обновлены метки");
                    } else if (previous.due !== item.due) {
                        addHistory(item, "Изменён срок задачи");
                    } else if (previous.priority !== item.priority) {
                        addHistory(item, "Изменён приоритет задачи");
                    } else if (previous.done !== item.done) {
                        addHistory(item, item.done
                            ? "Задача отмечена выполненной"
                            : "Задача возвращена в работу");
                    }

                    saveRecords();
                    renderList();
                    renderEditor();
                }, 250);
            });
        });

        $("pin").onclick = () => {
            item.pinned = !item.pinned;
            item.updated = timestamp();

            addHistory(item, item.pinned ? "Запись закреплена" : "Закрепление снято");
            saveRecords();
            renderList();
            renderEditor();
        };

        $("delete").onclick = () => {
            if (!confirm("Удалить запись «" + item.title + "»?")) {
                return;
            }

            records = records.filter((record) => record.id !== item.id);
            selectedId = "";

            saveRecords();
            renderList();
            renderEditor();
            showToast("Запись удалена");
        };

        $("history").onclick = () => renderHistory(item);
    }

    function renderEditor() {
        const item = records.find((record) => record.id === selectedId);

        if (!item) {
            renderEmptyEditor();
            return;
        }

        $("editor").innerHTML = `
            <div class="edit">
                <div class="edit-head">
                    <span>${item.type === "tasks" ? "☑ Задача" : "✎ Заметка"}</span>
                    <div>
                        <button id="pin">${item.pinned ? "◆ Закреплена" : "◇ Закрепить"}</button>
                        <button id="delete" class="danger">Удалить</button>
                    </div>
                </div>

                <input class="title" id="title" value="${escapeHtml(item.title)}" placeholder="Название">

                <div class="meta">
                    <select id="priority">
                        <option value="0">Обычный приоритет</option>
                        <option value="1">Средний приоритет</option>
                        <option value="2">Высокий приоритет</option>
                    </select>
                    <input id="due" type="date" value="${escapeHtml(item.due || "")}" title="Срок">
                    <input id="tags" value="${escapeHtml(item.tags || "")}" placeholder="Метки через запятую">
                </div>

                <textarea id="body" placeholder="Запишите мысль, подробности или план…">${escapeHtml(item.body)}</textarea>

                <div class="edit-foot">
                    <label>
                        <input id="done" type="checkbox" ${item.done ? "checked" : ""} ${item.type === "notes" ? "disabled" : ""}>
                        Выполнено
                    </label>
                    <small>Изменено ${new Date(item.updated).toLocaleString("ru-RU")}</small>
                </div>

                <div class="edit-foot">
                    <button id="history">История изменений</button>
                    <small>Автосохранение · локально в этом браузере</small>
                </div>

                <div id="history-box"></div>
            </div>
        `;

        $("priority").value = String(item.priority || 0);
        bindEditorEvents(item);
    }

    function createRecord() {
        const item = {
            id: crypto.randomUUID(),
            type: currentTab,
            title: "",
            body: "",
            tags: "",
            due: "",
            priority: 0,
            done: false,
            pinned: false,
            created: timestamp(),
            updated: timestamp(),
            history: []
        };

        addHistory(item, currentTab === "tasks" ? "Создана задача" : "Создана заметка");
        records.unshift(item);
        selectedId = item.id;

        saveRecords();
        renderList();
        renderEditor();
        $("title")?.focus();
    }

    document.querySelectorAll("[data-tab]").forEach((button) => {
        button.onclick = () => {
            currentTab = button.dataset.tab;

            document.querySelectorAll("[data-tab]").forEach((tabButton) => {
                tabButton.classList.toggle("active", tabButton === button);
            });

            $("filter").value = "all";
            selectedId = "";

            renderList();
            renderEditor();
        };
    });

    $("new").onclick = createRecord;

    $("editor").addEventListener("click", (event) => {
        if (event.target.closest("#empty-new")) {
            createRecord();
        }
    });

    $("search").oninput = renderList;
    $("filter").onchange = renderList;
    $("sort").onchange = renderList;

    $("list").onclick = (event) => {
        const checkbox = event.target.closest("[data-done]");

        if (checkbox) {
            const item = records.find((record) => record.id === checkbox.dataset.done);

            item.done = checkbox.checked;
            item.updated = timestamp();
            addHistory(item, item.done
                ? "Задача отмечена выполненной"
                : "Задача возвращена в работу");

            saveRecords();
            renderList();
            renderEditor();
            return;
        }

        const row = event.target.closest("[data-id]");

        if (row) {
            selectedId = row.dataset.id;
            renderList();
            renderEditor();
        }
    };

    $("export").onclick = () => {
        const file = new Blob([JSON.stringify(records, null, 2)], {
            type: "application/json"
        });
        const link = document.createElement("a");

        link.href = URL.createObjectURL(file);
        link.download = "finmaster-notes-tasks.json";
        link.click();
        URL.revokeObjectURL(link.href);

        showToast("Экспорт готов");
    };

    $("import").onclick = () => $("file").click();

    $("file").onchange = async (event) => {
        try {
            const imported = JSON.parse(await event.target.files[0].text());

            if (!Array.isArray(imported)) {
                throw new Error("Некорректный формат данных");
            }

            if (records.length && !confirm("Импорт заменит текущие заметки и задачи. Продолжить?")) {
                return;
            }

            records = imported;
            saveRecords();
            renderList();
            renderEditor();
            showToast("Импортировано");
        } catch {
            showToast("Не удалось импортировать файл");
        }
    };

    loadRecords();
    renderList();
    renderEditor();
})();
