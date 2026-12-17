from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any


SCHEMA_VERSION = 1

DEFAULT_STATUSES = [
    {"id": "new", "name": "Новый заказ", "color": "#0284c7"},
    {"id": "in_progress", "name": "Выполняется", "color": "#2563eb"},
    {"id": "waiting", "name": "Ожидание", "color": "#d97706"},
    {"id": "unpaid", "name": "Не оплачено", "color": "#dc2626"},
    {"id": "paid", "name": "Оплачено", "color": "#059669", "is_paid": True},
    {"id": "cancelled", "name": "Отменено", "color": "#64748b"},
    {"id": "annulled", "name": "Аннулирован", "color": "#475569"},
    {"id": "blacklist", "name": "Черный список", "color": "#111827"},
]

DEFAULT_UNITS = ["шт.", "м²", "м", "мин"]
DEFAULT_ORDER_TYPES = [
    {"id": "production", "name": "Производство", "is_tax": False, "is_cost": False},
    {"id": "service", "name": "Услуга", "is_tax": False, "is_cost": False},
    {"id": "supply", "name": "Поставка", "is_tax": False, "is_cost": False},
    {"id": "install", "name": "Монтаж", "is_tax": False, "is_cost": False},
]
DEFAULT_PRODUCTS: list[dict[str, str]] = []

DEFAULT_PAYMENT_TERMS = 14
DEFAULT_CASH_HORIZON = 30
CASH_HORIZONS = (14, 30, 60, 90)
CLOUD_LAYOUTS = ("galaxy", "orbit", "timeline", "constellation")
CLOUD_COLOR_MODES = ("status", "customer", "debt", "type")
CLOUD_SIZE_MODES = ("amount", "debt", "quantity", "equal")
CALENDAR_MODES = ("timeline", "classic", "extended")
CALENDAR_FILTERS = ("all", "now", "planned", "done", "overdue", "nodate")
DEFAULT_WEEKENDS = [5, 6]


def _day_iso(value: Any) -> str:
    text = str(value or "").strip()
    if len(text) >= 10 and text[4] == "-" and text[7] == "-":
        year, month, day = text[0:4], text[5:7], text[8:10]
        if year.isdigit() and month.isdigit() and day.isdigit():
            return f"{year}-{month}-{day}"
    return ""


def _iso_add(value: str, days: int) -> str:
    try:
        year, month, day = (int(part) for part in value.split("-"))
        return (date(year, month, day) + timedelta(days=days)).isoformat()
    except ValueError:
        return value


def _work_pauses(raw: Any, start: str, end: str) -> list[dict[str, Any]]:
    if not start and not end:
        return []
    if not isinstance(raw, list):
        return []
    today = date.today().isoformat()
    items: list[tuple[str, str, bool, bool]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        a = _day_iso(item.get("start"))
        b = _day_iso(item.get("end"))
        stored_end = b
        if a and b and b < a:
            a, b = b, a
        if not a and not b:
            continue
        a = a or b
        b = b or a
        explicit_end = not item.get("open") and bool(stored_end)
        was_open = bool(item.get("open")) or not stored_end
        open_pause = False
        if not end:
            if not explicit_end and (was_open or (b and b >= today)):
                open_pause = bool(a)
                b = today
        elif was_open or not stored_end:
            b = today
        if start and a and a < start:
            a = start
        if open_pause:
            b = today
        elif end and b > end:
            b = end
        if start and b < start:
            continue
        if end and a > end:
            continue
        # Закрытая пауза с resumeNext: следующий рабочий день снова в плане, а не на паузе.
        resume_next = bool(item.get("resumeNext")) and explicit_end and not open_pause
        if not end and open_pause and a > today:
            items.append((a, "", True, False))
            continue
        if a and (open_pause or (b and a <= b)):
            items.append((a, "" if open_pause else b, open_pause, resume_next))
    items.sort(key=lambda row: (row[0], row[1] or today))
    merged: list[dict[str, Any]] = []
    for a, b, open_pause, resume_next in items:
        if merged:
            last = merged[-1]
            last_end = str(last.get("end") or today)
            nxt = _iso_add(last_end, 1)
            if nxt and a <= nxt:
                if open_pause or last.get("open"):
                    last["end"] = ""
                    last["open"] = True
                    last.pop("resumeNext", None)
                elif b and b > last_end:
                    last["end"] = b
                if resume_next and not last.get("open"):
                    last["resumeNext"] = True
                continue
        entry: dict[str, Any] = {"start": a, "end": b}
        if open_pause:
            entry["open"] = True
            entry["end"] = ""
        elif resume_next:
            entry["resumeNext"] = True
        merged.append(entry)
    return merged


def _weekday_list(raw: Any) -> list[int]:
    out: list[int] = []
    seen: set[int] = set()
    if not isinstance(raw, list):
        return list(DEFAULT_WEEKENDS)
    for item in raw:
        try:
            number = int(item)
        except (TypeError, ValueError):
            continue
        if 0 <= number <= 6 and number not in seen:
            seen.add(number)
            out.append(number)
    out.sort()
    return out


def _iso_day_list(raw: Any) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    if not isinstance(raw, list):
        return out
    for item in raw:
        day = _day_iso(item)
        if day and day not in seen:
            seen.add(day)
            out.append(day)
    out.sort()
    return out


def _day_notes(raw: Any) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key, val in raw.items():
        day = _day_iso(key)
        text = str(val or "").strip()
        if day and text:
            out[day] = text[:2000]
    return out


def _calendar_ui(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    if raw.get("mode") in CALENDAR_MODES:
        out["mode"] = raw["mode"]
    if raw.get("filter") in CALENDAR_FILTERS:
        out["filter"] = raw["filter"]
    if "weekends" in raw:
        out["weekends"] = _weekday_list(raw.get("weekends"))
    work_days = _iso_day_list(raw.get("work_days"))
    off_days = [day for day in _iso_day_list(raw.get("off_days")) if day not in set(work_days)]
    if off_days:
        out["off_days"] = off_days
    if work_days:
        out["work_days"] = work_days
    notes = _day_notes(raw.get("day_notes"))
    if notes:
        out["day_notes"] = notes
    return out


def _cloud_ui(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    if raw.get("layout") in CLOUD_LAYOUTS:
        out["layout"] = raw["layout"]
    if raw.get("color") in CLOUD_COLOR_MODES:
        out["color"] = raw["color"]
    if raw.get("size") in CLOUD_SIZE_MODES:
        out["size"] = raw["size"]
    if isinstance(raw.get("labels"), bool):
        out["labels"] = raw["labels"]
    if isinstance(raw.get("motion"), bool):
        out["motion"] = raw["motion"]
    if isinstance(raw.get("heat"), bool):
        out["heat"] = raw["heat"]
    if isinstance(raw.get("space3d"), bool):
        out["space3d"] = raw["space3d"]
    if isinstance(raw.get("debtOnly"), bool):
        out["debtOnly"] = raw["debtOnly"]
    return out


def _line_series_ui(raw: Any) -> dict[str, Any]:
    ids = ("after", "paid", "unpaid", "cost", "net")
    defaults = {"after": True, "paid": True, "unpaid": True, "cost": True, "net": False}

    def one(src: Any) -> dict[str, bool]:
        out = dict(defaults)
        if isinstance(src, dict):
            for key in ids:
                if isinstance(src.get(key), bool):
                    out[key] = src[key]
        if not any(out.values()):
            out["after"] = True
        return out

    if not isinstance(raw, dict):
        return {}
    if any(isinstance(raw.get(key), bool) for key in ids) and "dash" not in raw and "analytics" not in raw:
        shared = one(raw)
        return {"dash": dict(shared), "analytics": dict(shared)}
    out: dict[str, Any] = {}
    if isinstance(raw.get("dash"), dict):
        out["dash"] = one(raw.get("dash"))
    if isinstance(raw.get("analytics"), dict):
        out["analytics"] = one(raw.get("analytics"))
    return out


CALC_OPS = ("+", "-", "*", "/")
CALC_NODE_TYPES = ("order", "math", "formula", "percent", "const", "result", "scheme", "group", "filter", "dashboard", "planner", "openings", "electrics", "tiles", "present", "comment", "joint", "bus", "teleport", "teleout")
CALC_MAX_BLUEPRINTS = 24
CALC_MAX_NODES = 120
CALC_MAX_LINKS = 400
CALC_MAX_PORTS = 20
PRES_MAX_PAGES = 24
PRES_MAX_BLOCKS = 80
PRES_BLOCK_TYPES = ("kpi", "metric", "compare", "delta", "progress", "bars", "share", "title", "note", "spacer")
PRES_STYLE_PRESETS = ("card", "glass", "solid", "outline", "ink", "neon", "soft", "bare")
PRES_STYLE_FILLS = ("auto", "solid", "gradient", "glass", "none")
PRES_STYLE_ALIGNS = ("start", "center", "end")
PRES_STYLE_WEIGHTS = ("normal", "bold", "black")
CALC_PERIODS = ("all", "today", "week", "month", "year", "range")
CALC_PAY_FILTERS = ("all", "debt", "paid", "month", "empty")
CALC_DASH_PORTS = (
    "orders",
    "lines",
    "after",
    "afterActive",
    "paid",
    "unpaid",
    "total",
    "cost",
    "costCount",
    "net",
    "paidShare",
    "avgCheck",
    "overdue",
    "overdueSum",
    "monthAfter",
    "monthCost",
    "forecast",
)
CALC_DASH_DEFAULT = ("orders", "after", "paid", "unpaid")


def _clip_text_list(raw: Any, limit: int, max_items: int = 48) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    src = raw if isinstance(raw, list) else []
    for item in src[: max_items * 2]:
        text = _clip_text(item, limit)
        if not text or text in seen:
            continue
        seen.add(text)
        out.append(text)
        if len(out) >= max_items:
            break
    return out


def _calc_filter_fields(raw: dict[str, Any]) -> dict[str, Any]:
    period = str(raw.get("period") or "all")
    if period not in CALC_PERIODS:
        period = "all"
    customers = _clip_text_list(raw.get("customers"), 80)
    if not customers:
        legacy = _clip_text(raw.get("customer"), 80)
        if legacy:
            customers = [legacy]
    order_ids = _clip_text_list(raw.get("orderIds"), 80)
    if not order_ids:
        legacy_id = _clip_text(raw.get("orderId"), 80)
        if legacy_id:
            order_ids = [legacy_id]
    pay_filters = [item for item in _clip_text_list(raw.get("payFilters"), 24) if item in CALC_PAY_FILTERS and item != "all"]
    if not pay_filters:
        pay = str(raw.get("payFilter") or "all")
        if pay in CALC_PAY_FILTERS and pay != "all":
            pay_filters = [pay]
    statuses = _clip_text_list(raw.get("statuses"), 48)
    if not statuses:
        legacy_status = _clip_text(raw.get("status"), 48)
        if legacy_status:
            statuses = [legacy_status]
    order_types = _clip_text_list(raw.get("orderTypes"), 64)
    if not order_types:
        legacy_type = _clip_text(raw.get("orderType"), 64)
        if legacy_type:
            order_types = [legacy_type]
    products = _clip_text_list(raw.get("products"), 80)
    if not products:
        legacy_product = _clip_text(raw.get("product"), 80)
        if legacy_product:
            products = [legacy_product]
    return {
        "customers": customers,
        "orderIds": order_ids,
        "period": period,
        "payFilters": pay_filters,
        "statuses": statuses,
        "orderTypes": order_types,
        "products": products,
        "dateFrom": _clip_text(raw.get("dateFrom"), 10),
        "dateTo": _clip_text(raw.get("dateTo"), 10),
        "customer": "",
        "orderId": "",
        "payFilter": "all",
        "status": "",
        "orderType": "",
        "product": "",
    }


def _calc_dash_ports(raw: Any) -> list[str]:
    allowed = set(CALC_DASH_PORTS)
    items: list[str] = []
    seen: set[str] = set()
    src = raw if isinstance(raw, list) else list(CALC_DASH_DEFAULT)
    for item in src[:CALC_MAX_PORTS]:
        name = _clip_text(item, 24)
        if name not in allowed or name in seen:
            continue
        seen.add(name)
        items.append(name)
    return items or list(CALC_DASH_DEFAULT)


def _clip_text(value: Any, limit: int, fallback: str = "") -> str:
    text = str(value or "").strip()
    return (text[:limit] if text else fallback)


def _calc_port(raw: Any, fallback: str, with_expr: bool) -> dict[str, Any] | None:
    if isinstance(raw, dict):
        port_id = _clip_text(raw.get("id"), 80)
        name = _clip_text(raw.get("name"), 24, fallback)
        expr = _clip_text(raw.get("expr"), 200) if with_expr else ""
    else:
        port_id = ""
        name = _clip_text(raw, 24, fallback)
        expr = ""
    if not name:
        return None
    port: dict[str, Any] = {"id": port_id or name, "name": name}
    if with_expr:
        port["expr"] = expr
    return port


def _calc_ports(raw: Any, kind: str, defaults: list[dict[str, Any]]) -> list[dict[str, Any]]:
    with_expr = kind == "out"
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    src = raw if isinstance(raw, list) else defaults
    for i, item in enumerate(src[:CALC_MAX_PORTS]):
        fallback = defaults[i]["name"] if i < len(defaults) else ("ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i] if i < 26 else f"P{i + 1}")
        port = _calc_port(item, fallback, with_expr)
        if not port:
            continue
        key = port["id"]
        if key in seen:
            continue
        seen.add(key)
        if with_expr and not str(port.get("expr") or "").strip():
            port["expr"] = defaults[i]["expr"] if i < len(defaults) and defaults[i].get("expr") else port["name"]
        items.append(port)
    return items or [dict(item) for item in defaults]


def _float_in_range(value: Any, default: float, low: float, high: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number != number or number == float("inf") or number == float("-inf"):
        return default
    return max(low, min(high, number))


def _planner_custom_name(value: Any) -> str:
    name = _clip_text(value, 48)
    if len(name) > 6 and name.startswith("Стена ") and name[6:].isdigit():
        return ""
    return name


def _planner_points(raw: Any) -> list[dict[str, Any]]:
    points: list[dict[str, Any]] = []
    seen: set[str] = set()
    if isinstance(raw, list):
        for item in raw[:24]:
            if not isinstance(item, dict):
                continue
            pid = _clip_text(item.get("id"), 40)
            if not pid or pid in seen:
                continue
            seen.add(pid)
            points.append(
                {
                    "id": pid,
                    "x": round(_float_in_range(item.get("x"), 0.0, -500.0, 500.0), 4),
                    "y": round(_float_in_range(item.get("y"), 0.0, -500.0, 500.0), 4),
                }
            )
    if len(points) >= 3:
        return points
    return [
        {"id": "a", "x": 0.0, "y": 0.0},
        {"id": "b", "x": 4.0, "y": 0.0},
        {"id": "c", "x": 4.0, "y": 3.0},
        {"id": "d", "x": 0.0, "y": 3.0},
    ]


def _planner_outs(
    raw: Any,
    points: list[dict[str, Any]],
    floor_id: str = "floor",
) -> list[dict[str, Any]]:
    wall_ids = [f"w:{point['id']}" for point in points]
    allowed = set(wall_ids)
    allowed.add(floor_id)
    src = raw if isinstance(raw, list) else []
    floor_on = True
    wall_data: dict[str, dict[str, Any]] = {}
    sums: list[dict[str, Any]] = []
    for item in src[:40]:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "")
        if kind == "floor":
            floor_on = item.get("on") is not False
        elif kind == "wall":
            wid = _clip_text(item.get("id"), 48)
            if wid not in allowed:
                continue
            axis = "length" if item.get("pogonazhAxis") == "length" else "height"
            wall_data[wid] = {
                "name": _planner_custom_name(item.get("name")),
                "on": bool(item.get("on")),
                "pogonazh": bool(item.get("pogonazh")),
                "pogonazhAxis": axis,
            }
        elif kind == "sum":
            sums.append(item)
    outs: list[dict[str, Any]] = [{"id": floor_id, "kind": "floor", "name": "Пол", "on": floor_on}]
    for wid in wall_ids:
        data = wall_data.get(wid, {})
        outs.append({
            "id": wid,
            "kind": "wall",
            "name": data.get("name", ""),
            "on": bool(data.get("on", False)),
            "pogonazh": bool(data.get("pogonazh", False)),
            "pogonazhAxis": data.get("pogonazhAxis", "height"),
        })
    seen_sum: set[str] = set()
    for item in sums[:8]:
        sid = _clip_text(item.get("id"), 40)
        if not sid or sid in allowed or sid in seen_sum:
            continue
        seen_sum.add(sid)
        parts: list[str] = []
        seen_parts: set[str] = set()
        raw_parts = item.get("parts") if isinstance(item.get("parts"), list) else []
        for part in raw_parts[:32]:
            key = _clip_text(part, 48)
            if key == "floor":
                key = floor_id
            if key not in allowed or key in seen_parts:
                continue
            seen_parts.add(key)
            parts.append(key)
        outs.append({
            "id": sid,
            "kind": "sum",
            "name": _clip_text(item.get("name"), 48, "Сумма"),
            "on": bool(item.get("on")),
            "parts": parts,
        })
    if not src:
        outs.append({"id": "walls", "kind": "sum", "name": "Стены", "on": True, "parts": wall_ids})
    return outs


def _calc_planner_layout(raw: Any, index: int) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    layout_id = _clip_text(raw.get("id"), 80)
    if not layout_id:
        return None
    legacy = bool(raw.get("legacy"))
    points = _planner_points(raw.get("points"))
    floor_id = "floor" if legacy else f"floor:{layout_id}"
    color = _hex_color(raw.get("color"), "#65a30d")
    return {
        "id": layout_id,
        "legacy": legacy,
        "name": _clip_text(raw.get("name"), 48, f"Планировка {index + 1}"),
        "color": color,
        "points": points,
        "outs": _planner_outs(raw.get("outs"), points, floor_id),
        "height": round(_float_in_range(raw.get("height"), 2.7, 0.2, 30.0), 4),
        "heightOut": bool(raw.get("heightOut")),
    }


def _calc_feeds(raw: Any) -> list[dict[str, Any]]:
    feeds: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(feeds) >= 8:
            continue
        feed_id = _clip_text(item.get("id"), 80)
        if not feed_id:
            continue
        port = _clip_text(item.get("port"), 80)
        if not port:
            port = "plan" if feed_id == "main" else f"plan:{feed_id}"
        if port in seen:
            continue
        seen.add(port)
        feeds.append({"id": feed_id, "port": port})
    return feeds


def _calc_common_inputs(raw: Any) -> list[dict[str, Any]]:
    ports: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, item in enumerate(raw if isinstance(raw, list) else []):
        if not isinstance(item, dict) or len(ports) >= 30:
            continue
        port_id = _clip_text(item.get("id"), 80)
        if not port_id or port_id in seen:
            continue
        seen.add(port_id)
        ports.append({"id": port_id, "name": _clip_text(item.get("name"), 48, f"Вход {index + 1}")})
    return ports


def _calc_commons(raw: Any) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    outs = 0
    seps = 0
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        row_id = _clip_text(item.get("id"), 80)
        if not row_id or row_id in seen:
            continue
        if item.get("kind") == "sep":
            if seps >= 8:
                continue
            seen.add(row_id)
            seps += 1
            rows.append({"id": row_id, "kind": "sep"})
            continue
        if outs >= 20:
            continue
        seen.add(row_id)
        outs += 1
        terms: list[dict[str, Any]] = []
        for term in item.get("terms") if isinstance(item.get("terms"), list) else []:
            if not isinstance(term, dict) or len(terms) >= 12:
                continue
            op = term.get("op") if term.get("op") in ("+", "-", "*", "/") else "+"
            if term.get("kind") == "num":
                try:
                    num = float(term.get("num"))
                except (TypeError, ValueError):
                    num = 0.0
                if num != num:
                    num = 0.0
                terms.append({"op": op, "kind": "num", "num": round(max(-1_000_000.0, min(1_000_000.0, num)), 4)})
            else:
                port = _clip_text(term.get("port"), 80)
                if port:
                    terms.append({"op": op, "kind": "ref", "port": port})
        rows.append({
            "id": row_id,
            "kind": "out",
            "name": _clip_text(item.get("name"), 48, "Итог"),
            "on": item.get("on") is not False,
            "terms": terms,
        })
    return rows


def _calc_out_on(raw: Any) -> dict[str, bool]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, bool] = {}
    for key, value in raw.items():
        name = _clip_text(key, 80)
        if not name or len(out) >= 160:
            continue
        out[name] = bool(value)
    return out


def _calc_tones(raw: Any, fallback: str) -> dict[str, str]:
    src = raw if isinstance(raw, dict) else {}
    return {
        "floor": _hex_color(src.get("floor"), "#0284c7"),
        "ceiling": _hex_color(src.get("ceiling"), "#eab308"),
        "wall": _hex_color(src.get("wall"), fallback or "#94a3b8"),
    }


def _calc_holes(raw: Any) -> list[dict[str, Any]]:
    holes: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(holes) >= 80:
            continue
        hole_id = _clip_text(item.get("id"), 80)
        if not hole_id or hole_id in seen:
            continue
        seen.add(hole_id)
        surface = str(item.get("surface") or "wall")
        if surface not in ("wall", "floor", "ceiling"):
            surface = "wall"
        bind = item.get("bind") if isinstance(item.get("bind"), dict) else {}
        holes.append(
            {
                "id": hole_id,
                "surface": surface,
                "wallId": _clip_text(item.get("wallId"), 80),
                "along": round(_float_in_range(item.get("along"), 0.4, -500.0, 500.0), 4),
                "rise": round(_float_in_range(item.get("rise"), 0.0, -500.0, 500.0), 4),
                "x": round(_float_in_range(item.get("x"), 0.0, -500.0, 500.0), 4),
                "y": round(_float_in_range(item.get("y"), 0.0, -500.0, 500.0), 4),
                "w": round(_float_in_range(item.get("w"), 0.9, 0.05, 500.0), 4),
                "h": round(_float_in_range(item.get("h"), 2.1, 0.05, 30.0), 4),
                "d": round(_float_in_range(item.get("d"), 0.11, 0.005, 5.0), 4),
                "shape": "circle" if item.get("shape") == "circle" else "rect",
                "bind": {"w": bool(bind.get("w")), "h": bool(bind.get("h")), "d": bool(bind.get("d"))},
                "picked": item.get("picked") is not False,
                "name": _clip_text(item.get("name"), 48),
                "feed": _clip_text(item.get("feed"), 80),
            }
        )
    return holes


def _calc_owns(raw: Any) -> list[dict[str, Any]]:
    owns: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(owns) >= 24:
            continue
        own_id = _clip_text(item.get("id"), 80)
        if not own_id or own_id in seen:
            continue
        seen.add(own_id)
        holes: list[str] = []
        seen_h: set[str] = set()
        for hole in item.get("holes") if isinstance(item.get("holes"), list) else []:
            hole_id = _clip_text(hole, 80)
            if not hole_id or hole_id in seen_h or len(holes) >= 80:
                continue
            seen_h.add(hole_id)
            holes.append(hole_id)
        owns.append({"id": own_id, "feed": _clip_text(item.get("feed"), 80), "name": _clip_text(item.get("name"), 48, "Свой"), "holes": holes})
    return owns


def _calc_tiles(raw: Any) -> list[dict[str, Any]]:
    tiles: list[dict[str, Any]] = []
    seen: set[str] = set()
    patterns = {"rect", "chevron", "herringbone", "honeycomb", "quad", "parquet"}
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(tiles) >= 16:
            continue
        tile_id = _clip_text(item.get("id"), 80)
        if not tile_id or tile_id in seen:
            continue
        seen.add(tile_id)
        pattern = str(item.get("pattern") or "rect")
        if pattern not in patterns:
            pattern = "rect"
        tiles.append(
            {
                "id": tile_id,
                "name": _clip_text(item.get("name"), 48, f"Плитка {len(tiles) + 1}"),
                "pattern": pattern,
                "w": round(_float_in_range(item.get("w"), 0.6, 0.02, 3.0), 4),
                "h": round(_float_in_range(item.get("h"), 0.6, 0.02, 3.0), 4),
                "color": _hex_color(item.get("color"), "#d6c4a8"),
                "gap": round(_float_in_range(item.get("gap"), 0.001, 0.0, 0.03), 4),
                "bond": round(_float_in_range(item.get("bond"), 0.0, 0.0, 1.0), 4),
                "grout": _hex_color(item.get("grout"), "#a8a29e"),
            }
        )
    return tiles


def _calc_tile_lays(raw: Any) -> list[dict[str, Any]]:
    lays: list[dict[str, Any]] = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(lays) >= 160:
            continue
        surface = str(item.get("surface") or "wall")
        if surface not in ("wall", "floor", "ceiling"):
            surface = "wall"
        try:
            direction = int(item.get("dir"))
        except (TypeError, ValueError):
            direction = 0
        if direction not in (0, 90, 180, 270):
            direction = 0
        try:
            turn = float(item.get("turn") or 0) % 360
        except (TypeError, ValueError):
            turn = 0.0
        lays.append(
            {
                "feed": _clip_text(item.get("feed"), 80),
                "surface": surface,
                "wallId": _clip_text(item.get("wallId"), 80) if surface == "wall" else "",
                "tileId": _clip_text(item.get("tileId"), 80),
                "left": round(_float_in_range(item.get("left"), 0.0, 0.0, 5.0), 4),
                "right": round(_float_in_range(item.get("right"), 0.0, 0.0, 5.0), 4),
                "bottom": round(_float_in_range(item.get("bottom"), 0.0, 0.0, 5.0), 4),
                "top": round(_float_in_range(item.get("top"), 0.0, 0.0, 5.0), 4),
                "shiftX": round(_float_in_range(item.get("shiftX"), 0.0, -5.0, 5.0), 4),
                "shiftY": round(_float_in_range(item.get("shiftY"), 0.0, -5.0, 5.0), 4),
                "dir": direction,
                "turn": round(turn, 2),
                "tolW": round(_float_in_range(item.get("tolW"), 0.02, 0.0, 0.3), 4),
                "tolH": round(_float_in_range(item.get("tolH"), 0.02, 0.0, 0.3), 4),
                "openings": item.get("openings") is not False,
            }
        )
    return lays


def _calc_fixtures(raw: Any) -> list[dict[str, Any]]:
    fixtures: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        fix_id = _clip_text(item.get("id"), 80)
        if not fix_id or fix_id in seen:
            continue
        seen.add(fix_id)
        surface = str(item.get("surface") or "wall")
        if surface not in ("wall", "floor", "ceiling"):
            surface = "wall"
        cells: list[str] = []
        for cell in item.get("cells") if isinstance(item.get("cells"), list) else ["socket"]:
            key = _clip_text(cell, 80)
            if key and len(cells) < 6:
                cells.append(key)
        if not cells:
            cells.append("socket")
        fixtures.append(
            {
                "id": fix_id,
                "kind": "light" if item.get("kind") == "light" else "socket",
                "surface": surface,
                "wallId": _clip_text(item.get("wallId"), 80),
                "along": round(_float_in_range(item.get("along"), 0.5, -500.0, 500.0), 4),
                "rise": round(_float_in_range(item.get("rise"), 0.3, -500.0, 500.0), 4),
                "x": round(_float_in_range(item.get("x"), 0.0, -500.0, 500.0), 4),
                "y": round(_float_in_range(item.get("y"), 0.0, -500.0, 500.0), 4),
                "orient": "v" if item.get("orient") == "v" else "h",
                "cells": cells,
                "light": _clip_text(item.get("lightTypeId") or item.get("lightId") or item.get("light"), 80, "chandelier"),
                "lightTypeId": _clip_text(item.get("lightTypeId") or item.get("lightId") or item.get("light"), 80, "chandelier"),
                "lightName": _clip_text(item.get("lightName") or item.get("lightTypeName"), 32),
                "lightShape": str(item.get("lightShape") or "circle") if str(item.get("lightShape") or "circle") in ("circle", "square", "diamond", "rect", "line") else "circle",
                "lightColor": _hex_color(item.get("lightColor"), "#facc15"),
                "lightSize": _int_in_range(item.get("lightSize"), 120, 20, 800),
                "name": _clip_text(item.get("name"), 48),
                "lw": round(_float_in_range(item.get("lw"), 0.6, 0.05, 8.0), 4),
                "ll": round(_float_in_range(item.get("ll"), 1.2, 0.05, 12.0), 4),
                "angle": round(_float_in_range(item.get("angle"), 90.0 if item.get("orient") == "v" else 0.0, -360.0, 360.0), 2) % 360,
                "feed": _clip_text(item.get("feed"), 80),
            }
        )
    return fixtures


def _calc_labels(raw: Any) -> dict[str, str]:
    allowed = {
        "door", "doors", "window", "windows", "pipe", "pipes", "hatch", "hatches", "pick", "frame",
        "socket:socket", "socket:switch", "socket:switch2", "socket:pass", "socket:lan", "socket:tv",
        "light:chandelier", "light:spot", "light:rect", "light:line",
    }
    if not isinstance(raw, dict):
        return {}
    labels: dict[str, str] = {}
    for key, value in raw.items():
        name = _clip_text(key, 40)
        text = _clip_text(value, 32)
        if name not in allowed or not text:
            continue
        labels[name] = text
    return labels


def _calc_socket_types(raw: Any) -> list[dict[str, Any]]:
    types: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(types) >= 40:
            continue
        type_id = _clip_text(item.get("id"), 80)
        name = _clip_text(item.get("name"), 32)
        letters = _clip_text(item.get("letters"), 3)
        if not type_id or not name or not letters or type_id in seen:
            continue
        seen.add(type_id)
        types.append(
            {
                "id": type_id,
                "name": name,
                "letters": letters,
                "color": _hex_color(item.get("color"), "#a78bfa"),
                "size": _int_in_range(item.get("size"), 80, 20, 400),
                "archived": item.get("archived") is True,
            }
        )
    return types


def _calc_light_types(raw: Any) -> list[dict[str, Any]]:
    types: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict) or len(types) >= 40:
            continue
        type_id = _clip_text(item.get("id"), 80)
        name = _clip_text(item.get("name"), 32)
        if not type_id or not name or type_id in seen:
            continue
        seen.add(type_id)
        shape = str(item.get("shape") or "circle")
        if shape not in ("circle", "square", "diamond", "rect", "line"):
            shape = "circle"
        types.append(
            {
                "id": type_id,
                "name": name,
                "shape": shape,
                "color": _hex_color(item.get("color"), "#facc15"),
                "size": _int_in_range(item.get("size"), 120, 20, 800),
                "archived": item.get("archived") is True,
            }
        )
    return types


def _calc_node(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    node_id = _clip_text(raw.get("id"), 80)
    kind = str(raw.get("type") or "")
    if not node_id or kind not in CALC_NODE_TYPES:
        return None
    node: dict[str, Any] = {
        "id": node_id,
        "type": kind,
        "x": _int_in_range(raw.get("x"), 80, -8000, 8000),
        "y": _int_in_range(raw.get("y"), 80, -8000, 8000),
    }
    if kind == "order":
        node["orderId"] = _clip_text(raw.get("orderId"), 80)
        open_fields: dict[str, list[str]] = {}
        raw_open = raw.get("openFields")
        allowed = {"qty", "price", "discount", "paid", "unpaid", "percent"}
        if isinstance(raw_open, dict):
            for key, fields in raw_open.items():
                line_id = _clip_text(key, 80)
                if not line_id or not isinstance(fields, list):
                    continue
                cleaned: list[str] = []
                seen_f: set[str] = set()
                for item in fields[:8]:
                    name = _clip_text(item, 16)
                    if name not in allowed or name in seen_f:
                        continue
                    seen_f.add(name)
                    cleaned.append(name)
                if cleaned:
                    open_fields[line_id] = cleaned
        if open_fields:
            node["openFields"] = open_fields
        open_types: list[str] = []
        seen_types: set[str] = set()
        raw_types = raw.get("openTypes")
        if isinstance(raw_types, list):
            for item in raw_types[:40]:
                name = _clip_text(item, 48) or "Без типа"
                if name in seen_types:
                    continue
                seen_types.add(name)
                open_types.append(name)
        if open_types:
            node["openTypes"] = open_types
        open_type_fields: dict[str, list[str]] = {}
        raw_type_fields = raw.get("openTypeFields")
        if isinstance(raw_type_fields, dict):
            for key, fields in raw_type_fields.items():
                type_name = _clip_text(key, 48) or "Без типа"
                if not isinstance(fields, list):
                    continue
                cleaned_tf: list[str] = []
                seen_tf: set[str] = set()
                for item in fields[:8]:
                    name = _clip_text(item, 16)
                    if name not in allowed or name in seen_tf:
                        continue
                    seen_tf.add(name)
                    cleaned_tf.append(name)
                if cleaned_tf:
                    open_type_fields[type_name] = cleaned_tf
        if open_type_fields:
            node["openTypeFields"] = open_type_fields
    elif kind == "math":
        op = str(raw.get("op") or "+")
        node["op"] = op if op in CALC_OPS else "+"
    elif kind == "result":
        node["name"] = _clip_text(raw.get("name"), 48, "Результат")
        node["priority"] = _int_in_range(raw.get("priority"), 1, 0, 9999)
        node["visible"] = False if raw.get("visible") is False else True
    elif kind == "const":
        try:
            value = float(raw.get("value"))
        except (TypeError, ValueError):
            value = 0.0
        if value != value:
            value = 0.0
        node["value"] = value
        note = _clip_text(raw.get("note"), 500)
        if note:
            node["note"] = note
    elif kind == "scheme":
        node["blueprintId"] = _clip_text(raw.get("blueprintId"), 80)
    elif kind == "filter":
        node.update(_calc_filter_fields(raw))
    elif kind == "dashboard":
        node.update(_calc_filter_fields(raw))
        node["openPorts"] = _calc_dash_ports(raw.get("openPorts"))
    elif kind == "planner":
        node["name"] = _clip_text(raw.get("name"), 48, "Планировщик")
        node["height"] = round(_float_in_range(raw.get("height"), 2.7, 0.2, 30.0), 4)
        color = str(raw.get("color") or "").strip().lower()
        if not (len(color) == 7 and color.startswith("#") and all(ch in "0123456789abcdef" for ch in color[1:])):
            color = "#65a30d"
        node["color"] = color
        node["points"] = _planner_points(raw.get("points"))
        node["outs"] = _planner_outs(raw.get("outs"), node["points"])
        node["heightOut"] = bool(raw.get("heightOut"))
        layouts_raw = raw.get("layouts")
        layouts: list[dict[str, Any]] = []
        seen_layouts: set[str] = set()
        if isinstance(layouts_raw, list):
            for index, item in enumerate(layouts_raw[:12]):
                layout = _calc_planner_layout(item, index)
                if not layout or layout["id"] in seen_layouts:
                    continue
                seen_layouts.add(layout["id"])
                layouts.append(layout)
        if layouts:
            node["layouts"] = layouts
            active_layout = _clip_text(raw.get("layoutId"), 80)
            node["layoutId"] = active_layout if active_layout in seen_layouts else layouts[0]["id"]
        commons = _calc_commons(raw.get("commons"))
        if commons:
            node["commons"] = commons
        common_inputs = _calc_common_inputs(raw.get("commonInputs"))
        if common_inputs:
            node["commonInputs"] = common_inputs
    elif kind in ("openings", "electrics"):
        node["name"] = _clip_text(raw.get("name"), 48, "Проёмы" if kind == "openings" else "Электрика")
        if raw.get("filmsOff") is True:
            node["filmsOff"] = True
        node["outOn"] = _calc_out_on(raw.get("outOn"))
        view = _clip_text(raw.get("view"), 80)
        if view:
            node["view"] = view
        if kind == "openings":
            node["holes"] = _calc_holes(raw.get("holes"))
            node["owns"] = _calc_owns(raw.get("owns"))
            raw_counter_names = raw.get("counterNames")
            if isinstance(raw_counter_names, dict):
                allowed_counter_names = ("pick", "doors", "windows", "pipes", "hatches")
                counter_names = {}
                for feed_id, raw_names in raw_counter_names.items():
                    if feed_id in allowed_counter_names and not isinstance(raw_names, dict):
                        value = _clip_text(raw_names, 48)
                        if value:
                            counter_names[feed_id] = value
                        continue
                    if not isinstance(raw_names, dict):
                        continue
                    names = {
                        key: _clip_text(raw_names.get(key), 48)
                        for key in allowed_counter_names
                        if _clip_text(raw_names.get(key), 48)
                    }
                    feed_key = _clip_text(feed_id, 80)
                    if feed_key and names:
                        counter_names[feed_key] = names
                if counter_names:
                    node["counterNames"] = counter_names
        else:
            node["fixtures"] = _calc_fixtures(raw.get("fixtures"))
        feeds = _calc_feeds(raw.get("feeds"))
        if feeds:
            node["feeds"] = feeds
        commons = _calc_commons(raw.get("commons"))
        if commons:
            node["commons"] = commons
        common_inputs = _calc_common_inputs(raw.get("commonInputs"))
        if common_inputs:
            node["commonInputs"] = common_inputs
    elif kind == "tiles":
        node["name"] = _clip_text(raw.get("name"), 48, "Плитка")
        if raw.get("filmsOff") is True:
            node["filmsOff"] = True
        node["outOn"] = _calc_out_on(raw.get("outOn"))
        view = _clip_text(raw.get("view"), 80)
        if view:
            node["view"] = view
        node["tiles"] = _calc_tiles(raw.get("tiles"))
        node["lays"] = _calc_tile_lays(raw.get("lays"))
        feeds = _calc_feeds(raw.get("feeds"))
        if feeds:
            node["feeds"] = feeds
        commons = _calc_commons(raw.get("commons"))
        if commons:
            node["commons"] = commons
        common_inputs = _calc_common_inputs(raw.get("commonInputs"))
        if common_inputs:
            node["commonInputs"] = common_inputs
    elif kind == "present":
        node["pageId"] = _clip_text(raw.get("pageId"), 80)
        node["blockId"] = _clip_text(raw.get("blockId"), 80)
        node["blockType"] = _clip_text(raw.get("blockType"), 24, "metric")
        if node["blockType"] not in PRES_BLOCK_TYPES:
            node["blockType"] = "metric"
        node["title"] = _clip_text(raw.get("title"), 64, "Блок")
    elif kind == "group":
        node["name"] = _clip_text(raw.get("name"), 48, "Группа")
        color = str(raw.get("color") or "").strip().lower()
        if not (len(color) == 7 and color.startswith("#") and all(ch in "0123456789abcdef" for ch in color[1:])):
            color = "#14b8a6"
        node["color"] = color
        node["w"] = _int_in_range(raw.get("w"), 320, 160, 4000)
        node["h"] = _int_in_range(raw.get("h"), 220, 120, 4000)
    elif kind == "comment":
        text = _clip_text(raw.get("text"), 2000)
        if text:
            node["text"] = text
    elif kind == "joint":
        node["signal"] = "plan" if raw.get("signal") == "plan" else "num"
        tone = _clip_text(raw.get("tone"), 32)
        if tone:
            node["tone"] = tone
    elif kind == "bus":
        lanes: list[dict[str, Any]] = []
        seen_lanes: set[str] = set()
        raw_lanes = raw.get("lanes") if isinstance(raw.get("lanes"), list) else []
        for item in raw_lanes[:30]:
            if not isinstance(item, dict):
                continue
            lane_id = _clip_text(item.get("id"), 80)
            if not lane_id or lane_id in seen_lanes:
                continue
            seen_lanes.add(lane_id)
            lane: dict[str, Any] = {
                "id": lane_id,
                "signal": "plan" if item.get("signal") == "plan" else "num",
            }
            lane_tone = _clip_text(item.get("tone"), 32)
            if lane_tone:
                lane["tone"] = lane_tone
            lanes.append(lane)
        node["lanes"] = lanes or [{"id": "lane", "signal": "num"}]
    elif kind == "teleport":
        title = _clip_text(raw.get("title"), 48)
        if title and title != "Телепорт":
            node["title"] = title
        ports: list[dict[str, Any]] = []
        seen_ports: set[str] = set()
        raw_ports = raw.get("ports") if isinstance(raw.get("ports"), list) else []
        for item in raw_ports[:30]:
            if not isinstance(item, dict):
                continue
            port_id = _clip_text(item.get("id"), 80)
            if not port_id or port_id in seen_ports:
                continue
            seen_ports.add(port_id)
            port: dict[str, Any] = {
                "id": port_id,
                "signal": "plan" if item.get("signal") == "plan" else "num",
            }
            port_tone = _clip_text(item.get("tone"), 32)
            if port_tone:
                port["tone"] = port_tone
            port_label = _clip_text(item.get("label"), 48)
            if port_label:
                port["label"] = port_label
            port["labelSet"] = bool(item.get("labelSet")) and bool(port_label)
            ports.append(port)
        if ports:
            node["ports"] = ports
        else:
            node["signal"] = "plan" if raw.get("signal") == "plan" else "num"
            tone = _clip_text(raw.get("tone"), 32)
            if tone:
                node["tone"] = tone
            label = _clip_text(raw.get("label"), 48)
            if label:
                node["label"] = label
            node["labelSet"] = bool(raw.get("labelSet")) and bool(label)
    elif kind == "teleout":
        title = _clip_text(raw.get("title"), 48)
        if title and title != "Телепорт":
            node["title"] = title
        ports: list[dict[str, Any]] = []
        seen_ports: set[str] = set()
        raw_ports = raw.get("ports") if isinstance(raw.get("ports"), list) else []
        for item in raw_ports[:30]:
            if not isinstance(item, dict):
                continue
            port_id = _clip_text(item.get("id"), 80)
            source = _clip_text(item.get("source"), 80)
            if not port_id or not source or port_id in seen_ports:
                continue
            seen_ports.add(port_id)
            ports.append({"id": port_id, "source": source})
        node["ports"] = ports
    elif kind == "formula":
        letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        inputs = _calc_ports(
            raw.get("inputs"),
            "in",
            [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}],
        )
        used: set[str] = set()
        fixed: list[dict[str, Any]] = []
        for i, port in enumerate(inputs[:26]):
            name = str(port.get("name") or "").strip().upper()
            if len(name) != 1 or name not in letters or name in used:
                name = next((ch for ch in letters if ch not in used), letters[i % 26])
            used.add(name)
            fixed.append({"id": port.get("id") or name.lower(), "name": name})
        node["inputs"] = fixed or [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}]
        used = {str(port.get("name") or "") for port in node["inputs"]}
        outputs = _calc_ports(
            raw.get("outputs"),
            "out",
            [
                {"id": "c", "name": "C", "expr": "A+B"},
                {"id": "d", "name": "D", "expr": "(-40+A)*B"},
            ],
        )
        out_fixed: list[dict[str, Any]] = []
        default_exprs = ["A+B", "(-40+A)*B"]
        for i, port in enumerate(outputs[:CALC_MAX_PORTS]):
            name = str(port.get("name") or "").strip().upper()
            if len(name) != 1 or name not in letters or name in used:
                name = next((ch for ch in letters if ch not in used), "")
            if not name:
                break
            used.add(name)
            expr = str(port.get("expr") or "").strip()
            if "=" in expr:
                left, _, _right = expr.rpartition("=")
                if left.strip():
                    expr = left.strip()
            if not expr:
                expr = default_exprs[i] if i < len(default_exprs) else "0"
            out_fixed.append({"id": port.get("id") or name.lower(), "name": name, "expr": expr[:200] or "0"})
        node["outputs"] = out_fixed or [
            {"id": "c", "name": "C", "expr": "A+B"},
            {"id": "d", "name": "D", "expr": "(-40+A)*B"},
        ]
        if raw.get("w") is not None:
            node["w"] = _int_in_range(raw.get("w"), 360, 280, 1200)
    return node


def _calc_link(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    link_id = _clip_text(raw.get("id"), 80)
    src = _clip_text(raw.get("from"), 80)
    dst = _clip_text(raw.get("to"), 80)
    if not link_id or not src or not dst or src == dst:
        return None
    return {
        "id": link_id,
        "from": src,
        "fromPort": _clip_text(raw.get("fromPort"), 80, "out"),
        "to": dst,
        "toPort": _clip_text(raw.get("toPort"), 80, "in1"),
    }


def _calc_blueprint(raw: Any, index: int) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    bp_id = _clip_text(raw.get("id"), 80)
    if not bp_id:
        return None
    nodes: list[dict[str, Any]] = []
    seen_nodes: set[str] = set()
    for item in raw.get("nodes") if isinstance(raw.get("nodes"), list) else []:
        node = _calc_node(item)
        if not node or node["id"] in seen_nodes:
            continue
        seen_nodes.add(node["id"])
        nodes.append(node)
        if len(nodes) >= CALC_MAX_NODES:
            break
    node_ids = {node["id"] for node in nodes}
    links: list[dict[str, Any]] = []
    seen_links: set[str] = set()
    for item in raw.get("links") if isinstance(raw.get("links"), list) else []:
        link = _calc_link(item)
        if not link or link["id"] in seen_links:
            continue
        if link["from"] not in node_ids or link["to"] not in node_ids:
            continue
        seen_links.add(link["id"])
        links.append(link)
        if len(links) >= CALC_MAX_LINKS:
            break
    zoom = 1.0
    try:
        zoom = float(raw.get("zoom") or 1)
    except (TypeError, ValueError):
        zoom = 1.0
    if zoom != zoom:
        zoom = 1.0
    zoom = max(0.35, min(2.5, zoom))
    return {
        "id": bp_id,
        "name": _clip_text(raw.get("name"), 48, f"Схема {index + 1}"),
        "x": _int_in_range(raw.get("x"), 0, -20000, 20000),
        "y": _int_in_range(raw.get("y"), 0, -20000, 20000),
        "zoom": zoom,
        "nodes": nodes,
        "links": links,
    }


def _calculator_ui(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {
            "active": "",
            "blueprints": [],
            "folds": {"nodes": True, "schemes": True, "orders": True, "side": True},
            "tools": {"chain": "off", "route": "curve", "avoid": False, "snap": False},
        }
    blueprints: list[dict[str, Any]] = []
    seen: set[str] = set()
    for i, item in enumerate(raw.get("blueprints") if isinstance(raw.get("blueprints"), list) else []):
        bp = _calc_blueprint(item, i)
        if not bp or bp["id"] in seen:
            continue
        seen.add(bp["id"])
        blueprints.append(bp)
        if len(blueprints) >= CALC_MAX_BLUEPRINTS:
            break
    active = _clip_text(raw.get("active"), 80)
    if active and active not in seen:
        active = blueprints[0]["id"] if blueprints else ""
    elif not active and blueprints:
        active = blueprints[0]["id"]
    folds_raw = raw.get("folds") if isinstance(raw.get("folds"), dict) else {}
    folds = {
        "nodes": False if folds_raw.get("nodes") is False else True,
        "schemes": False if folds_raw.get("schemes") is False else True,
        "orders": False if folds_raw.get("orders") is False else True,
        "side": False if folds_raw.get("side") is False else True,
    }
    tools_raw = raw.get("tools") if isinstance(raw.get("tools"), dict) else {}
    chain = tools_raw.get("chain")
    route = tools_raw.get("route")
    tools = {
        "chain": chain if chain in ("off", "in", "out") else "off",
        "route": route if route in ("curve", "ortho", "diag") else "curve",
        "avoid": tools_raw.get("avoid") is True,
        "snap": tools_raw.get("snap") is True,
    }
    data = {"active": active, "blueprints": blueprints, "folds": folds, "tools": tools}
    labels = _calc_labels(raw.get("labels"))
    sockets = _calc_socket_types(raw.get("socketTypes"))
    lights = _calc_light_types(raw.get("lightTypes"))
    hidden = _calc_type_off(raw.get("typeOff"))
    if labels:
        data["labels"] = labels
    if sockets:
        data["socketTypes"] = sockets
    if lights:
        data["lightTypes"] = lights
    if hidden:
        data["typeOff"] = hidden
    return data


def _calc_type_off(raw: Any) -> list[str]:
    allowed = {
        "socket:socket", "socket:switch", "socket:switch2", "socket:pass", "socket:lan", "socket:tv",
        "light:chandelier", "light:spot", "light:rect", "light:line",
    }
    if not isinstance(raw, list):
        return []
    hidden: list[str] = []
    for item in raw:
        key = _clip_text(item, 40)
        if key in allowed and key not in hidden:
            hidden.append(key)
    return hidden


def _snap10(value: int) -> int:
    return int(round(value / 10) * 10)


def _hex_color(value: Any, default: str = "") -> str:
    color = str(value or "").strip().lower()
    if len(color) == 7 and color.startswith("#") and all(ch in "0123456789abcdef" for ch in color[1:]):
        return color
    if len(color) == 4 and color.startswith("#") and all(ch in "0123456789abcdef" for ch in color[1:]):
        return "#" + "".join(ch * 2 for ch in color[1:])
    return default


def _float_in_range(value: Any, default: float, low: float, high: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number != number:
        return default
    return max(low, min(high, number))


def _presentation_style(raw: Any) -> dict[str, Any]:
    s = raw if isinstance(raw, dict) else {}
    preset = str(s.get("preset") or "card")
    if preset not in PRES_STYLE_PRESETS:
        preset = "card"
    fill = str(s.get("fill") or "auto")
    if fill not in PRES_STYLE_FILLS:
        fill = "auto"
    align = str(s.get("align") or "start")
    if align not in PRES_STYLE_ALIGNS:
        align = "start"
    weight = str(s.get("weight") or "bold")
    if weight not in PRES_STYLE_WEIGHTS:
        weight = "bold"
    return {
        "preset": preset,
        "fill": fill,
        "bg": _hex_color(s.get("bg")),
        "bg2": _hex_color(s.get("bg2")),
        "fg": _hex_color(s.get("fg")),
        "muted": _hex_color(s.get("muted")),
        "accent": _hex_color(s.get("accent")),
        "border": _hex_color(s.get("border")),
        "borderW": _int_in_range(s.get("borderW"), -1, -1, 12),
        "radius": _int_in_range(s.get("radius"), -1, -1, 64),
        "shadow": _int_in_range(s.get("shadow"), -1, -1, 4),
        "align": align,
        "pad": _float_in_range(s.get("pad"), 1.0, 0.4, 2.4),
        "weight": weight,
        "label": bool(s.get("label", True)),
        "opacity": _float_in_range(s.get("opacity"), 1.0, 0.15, 1.0),
        "fs": _float_in_range(s.get("fs"), 1.0, 0.55, 2.2),
    }


def _presentation_block(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    block_id = _clip_text(raw.get("id"), 80)
    kind = str(raw.get("type") or "")
    if not block_id or kind not in PRES_BLOCK_TYPES:
        return None
    labels_raw = raw.get("labels") if isinstance(raw.get("labels"), dict) else {}
    labels = {
        "a": _clip_text(labels_raw.get("a"), 24, "A"),
        "b": _clip_text(labels_raw.get("b"), 24, "B"),
        "c": _clip_text(labels_raw.get("c"), 24, "C"),
        "d": _clip_text(labels_raw.get("d"), 24, "D"),
    }
    values_raw = raw.get("values") if isinstance(raw.get("values"), dict) else {}
    values: dict[str, float] = {}
    for key, item in values_raw.items():
        port = _clip_text(key, 24)
        if not port:
            continue
        try:
            number = float(item)
        except (TypeError, ValueError):
            continue
        if number != number:
            continue
        values[port] = number
    return {
        "id": block_id,
        "type": kind,
        "title": _clip_text(raw.get("title"), 64, kind),
        "text": _clip_text(raw.get("text"), 400),
        "x": _snap10(_int_in_range(raw.get("x"), 40, -8000, 8000)),
        "y": _snap10(_int_in_range(raw.get("y"), 40, -8000, 8000)),
        "w": max(80, _snap10(_int_in_range(raw.get("w"), 200, 40, 4000))),
        "h": max(40, _snap10(_int_in_range(raw.get("h"), 100, 24, 4000))),
        "z": _int_in_range(raw.get("z"), 1, 0, 9999),
        "labels": labels,
        "values": values,
        "style": _presentation_style(raw.get("style")),
    }


def _presentation_page(raw: Any, index: int) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    page_id = _clip_text(raw.get("id"), 80)
    if not page_id:
        return None
    blocks: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw.get("blocks") if isinstance(raw.get("blocks"), list) else []:
        block = _presentation_block(item)
        if not block or block["id"] in seen:
            continue
        seen.add(block["id"])
        blocks.append(block)
        if len(blocks) >= PRES_MAX_BLOCKS:
            break
    return {
        "id": page_id,
        "name": _clip_text(raw.get("name"), 48, f"Страница {index + 1}"),
        "w": max(400, _snap10(_int_in_range(raw.get("w"), 1200, 400, 8000))),
        "h": max(300, _snap10(_int_in_range(raw.get("h"), 800, 300, 8000))),
        "bg": _hex_color(raw.get("bg")),
        "showGrid": bool(raw.get("showGrid", False)),
        "blocks": blocks,
    }


def _presentation_ui(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {"active": "", "pages": [], "inspectorOpen": True, "canvasLocked": False}
    pages: list[dict[str, Any]] = []
    seen: set[str] = set()
    for i, item in enumerate(raw.get("pages") if isinstance(raw.get("pages"), list) else []):
        page = _presentation_page(item, i)
        if not page or page["id"] in seen:
            continue
        seen.add(page["id"])
        pages.append(page)
        if len(pages) >= PRES_MAX_PAGES:
            break
    active = _clip_text(raw.get("active"), 80)
    if active and active not in seen:
        active = pages[0]["id"] if pages else ""
    elif not active and pages:
        active = pages[0]["id"]
    return {
        "active": active,
        "pages": pages,
        "inspectorOpen": raw.get("inspectorOpen") is not False,
        "canvasLocked": bool(raw.get("canvasLocked")),
    }


VAULT_MAX_PAGES = 50
VAULT_MAX_ROWS = 5000
VAULT_ROW_TYPES = ("in", "out", "save")


def _vault_row(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    row_id = _clip_text(raw.get("id"), 80)
    if not row_id:
        return None
    kind = str(raw.get("type") or "in")
    if kind not in VAULT_ROW_TYPES:
        kind = "in"
    amount = round(_float_in_range(raw.get("amount"), 0.0, -1e12, 1e12), 2)
    if kind != "save":
        amount = abs(amount)
    return {
        "id": row_id,
        "type": kind,
        "name": _clip_text(raw.get("name"), 120),
        "amount": amount,
        "date": _day_iso(raw.get("date")),
        "created": _clip_text(raw.get("created"), 40),
    }


def _vault_page(raw: Any, index: int) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    page_id = _clip_text(raw.get("id"), 80)
    if not page_id:
        return None
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw.get("rows") if isinstance(raw.get("rows"), list) else []:
        row = _vault_row(item)
        if not row or row["id"] in seen:
            continue
        seen.add(row["id"])
        rows.append(row)
        if len(rows) >= VAULT_MAX_ROWS:
            break
    return {
        "id": page_id,
        "name": _clip_text(raw.get("name"), 48, f"Копилка {index + 1}"),
        "goal": round(_float_in_range(raw.get("goal"), 0.0, 0.0, 1e12), 2),
        "rows": rows,
    }


def _vault_ui(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {"active": "", "pages": []}
    pages: list[dict[str, Any]] = []
    seen: set[str] = set()
    for i, item in enumerate(raw.get("pages") if isinstance(raw.get("pages"), list) else []):
        page = _vault_page(item, i)
        if not page or page["id"] in seen:
            continue
        seen.add(page["id"])
        pages.append(page)
        if len(pages) >= VAULT_MAX_PAGES:
            break
    active = _clip_text(raw.get("active"), 80)
    if active not in seen:
        active = pages[0]["id"] if pages else ""
    return {"active": active, "pages": pages}


def _int_in_range(value: Any, default: int, low: int, high: int) -> int:
    try:
        number = int(round(float(value)))
    except (TypeError, ValueError):
        return default
    return max(low, min(high, number))


def _order_type_entry(item: Any) -> dict[str, Any] | None:
    """Тип заказа: строка из старых файлов или объект с галочками «налог» / «затрата»."""
    if isinstance(item, dict):
        name = str(item.get("name") or "").strip()
        is_tax = bool(item.get("is_tax"))
        is_cost = bool(item.get("is_cost"))
        type_id = str(item.get("id") or name)
    else:
        name = str(item or "").strip()
        is_tax = False
        is_cost = False
        type_id = name
    if not name:
        return None
    if is_tax:
        is_cost = False
    return {"id": type_id, "name": name, "is_tax": is_tax, "is_cost": is_cost}


def _product_price(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.0
    if number != number or number < 0:
        return 0.0
    return round(number * 100) / 100


def _product_entry(item: Any, default_unit: str) -> dict[str, Any] | None:
    if isinstance(item, dict):
        name = str(item.get("name") or "").strip()
        unit = str(item.get("unit") or "").strip() or default_unit
        price = _product_price(item.get("price"))
        kind = str(item.get("kind") or "order").strip().lower()
        if kind not in {"order", "cost", "tax"}:
            kind = "order"
        tax_percent = _product_price(item.get("tax_percent")) if kind == "tax" else 0.0
    else:
        name = str(item or "").strip()
        unit = default_unit
        price = 0.0
        kind = "order"
        tax_percent = 0.0
    if not name:
        return None
    return {"name": name, "unit": unit, "price": price, "kind": kind, "tax_percent": tax_percent}


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().replace(microsecond=0).isoformat()


def empty_document(title: str = "Новый отчёт") -> dict[str, Any]:
    stamp = now_iso()
    return {
        "version": SCHEMA_VERSION,
        "id": str(uuid.uuid4()),
        "title": title,
        "created_at": stamp,
        "modified_at": stamp,
        "currency": "₽",
        "money_decimals": 2,
        "currency_favorites": ["USD", "GBP", "CZK", "RUB"],
        "currency_base": "EUR",
        "statuses": [dict(item) for item in DEFAULT_STATUSES],
        "units": list(DEFAULT_UNITS),
        "order_types": [dict(item) for item in DEFAULT_ORDER_TYPES],
        "products": list(DEFAULT_PRODUCTS),
        "customers": [],
        "orders": [],
        "notes_tasks": [],
        "ui": {
            "sidebar_collapsed": False,
            "column_widths": {},
            "share_fields": [],
            "share_theme": "teal",
            "payment_terms": DEFAULT_PAYMENT_TERMS,
            "cash_horizon": DEFAULT_CASH_HORIZON,
            "cloud": {},
            "line_series": {},
            "calculator": {
                "active": "",
                "blueprints": [],
                "folds": {"nodes": True, "schemes": True, "orders": True, "side": True},
                "tools": {"chain": "off", "route": "curve", "avoid": False, "snap": False},
            },
            "presentation": {"active": "", "pages": [], "inspectorOpen": True, "canvasLocked": False},
            "vault": {"active": "", "pages": []},
        },
    }


def normalize_document(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("Файл отчёта повреждён: ожидался объект JSON.")

    base = empty_document(str(raw.get("title") or "Отчёт"))
    # Данные карты являются частью документа отчёта и должны переживать нормализацию при сохранении.
    base_currency = raw.get("currency_base")
    if isinstance(base_currency, str) and len(base_currency.strip()) == 3 and base_currency.strip().isalpha():
        base["currency_base"] = base_currency.strip().upper()
    favorites = raw.get("currency_favorites")
    if isinstance(favorites, list):
        base["currency_favorites"] = list(dict.fromkeys(
            code.strip().upper() for code in favorites
            if isinstance(code, str) and len(code.strip()) == 3 and code.strip().isalpha()
        ))[:80]
    for key in ("map_addresses", "map_custom_addresses", "map_customer_addresses", "map_address_folders", "map_routes", "map_route_folders"):
        value = raw.get(key)
        if isinstance(value, list):
            base[key] = [item for item in value if isinstance(item, dict)]
    notes = raw.get("notes_tasks")
    if isinstance(notes, list):
        base["notes_tasks"] = [
            {
                "id": _clip_text(item.get("id"), 80) or str(uuid.uuid4()),
                "title": _clip_text(item.get("title"), 200),
                "body": _clip_text(item.get("body"), 20000),
                "created": _clip_text(item.get("created"), 40),
                "updated": _clip_text(item.get("updated"), 40),
            }
            for item in notes[:1000]
            if isinstance(item, dict)
        ]
    base["version"] = SCHEMA_VERSION
    base["created_at"] = str(raw.get("created_at") or base["created_at"])
    base["modified_at"] = str(raw.get("modified_at") or now_iso())
    base["currency"] = str(raw.get("currency") or "₽").strip()[:8] or "₽"
    try:
        decimals = int(raw.get("money_decimals", 2))
    except (TypeError, ValueError):
        decimals = 2
    base["money_decimals"] = max(0, min(4, decimals))
    report_id = str(raw.get("id") or "").strip().lower()
    parts = report_id.split("-")
    if [len(part) for part in parts] == [8, 4, 4, 4, 12] and all(
        ch in "0123456789abcdef" for part in parts for ch in part
    ):
        base["id"] = report_id

    statuses = raw.get("statuses")
    if isinstance(statuses, list) and statuses:
        cleaned = []
        for item in statuses:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            cleaned.append(
                {
                    "id": str(item.get("id") or name),
                    "name": name,
                    "color": str(item.get("color") or "#64748b"),
                    "is_paid": bool(item.get("is_paid")),
                    "locked": bool(item.get("locked")),
                }
            )
        if cleaned and not any(x.get("is_paid") for x in cleaned):
            for item in cleaned:
                if item["id"] == "paid" or "оплач" in item["name"].lower():
                    item["is_paid"] = True
                    break
        paid_seen = False
        for item in cleaned:
            if item.get("is_paid"):
                if paid_seen:
                    item["is_paid"] = False
                else:
                    paid_seen = True
        if cleaned:
            base["statuses"] = cleaned

    units = raw.get("units")
    if isinstance(units, list) and units:
        base["units"] = [str(u).strip() for u in units if str(u).strip()]

    order_types = raw.get("order_types")
    if isinstance(order_types, list) and order_types:
        seen_types: set[str] = set()
        cleaned_types = []
        for item in order_types:
            entry = _order_type_entry(item)
            if not entry or entry["name"] in seen_types:
                continue
            seen_types.add(entry["name"])
            cleaned_types.append(entry)
        if cleaned_types:
            base["order_types"] = cleaned_types

    products = raw.get("products")
    default_unit = base["units"][0] if base["units"] else "шт."
    if isinstance(products, list):
        seen = set()
        cleaned_products = []
        for item in products:
            entry = _product_entry(item, default_unit)
            if not entry:
                continue
            key = (entry["kind"], entry["name"].casefold())
            if key in seen:
                continue
            seen.add(key)
            cleaned_products.append(entry)
        if cleaned_products:
            base["products"] = cleaned_products

    customers = raw.get("customers")
    if isinstance(customers, list):
        base["customers"] = [c for c in customers if isinstance(c, dict)]

    orders = raw.get("orders")
    if isinstance(orders, list):
        cleaned_orders = []
        for order in orders:
            if not isinstance(order, dict):
                continue
            start = _day_iso(order.get("work_start"))
            end = _day_iso(order.get("work_end"))
            if start and end and end < start:
                start, end = end, start
            order["work_start"] = start
            order["work_end"] = end
            order["work_pauses"] = _work_pauses(order.get("work_pauses"), start, end)
            lines = order.get("lines")
            if isinstance(lines, list):
                for line in lines:
                    if not isinstance(line, dict):
                        continue
                    ls = _day_iso(line.get("work_start"))
                    le = _day_iso(line.get("work_end"))
                    if ls and le and le < ls:
                        ls, le = le, ls
                    if start and ls and ls < start:
                        ls = start
                    if end and ls and ls > end:
                        ls = end
                    if start and le and le < start:
                        le = start
                    if end and le and le > end:
                        le = end
                    line["work_start"] = ls
                    line["work_end"] = le
                    line["frozen"] = bool(line.get("frozen"))
                    line["notes"] = _clip_text(line.get("notes"), 2000)
                    env_s, env_e = ls or start, le or end
                    line["work_pauses"] = _work_pauses(line.get("work_pauses"), env_s, env_e) if (env_s or env_e) else []
            cleaned_orders.append(order)
        base["orders"] = cleaned_orders

    if not isinstance(products, list):
        seen = set()
        harvested = []
        for order in base["orders"]:
            if not isinstance(order, dict):
                continue
            for line in order.get("lines") or []:
                if not isinstance(line, dict):
                    continue
                name = str(line.get("product") or "").strip()
                if name and name not in seen:
                    seen.add(name)
                    unit = str(line.get("unit") or "").strip() or default_unit
                    price = _product_price(line.get("price"))
                    harvested.append({"name": name, "unit": unit, "price": price, "kind": "order", "tax_percent": 0.0})
        if harvested:
            base["products"] = harvested

    ui = raw.get("ui")
    if isinstance(ui, dict):
        base["ui"] = {
            "sidebar_collapsed": bool(ui.get("sidebar_collapsed")),
            "column_widths": ui.get("column_widths") if isinstance(ui.get("column_widths"), dict) else {},
            "share_fields": ui.get("share_fields") if isinstance(ui.get("share_fields"), list) else [],
            "share_theme": str(ui.get("share_theme") or "teal"),
            "payment_terms": _int_in_range(ui.get("payment_terms"), DEFAULT_PAYMENT_TERMS, 0, 365),
            "cash_horizon": _int_in_range(ui.get("cash_horizon"), DEFAULT_CASH_HORIZON, 14, 90),
            "cloud": _cloud_ui(ui.get("cloud")),
            "calendar": _calendar_ui(ui.get("calendar")),
            "line_series": _line_series_ui(ui.get("line_series")),
            "calculator": _calculator_ui(ui.get("calculator")),
            "presentation": _presentation_ui(ui.get("presentation")),
            "vault": _vault_ui(ui.get("vault")),
        }
        if base["ui"]["cash_horizon"] not in CASH_HORIZONS:
            base["ui"]["cash_horizon"] = DEFAULT_CASH_HORIZON

    return base
