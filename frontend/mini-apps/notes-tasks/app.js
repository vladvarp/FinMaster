(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);
    let notes = [];
    let selectedId = "";
    let saveTimer = 0;
    let parentStorageLoaded = false;
    let activeReportKey = "";
    let storageRequestTimer = 0;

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

    function normalizeNotes(items) {
        if (!Array.isArray(items)) {
            return [];
        }

        return items.map((item) => ({
            id: String(item?.id || crypto.randomUUID()),
            title: String(item?.title || ""),
            body: String(item?.body || ""),
            created: item?.created || timestamp(),
            updated: item?.updated || item?.created || timestamp()
        }));
    }

    function updateCounters() {
        $("total").textContent = notes.length + (notes.length === 1 ? " заметка" : " заметок");
    }

    function showToast(message) {
        $("toast").textContent = message;
        $("toast").classList.add("show");

        setTimeout(() => {
            $("toast").classList.remove("show");
        }, 1700);
    }

    function requestParentStorage() {
        if (parentStorageLoaded) {
            return;
        }

        parent.postMessage({ type: "finmaster-notes-request" }, "*");
        storageRequestTimer = setTimeout(requestParentStorage, 300);
    }

    function saveNotes() {
        notes = normalizeNotes(notes);

        if (!parentStorageLoaded) {
            $("status").textContent = "Ожидание загрузки отчёта…";
            return;
        }

        parent.postMessage({
            type: "finmaster-notes-save",
            reportKey: activeReportKey,
            data: notes
        }, "*");

        $("status").textContent = "Сохранено · " + new Date().toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit"
        });

        updateCounters();
        renderList();
    }

    window.addEventListener("message", (event) => {
        if (
            event.source !== parent ||
            event.data?.type !== "finmaster-notes-init" ||
            !Array.isArray(event.data.data)
        ) {
            return;
        }

        parentStorageLoaded = true;
        clearTimeout(storageRequestTimer);
        clearTimeout(saveTimer);
        activeReportKey = String(event.data.reportKey || "");
        notes = normalizeNotes(event.data.data);
        selectedId = "";

        renderList();
        renderEditor();
    });

    function getVisibleNotes() {
        const query = $("search").value.trim().toLocaleLowerCase("ru");

        return notes
            .filter((note) => {
                return (note.title + " " + note.body).toLocaleLowerCase("ru").includes(query);
            })
            .sort((first, second) => {
                return (second.updated || "").localeCompare(first.updated || "");
            });
    }

    function renderList() {
        const visibleNotes = getVisibleNotes();

        if (!visibleNotes.length) {
            $("list").innerHTML = notes.length
                ? '<div class="empty-list">Ничего не найдено</div>'
                : '<div class="empty-list">Здесь пока пусто</div>';
            updateCounters();
            return;
        }

        $("list").innerHTML = visibleNotes.map((note) => `
            <button class="note-item ${note.id === selectedId ? "active" : ""}" data-id="${escapeHtml(note.id)}">
                <strong>${escapeHtml(note.title || "Без названия")}</strong>
                <span>${escapeHtml(note.body.replace(/\s+/g, " ").slice(0, 110) || "Пустая заметка")}</span>
                <small>${escapeHtml(new Date(note.updated).toLocaleDateString("ru-RU"))}</small>
            </button>
        `).join("");

        updateCounters();
    }

    function renderEmptyEditor() {
        $("editor").innerHTML = `
            <div class="empty-editor">
                <div class="empty-icon">✎</div>
                <strong>Новая мысль начинается здесь</strong>
                <span>Создайте заметку, чтобы записать её и не держать в голове.</span>
                <button class="primary" id="empty-new">Создать заметку</button>
            </div>
        `;
    }

    function renderEditor() {
        const note = notes.find((item) => item.id === selectedId);

        if (!note) {
            renderEmptyEditor();
            return;
        }

        $("editor").innerHTML = `
            <div class="note-editor">
                <input
                    class="note-title"
                    id="title"
                    value="${escapeHtml(note.title)}"
                    placeholder="Название заметки"
                    aria-label="Название заметки"
                >
                <textarea
                    id="body"
                    placeholder="Начните писать…"
                    aria-label="Текст заметки"
                >${escapeHtml(note.body)}</textarea>
                <div class="editor-footer">
                    <span id="save-state">Автосохранение</span>
                    <button class="delete-button" id="delete" title="Удалить заметку">Удалить заметку</button>
                </div>
            </div>
        `;

        bindEditorEvents(note);
    }

    function bindEditorEvents(note) {
        ["title", "body"].forEach((fieldId) => {
            $(fieldId).addEventListener("input", () => {
                clearTimeout(saveTimer);
                $("save-state").textContent = "Сохранение…";

                saveTimer = setTimeout(() => {
                    note.title = $("title").value;
                    note.body = $("body").value;
                    note.updated = timestamp();
                    saveNotes();
                    $("save-state").textContent = "Сохранено";
                }, 300);
            });
        });

        $("delete").onclick = async () => {
            const requestId = crypto.randomUUID();
            const confirmed = await new Promise((resolve) => {
                const handleResponse = (event) => {
                    if (
                        event.source !== parent ||
                        event.data?.type !== "finmaster-notes-delete-result" ||
                        event.data.requestId !== requestId
                    ) {
                        return;
                    }

                    window.removeEventListener("message", handleResponse);
                    resolve(!!event.data.confirmed);
                };

                window.addEventListener("message", handleResponse);
                parent.postMessage({
                    type: "finmaster-notes-delete-confirm",
                    requestId,
                    title: note.title || "Без названия",
                }, "*");
            });

            if (!confirmed) {
                return;
            }

            clearTimeout(saveTimer);
            notes = notes.filter((item) => item.id !== note.id);
            selectedId = "";
            saveNotes();
            renderEditor();
            showToast("Заметка удалена");
        };
    }

    function createNote() {
        if (!parentStorageLoaded) {
            showToast("Загружаю заметки отчёта…");
            return;
        }

        const note = {
            id: crypto.randomUUID(),
            title: "",
            body: "",
            created: timestamp(),
            updated: timestamp()
        };

        notes.unshift(note);
        selectedId = note.id;
        saveNotes();
        renderEditor();
        $("title")?.focus();
    }

    $("new").onclick = createNote;
    $("search").oninput = renderList;

    $("list").onclick = (event) => {
        const item = event.target.closest("[data-id]");

        if (!item) {
            return;
        }

        clearTimeout(saveTimer);
        selectedId = item.dataset.id;
        renderList();
        renderEditor();
    };

    $("editor").addEventListener("click", (event) => {
        if (event.target.closest("#empty-new")) {
            createNote();
        }
    });

    $("export").onclick = () => {
        const file = new Blob([JSON.stringify(notes, null, 2)], {
            type: "application/json"
        });
        const link = document.createElement("a");

        link.href = URL.createObjectURL(file);
        link.download = "finmaster-notes.json";
        link.click();
        URL.revokeObjectURL(link.href);
        showToast("Экспорт готов");
    };

    $("import").onclick = () => $("file").click();

    $("file").onchange = async (event) => {
        if (!parentStorageLoaded) {
            showToast("Загружаю заметки отчёта…");
            event.target.value = "";
            return;
        }

        const file = event.target.files?.[0];

        if (!file) {
            return;
        }

        try {
            const imported = normalizeNotes(JSON.parse(await file.text()));

            if (notes.length && !confirm("Импорт заменит текущие заметки. Продолжить?")) {
                event.target.value = "";
                return;
            }

            clearTimeout(saveTimer);
            notes = imported;
            selectedId = "";
            saveNotes();
            renderEditor();
            showToast("Заметки импортированы");
        } catch {
            showToast("Не удалось импортировать файл");
        }

        event.target.value = "";
    };

    requestParentStorage();
    renderList();
    renderEditor();
})();
