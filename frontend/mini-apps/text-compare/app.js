(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);
    let diffText = "";

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[char]));

    function normalizeLine(line) {
        let text = line;

        if ($("ignore-space").checked) {
            text = text.replace(/[ \t]+/g, " ").trim();
        }

        if ($("ignore-case").checked) {
            text = text.toLocaleLowerCase("ru");
        }

        return text;
    }

    function getComparableLines(value) {
        return value.split("\n")
            .map((line, index) => ({
                text: normalizeLine(line),
                originalLine: index + 1
            }))
            .filter((line) => !$("trim").checked || line.text.trim());
    }

    function getLines(value) {
        return value.split("\n");
    }

    function calculateDiff(left, right) {
        const leftLength = left.length;
        const rightLength = right.length;

        if (leftLength * rightLength > 1_600_000) {
            return null;
        }

        const matrix = Array.from(
            { length: leftLength + 1 },
            () => new Uint32Array(rightLength + 1)
        );

        for (let i = leftLength - 1; i >= 0; i--) {
            for (let j = rightLength - 1; j >= 0; j--) {
                matrix[i][j] = left[i] === right[j]
                    ? matrix[i + 1][j + 1] + 1
                    : Math.max(matrix[i + 1][j], matrix[i][j + 1]);
            }
        }

        const rows = [];
        let leftIndex = 0;
        let rightIndex = 0;

        while (leftIndex < leftLength || rightIndex < rightLength) {
            if (
                leftIndex < leftLength &&
                rightIndex < rightLength &&
                left[leftIndex] === right[rightIndex]
            ) {
                rows.push(["same", left[leftIndex], leftIndex + 1, rightIndex + 1]);
                leftIndex++;
                rightIndex++;
            } else if (
                rightIndex < rightLength &&
                (leftIndex === leftLength ||
                    matrix[leftIndex][rightIndex + 1] >= matrix[leftIndex + 1][rightIndex])
            ) {
                rows.push(["add", right[rightIndex], null, rightIndex + 1]);
                rightIndex++;
            } else {
                rows.push(["del", left[leftIndex], leftIndex + 1, null]);
                leftIndex++;
            }
        }

        return rows;
    }

    function renderChangedText(text, type, otherText = "") {
        if (type === "same") {
            return escapeHtml(text);
        }

        const current = Array.from(text);
        const other = Array.from(otherText);
        let prefixLength = 0;
        let suffixLength = 0;

        while (
            prefixLength < current.length &&
            prefixLength < other.length &&
            current[prefixLength] === other[prefixLength]
        ) {
            prefixLength++;
        }

        while (
            suffixLength < current.length - prefixLength &&
            suffixLength < other.length - prefixLength &&
            current[current.length - 1 - suffixLength] ===
                other[other.length - 1 - suffixLength]
        ) {
            suffixLength++;
        }

        const prefix = current.slice(0, prefixLength).join("");
        const changed = current.slice(prefixLength, current.length - suffixLength).join("");
        const suffix = current.slice(current.length - suffixLength).join("");
        const changedClass = type === "add" ? "char-added" : "char-removed";

        return escapeHtml(prefix) +
            '<span class="char-change ' + changedClass + '">' +
            escapeHtml(changed) +
            "</span>" +
            escapeHtml(suffix);
    }

    function renderDiffRows(rows, type) {
        return rows.map((row, index) => {
            const lineNumber = type === "left" ? row[2] : row[3];
            const marker = row[0] === "add" ? "+" : row[0] === "del" ? "−" : " ";
            const otherRow = type === "left" ? rows[index + 1] : rows[index - 1];
            const otherText = otherRow && otherRow[1] ? otherRow[1] : "";

            return '<div class="diff-row ' + row[0] + '" data-line="' + lineNumber + '">' +
                '<span class="num">' + (lineNumber || "") + "</span>" +
                '<span class="mark">' + marker + "</span>" +
                "<span>" + renderChangedText(row[1], row[0], otherText) + "</span>" +
                "</div>";
        }).join("");
    }

    function updateStats(rows) {
        const added = rows.filter((row) => row[0] === "add").length;
        const removed = rows.filter((row) => row[0] === "del").length;
        const unchanged = rows.filter((row) => row[0] === "same").length;

        $("stats").innerHTML =
            '<div><small>Добавлено строк</small><b class="added">' + added + "</b></div>" +
            '<div><small>Удалено строк</small><b class="removed">' + removed + "</b></div>" +
            '<div><small>Без изменений</small><b>' + unchanged + "</b></div>" +
            '<div><small>Изменения</small><b>' +
            (added + removed ? "Найдены" : "Нет различий") + "</b></div>";
    }

    function compareTexts() {
        const leftLines = getComparableLines($("left").value);
        const rightLines = getComparableLines($("right").value);
        const left = leftLines.map((line) => line.text);
        const right = rightLines.map((line) => line.text);
        const leftText = left.join("\n");
        const rightText = right.join("\n");

        if (leftText === rightText) {
            updateStats(left.map((line, index) => [
                "same",
                line,
                leftLines[index].originalLine,
                rightLines[index].originalLine
            ]));
            diffText = "";
            $("diff").innerHTML =
                '<div class="placeholder">Тексты идентичны. Различий нет.</div>';
            $("status").textContent = "Различий нет";
            return;
        }

        const rows = calculateDiff(left, right);

        if (!rows) {
            $("diff").innerHTML =
                '<div class="placeholder">Тексты слишком большие для точного построчного сравнения. ' +
                "Разделите их на меньшие фрагменты.</div>";
            return;
        }

        rows.forEach((row) => {
            if (row[2] !== null) {
                row[2] = leftLines[row[2] - 1].originalLine;
            }

            if (row[3] !== null) {
                row[3] = rightLines[row[3] - 1].originalLine;
            }
        });

        updateStats(rows);
        diffText = rows.map((row) =>
            (row[0] === "add" ? "+ " : row[0] === "del" ? "- " : "  ") + row[1]
        ).join("\n");

        $("diff").innerHTML = rows.map((row, index) => {
            let otherText = "";

            if (row[0] === "del" && rows[index + 1]?.[0] === "add") {
                otherText = rows[index + 1][1];
            } else if (row[0] === "add" && rows[index - 1]?.[0] === "del") {
                otherText = rows[index - 1][1];
            }

            return '<div class="diff-row ' + row[0] +
                '" data-left-line="' + (row[2] ?? "") +
                '" data-right-line="' + (row[3] ?? "") +
                '" data-line="' + (row[2] || row[3] || index + 1) + '">' +
                '<span class="num">' + (index + 1) + "</span>" +
                '<span class="mark">' + (row[0] === "add" ? "+" : row[0] === "del" ? "−" : " ") + "</span>" +
                "<span>" + renderChangedText(row[1], row[0], otherText) + "</span></div>";
        }).join("");

        $("status").textContent = "Сравнение завершено";
    }

    function scrollDiffToRow(row) {
        const diff = $("diff");
        const diffRect = diff.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();

        if (rowRect.top < diffRect.top) {
            diff.scrollTop -= diffRect.top - rowRect.top;
        } else if (rowRect.bottom > diffRect.bottom) {
            diff.scrollTop += rowRect.bottom - diffRect.bottom;
        }
    }

    function highlightLine(textarea) {
        const lineNumber = textarea.value.slice(0, textarea.selectionStart).split("\n").length;

        document.querySelectorAll(".diff-row.is-current").forEach((row) => {
            row.classList.remove("is-current");
        });

        const side = textarea.id === "left" ? "left" : "right";
        const activeRows = document.querySelectorAll(
            '.diff-row[data-' + side + '-line="' + lineNumber + '"]'
        );

        activeRows.forEach((row) => {
            row.classList.add("is-current");
        });

        if (activeRows.length) {
            scrollDiffToRow(activeRows[0]);
        }
    }

    ["left", "right"].forEach((id) => {
        const textarea = $(id);

        const update = () => {
            $(id + "-count").textContent = getLines(textarea.value).length + " строк";
            compareTexts();
            highlightLine(textarea);
        };

        textarea.addEventListener("input", update);
        textarea.addEventListener("click", () => highlightLine(textarea));
        textarea.addEventListener("keyup", () => highlightLine(textarea));
        textarea.addEventListener("select", () => highlightLine(textarea));
    });

    ["ignore-space", "ignore-case", "trim"].forEach((id) => {
        $(id).addEventListener("change", compareTexts);
    });

    $("diff").addEventListener("pointerover", (event) => {
        const row = event.target.closest(".diff-row");
        if (!row) return;

        document.querySelectorAll(".diff-row.is-current").forEach((item) => {
            item.classList.remove("is-current");
        });

        document.querySelectorAll('.diff-row[data-line="' + row.dataset.line + '"]').forEach((item) => {
            item.classList.add("is-current");
        });
    });

    $("swap").addEventListener("click", () => {
        const leftText = $("left").value;
        $("left").value = $("right").value;
        $("right").value = leftText;
        compareTexts();
    });

    $("clear").addEventListener("click", () => {
        $("left").value = "";
        $("right").value = "";
        $("diff").innerHTML = '<div class="placeholder">Вставьте две версии текста.</div>';
        diffText = "";
        $("status").textContent = "Очищено";
        $("stats").innerHTML =
            '<div><small>Добавлено строк</small><b class="added">0</b></div>' +
            '<div><small>Удалено строк</small><b class="removed">0</b></div>' +
            '<div><small>Без изменений</small><b>0</b></div>' +
            '<div><small>Результат</small><b>Ожидает сравнения</b></div>';
        ["left", "right"].forEach((id) => {
            $(id + "-count").textContent = "0 строк";
        });
    });

    $("sample").addEventListener("click", () => {
        $("left").value = [
            "FinMaster — учёт заказов",
            "Быстрые заметки",
            "Сравнение текста",
            "Автосохранение"
        ].join("\n");

        $("right").value = [
            "FinMaster — учёт заказов и задач",
            "Быстрые заметки",
            "Сравнение текста",
            "История действий",
            "Автосохранение"
        ].join("\n");

        compareTexts();
    });

    document.querySelectorAll("[data-copy]").forEach((button) => {
        button.addEventListener("click", async () => {
            try {
                const text = await navigator.clipboard.readText();
                $(button.dataset.copy).value = text;
                compareTexts();
                $("status").textContent = "Текст вставлен";
            } catch {
                $("status").textContent = "Разрешите доступ к буферу обмена";
            }
        });
    });

    $("copy-result").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(diffText);
            $("status").textContent = "Diff скопирован";
        } catch {
            $("status").textContent = "Буфер обмена недоступен";
        }
    });

    $("download").addEventListener("click", () => {
        const fileUrl = URL.createObjectURL(
            new Blob([diffText], { type: "text/plain;charset=utf-8" })
        );
        const link = document.createElement("a");

        link.href = fileUrl;
        link.download = "text-diff.txt";
        link.click();
        URL.revokeObjectURL(fileUrl);
    });

    $("left-count").textContent = $("right-count").textContent = "0 строк";
})();