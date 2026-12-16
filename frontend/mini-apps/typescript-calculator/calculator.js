class TypeScriptCalculator {
    constructor() {
        this.entry = "0";
        this.storedValue = null;
        this.pendingOperator = null;
        this.waitingForOperand = false;
        this.expression = "";
        this.display = document.querySelector("#display");
        this.expressionDisplay = document.querySelector("#expression");
        this.keys = document.querySelector("#keys");
        this.copyButton = document.querySelector("#copy-value");
        this.pasteButton = document.querySelector("#paste-value");
        if (!this.display || !this.expressionDisplay || !this.keys) {
            throw new Error("Не найдены элементы интерфейса калькулятора.");
        }
        this.keys.addEventListener("click", (event) => this.handleClick(event));
        this.copyButton?.addEventListener("click", () => void this.copyValue());
        this.pasteButton?.addEventListener("click", () => void this.pasteValue());
        document.addEventListener("keydown", (event) => this.handleKeyboard(event));
        this.keys.addEventListener("pointerdown", (event) => this.showPressed(event));
        this.keys.addEventListener("pointerup", () => this.clearPressed());
        this.keys.addEventListener("pointercancel", () => this.clearPressed());
        this.keys.addEventListener("pointerleave", () => this.clearPressed());
        this.render();
    }
    showPressed(event) {
        const target = event.target;
        if (!(target instanceof Element))
            return;
        const button = target.closest("button.key");
        this.clearPressed();
        button?.classList.add("pressed");
    }
    clearPressed() {
        this.keys?.querySelectorAll(".pressed").forEach((button) => button.classList.remove("pressed"));
    }
    showClipboardFeedback(button, kind, message) {
        if (!button)
            return;
        button.classList.remove("success", "error");
        button.classList.add(kind);
        const label = button.querySelector("span:last-child");
        if (label)
            label.textContent = message;
        window.setTimeout(() => {
            button.classList.remove("success", "error");
            if (label)
                label.textContent = button.id === "copy-value" ? "Копировать" : "Вставить";
        }, 1800);
    }
    async copyValue() {
        if (this.entry === "Ошибка" || !Number.isFinite(Number(this.entry))) {
            this.showClipboardFeedback(this.copyButton, "error", "Нет числа");
            return;
        }
        try {
            const api = window.pywebview?.api ?? window.parent.pywebview?.api;
            if (!api?.clipboard_write_text)
                throw new Error("Системный буфер обмена недоступен.");
            await api.clipboard_write_text(this.entry.replace(".", ","));
            this.showClipboardFeedback(this.copyButton, "success", "Скопировано");
        }
        catch {
            this.showClipboardFeedback(this.copyButton, "error", "Не удалось");
        }
    }
    async pasteValue() {
        try {
            const api = window.pywebview?.api ?? window.parent.pywebview?.api;
            if (!api?.clipboard_read_text)
                throw new Error("Системный буфер обмена недоступен.");
            const raw = await api.clipboard_read_text();
            const normalized = raw.trim().replace(/\s+/g, "").replace(",", ".");
            if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized) || !Number.isFinite(Number(normalized))) {
                this.showClipboardFeedback(this.pasteButton, "error", "Неверный формат");
                return;
            }
            this.entry = this.toEntry(Number(normalized));
            this.storedValue = null;
            this.pendingOperator = null;
            this.waitingForOperand = false;
            this.expression = "";
            this.render();
            this.showClipboardFeedback(this.pasteButton, "success", "Вставлено");
        }
        catch {
            this.showClipboardFeedback(this.pasteButton, "error", "Нет доступа");
        }
    }
    handleClick(event) {
        const target = event.target;
        if (!(target instanceof Element))
            return;
        const button = target.closest("button[data-action]");
        if (!button)
            return;
        const action = button.dataset.action;
        const value = button.dataset.value;
        if (action === "digit" && value)
            this.inputDigit(value);
        else if (action === "decimal")
            this.inputDecimal();
        else if (action === "operator" && this.isOperator(value))
            this.inputOperator(value);
        else if (action === "equals")
            this.calculate();
        else if (action === "clear")
            this.clear();
        else if (action === "sign")
            this.toggleSign();
        else if (action === "percent")
            this.percent();
        this.render();
    }
    handleKeyboard(event) {
        const key = event.key;
        if (/^[0-9]$/.test(key))
            this.inputDigit(key);
        else if (key === "." || key === ",")
            this.inputDecimal();
        else if (key === "+")
            this.inputOperator("+");
        else if (key === "-")
            this.inputOperator("−");
        else if (key === "*")
            this.inputOperator("×");
        else if (key === "/")
            this.inputOperator("÷");
        else if (key === "Enter" || key === "=")
            this.calculate();
        else if (key === "Backspace")
            this.backspace();
        else if (key === "Escape")
            this.clear();
        else
            return;
        event.preventDefault();
        this.render();
    }
    isOperator(value) {
        return value === "+" || value === "−" || value === "×" || value === "÷";
    }
    inputDigit(digit) {
        if (this.waitingForOperand || this.entry === "0" || this.entry === "Ошибка") {
            this.entry = digit;
            this.waitingForOperand = false;
            return;
        }
        if (this.entry.replace("-", "").replace(".", "").length >= 14)
            return;
        this.entry += digit;
    }
    inputDecimal() {
        if (this.waitingForOperand || this.entry === "Ошибка") {
            this.entry = "0.";
            this.waitingForOperand = false;
        }
        else if (!this.entry.includes(".")) {
            this.entry += ".";
        }
    }
    inputOperator(operator) {
        const current = Number(this.entry);
        if (!Number.isFinite(current))
            return;
        if (this.pendingOperator && !this.waitingForOperand && this.storedValue !== null) {
            const result = this.apply(this.storedValue, current, this.pendingOperator);
            if (result === null) {
                this.showError();
                return;
            }
            this.entry = this.toEntry(result);
            this.storedValue = result;
        }
        else {
            this.storedValue = current;
        }
        this.pendingOperator = operator;
        this.expression = `${this.format(this.storedValue)} ${operator}`;
        this.waitingForOperand = true;
    }
    calculate() {
        if (!this.pendingOperator || this.storedValue === null)
            return;
        const right = Number(this.entry);
        const result = this.apply(this.storedValue, right, this.pendingOperator);
        if (result === null) {
            this.showError();
            return;
        }
        this.expression = `${this.format(this.storedValue)} ${this.pendingOperator} ${this.format(right)} =`;
        this.entry = this.toEntry(result);
        this.storedValue = null;
        this.pendingOperator = null;
        this.waitingForOperand = true;
    }
    apply(left, right, operator) {
        let result = 0;
        switch (operator) {
            case "+":
                result = left + right;
                break;
            case "−":
                result = left - right;
                break;
            case "×":
                result = left * right;
                break;
            case "÷":
                if (right === 0)
                    return null;
                result = left / right;
                break;
        }
        return Number.isFinite(result) ? Number(result.toPrecision(12)) : null;
    }
    clear() {
        this.entry = "0";
        this.storedValue = null;
        this.pendingOperator = null;
        this.waitingForOperand = false;
        this.expression = "";
    }
    backspace() {
        if (this.waitingForOperand || this.entry === "Ошибка")
            return;
        this.entry = this.entry.length > 1 ? this.entry.slice(0, -1) : "0";
        if (this.entry === "-")
            this.entry = "0";
    }
    toggleSign() {
        if (this.entry === "0" || this.entry === "Ошибка")
            return;
        this.entry = this.entry.startsWith("-") ? this.entry.slice(1) : `-${this.entry}`;
    }
    percent() {
        const value = Number(this.entry);
        if (!Number.isFinite(value))
            return;
        this.entry = this.toEntry(value / 100);
        this.waitingForOperand = false;
    }
    showError() {
        this.entry = "Ошибка";
        this.expression = "На ноль делить нельзя";
        this.storedValue = null;
        this.pendingOperator = null;
        this.waitingForOperand = true;
    }
    toEntry(value) {
        return String(Number(value.toPrecision(12)));
    }
    format(value) {
        if (value === null)
            return "";
        return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 10 }).format(value);
    }
    render() {
        if (!this.display || !this.expressionDisplay)
            return;
        const numeric = Number(this.entry);
        const visible = this.entry === "Ошибка"
            ? this.entry
            : Number.isFinite(numeric)
                ? this.entry.replace(".", ",")
                : "0";
        this.display.textContent = visible;
        this.expressionDisplay.textContent = this.expression;
    }
}
new TypeScriptCalculator();