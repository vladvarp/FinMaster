#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Генератор синтетических отчётов FinMaster для нагрузочного и функционального тестирования.

Запуск из корня проекта:
    python generate_test_report.py
    python generate_test_report.py --help
    python generate_test_report.py --seed 12345 --date-from 2015-01-01 --customers 120 --orders 5000
    python generate_test_report.py --density recent --orders-per-day-max 25 --lines-min 1 --lines-max 12

Генерация полностью воспроизводима: одинаковые параметры и seed дают одинаковое
содержимое .fmaster. Внешние библиотеки не требуются.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
import uuid
from collections import Counter
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Any


NAMESPACE = uuid.UUID("bb9d6c44-82b5-4e51-9ad5-f2dd1e0e9f15")

FIRST_NAMES = [
    "Александр", "Алексей", "Андрей", "Анна", "Артём", "Валерия", "Виктор",
    "Виктория", "Владимир", "Галина", "Дарья", "Денис", "Дмитрий", "Екатерина",
    "Елена", "Иван", "Игорь", "Ирина", "Кирилл", "Константин", "Мария",
    "Максим", "Михаил", "Наталья", "Никита", "Ольга", "Павел", "Роман",
    "Светлана", "Сергей", "Татьяна", "Юлия",
]
LAST_NAMES = [
    "Алексеев", "Андреев", "Белов", "Васильев", "Волков", "Григорьев",
    "Дмитриев", "Егоров", "Жуков", "Зайцев", "Иванов", "Козлов", "Кузнецов",
    "Лебедев", "Макаров", "Морозов", "Николаев", "Орлов", "Павлов", "Петров",
    "Попов", "Романов", "Семёнов", "Смирнов", "Соколов", "Фёдоров", "Яковлев",
]
CITIES = [
    "Ростов-на-Дону", "Москва", "Санкт-Петербург", "Краснодар", "Казань",
    "Екатеринбург", "Новосибирск", "Воронеж", "Самара", "Нижний Новгород",
    "Уфа", "Пермь", "Волгоград", "Тула", "Ярославль",
]
ORGANIZATIONS = [
    "ООО «СтройГрупп»", "ООО «Мегаполис»", "ИП Иванов", "Дизайн-студия",
    "Архитектурное бюро", "ООО «Комфорт»", "Частный заказчик", "Застройщик",
]
ORDER_PRODUCTS = [
    ("Дизайн-проект", "усл.", 25000, 180000),
    ("Визуализация интерьера", "изобр.", 3500, 18000),
    ("Рабочая документация", "лист", 1200, 6500),
    ("Обмер помещения", "м²", 150, 600),
    ("Демонтаж", "м²", 250, 1800),
    ("Штукатурка", "м²", 350, 1100),
    ("Шпаклёвка", "м²", 180, 650),
    ("Покраска стен", "м²", 220, 900),
    ("ГКЛ", "м²", 450, 1800),
    ("Стяжка пола", "м²", 400, 1400),
    ("Укладка плитки", "м²", 1200, 4500),
    ("Ламинат", "м²", 350, 1600),
    ("Монтаж плинтуса", "м", 120, 650),
    ("Электрика", "точка", 500, 3500),
    ("Сантехника", "точка", 900, 6000),
    ("Установка двери", "шт.", 2500, 12000),
    ("Монтаж освещения", "шт.", 500, 4500),
    ("Натяжной потолок", "м²", 450, 2200),
    ("Керамогранит", "м²", 1600, 6500),
    ("Уборка после ремонта", "усл.", 3500, 18000),
    ("Авторский надзор", "выезд", 2500, 12000),
    ("Комплектация объекта", "усл.", 8000, 65000),
    ("3D-модель помещения", "усл.", 5000, 45000),
    ("Замер и консультация", "усл.", 1500, 9000),
]
COST_PRODUCTS = [
    ("Закупка материалов", "партия", 3000, 120000),
    ("Доставка", "рейс", 800, 18000),
    ("Аренда оборудования", "сутки", 500, 15000),
    ("Вывоз мусора", "рейс", 1500, 12000),
    ("Расходные материалы", "комплект", 500, 25000),
    ("Работа подрядчика", "усл.", 2000, 90000),
]
TAX_PRODUCTS = [
    ("Налог", "платёж", 0, 0),
    ("Комиссия", "платёж", 0, 0),
]
DEFAULT_STATUSES = [
    {"id": "new", "name": "Новый заказ", "color": "#b0b0b0", "is_paid": False, "locked": False},
    {"id": "in_progress", "name": "Выполняется", "color": "#ff9924", "is_paid": False, "locked": False},
    {"id": "done", "name": "Выполнен", "color": "#00a6a6", "is_paid": False, "locked": False},
    {"id": "paid", "name": "Оплачено", "color": "#66c96b", "is_paid": True, "locked": True},
    {"id": "cancelled", "name": "Отменено", "color": "#e05252", "is_paid": False, "locked": False},
]
DEFAULT_ORDER_TYPES = [
    {"id": "Услуга", "name": "Услуга", "is_tax": False, "is_cost": False},
    {"id": "Поставка", "name": "Поставка", "is_tax": False, "is_cost": False},
    {"id": "Монтаж", "name": "Монтаж", "is_tax": False, "is_cost": False},
    {"id": "3D", "name": "3D", "is_tax": False, "is_cost": False},
    {"id": "Закупка", "name": "Закупка", "is_tax": False, "is_cost": True},
    {"id": "Налог", "name": "Налог", "is_tax": True, "is_cost": False},
]
UNITS = ["шт.", "м²", "м", "м/п.", "усл.", "час", "лист", "точка", "комплект", "рейс"]


def stable_id(seed: int, key: str) -> str:
    return str(uuid.uuid5(NAMESPACE, f"{seed}:{key}"))


def parse_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"Некорректная дата {value!r}; ожидается ГГГГ-ММ-ДД") from exc


def parse_seed(value: str) -> int:
    if value.lower() == "random":
        return random.SystemRandom().randrange(0, 2**63)
    try:
        return int(value, 0)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("seed должен быть целым числом или словом random") from exc


def parse_weights(value: str | None, defaults: dict[str, float]) -> dict[str, float]:
    if not value:
        return dict(defaults)
    result: dict[str, float] = {}
    try:
        for part in value.split(","):
            name, weight = part.rsplit(":", 1)
            result[name.strip()] = max(0.0, float(weight.strip()))
    except (ValueError, TypeError) as exc:
        raise argparse.ArgumentTypeError("Ожидается формат «Название:вес,Название:вес»") from exc
    if not result or sum(result.values()) <= 0:
        raise argparse.ArgumentTypeError("Сумма весов должна быть больше нуля")
    return result


def weighted_choice(rng: random.Random, items: list[Any], weights: list[float]) -> Any:
    return rng.choices(items, weights=weights, k=1)[0]


def weighted_date(rng: random.Random, start: date, end: date, density: str) -> date:
    span = (end - start).days
    if span <= 0:
        return start
    position = rng.random()
    if density == "recent":
        position = 1 - (1 - position) ** 2.8
    elif density == "frontloaded":
        position = position ** 2.8
    elif density == "sparse":
        # Большая часть дат остаётся пустой, события группируются в отдельных окнах.
        if rng.random() < 0.72:
            center = rng.choice([0.12, 0.38, 0.67, 0.91])
            position = min(1.0, max(0.0, rng.gauss(center, 0.035)))
    elif density == "bursts":
        center = rng.choice([0.08, 0.27, 0.51, 0.76, 0.94])
        position = min(1.0, max(0.0, rng.gauss(center, 0.055)))
    elif density == "seasonal":
        # Сезонность: повышенная активность весной и осенью.
        month = rng.choices([3, 4, 5, 9, 10, 11, 1, 2, 6, 7, 8, 12], weights=[2.0, 2.2, 1.8, 2.2, 2.0, 1.8, 0.7, 0.8, 1.0, 1.0, 0.8, 0.8], k=1)[0]
        year = rng.randint(start.year, end.year)
        try:
            candidate = date(year, month, min(rng.randint(1, 28), 28))
        except ValueError:
            candidate = start
        return min(end, max(start, candidate))
    return start + timedelta(days=min(span, int(position * (span + 1))))


def random_datetime(rng: random.Random, day: date, *, start_hour: int = 8, end_hour: int = 20) -> str:
    return datetime.combine(day, time(rng.randint(start_hour, end_hour), rng.choice([0, 10, 20, 30, 40, 50]))).isoformat(timespec="minutes")


def make_customer(rng: random.Random, seed: int, index: int) -> dict[str, Any]:
    first = rng.choice(FIRST_NAMES)
    last = rng.choice(LAST_NAMES)
    name = f"{first} {last}"
    domain = rng.choice(["example.test", "mail.test", "client.test"])
    return {
        "id": stable_id(seed, f"customer:{index}"),
        "name": name,
        "organization": rng.choice(ORGANIZATIONS),
        "address": rng.choice(CITIES),
        "phone": f"+7{rng.randint(900, 999)}{rng.randint(1000000, 9999999)}",
        "email": f"client{index + 1}@{domain}",
        "rating": rng.randint(1, 5),
    }


def build_products(rng: random.Random, count: int, cost_count: int, tax_count: int) -> list[dict[str, Any]]:
    def choose(pool: list[tuple[str, str, int, int]], amount: int, kind: str) -> list[dict[str, Any]]:
        amount = max(0, amount)
        selected = rng.sample(pool, min(amount, len(pool)))
        while len(selected) < amount:
            source = rng.choice(pool)
            selected.append((
                f"{source[0]} · вариант {len(selected) + 1:02d}",
                source[1], source[2], source[3],
            ))
        result = []
        for name, unit, low, high in selected:
            price = round(rng.uniform(low, high), 2) if high > low else float(low)
            result.append({"name": name, "unit": unit, "price": price, "kind": kind, "tax_percent": 0.0})
        return result
    products = choose(ORDER_PRODUCTS, count, "order")
    products += choose(COST_PRODUCTS, cost_count, "cost")
    products += choose(TAX_PRODUCTS, tax_count, "tax")
    return products


def build_statuses() -> list[dict[str, Any]]:
    return [dict(item) for item in DEFAULT_STATUSES]


def build_order_types() -> list[dict[str, Any]]:
    return [dict(item) for item in DEFAULT_ORDER_TYPES]


def make_line(
    rng: random.Random,
    seed: int,
    order_index: int,
    line_index: int,
    order_day: date,
    products: list[dict[str, Any]],
    order_types: list[dict[str, Any]],
    statuses: list[dict[str, Any]],
    status_weights: dict[str, float],
    paid_share: float,
    discount_probability: float,
    quantity_min: float,
    quantity_max: float,
    price_min: float,
    price_max: float,
    tax_percent: float,
    payment_lag_max: int,
) -> dict[str, Any]:
    product = rng.choice(products)
    if product["kind"] == "cost":
        eligible_types = [x for x in order_types if x["is_cost"]]
    elif product["kind"] == "tax":
        eligible_types = [x for x in order_types if x["is_tax"]]
    else:
        eligible_types = [x for x in order_types if not x["is_cost"] and not x["is_tax"]]
    order_type = rng.choice(eligible_types or order_types)
    quantity = round(rng.uniform(quantity_min, quantity_max), 2)
    unit_price = round(rng.uniform(price_min, price_max), 2)
    if product["kind"] != "order":
        unit_price = round(rng.uniform(100, max(200, price_max)), 2)
    discount = round(rng.uniform(1, 25), 2) if rng.random() < discount_probability else 0.0
    gross = round(quantity * unit_price, 2)
    total = round(gross * (1 - discount / 100), 2)
    status_names = [x["name"] for x in statuses]
    weights = [status_weights.get(name, 0.0) for name in status_names]
    if sum(weights) <= 0:
        weights = [1.0] * len(statuses)
    status = weighted_choice(rng, statuses, weights)
    if status["is_paid"]:
        paid = total
    elif status["name"] == "Отменено":
        paid = 0.0 if rng.random() < 0.85 else round(total * rng.uniform(0.05, 0.5), 2)
    else:
        paid = round(total * rng.uniform(0, 1), 2) if rng.random() < paid_share else 0.0
    paid = min(total, max(0.0, paid))
    payment_date = ""
    if paid > 0:
        payment_day = min(date.today(), order_day + timedelta(days=rng.randint(0, payment_lag_max)))
        payment_date = random_datetime(rng, payment_day, start_hour=8, end_hour=21)
    work_start = ""
    work_end = ""
    if status["name"] in ("Выполняется", "Выполнен", "Оплачено") and rng.random() < 0.75:
        work_start = (order_day + timedelta(days=rng.randint(0, 7))).isoformat()
        duration = rng.randint(0, 35)
        work_end = (date.fromisoformat(work_start) + timedelta(days=duration)).isoformat() if status["name"] != "Выполняется" else ""
    tax_mode = "amount"
    line_tax_percent = 0.0
    if order_type["is_tax"]:
        tax_mode = rng.choice(["gross", "net", "amount"])
        line_tax_percent = tax_percent
    return {
        "id": stable_id(seed, f"line:{order_index}:{line_index}"),
        "product": product["name"],
        "unit": product["unit"],
        "order_type": order_type["name"],
        "order_date": random_datetime(rng, order_day) if rng.random() < 0.35 else order_day.isoformat(),
        "quantity": quantity,
        "qty_expr": f"{quantity:g}",
        "price": unit_price,
        "price_expr": f"{unit_price:g}",
        "discount": discount,
        "discount_expr": f"{discount:g}",
        "paid": paid,
        "paid_expr": f"{paid:g}",
        "status": status["name"],
        "tax_mode": tax_mode,
        "tax_percent": line_tax_percent,
        "tax_percent_expr": f"{line_tax_percent:g}",
        "payment_date": payment_date,
        "work_start": work_start,
        "work_end": work_end,
        "work_pauses": [],
        "frozen": False,
        "notes": "",
    }


def generate_document(args: argparse.Namespace) -> dict[str, Any]:
    # Импортируем штатные настройки документа, чтобы выходной файл соответствовал текущей схеме проекта.
    try:
        from backend.document import empty_document, normalize_document
    except ImportError as exc:
        raise RuntimeError("Запускайте скрипт из корня FinMaster: не найден backend.document") from exc

    rng = random.Random(args.seed)
    today = date.today()
    date_from = args.date_from
    date_to = today if args.date_to is None else args.date_to
    if date_to > today:
        raise ValueError("Конечная дата не может быть позже сегодняшней")
    if date_from > date_to:
        raise ValueError("Начальная дата позже конечной")
    if args.orders < 0 or args.customers < 0:
        raise ValueError("Количество заказов и заказчиков не может быть отрицательным")
    if args.customers == 0 and args.orders:
        raise ValueError("Нельзя создать заказы без заказчиков")
    if args.orders_per_day_max and args.orders > (date_to - date_from).days + 1:
        capacity = ((date_to - date_from).days + 1) * args.orders_per_day_max
        if args.orders > capacity:
            raise ValueError(f"Лимит плотности не позволяет разместить {args.orders} заказов (максимум {capacity})")

    status_weights = parse_weights(args.status_weights, {
        "Новый заказ": 12, "Выполняется": 18, "Выполнен": 20, "Оплачено": 42, "Отменено": 8,
    })
    unknown_statuses = set(status_weights) - {x["name"] for x in DEFAULT_STATUSES}
    if unknown_statuses:
        raise ValueError("Неизвестные статусы: " + ", ".join(sorted(unknown_statuses)))

    products = build_products(rng, args.product_types, args.cost_product_types, args.tax_product_types)
    if not products:
        raise ValueError("Нужно создать хотя бы одну разновидность позиции")
    statuses = build_statuses()
    order_types = build_order_types()
    customers = [make_customer(rng, args.seed, i) for i in range(args.customers)]
    used_customer_names: set[str] = set()
    for index, customer in enumerate(customers, start=1):
        base_name = customer["name"]
        suffix = 2
        while customer["name"] in used_customer_names:
            customer["name"] = f"{base_name} ({suffix})"
            suffix += 1
        used_customer_names.add(customer["name"])

    days = (date_to - date_from).days + 1
    chosen_days: list[date] = []
    per_day: Counter[date] = Counter()
    if args.orders_per_day_min:
        required = days * args.orders_per_day_min
        if args.orders < required:
            raise ValueError(
                f"При минимуме {args.orders_per_day_min} заказов в день за {days} дней "
                f"нужно не менее {required} заказов"
            )
        if args.orders_per_day_max and args.orders_per_day_min > args.orders_per_day_max:
            raise ValueError("Минимум заказов в день превышает установленный максимум")
        for offset in range(days):
            day = date_from + timedelta(days=offset)
            chosen_days.extend([day] * args.orders_per_day_min)
            per_day[day] = args.orders_per_day_min

    attempts = 0
    while len(chosen_days) < args.orders:
        attempts += 1
        if attempts > max(10000, args.orders * 100):
            raise RuntimeError("Не удалось распределить заказы по датам с заданным лимитом плотности")
        day = weighted_date(rng, date_from, date_to, args.density)
        if args.orders_per_day_max and per_day[day] >= args.orders_per_day_max:
            continue
        per_day[day] += 1
        chosen_days.append(day)
    chosen_days.sort()

    orders: list[dict[str, Any]] = []
    for order_index, order_day in enumerate(chosen_days):
        customer = rng.choice(customers)
        line_count = rng.randint(args.lines_min, args.lines_max)
        lines = [
            make_line(
                rng, args.seed, order_index, line_index, order_day, products,
                order_types, statuses, status_weights, args.paid_share,
                args.discount_probability, args.quantity_min, args.quantity_max,
                args.price_min, args.price_max, args.tax_percent, args.payment_lag_max,
            )
            for line_index in range(line_count)
        ]
        work_starts = [date.fromisoformat(x["work_start"]) for x in lines if x["work_start"]]
        work_ends = [date.fromisoformat(x["work_end"]) for x in lines if x["work_end"]]
        orders.append({
            "id": stable_id(args.seed, f"order:{order_index}"),
            "created_at": random_datetime(rng, order_day),
            "customer": customer["name"],
            "name": f"Объект {order_index + 1:05d}",
            "number": f"ТЕСТ-{order_day.year}-{order_index + 1:06d}",
            "notes": "Синтетические данные для технического тестирования FinMaster.",
            "work_start": min(work_starts).isoformat() if work_starts else "",
            "work_end": max(work_ends).isoformat() if work_ends else "",
            "work_pauses": [],
            "lines": lines,
        })

    # Незавершёнными могут оставаться только свежие заказы.
    # Дополнительно ограничиваем число одновременно активных заказов.
    active_candidates = [
        index for index, order in enumerate(orders)
        if (today - date.fromisoformat(str(order["created_at"])[:10])).days <= args.max_unfinished_days
        and any(
            line.get("status") == "Выполняется"
            and line.get("work_start")
            and date.fromisoformat(line["work_start"]) <= today
            and not line.get("work_end")
            for line in order["lines"]
        )
    ]
    rng.shuffle(active_candidates)
    active_order_indexes = set(active_candidates[:3])

    for order_index, order in enumerate(orders):
        for line in order["lines"]:
            if line.get("status") != "Выполняется" or not line.get("work_start") or line.get("work_end"):
                continue
            start_day = date.fromisoformat(line["work_start"])
            order_day = date.fromisoformat(str(order["created_at"])[:10])
            is_fresh = (today - order_day).days <= args.max_unfinished_days
            if order_index in active_order_indexes and is_fresh and start_day <= today:
                continue
            if start_day > today:
                line["status"] = "Новый заказ"
                line["work_start"] = ""
                line["work_end"] = ""
            else:
                finish_day = min(today, start_day + timedelta(days=rng.randint(1, 35)))
                line["status"] = "Выполнен"
                line["work_end"] = finish_day.isoformat()

        work_starts = [date.fromisoformat(x["work_start"]) for x in order["lines"] if x.get("work_start")]
        work_ends = [date.fromisoformat(x["work_end"]) for x in order["lines"] if x.get("work_end")]
        order["work_start"] = min(work_starts).isoformat() if work_starts else ""
        order["work_end"] = "" if any(
            x.get("status") == "Выполняется" and x.get("work_start") and not x.get("work_end")
            for x in order["lines"]
        ) else (max(work_ends).isoformat() if work_ends else "")

    stamp = datetime.combine(date_to, time(23, 59, 0)).isoformat(timespec="seconds")
    document = empty_document(args.title)
    document.update({
        "id": stable_id(args.seed, "document"),
        "created_at": datetime.combine(date_from, time(8, 0)).isoformat(timespec="seconds"),
        "modified_at": stamp,
        "currency": args.currency,
        "money_decimals": args.money_decimals,
        "statuses": statuses,
        "units": list(dict.fromkeys([x["unit"] for x in products] + UNITS)),
        "order_types": order_types,
        "products": products,
        "customers": customers,
        "orders": orders,
    })
    # Пустые коллекции карты и прочих новых подсистем сохраняются в штатной форме документа.
    document["map_addresses"] = []
    document["map_custom_addresses"] = []
    document["map_customer_addresses"] = []
    document["map_address_folders"] = [{"id": "default", "name": "Без папки"}]
    document["map_routes"] = []
    document["map_route_folders"] = [{"id": "default", "name": "Без папки"}]
    return normalize_document(document)


def validate_document(document: dict[str, Any], args: argparse.Namespace) -> dict[str, int]:
    orders = document.get("orders", [])
    lines = [line for order in orders for line in order.get("lines", [])]
    dates = [
        date.fromisoformat(str(line["order_date"])[:10])
        for line in lines if line.get("order_date")
    ]
    if len(document.get("customers", [])) != args.customers:
        raise ValueError("Проверка количества заказчиков не пройдена")
    if len(orders) != args.orders:
        raise ValueError("Проверка количества заказов не пройдена")
    if dates and (min(dates) < args.date_from or max(dates) > (args.date_to or date.today())):
        raise ValueError("Обнаружена позиция за пределами заданного периода")
    if any(not order.get("customer") for order in orders):
        raise ValueError("Обнаружен заказ без заказчика")
    if any(not line.get("product") or not line.get("order_type") for line in lines):
        raise ValueError("Обнаружена позиция без товара или типа")
    return {
        "customers": len(document.get("customers", [])),
        "orders": len(orders),
        "positions": len(lines),
        "products": len(document.get("products", [])),
        "days_with_orders": len(set(dates)),
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Создание синтетического .fmaster-отчёта для тестирования FinMaster.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--output", type=Path, default=None, help="Путь к результирующему .fmaster")
    parser.add_argument("--title", default="Тестовый финансовый отчёт", help="Название отчёта")
    parser.add_argument("--seed", type=parse_seed, default=42, help="Сид генератора; одинаковый сид даёт одинаковые данные. Для случайного сида: random")
    parser.add_argument("--date-from", type=parse_date, default=date(2015, 1, 1), help="Начало периода")
    parser.add_argument("--date-to", type=parse_date, default=None, help="Конец периода; по умолчанию сегодня")
    parser.add_argument("--customers", type=int, default=50, help="Количество заказчиков")
    parser.add_argument("--orders", type=int, default=1200, help="Точное количество заказов")
    parser.add_argument("--density", choices=["uniform", "recent", "frontloaded", "sparse", "bursts", "seasonal"], default="uniform", help="Распределение заказов по периоду")
    parser.add_argument("--orders-per-day-min", type=int, default=0, help="Минимум заказов в каждый календарный день периода; требует достаточного общего числа заказов")
    parser.add_argument("--orders-per-day-max", type=int, default=0, help="Жёсткий максимум заказов в день; 0 — без ограничения")
    parser.add_argument("--lines-min", type=int, default=1, help="Минимум позиций в заказе")
    parser.add_argument("--lines-max", type=int, default=6, help="Максимум позиций в заказе")
    parser.add_argument("--product-types", type=int, default=20, help="Количество разновидностей обычных позиций")
    parser.add_argument("--cost-product-types", type=int, default=5, help="Количество разновидностей затрат")
    parser.add_argument("--tax-product-types", type=int, default=2, help="Количество разновидностей налогов/комиссий")
    parser.add_argument("--paid-share", type=float, default=0.55, help="Вероятность частичной оплаты для неоплаченных статусов (0..1)")
    parser.add_argument("--discount-probability", type=float, default=0.18, help="Вероятность скидки на позицию (0..1)")
    parser.add_argument("--quantity-min", type=float, default=0.5, help="Минимальное количество в позиции")
    parser.add_argument("--quantity-max", type=float, default=150.0, help="Максимальное количество в позиции")
    parser.add_argument("--price-min", type=float, default=100.0, help="Минимальная цена единицы")
    parser.add_argument("--price-max", type=float, default=25000.0, help="Максимальная цена единицы")
    parser.add_argument("--tax-percent", type=float, default=6.0, help="Ставка налога для позиций с процентным режимом")
    parser.add_argument("--payment-lag-max", type=int, default=90, help="Максимальная задержка оплаты в днях")
    parser.add_argument("--max-unfinished-days", type=int, default=30, help="Максимальный возраст незавершённого заказа в днях")
    parser.add_argument("--status-weights", default=None, help="Веса статусов, например «Оплачено:50,Выполняется:20,Выполнен:20,Новый заказ:8,Отменено:2»")
    parser.add_argument("--currency", default="₽", help="Валюта отчёта")
    parser.add_argument("--money-decimals", type=int, choices=range(0, 5), default=2, help="Количество знаков после запятой")
    parser.add_argument("--summary", action="store_true", help="Вывести сводку по созданному отчёту")
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if args.orders < 0 or args.customers < 0:
        parser.error("--orders и --customers не могут быть отрицательными")
    if args.lines_min < 1 or args.lines_max < args.lines_min:
        parser.error("Неверный диапазон --lines-min/--lines-max")
    if args.product_types < 1 or args.cost_product_types < 0 or args.tax_product_types < 0:
        parser.error("Количество разновидностей позиций задано неверно")
    if args.paid_share < 0 or args.paid_share > 1 or args.discount_probability < 0 or args.discount_probability > 1:
        parser.error("--paid-share и --discount-probability должны быть в диапазоне 0..1")
    if args.quantity_min <= 0 or args.quantity_max < args.quantity_min:
        parser.error("Неверный диапазон количества")
    if args.price_min < 0 or args.price_max < args.price_min:
        parser.error("Неверный диапазон цены")
    if args.orders_per_day_min < 0 or args.orders_per_day_max < 0:
        parser.error("Ограничения плотности не могут быть отрицательными")
    if args.max_unfinished_days < 0:
        parser.error("--max-unfinished-days не может быть отрицательным")
    if args.payment_lag_max < 0 or args.tax_percent < 0:
        parser.error("--payment-lag-max и --tax-percent не могут быть отрицательными")
    if args.orders_per_day_min and args.orders_per_day_max and args.orders_per_day_min > args.orders_per_day_max:
        parser.error("--orders-per-day-min не может быть больше --orders-per-day-max")

    try:
        document = generate_document(args)
        counts = validate_document(document, args)
        output = args.output or Path(f"Тестовый_отчёт_{args.seed}.fmaster")
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (ValueError, RuntimeError, OSError, argparse.ArgumentTypeError) as exc:
        parser.error(str(exc))
    print(f"Отчёт создан: {output.resolve()}")
    print(f"Seed: {args.seed}")
    print(
        "Данные: "
        f"{counts['customers']} заказчиков, {counts['orders']} заказов, "
        f"{counts['positions']} позиций, {counts['products']} разновидностей, "
        f"{counts['days_with_orders']} дней с заказами."
    )
    if args.summary:
        print("Период:", args.date_from, "—", args.date_to or date.today())
        print("Плотность:", args.density)
        print("Статусы:", dict(Counter(line["status"] for order in document["orders"] for line in order["lines"])))
    return 0






if __name__ == "__main__":
    raise SystemExit(main())

