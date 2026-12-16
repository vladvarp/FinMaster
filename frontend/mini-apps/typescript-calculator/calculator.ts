type Operator = "+" | "−" | "×" | "÷";

class TypeScriptCalculator {
  private entry = "0";
  private storedValue: number | null = null;
  private pendingOperator: Operator | null = null;
  private waitingForOperand = false;
  private expression = "";

  private readonly display = document.querySelector<HTMLOutputElement>("#display");
  private readonly expressionDisplay = document.querySelector<HTMLElement>("#expression");
  private readonly keys = document.querySelector<HTMLElement>("#keys");

  public constructor() {
    if (!this.display || !this.expressionDisplay || !this.keys) {
      throw new Error("Не найдены элементы интерфейса калькулятора.");
    }
    this.keys.addEventListener("click", (event: MouseEvent) => this.handleClick(event));
    document.addEventListener("keydown", (event: KeyboardEvent) => this.handleKeyboard(event));
    this.render();
  }

  private handleClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>("button[data-action]");
    if (!button) return;

    const action = button.dataset.action;
    const value = button.dataset.value;
    if (action === "digit" && value) this.inputDigit(value);
    else if (action === "decimal") this.inputDecimal();
    else if (action === "operator" && this.isOperator(value)) this.inputOperator(value);
    else if (action === "equals") this.calculate();
    else if (action === "clear") this.clear();
    else if (action === "sign") this.toggleSign();
    else if (action === "percent") this.percent();
    this.render();
  }

  private handleKeyboard(event: KeyboardEvent): void {
    const key = event.key;
    if (/^[0-9]$/.test(key)) this.inputDigit(key);
    else if (key === "." || key === ",") this.inputDecimal();
    else if (key === "+") this.inputOperator("+");
    else if (key === "-") this.inputOperator("−");
    else if (key === "*") this.inputOperator("×");
    else if (key === "/") this.inputOperator("÷");
    else if (key === "Enter" || key === "=") this.calculate();
    else if (key === "Backspace") this.backspace();
    else if (key === "Escape") this.clear();
    else return;

    event.preventDefault();
    this.render();
  }

  private isOperator(value: string | undefined): value is Operator {
    return value === "+" || value === "−" || value === "×" || value === "÷";
  }

  private inputDigit(digit: string): void {
    if (this.waitingForOperand || this.entry === "0" || this.entry === "Ошибка") {
      this.entry = digit;
      this.waitingForOperand = false;
      return;
    }
    if (this.entry.replace("-", "").replace(".", "").length >= 14) return;
    this.entry += digit;
  }

  private inputDecimal(): void {
    if (this.waitingForOperand || this.entry === "Ошибка") {
      this.entry = "0.";
      this.waitingForOperand = false;
    } else if (!this.entry.includes(".")) {
      this.entry += ".";
    }
  }

  private inputOperator(operator: Operator): void {
    const current = Number(this.entry);
    if (!Number.isFinite(current)) return;

    if (this.pendingOperator && !this.waitingForOperand && this.storedValue !== null) {
      const result = this.apply(this.storedValue, current, this.pendingOperator);
      if (result === null) {
        this.showError();
        return;
      }
      this.entry = this.toEntry(result);
      this.storedValue = result;
    } else {
      this.storedValue = current;
    }

    this.pendingOperator = operator;
    this.expression = `${this.format(this.storedValue)} ${operator}`;
    this.waitingForOperand = true;
  }

  private calculate(): void {
    if (!this.pendingOperator || this.storedValue === null) return;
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

  private apply(left: number, right: number, operator: Operator): number | null {
    let result = 0;
    switch (operator) {
      case "+": result = left + right; break;
      case "−": result = left - right; break;
      case "×": result = left * right; break;
      case "÷":
        if (right === 0) return null;
        result = left / right;
        break;
    }
    return Number.isFinite(result) ? Number(result.toPrecision(12)) : null;
  }

  private clear(): void {
    this.entry = "0";
    this.storedValue = null;
    this.pendingOperator = null;
    this.waitingForOperand = false;
    this.expression = "";
  }

  private backspace(): void {
    if (this.waitingForOperand || this.entry === "Ошибка") return;
    this.entry = this.entry.length > 1 ? this.entry.slice(0, -1) : "0";
    if (this.entry === "-") this.entry = "0";
  }

  private toggleSign(): void {
    if (this.entry === "0" || this.entry === "Ошибка") return;
    this.entry = this.entry.startsWith("-") ? this.entry.slice(1) : `-${this.entry}`;
  }

  private percent(): void {
    const value = Number(this.entry);
    if (!Number.isFinite(value)) return;
    this.entry = this.toEntry(value / 100);
    this.waitingForOperand = false;
  }

  private showError(): void {
    this.entry = "Ошибка";
    this.expression = "На ноль делить нельзя";
    this.storedValue = null;
    this.pendingOperator = null;
    this.waitingForOperand = true;
  }

  private toEntry(value: number): string {
    return String(Number(value.toPrecision(12)));
  }

  private format(value: number | null): string {
    if (value === null) return "";
    return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 10 }).format(value);
  }

  private render(): void {
    if (!this.display || !this.expressionDisplay) return;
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
