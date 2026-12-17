(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);
    let notes = [];
    let selectedId = "";
    let hasUnsavedChanges = false;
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
        if (!hasUnsavedChanges) {
            return;
        }

        if (!parentStorageLoaded) {
            $("status").textContent = "Ожидание загрузки отчёта…";
            return;
        }

        const note = notes.find((item) => item.id === selectedId);

        if (note) {
            note.updated = timestamp();
        }

        notes = normalizeNotes(notes);
        hasUnsavedChanges = false;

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
                note.title = $("title").value;
                note.body = $("body").value;
                hasUnsavedChanges = true;
                $("save-state").textContent = "Есть несохранённые изменения";
                $("status").textContent = "Изменения не сохранены";
            });
        });

        $("delete").onclick = () => {
            notes = notes.filter((item) => item.id !== note.id);
            selectedId = "";
            hasUnsavedChanges = true;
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

        saveNotes();

        const note = {
            id: crypto.randomUUID(),
            title: "",
            body: "",
            created: timestamp(),
            updated: timestamp()
        };

        notes.unshift(note);
        selectedId = note.id;
        hasUnsavedChanges = true;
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

        saveNotes();
        selectedId = item.dataset.id;
        renderList();
        renderEditor();
    };

    $("editor").addEventListener("click", (event) => {
        if (event.target.closest("#empty-new")) {
            createNote();
        }
    });

    window.addEventListener("blur", saveNotes);
    window.addEventListener("pagehide", saveNotes);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            saveNotes();
        }
    });

    requestParentStorage();
    renderList();
    renderEditor();
})();
