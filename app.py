from __future__ import annotations

import base64
import ctypes
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import webbrowser
from scripts.test_report_generator import generate_test_report as test_report_generator
from typing import Any

from flask import Flask, g, jsonify, redirect, request, send_file, send_from_directory

from backend import ask
from backend import dictionary
from backend import applog, bridge, disklog, netlog, qr, runtime, secrets, settings_pack, storage, voice
from backend.backup import is_backup_path
from backend import backup as report_backup
from backend import desk as report_desk
from backend.dialogs import (
    open_dictionary_dialog,
    open_report_dialog,
    open_settings_dialog,
    open_tokens_dialog,
    save_csv_dialog,
    save_dictionary_dialog,
    save_pdf_dialog,
    save_png_dialog,
    save_report_dialog,
    save_settings_dialog,
    save_tokens_dialog,
)
from backend.document import empty_document, normalize_document, now_iso
from backend.remote import SESSION as REMOTE
from backend.remote import lan_candidates
from backend.filetype import register_reports
from backend.instance import (
    capture_hwnd,
    check_token,
    claim_or_handoff,
    focus_window,
    owns_instance,
    publish as publish_instance,
    queue as queue_instance,
    requested_handoff,
    requested_report,
    take_pending,
)
from backend.startup import set_windows_login, windows_login_enabled
from backend.telegram import BOT as TELEGRAM
from backend.telegram import send_link as telegram_send_link
from backend.telegram import set_menu_button as telegram_set_menu
from backend.telegram import push_open_controls as telegram_push_open
from backend.telegram import send_html as telegram_send_html
from backend.tunnel import TUNNEL, ngrok_process_running
from backend.watch import WATCHER
from backend.pdf_bridge import PDF_BRIDGE

ROOT = os.path.dirname(os.path.abspath(__file__))
FRONTEND = os.path.join(ROOT, "frontend")
FAQ_DIR = os.path.join(ROOT, "FAQ")

app = Flask(__name__, static_folder=FRONTEND, static_url_path="")



INTERFACE_SCALE_PENDING = max(25, min(200, int(storage.load_config().get('interface_scale', 100) or 100)))
INTERFACE_SCALE_PREVIOUS = INTERFACE_SCALE_PENDING
INTERFACE_SCALE_DIALOG = None
INTERFACE_SCALE_CONFIRMED = False

def _apply_window_webview_scale(window, factor: float) -> bool:
    """Устанавливает ZoomFactor всем WebView2 указанного окна без переключения фокуса."""
    if window is None:
        return False
    native = getattr(window, "native", None)
    if native is None:
        return False

    def apply() -> bool:
        changed = False
        try:
            for control in native.Controls:
                try:
                    if control.GetType().Name == "WebView2":
                        control.ZoomFactor = factor
                        changed = True
                except Exception:
                    continue
        except Exception:
            pass
        browser = getattr(getattr(window, "gui", None), "browser", None)
        webview_control = getattr(browser, "web_view", None)
        if webview_control is not None:
            try:
                webview_control.ZoomFactor = factor
                changed = True
            except Exception:
                pass
        return changed

    try:
        from System import Action
        if native.InvokeRequired:
            result = []
            native.Invoke(Action(lambda: result.append(apply())))
            return bool(result and result[0])
        return apply()
    except Exception:
        return False


def _apply_native_interface_scale(value: int) -> bool:
    """Меняет физический ZoomFactor WebView2 основного окна, карты и отдельной справки."""
    if WINDOW is None or sys.platform != "win32":
        return False
    factor = max(0.25, min(2.0, float(value) / 100.0))
    main_applied = _apply_window_webview_scale(WINDOW, factor)

    # Карта — отдельный WebView2 внутри WinForms. Обновляем его явно:
    # он не должен зависеть от того, какой WebView сейчас находится в фокусе.
    if MAP_CONTROL is not None:
        try:
            def apply_map():
                MAP_CONTROL.ZoomFactor = factor
                return True
            result = _map_ui_call(apply_map)
            if result is None:
                apply_map()
        except Exception as exc:
            print(f"Не удалось изменить масштаб карты: {exc}")

    # Справка открывается в другом окне WebView2, поэтому масштаб главного окна
    # на неё автоматически не распространяется.
    if GUIDE_WINDOW is not None:
        _apply_window_webview_scale(GUIDE_WINDOW, factor)
    return main_applied


def _rollback_interface_scale():
    global INTERFACE_SCALE_CONFIRMED
    if not INTERFACE_SCALE_CONFIRMED:
        _apply_native_interface_scale(INTERFACE_SCALE_PREVIOUS)


def _save_interface_scale(value: int) -> bool:
    cfg = storage.load_config()
    cfg["interface_scale"] = int(value)
    storage.save_config(cfg)
    return True


class InterfaceScaleDialogBridge:
    def confirm_interface_scale(self):
        global INTERFACE_SCALE_CONFIRMED
        _save_interface_scale(INTERFACE_SCALE_PENDING)
        INTERFACE_SCALE_CONFIRMED = True
        return True

    def rollback_interface_scale(self):
        _rollback_interface_scale()
        return True

    def close_interface_scale_dialog(self):
        global INTERFACE_SCALE_DIALOG
        _rollback_interface_scale()
        try:
            if INTERFACE_SCALE_DIALOG is not None:
                INTERFACE_SCALE_DIALOG.destroy()
        except Exception:
            pass
        INTERFACE_SCALE_DIALOG = None
        return True


def _open_interface_scale_dialog():
    global INTERFACE_SCALE_DIALOG, INTERFACE_SCALE_CONFIRMED
    import webview
    INTERFACE_SCALE_CONFIRMED = False
    html = """<!doctype html><html lang="ru"><meta charset="utf-8"><title>Подтверждение масштаба</title>
<style>body{font:14px Segoe UI,sans-serif;background:#0b1220;color:#e5e7eb;margin:0;padding:22px;text-align:center}main{max-width:330px;margin:auto;background:#111827;border:1px solid #263449;border-radius:12px;padding:22px}h2{font-size:19px;margin:0 0 12px;color:#f8fafc}#count{font-size:30px;font-weight:700;color:#60a5fa;margin:12px}button{border:1px solid #3b82f6;border-radius:8px;padding:11px 20px;font-weight:600;background:#2563eb;color:white;cursor:pointer}p{color:#9ca3af;line-height:1.5}</style>
<main><h2>Подтвердите новый масштаб</h2><p>Проверьте, удобно ли пользоваться интерфейсом. Если не подтвердить, прежний масштаб восстановится автоматически.</p><div id="count">15</div><button id="yes">Оставить этот масштаб</button></main>
<script>let left=15;const c=document.getElementById('count');const timer=setInterval(()=>{left--;c.textContent=left;if(left<=0){clearInterval(timer);pywebview.api.rollback_interface_scale().then(()=>pywebview.api.close_interface_scale_dialog())}},1000);document.getElementById('yes').onclick=()=>{clearInterval(timer);pywebview.api.confirm_interface_scale().then(()=>pywebview.api.close_interface_scale_dialog())};window.addEventListener('beforeunload',()=>{clearInterval(timer)});</script></html>"""
    INTERFACE_SCALE_DIALOG = webview.create_window(
        "FinMaster — подтверждение масштаба", html=html, width=420, height=300,
        resizable=False, on_top=True, js_api=InterfaceScaleDialogBridge(),
        background_color="#0b1220",
    )
    INTERFACE_SCALE_DIALOG.events.closed += _rollback_interface_scale
    return True


class DesktopBridge:
    """Локальные функции для интерфейса pywebview."""

    def interface_scale_preview(self, value: int) -> bool:
        global INTERFACE_SCALE_PENDING, INTERFACE_SCALE_PREVIOUS
        try:
            INTERFACE_SCALE_PENDING = max(25, min(200, int(value)))
            INTERFACE_SCALE_PREVIOUS = int(storage.load_config().get("interface_scale", 100) or 100)
        except (TypeError, ValueError):
            return False
        return _apply_native_interface_scale(INTERFACE_SCALE_PENDING)

    def interface_scale_open_confirm(self) -> bool:
        return _open_interface_scale_dialog()

    def interface_scale_rollback(self) -> bool:
        _rollback_interface_scale()
        return True

    def clipboard_read_text(self) -> str:
        from backend.clipboard import read_text_from_clipboard
        return read_text_from_clipboard()

    def clipboard_write_text(self, text: str) -> bool:
        from backend.clipboard import copy_text_to_clipboard
        copy_text_to_clipboard(str(text))
        return True

    def test_report_open(self) -> bool:
        """Открывает штатное окно генератора тестовых отчётов."""
        return _open_test_report_window()

    def ngrok_process_running(self) -> bool:
        return ngrok_process_running()

    def map_open(self) -> bool:
        return _show_map_control()

    def map_hide(self) -> None:
        _hide_map_control()

    def map_capture(self) -> str:
        return _capture_map_preview()

    def map_bounds(self, left: float, top: float, width: float, height: float, scale: float = 1.0) -> bool:
        return _set_map_control_bounds(left, top, width, height, scale)

    def map_navigate(self, url: str) -> bool:
        return _navigate_map(url)

    def map_get_url(self) -> str:
        return _map_current_url()

    def map_back(self) -> bool:
        return _map_history("back")

    def map_forward(self) -> bool:
        return _map_history("forward")

    def map_reload(self) -> bool:
        return _map_history("reload")


WINDOW = None
GUIDE_WINDOW = None
TEST_REPORT_WINDOW = None
MAP_CONTROL = None
MAP_READY = False
MAP_PENDING_URL = "https://2gis.ru"
MAP_BOUNDS = (0.0, 0.0, 1.0, 1.0, 1.0)
WINDOW_FULLSCREEN = False


def _open_test_report_window() -> bool:
    """Открывает генератор отдельным окном внутри штатного WebView2."""
    global TEST_REPORT_WINDOW
    if TEST_REPORT_WINDOW is not None:
        try:
            TEST_REPORT_WINDOW.show()
            TEST_REPORT_WINDOW.restore()
            TEST_REPORT_WINDOW.focus()
            return True
        except Exception:
            TEST_REPORT_WINDOW = None
    try:
        import webview
        TEST_REPORT_WINDOW = webview.create_window(
            "FinMaster — Генератор тестовых отчётов",
            f"http://127.0.0.1:{SERVER_PORT}/test-report-generator",
            width=1120, height=860, min_size=(820, 650),
            background_color="#111827",
        )
        def clear_window():
            global TEST_REPORT_WINDOW
            TEST_REPORT_WINDOW = None
        TEST_REPORT_WINDOW.events.closed += clear_window
        return True
    except Exception:
        TEST_REPORT_WINDOW = None
        return False


def _map_ui_call(callback):
    """Выполняет операции WinForms на UI-потоке главного окна."""
    if WINDOW is None:
        return None
    try:
        from System import Action
        form = WINDOW.native
        result = []
        def run():
            result.append(callback())
        form.Invoke(Action(run))
        return result[0] if result else None
    except Exception:
        return None


def _create_map_control() -> bool:
    global MAP_CONTROL, MAP_READY
    if sys.platform != "win32" or WINDOW is None:
        return False
    if MAP_CONTROL is not None:
        return True

    def create():
        global MAP_CONTROL, MAP_READY
        import webview.platforms.edgechromium
        from Microsoft.Web.WebView2.WinForms import WebView2
        from System.Drawing import Rectangle
        form = WINDOW.native
        control = WebView2()
        control.ZoomFactor = max(0.25, min(2.0, float(storage.load_config().get('interface_scale', 100) or 100) / 100.0))
        control.Visible = False
        control.Bounds = Rectangle(0, 0, 1, 1)
        form.Controls.Add(control)
        control.BringToFront()
        MAP_CONTROL = control
        MAP_READY = False

        def initialized(sender, args):
            global MAP_READY
            if not args.IsSuccess:
                MAP_READY = False
                return
            MAP_READY = True
            try:
                sender.CoreWebView2.Navigate(MAP_PENDING_URL)
            except Exception:
                pass

        control.CoreWebView2InitializationCompleted += initialized
        control.EnsureCoreWebView2Async(None)
        return True

    return bool(_map_ui_call(create))


def _position_map_control_ui() -> bool:
    if MAP_CONTROL is None:
        return False
    try:
        from System.Drawing import Rectangle
        left, top, width, height, scale = MAP_BOUNDS
        MAP_CONTROL.Bounds = Rectangle(
            round(left * scale), round(top * scale),
            max(1, round(width * scale)), max(1, round(height * scale)),
        )
        return True
    except Exception:
        return False


def _show_map_control() -> bool:
    if not _create_map_control():
        return False
    def show():
        if MAP_CONTROL is None:
            return False
        MAP_CONTROL.Visible = True
        MAP_CONTROL.BringToFront()
        _position_map_control_ui()
        return True
    return bool(_map_ui_call(show))


def _capture_map_preview() -> str:
    """Снимает последний кадр WebView2 до его скрытия."""
    if MAP_CONTROL is None or not MAP_READY:
        return ""
    try:
        import base64
        from System.IO import MemoryStream
        from Microsoft.Web.WebView2.Core import CoreWebView2CapturePreviewImageFormat

        stream = MemoryStream()
        task = _map_ui_call(
            lambda: MAP_CONTROL.CoreWebView2.CapturePreviewAsync(
                CoreWebView2CapturePreviewImageFormat.Png, stream
            )
        )
        if task is None or not task.Wait(5000):
            stream.Dispose()
            return ""
        data = bytes(stream.ToArray())
        stream.Dispose()
        if not data:
            return ""
        return "data:image/png;base64," + base64.b64encode(data).decode("ascii")
    except Exception:
        return ""


def _hide_map_control() -> None:
    _map_ui_call(lambda: setattr(MAP_CONTROL, "Visible", False) if MAP_CONTROL is not None else None)


def _set_map_control_bounds(left: float, top: float, width: float, height: float, scale: float = 1.0) -> bool:
    global MAP_BOUNDS
    try:
        MAP_BOUNDS = (
            float(left), float(top), max(1.0, float(width)),
            max(1.0, float(height)), max(0.5, min(4.0, float(scale))),
        )
    except (TypeError, ValueError):
        return False
    return bool(_map_ui_call(_position_map_control_ui))


def _normalize_map_url(value: str) -> str:
    raw = str(value or "").strip()
    if not raw:
        raise ValueError("Введите URL-адрес.")
    if "://" not in raw:
        raw = "https://" + raw
    parsed = urllib.parse.urlsplit(raw)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Поддерживаются только HTTP- и HTTPS-адреса.")
    return raw


def _navigate_map(url: str) -> bool:
    global MAP_PENDING_URL
    try:
        MAP_PENDING_URL = _normalize_map_url(url)
    except ValueError:
        return False
    if not _create_map_control():
        return False
    def navigate():
        if MAP_CONTROL is None:
            return False
        if MAP_READY and MAP_CONTROL.CoreWebView2:
            MAP_CONTROL.CoreWebView2.Navigate(MAP_PENDING_URL)
        return True
    return bool(_map_ui_call(navigate))


def _map_current_url() -> str:
    def read():
        if MAP_CONTROL is None or not MAP_READY:
            return MAP_PENDING_URL
        try:
            return str(MAP_CONTROL.Source.AbsoluteUri)
        except Exception:
            return MAP_PENDING_URL
    return str(_map_ui_call(read) or MAP_PENDING_URL)


def _map_history(action: str) -> bool:
    def run():
        if MAP_CONTROL is None or not MAP_READY or MAP_CONTROL.CoreWebView2 is None:
            return False
        core = MAP_CONTROL.CoreWebView2
        if action == "back" and core.CanGoBack:
            core.GoBack()
        elif action == "forward" and core.CanGoForward:
            core.GoForward()
        elif action == "reload":
            core.Reload()
        return True
    return bool(_map_ui_call(run))


def _destroy_map_window() -> None:
    global MAP_CONTROL, MAP_READY
    control = MAP_CONTROL
    MAP_CONTROL = None
    MAP_READY = False
    if control is not None:
        try:
            control.Dispose()
        except Exception:
            pass


FORCE_CLOSE = False
DIRTY = False
DICT_DIRTY = False
SERVER_PORT = 0

LOCAL_ADDRS = {"127.0.0.1", "::1", "localhost"}
MOBILE_FILES = {
    "/m",
    "/mobile.html",
    "/mobile.js",
    "/mobile.css",
    "/bank",
    "/bank.html",
    "/bank.js",
    "/bank.css",
    "/favicon.ico",
    "/favicon.svg",
    "/favicon.png",
}
ICON_PATH = os.path.join(FRONTEND, "favicon.ico")


def _is_tunneled() -> bool:
    """Запрос пришёл через ngrok: Flask видит 127.0.0.1, но это телефон из интернета."""
    forwarded = request.headers.get("X-Forwarded-For") or request.headers.get("X-Forwarded-Host")
    host = (request.headers.get("Host") or "").lower()
    return bool(forwarded) or "ngrok" in host


def _is_local() -> bool:
    if _is_tunneled():
        return False
    return (request.remote_addr or "") in LOCAL_ADDRS


def _is_public_asset(path: str) -> bool:
    if path in MOBILE_FILES or path == "/currency-rates" or path.startswith("/mini-apps/currency-rates/") or path.startswith("/mini-apps/notes-tasks/") or path.startswith("/mini-apps/text-compare/"):
        return True
    name = path.rsplit("/", 1)[-1].lower()
    return name.startswith("favicon") or name.startswith("apple-touch-icon") or name == "robots.txt"


def _remote_token() -> str:
    return str(request.headers.get("X-FM-Token") or request.args.get("t") or request.cookies.get("fm_desk") or "")


def _desk_cid() -> str:
    return str(request.headers.get("X-FM-Desk") or "").strip()[:80]


def _is_desk_call() -> bool:
    return bool(_desk_cid())


_DESK_FILES = {
    "/app.js",
    "/styles.css",
    "/charts.js",
    "/cloud.js",
    "/calc.js",
    "/presentation.js",
    "/pdf.js",
    "/vault.js",
    "/datepicker.js",
}
_DESK_DENY = {
    "/api/quit",
    "/api/update",
    "/api/integrity",
    "/api/open-link",
    "/api/open-folder",
    "/api/dialog/open",
    "/api/dialog/save",
    "/api/dialog/export",
    "/api/dialog/png",
    "/api/dialog/pdf",
    "/api/instance/open",
    "/api/instance/pending",
    "/api/clipboard-text",
    "/api/clipboard-png",
    "/api/window/fullscreen",
    "/api/desktop/pdf-job",
    "/api/runtime/mode",
    "/api/runtime/install",
}
_DESK_VIEW_POST = {
    "/api/open-path",
    "/api/backups",
    "/api/remote/desk/take",
    "/api/remote/desk/beat",
    "/api/remote/desk/leave",
}


def _desk_page(path: str) -> bool:
    return path == "/desk" or path.startswith("/web-app/")


def _desk_asset(path: str) -> bool:
    if path in _DESK_FILES or path == "/currency-rates" or path.startswith("/mini-apps/currency-rates/") or path.startswith("/api/pdf-font/"):
        return True
    name = path.rsplit("/", 1)[-1].lower()
    return name.startswith("favicon") or name.startswith("apple-touch-icon")


def _desk_auth_fail():
    if not REMOTE.enabled:
        return jsonify({"error": "Удалённый доступ выключен на компьютере."}), 403
    if not REMOTE.check(_remote_token()):
        return jsonify({"error": "Сессия недействительна — откройте ссылку заново."}), 401
    return None


def _desk_reader() -> bool:
    return _is_desk_call() and REMOTE.enabled and REMOTE.check(_remote_token())


def _desk_holds() -> bool:
    return _desk_reader() and REMOTE.desk_holds(_desk_cid())


def _desk_editor() -> bool:
    """Пишет тот, у кого действительная ссылка. Отдельного замка нет."""
    return _desk_reader()


def _under_dir(root: str, path: str) -> bool:
    base = os.path.normcase(os.path.abspath(root))
    full = os.path.normcase(os.path.abspath(path))
    if not base.endswith(os.sep):
        base += os.sep
    return full.startswith(base)


def _desk_in_recent(path: str) -> bool:
    full = os.path.abspath(path)
    for item in storage.load_config().get("recent") or []:
        if storage.same_path(full, str(item.get("path") or "")):
            return True
    return False


def _desk_can_read(path: str) -> bool:
    full = os.path.abspath(path or "")
    if not full.lower().endswith((".fmaster", ".fbak")):
        return False
    return _under_dir(storage.default_reports_dir(), full) or _desk_in_recent(full)


def _desk_can_write(path: str, exts: tuple[str, ...]) -> bool:
    full = os.path.abspath(path or "")
    if not full.lower().endswith(exts):
        return False
    parent = os.path.normcase(os.path.dirname(full))
    root = os.path.normcase(os.path.abspath(storage.default_reports_dir()))
    if parent == root:
        return True
    return full.lower().endswith(".fmaster") and _desk_in_recent(full)


def _desk_unique(suggested: str, ext: str) -> str:
    folder = storage.default_reports_dir()
    stem = storage.safe_report_title(os.path.splitext(os.path.basename(str(suggested or "")))[0])
    path = os.path.join(folder, stem + ext)
    number = 2
    while os.path.exists(path) and number < 300:
        path = os.path.join(folder, f"{stem} {number}{ext}")
        number += 1
    return os.path.abspath(path)


def _desk_denied(message: str, status: int = 403):
    body = (
        "<!DOCTYPE html><html lang=\"ru\"><meta charset=\"utf-8\"><title>FinMaster</title>"
        "<body style=\"font:16px/1.45 sans-serif;background:#0f172a;color:#e2e8f0;"
        "display:grid;place-items:center;min-height:100vh;margin:0\">"
        f"<p style=\"max-width:28rem\">{message}</p></body></html>"
    )
    return app.response_class(body, status=status, mimetype="text/html")


def _guard_desk_api():
    fail = _desk_auth_fail()
    if fail:
        return fail
    cid = _desk_cid()
    legacy_ids = _device_info().get("legacy_cids")
    legacy_ids = legacy_ids if isinstance(legacy_ids, list) else []
    if storage.device_access_revoked(cid) or any(storage.device_access_revoked(str(old_id)) for old_id in legacy_ids):
        return jsonify({"error": "Доступ к этому устройству закрыт."}), 403
    path = request.path
    if path in _DESK_DENY or path.startswith("/api/runtime/"):
        return jsonify({"error": "Это действие доступно только в окне главного компьютера."}), 403
    if request.method == "GET" or path in _DESK_VIEW_POST:
        return None
    return None


def _device_info() -> dict[str, Any]:
    raw = (request.headers.get("X-FM-Device") or "").strip()
    if not raw:
        return {}
    try:
        if not raw.startswith("{"):
            raw = base64.b64decode(raw).decode("utf-8")
        data = json.loads(raw)
    except (json.JSONDecodeError, ValueError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


_device_disk: dict[tuple[str, str], tuple[float, tuple]] = {}


def _client_ip() -> str:
    if _is_tunneled():
        forwarded = (request.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        return forwarded or "интернет"
    return request.remote_addr or ""


def _client_profile() -> dict[str, Any]:
    info = dict(_device_info())
    ua = request.headers.get("User-Agent") or ""
    if ua and not info.get("user_agent"):
        info["user_agent"] = ua
    host = (request.host or "").strip()
    if host:
        info["host"] = host[:120]
    lang = (request.headers.get("Accept-Language") or "").strip()
    if lang and not info.get("accept_language"):
        info["accept_language"] = lang[:160]
    for header, key in (
        ("Sec-CH-UA", "sec_ch_ua"),
        ("Sec-CH-UA-Mobile", "sec_ch_mobile"),
        ("Sec-CH-UA-Platform", "sec_ch_platform"),
        ("Sec-CH-UA-Model", "sec_model"),
    ):
        value = (request.headers.get(header) or "").strip()
        if value and not info.get(key):
            info[key] = value[:220]
    if _is_tunneled():
        info["entry"] = "ngrok"
    return info


def _remember_client(cid: str, name: str, surface: str, record_history: bool = True) -> None:
    if not cid or cid == "pc" or surface == "desktop":
        return
    info = _client_profile()
    via = "ngrok" if _is_tunneled() else "lan"
    label = str(name or info.get("name") or "")[:80]
    sig = (
        label,
        via,
        surface,
        str(info.get("model") or ""),
        str(info.get("viewport") or ""),
        str(info.get("user_agent") or "")[:80],
        str(info.get("brands") or ""),
    )
    now = time.monotonic()
    cache_key = (cid, surface)
    prev = _device_disk.get(cache_key)
    if prev and prev[1] == sig and now - prev[0] < 300 and not record_history:
        return
    _device_disk[cache_key] = (now, sig)
    storage.remember_device(cid, label, _client_ip(), info, surface=surface, via=via, record_history=record_history)


def _note_desk_client() -> None:
    cid = _desk_cid()
    if not cid or cid == "pc":
        return
    info = _client_profile()
    name = str(info.get("name") or "Интерфейс ПК")[:80]
    new_connection = REMOTE.touch(cid, "desk", name)
    _remember_client(cid, name, "desk", record_history=new_connection)


def _log_actor() -> str:
    if _is_desk_call():
        return "Интерфейс ПК"
    return "ПК"


def _net_peer() -> str:
    forwarded = (request.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
    ip = forwarded or (request.remote_addr or "")
    if _is_tunneled():
        return forwarded or "интернет"
    if (request.remote_addr or "") in LOCAL_ADDRS:
        return "компьютер"
    return ip


@app.before_request
def capture_ngrok_usage_profile():
    if _is_tunneled():
        active = next((item for item in secrets.ngrok_token_list() if item.get("active")), None)
        g.ngrok_usage_token_id = str(active.get("id") or "") if active else ""


@app.before_request
def guard_remote_clients():
    """Чужой адрес видит телефон и интерфейс компьютера только с токеном сессии."""
    path = request.path
    if _is_local() and _desk_cid() == "pc" and path.startswith("/api/remote/desk"):
        return None
    if path == "/api/remote/desk/leave":
        return _desk_auth_fail()
    if _is_desk_call():
        fail = _guard_desk_api()
        if fail is None:
            _note_desk_client()
        return fail
    if _desk_page(path):
        fail = _desk_auth_fail()
        if not fail:
            return None
        if path != "/desk":
            return fail
        resp, status = fail if isinstance(fail, tuple) else (fail, 403)
        message = "Нет доступа."
        try:
            message = (resp.get_json() or {}).get("error") or message
        except Exception:
            pass
        return _desk_denied(message, status)
    if _is_local():
        return None
    if _is_public_asset(path):
        return None
    if _desk_asset(path):
        fail = _desk_auth_fail()
        if fail:
            return fail
        return None
    if path.startswith("/api/remote/"):
        if not REMOTE.enabled:
            netlog.add("http", "Запрос отклонён: доступ выключен", level="warn", source=_net_peer(), detail=path, key="deny-off")
            return jsonify({"error": "Удалённый доступ выключен на компьютере."}), 403
        if not REMOTE.check(_remote_token()):
            netlog.add("http", "Запрос отклонён: неверный токен", level="err", source=_net_peer(), detail=path, key="deny-token")
            return jsonify({"error": "Сессия недействительна — отсканируйте QR-код заново."}), 401
        cid = str(request.args.get("cid") or "").strip()
        legacy_ids = _device_info().get("legacy_cids")
        legacy_ids = legacy_ids if isinstance(legacy_ids, list) else []
        if storage.device_access_revoked(cid) or any(storage.device_access_revoked(str(old_id)) for old_id in legacy_ids):
            netlog.add("http", "Запрос отклонён: доступ устройства закрыт", level="warn", source=_net_peer(), detail=path, key=f"deny-device-{cid}")
            return jsonify({"error": "Доступ к этому устройству закрыт."}), 403
        return None
    return jsonify({"error": "Доступ запрещён."}), 403


_NGROK_SKIP = {
    "/api/remote/pull",
    "/api/remote/info",
    "/api/remote/log",
    "/api/remote/publish",
    "/api/remote/desk/beat",
    "/api/voice/job",
    "/api/console",
    "/api/dirty",
}


def _ngrok_exchange(response):
    if not _is_tunneled():
        return
    path = request.path
    if path in _NGROK_SKIP or path.startswith("/api/console") or path.startswith("/api/remote/log"):
        return
    if path == "/api/remote/desk" and request.method == "GET":
        return
    if not (path.startswith("/api/") or path in {"/m", "/desk", "/bank", "/mobile.html", "/bank.html"}):
        return
    query = {}
    for key, value in request.args.items():
        query[key] = "•" if key in {"t", "token"} else value
    raw = ""
    try:
        raw = request.get_data(cache=True, as_text=True) or ""
    except Exception:
        raw = ""
    body: Any = None
    if raw:
        try:
            body = json.loads(raw)
        except (json.JSONDecodeError, UnicodeError):
            body = raw[:1500]
    ask_body = {
        "method": request.method,
        "path": path,
        "query": query,
        "ip": _client_ip(),
        "body": body,
    }
    reply_body: Any
    status = response.status_code
    reply = str(status)
    if response.mimetype == "application/json":
        try:
            reply_body = json.loads(response.get_data(as_text=True) or "null")
        except (json.JSONDecodeError, UnicodeError):
            reply_body = {"status": status, "type": response.mimetype}
        if isinstance(reply_body, dict) and reply_body.get("error"):
            reply = f"{status} {reply_body.get('error')}"[:180]
    else:
        length = response.calculate_content_length()
        reply_body = {"status": status, "type": response.mimetype or "", "bytes": length}
    info = _device_info()
    who = str(info.get("name") or _net_peer() or "")
    bridge.pair("ngrok", f"{request.method} {path}", reply, ask_body, reply_body, who)


@app.after_request
def log_ngrok_bridge(response):
    try:
        _ngrok_exchange(response)
    except Exception:
        pass
    token_id = str(getattr(g, "ngrok_usage_token_id", "") or "")
    if token_id:
        try:
            request_bytes = max(0, int(request.content_length or 0))
            response_bytes = response.calculate_content_length()
            if response_bytes is None:
                response_bytes = int(response.headers.get("Content-Length") or 0)
            secrets.add_ngrok_usage(token_id, request_bytes + max(0, int(response_bytes or 0)))
        except Exception:
            pass
    return response


@app.after_request
def log_remote_http(response):
    path = request.path
    if path in {"/m", "/mobile.html", "/bank", "/bank.html"} and response.status_code < 400:
        if path.startswith("/bank"):
            netlog.add("http", "Хранилище открыло страницу", source=_net_peer(), key="open-bank")
        else:
            netlog.add("http", "Телефон открыл страницу", source=_net_peer(), key="open-m")
        return response
    if not path.startswith("/api/remote/"):
        return response
    if path.startswith("/api/remote/log") or path in {"/api/remote/info", "/api/remote/pull", "/api/remote/publish"}:
        return response
    if getattr(g, "netlog_skip", False):
        return response
    if response.status_code >= 400:
        netlog.add(
            "http",
            f"{request.method} {path} → {response.status_code}",
            level="err",
            source=_net_peer(),
            key=f"http-err-{path}",
        )
        return response
    text = getattr(g, "netlog_text", "")
    if text:
        netlog.add(
            "http",
            text,
            level=getattr(g, "netlog_level", "info") or "info",
            source=_net_peer(),
            key=getattr(g, "netlog_key", "") or "",
        )
    return response


@app.get("/test-report-generator")
def test_report_generator_page():
    return _no_cache(send_from_directory(os.path.join(ROOT, "scripts", "test_report_generator"), "test-report-generator.html"))


@app.get("/typescript-calculator")
def typescript_calculator_page():
    """Страница демонстрационного калькулятора на TypeScript."""
    folder = os.path.join(FRONTEND, "mini-apps", "typescript-calculator")
    return _no_cache(send_from_directory(folder, "index.html"))


@app.get("/currency-rates")
def currency_rates_page():
    """Самостоятельная страница мини-приложения курсов валют."""
    folder = os.path.join(FRONTEND, "mini-apps", "currency-rates")
    return _no_cache(send_from_directory(folder, "index.html"))


@app.post("/api/test-report-generator/generate")
def api_test_report_generate():
    from datetime import date

    data = request.get_json(silent=True) or {}
    try:
        args = test_report_generator.build_parser().parse_args([])
        args.title = str(data.get("title") or "Тестовый финансовый отчёт").strip()
        args.seed = test_report_generator.parse_seed(data.get("seed", "42"))
        args.date_from = test_report_generator.parse_date(data.get("date_from", "2015-01-01"))
        args.date_to = test_report_generator.parse_date(data["date_to"]) if data.get("date_to") else date.today()
        for name in ("customers", "orders", "orders_per_day_min", "orders_per_day_max",
                     "lines_min", "lines_max", "product_types", "cost_product_types",
                     "tax_product_types", "payment_lag_max", "max_unfinished_days", "money_decimals"):
            setattr(args, name, int(data.get(name, getattr(args, name))))
        for name in ("quantity_min", "quantity_max", "price_min", "price_max",
                     "paid_share", "discount_probability", "tax_percent"):
            setattr(args, name, float(data.get(name, getattr(args, name))))
        args.density = str(data.get("density", args.density))
        args.currency = str(data.get("currency") or "₽")
        args.status_weights = str(data.get("status_weights") or "") or None

        if args.density not in {"uniform", "recent", "frontloaded", "sparse", "bursts", "seasonal"}:
            raise ValueError("Неизвестный тип распределения заказов.")
        if args.date_to < args.date_from:
            raise ValueError("Дата окончания периода раньше даты начала.")
        if args.orders < 0 or args.customers < 0 or (args.customers == 0 and args.orders):
            raise ValueError("Проверьте количество заказчиков и заказов.")
        if args.lines_min < 1 or args.lines_max < args.lines_min:
            raise ValueError("Неверный диапазон количества позиций в заказе.")
        if args.product_types < 1 or args.cost_product_types < 0 or args.tax_product_types < 0:
            raise ValueError("Неверное количество разновидностей позиций.")
        if not 0 <= args.paid_share <= 1 or not 0 <= args.discount_probability <= 1:
            raise ValueError("Вероятности должны быть в диапазоне от 0 до 1.")
        if args.quantity_min <= 0 or args.quantity_max < args.quantity_min:
            raise ValueError("Неверный диапазон количества.")
        if args.price_min < 0 or args.price_max < args.price_min:
            raise ValueError("Неверный диапазон цены.")
        if args.orders_per_day_min < 0 or args.orders_per_day_max < 0:
            raise ValueError("Ограничения плотности не могут быть отрицательными.")
        if args.orders_per_day_min and args.orders_per_day_max and args.orders_per_day_min > args.orders_per_day_max:
            raise ValueError("Минимум заказов в день больше максимума.")
        if args.max_unfinished_days < 0:
            raise ValueError("Максимальный возраст незавершённого заказа не может быть отрицательным.")
        if args.payment_lag_max < 0 or args.tax_percent < 0 or not 0 <= args.money_decimals <= 4:
            raise ValueError("Проверьте ставку налога, задержку оплаты и точность валюты.")

        document = test_report_generator.generate_document(args)
        counts = test_report_generator.validate_document(document, args)
        payload = test_report_generator.json.dumps(document, ensure_ascii=False, indent=2)
        title = storage.suggest_report_title(f"Тестовый_отчёт_{args.seed}")
        path = storage.default_report_path(title)
        storage.atomic_write(path, payload)
        return jsonify({
            "ok": True,
            "path": os.path.abspath(path),
            "filename": os.path.basename(path),
            "counts": counts,
        })
    except (ValueError, TypeError, RuntimeError, OverflowError, OSError) as exc:
        return jsonify({"error": str(exc)}), 400

@app.get("/")
def index():
    return _no_cache(send_from_directory(FRONTEND, "index.html"))


def _no_cache(response):
    response.headers["Cache-Control"] = "no-store, max-age=0"
    response.headers["Pragma"] = "no-cache"
    return response


@app.get("/m")
def mobile_index():
    return _no_cache(send_from_directory(FRONTEND, "mobile.html"))


@app.get("/bank")
def bank_index():
    """Телефонное хранилище. Скрипты графика получают тот же токен, что и страница."""
    path = os.path.join(FRONTEND, "bank.html")
    with open(path, "rb") as fh:
        html = fh.read()
    token = urllib.parse.quote(str(request.args.get("t") or ""), safe="")
    if token:
        query = f"?t={token}".encode()
        html = html.replace(b'src="/charts.js"', b'src="/charts.js' + query + b'"', 1)
        html = html.replace(b'src="/vault.js"', b'src="/vault.js' + query + b'"', 1)
    return _no_cache(app.response_class(html, mimetype="text/html"))


@app.get("/desk")
def desk_index():
    """Тот же интерфейс, что у окна программы, для браузера, Telegram и телефона."""
    path = os.path.join(FRONTEND, "index.html")
    with open(path, "rb") as fh:
        html = fh.read()
    html = html.replace(
        b"</head>",
        b'  <link rel="stylesheet" href="/web-app/desk.css" />\n</head>',
        1,
    )
    html = html.replace(
        b"<body>",
        (
            "<body>\n"
            '  <div id="fm-desk-load" role="status" aria-live="polite">'
            "<div><span class=\"fm-desk-spin\"></span><strong>Загрузка интерфейса…</strong></div></div>\n"
            '  <script src="/web-app/boot.js"></script>\n'
        ).encode("utf-8"),
        1,
    )
    response = _no_cache(app.response_class(html, mimetype="text/html"))
    response.set_cookie("fm_desk", REMOTE.token, samesite="Lax", httponly=True, path="/", max_age=60 * 60 * 24 * 400)
    return response


@app.get("/web-app/<name>")
def web_app_file(name: str):
    if name not in {"boot.js", "desk.css"}:
        return jsonify({"error": "Нет такого файла."}), 404
    return _no_cache(send_from_directory(os.path.join(FRONTEND, "web app"), name))


@app.get("/favicon.ico")
def favicon_ico():
    return send_from_directory(FRONTEND, "favicon.ico", mimetype="image/x-icon")


@app.get("/favicon.png")
def favicon_png():
    return send_from_directory(FRONTEND, "favicon.png", mimetype="image/png")


@app.get("/favicon.svg")
def favicon_svg():
    return send_from_directory(FRONTEND, "favicon.svg", mimetype="image/svg+xml")


# app.js, mobile.js, calc.js и стили — папки с частями 01-, 02-. Браузер получает прежние адреса.
# Части остаются одной областью видимости, без import.
# Остальные модули в frontend/modules — целые файлы, адреса те же.
_SOURCE_BUNDLES = {
    "app.js": ("app", "js"),
    "mobile.js": ("mobile", "js"),
    "calc.js": ("modules/calc", "js"),
    "styles.css": ("app/styles", "css"),
    "mobile.css": ("mobile/styles", "css"),
}

_MODULE_FILES = (
    "charts.js",
    "cloud.js",
    "presentation.js",
    "prespdf.js",
    "pdf.js",
    "vault.js",
    "datepicker.js",
)


_BUNDLE_CLOSE = b"\n/* bundle-seam */\n})();\n"
_BUNDLE_OPENS = (
    b"/* bundle-seam */\n(() => {\n  class OrderCloud {\n",
    b"/* bundle-seam */\n(() => {\n",
    b"/* bundle-seam */\n(function () {\n",
)


def _bundle_part(data: bytes, index: int, count: int) -> bytes:
    """Убирает скобки, которые нужны только редактору на краях разрезанной функции."""
    if count < 2:
        return data
    if index == 0 and data.endswith(_BUNDLE_CLOSE):
        data = data[: -len(_BUNDLE_CLOSE)]
    elif index == count - 1:
        for mark in _BUNDLE_OPENS:
            if data.startswith(mark):
                data = data[len(mark) :]
                break
    return data


def _bundle_bytes(folder: str, ext: str) -> bytes | None:
    directory = os.path.join(FRONTEND, folder)
    if not os.path.isdir(directory):
        return None
    names = sorted(
        name
        for name in os.listdir(directory)
        if re.fullmatch(rf"\d{{2}}-[a-z0-9-]+\.{re.escape(ext)}", name)
    )
    if not names:
        return None
    chunks: list[bytes] = []
    for index, name in enumerate(names):
        with open(os.path.join(directory, name), "rb") as fh:
            raw = fh.read()
        chunks.append(_bundle_part(raw, index, len(names)) if ext == "js" else raw)
    return b"".join(chunks)


@app.get("/app.js")
@app.get("/mobile.js")
@app.get("/styles.css")
@app.get("/mobile.css")
@app.get("/charts.js")
@app.get("/cloud.js")
@app.get("/calc.js")
@app.get("/presentation.js")
@app.get("/prespdf.js")
@app.get("/pdf.js")
@app.get("/vault.js")
@app.get("/datepicker.js")
def bundled_source():
    """Модули отдаёт готовым файлом. app, mobile, calc и стили склеивает по префиксу 01-, 02-."""
    filename = request.path.rsplit("/", 1)[-1]
    if filename in _MODULE_FILES:
        return _no_cache(send_from_directory(os.path.join(FRONTEND, "modules"), filename))
    folder, ext = _SOURCE_BUNDLES[filename]
    body = _bundle_bytes(folder, ext)
    if body is None:
        return send_from_directory(FRONTEND, filename)
    kind = "text/css" if ext == "css" else "text/javascript"
    return _no_cache(app.response_class(body, mimetype=kind))


@app.get("/faq")
def faq_root():
    return redirect("/faq/", 302)


@app.get("/faq/")
def faq_index():
    path = os.path.join(FAQ_DIR, "index.html")
    with open(path, encoding="utf-8") as handle:
        html = handle.read()
    year = None
    try:
        from backend.setup import installed_year

        year = installed_year(ROOT)
    except Exception:
        year = None
    if year:
        html = html.replace("© V.Ar Production", f"© {year} V.Ar Production", 1)
    return _no_cache(app.response_class(html, mimetype="text/html; charset=utf-8"))


@app.get("/faq/<path:name>")
def faq_file(name: str):
    return _no_cache(send_from_directory(FAQ_DIR, name))


def _open_guide_window() -> None:
    """Отдельное окно справки. Повторный вызов показывает уже открытое."""
    global GUIDE_WINDOW
    import webview

    if GUIDE_WINDOW is not None:
        try:
            GUIDE_WINDOW.show()
            GUIDE_WINDOW.restore()
            return
        except Exception:
            GUIDE_WINDOW = None
    url = f"http://127.0.0.1:{SERVER_PORT}/faq/#about"
    GUIDE_WINDOW = webview.create_window(
        "FinMaster — справка",
        url,
        width=1100,
        height=800,
        min_size=(760, 560),
        background_color="#f4f7fb",
        text_select=True,
    )

    def forget() -> None:
        global GUIDE_WINDOW
        GUIDE_WINDOW = None

    try:
        GUIDE_WINDOW.events.closed += forget
    except Exception:
        pass


def _close_guide_window() -> None:
    """Справка — второе окно того же процесса. Без этого выход из программы его не закрывает."""
    global GUIDE_WINDOW
    window = GUIDE_WINDOW
    if window is None:
        return
    GUIDE_WINDOW = None
    try:
        window.destroy()
    except Exception:
        pass


@app.post("/api/guide/open")
def api_guide_open():
    if not SERVER_PORT:
        return jsonify({"opened": False, "url": "/faq/"})
    try:
        _open_guide_window()
    except Exception:
        return jsonify({"opened": False, "url": "/faq/"})
    return jsonify({"opened": True})


@app.get("/<path:filename>")
def static_files(filename: str):
    response = send_from_directory(FRONTEND, filename)
    if filename in {"mobile.js", "mobile.css", "mobile.html", "bank.js", "bank.css", "bank.html", "app.js", "cloud.js", "calc.js", "presentation.js", "prespdf.js", "pdf.js", "vault.js", "datepicker.js", "styles.css", "charts.js"}:
        return _no_cache(response)
    return response


def _recent_payload() -> list[dict[str, Any]]:
    cfg = storage.load_config()
    raw = cfg.get("recent") or []
    kept = [item for item in raw if not str(item.get("path") or "").lower().endswith(".fbak")]
    if len(kept) != len(raw):
        cfg["recent"] = kept
        storage.save_config(cfg)
    recent = []
    for item in kept:
        path = item.get("path")
        if not path:
            continue
        exists = os.path.exists(path)
        row = {**item, "exists": exists}
        if exists:
            row = storage.with_volume(row)
        recent.append(row)
    return recent


def _autosave_on() -> bool:
    return bool(storage.load_config().get("autosave"))


def _cal_hide_pause() -> bool:
    """Та же кнопка «скрывать на паузе», что в календаре на компьютере."""
    raw = storage.ui_prefs().get("cal_hide_pause")
    if isinstance(raw, bool):
        return raw
    if raw in (0, "0", "false", "False"):
        return False
    return True


def _mobile_url(base: str, token: str) -> str:
    return f"{base.rstrip('/')}/m?t={token}"


def _share_profiles() -> list[dict[str, Any]]:
    """Профили полей снимка для заказчика — те же, что в окне на компьютере."""
    raw = storage.ui_prefs().get("share_profiles")
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = " ".join(str(item.get("name") or "").split())
        fields = item.get("fields")
        if not name or not isinstance(fields, list):
            continue
        out.append(
            {
                "name": name[:80],
                "fields": [str(field) for field in fields if isinstance(field, str)],
                "hideLabels": bool(item.get("hideLabels")),
                "hideStamp": bool(item.get("hideStamp")),
            }
        )
        if len(out) >= 40:
            break
    return out


def _qr_svg(url: str) -> str:
    try:
        return qr.svg(url, module=6)
    except Exception:
        return ""


def _telegram_sync_menu() -> None:
    """Mini App доступен в меню только подтверждённым пользователям."""
    settings = storage.remote_settings()
    token = str(settings.get("telegram_bot_token") or TELEGRAM.token() or "")
    if not token:
        return

    # Глобальная кнопка не должна содержать ссылку на интерфейс.
    telegram_set_menu(token, "", force=True)

    url = ""
    if REMOTE.enabled:
        public_base = str(TUNNEL.snapshot().get("url") or "")
        if public_base.startswith("https://"):
            url = _mobile_url(
                public_base,
                REMOTE.token or settings.get("token") or "",
            )

    users = settings.get("telegram_users") or []
    for item in users:
        if not isinstance(item, dict):
            continue

        chat_id = str(item.get("id") or "").strip()
        if not chat_id:
            continue

        # Если публичная ссылка недоступна — убираем Mini App из меню чата.
        telegram_set_menu(
            token,
            url,
            force=True,
            chat_id=chat_id,
        )


def _telegram_live_url(chat_id: str = "") -> dict[str, Any]:
    """Возвращает ссылки и состояние удалённого доступа для Telegram."""
    settings = storage.remote_settings()
    access_on = bool(REMOTE.enabled)
    ngrok_on = bool(settings.get("ngrok"))

    public = {}
    if access_on:
        if ngrok_on:
            _ensure_tunnel(settings)
        public = _remote_public()

    _telegram_sync_menu()

    lan_urls = [
        _mobile_url(f"http://{ip}:{SERVER_PORT}", REMOTE.token or settings["token"])
        for ip in lan_candidates()
    ]

    return {
        "url": str(public.get("public_url") or public.get("url") or ""),
        "lan_url": str(public.get("lan_url") or (lan_urls[0] if lan_urls else "")),
        "lan_urls": lan_urls,
        "public_url": str(public.get("public_url") or ""),
        "access": access_on,
        "ngrok": ngrok_on,
    }


def _set_web_access(enabled: bool) -> dict[str, Any]:
    """Тумблер веб-интерфейса: то же, что «Включить доступ» в окне «Телефон»."""
    settings = storage.remote_settings()
    if enabled:
        storage.save_remote_settings(autostart=True)
        REMOTE.start(str(settings.get("token") or ""))
    else:
        REMOTE.stop()
        TUNNEL.stop()
        storage.save_remote_settings(autostart=False)
    return _telegram_live_url()

def _set_ngrok(enabled: bool) -> dict[str, Any]:
    """Включает или выключает мост ngrok независимо от веб-доступа."""
    settings = storage.save_remote_settings(ngrok=enabled)

    if enabled:
        if REMOTE.enabled:
            _ensure_tunnel(settings)
    else:
        TUNNEL.stop()

    return _telegram_live_url()


def _select_ngrok_token(token_id: str) -> dict[str, Any]:
    """Выбирает токен ngrok и перезапускает активный туннель, как в окне ПК."""
    token_id = str(token_id or "").strip()
    if not token_id:
        raise ValueError("Токен не выбран.")

    was_running = bool(storage.remote_settings().get("ngrok") and REMOTE.enabled)

    TUNNEL.stop()
    if ngrok_process_running():
        raise RuntimeError(
            "ngrok.exe ещё работает. Откройте FinMaster на компьютере и "
            "завершите процесс через принудительную остановку ngrok, затем повторите выбор."
        )

    secrets.select_ngrok_token(token_id)
    settings = storage.remote_settings()

    if not settings.get("ngrok_token") and settings.get("ngrok"):
        settings = storage.save_remote_settings(ngrok=False, via="lan")

    if was_running and settings.get("ngrok") and settings.get("ngrok_token"):
        _ensure_tunnel(settings)

    payload = _telegram_live_url()
    tokens = secrets.ngrok_token_list()
    payload.update(
        {
            "ngrok_tokens": tokens,
            "ngrok_active_id": next(
                (item["id"] for item in tokens if item.get("active")),
                "",
            ),
            "tunnel": TUNNEL.snapshot(),
        }
    )
    return payload


def _start_telegram(settings: dict[str, Any] | None = None) -> None:
    cfg = settings or storage.remote_settings()
    token = str(cfg.get("telegram_bot_token") or TELEGRAM.token() or "").strip()
    if not token:
        return

    TELEGRAM.start(
        token,
        int(cfg.get("telegram_offset") or 0),
        on_request=_telegram_live_url,
        on_offset=lambda value: storage.save_remote_settings(telegram_offset=value),
        on_rotate=_rotate_remote_link,
        on_access=_set_web_access,
        on_ngrok=_set_ngrok,
        on_ngrok_token=_select_ngrok_token,
    )
    _telegram_sync_menu()


def _ensure_tunnel(settings: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = settings or storage.remote_settings()
    snap = TUNNEL.snapshot()
    if not cfg.get("ngrok"):
        return {**snap, "wanted": False}
    if not cfg.get("ngrok_token"):
        return {**snap, "wanted": True, "error": "Выберите токен ngrok в управлении токенами."}
    if snap.get("url"):
        _telegram_sync_menu()
        return {**snap, "wanted": True}
    try:
        TUNNEL.start(SERVER_PORT, str(cfg.get("ngrok_token") or ""))
        snap = TUNNEL.snapshot()
        _telegram_sync_menu()
        return {**snap, "wanted": True}
    except Exception as exc:
        return {**TUNNEL.snapshot(), "wanted": True, "error": str(exc)}


def _remote_public(ip: str | None = None, via: str | None = None) -> dict[str, Any]:
    settings = storage.remote_settings()
    ips = lan_candidates()
    chosen = ip if ip in ips else ips[0]
    token = REMOTE.token or settings["token"]
    lan_url = _mobile_url(f"http://{chosen}:{SERVER_PORT}", token)
    tunnel = TUNNEL.snapshot()
    if settings.get("ngrok") and not tunnel.get("url") and REMOTE.enabled:
        tunnel = _ensure_tunnel(settings)
    # Адрес агента есть и без интернета. Наружу отдаём его только если связь реально есть.
    public_base = str(tunnel.get("url") or "") if tunnel.get("online") else ""
    public_url = _mobile_url(public_base, token) if public_base else ""
    mode = via or settings.get("via") or "lan"
    if mode == "ngrok" and public_url:
        url = public_url
        mode = "ngrok"
    else:
        url = lan_url
        mode = "lan"
    return {
        "enabled": REMOTE.enabled,
        "url": url,
        "lan_url": lan_url,
        "public_url": public_url,
        "via": mode,
        "token": token,
        "ip": chosen,
        "ips": ips,
        "port": SERVER_PORT,
        "qr": _qr_svg(url),
        "version": REMOTE.version,
        "autostart": bool(settings.get("autostart")),
        "windows_login": windows_login_enabled(ROOT),
        "devices": settings.get("devices") or [],
        "revoked_devices": settings.get("revoked_devices") or [],
        "clients": REMOTE.clients(),
        "ngrok": bool(settings.get("ngrok")),
        "ngrok_ready": bool(settings.get("ngrok_token")),
        "ngrok_tokens": secrets.ngrok_token_list(include_usage=True),
        "ngrok_active_id": next((item["id"] for item in secrets.ngrok_token_list() if item.get("active")), ""),
        "ngrok_active_label": next(((item.get("name") + " (" + item.get("prefix") + ")") if item.get("name") else item.get("prefix") for item in secrets.ngrok_token_list() if item.get("active")), ""),
        "telegram_ready": bool(settings.get("telegram_bot_token")),
        "telegram_chat_id": str(settings.get("telegram_chat_id") or ""),
        "telegram_users": settings.get("telegram_users") or [],
        "telegram_pending": settings.get("telegram_pending") or [],
        "telegram_hidden_pending": settings.get("telegram_hidden_pending") or [],
        "telegram_listening": bool(TELEGRAM.snapshot().get("listening")),
        "telegram_error": TELEGRAM.snapshot().get("error") or "",
        "ngrok_installed": bool(tunnel.get("available")),
        "tunnel": {
            "wanted": bool(settings.get("ngrok")),
            "url": public_base,
            "error": tunnel.get("error") or "",
            "running": bool(tunnel.get("running")),
            "online": bool(tunnel.get("online")),
        },
    }


@app.get("/api/bootstrap")
def api_bootstrap():
    cfg = storage.load_config()
    return jsonify(
        {
            "recent": _recent_payload(),
            "library": storage.list_library_reports(),
            "autosave": bool(cfg.get("autosave")),
            "daily_backup": storage.daily_backup_enabled(),
            "history_limit": storage.history_limit(),
            "last_dir": cfg.get("last_dir") or "",
            "theme": "dark" if cfg.get("theme") == "dark" else "light",
            "ui_prefs": storage.ui_prefs(),
            "desktop": True,
            "runtime_choice": not runtime.program_pythonw(),
            "remote": _remote_public(),
        }
    )


@app.get("/interface-scale-confirm")
def interface_scale_confirm_window():
    return """
<!doctype html><html lang="ru"><meta charset="utf-8"><title>Подтверждение масштаба</title>
<style>body{font:15px Segoe UI,sans-serif;background:#f8fafc;color:#172033;margin:0;padding:24px;text-align:center}main{max-width:330px;margin:auto}h2{font-size:20px;margin:0 0 12px}#count{font-size:32px;font-weight:700;color:#0f766e;margin:12px}button{border:0;border-radius:8px;padding:11px 20px;font-weight:600;background:#0f766e;color:white;cursor:pointer}p{color:#536174;line-height:1.45}</style><main><h2>Подтвердите новый масштаб</h2><p>Проверьте, удобно ли пользоваться интерфейсом. Если не подтвердить, настройки автоматически вернутся.</p><div id="count">15</div><button id="yes">Оставить этот масштаб</button></main>
<script>let left=15;const c=document.getElementById('count');const t=setInterval(()=>{left--;c.textContent=left;if(left<=0){clearInterval(t);try{opener.postMessage({type:'finmaster-scale-rollback'},location.origin)}catch(e){}window.close()}},1000);document.getElementById('yes').onclick=()=>{clearInterval(t);try{opener.postMessage({type:'finmaster-scale-confirm'},location.origin)}catch(e){}window.close()};</script></html>
"""


@app.get("/api/interface-scale")
def api_interface_scale_get():
    return jsonify({"scale": int(storage.load_config().get("interface_scale", 100) or 100)})


@app.post("/api/interface-scale")
def api_interface_scale_set():
    data = request.get_json(silent=True) or {}
    try:
        scale = max(25, min(200, int(data.get("scale", 100))))
    except (TypeError, ValueError):
        return jsonify({"error": "Масштаб должен быть числом от 25 до 200."}), 400
    cfg = storage.load_config()
    cfg["interface_scale"] = scale
    storage.save_config(cfg)
    return jsonify({"ok": True, "scale": scale})


@app.get("/api/runtime")
def api_runtime():
    return jsonify(runtime.status())


@app.get("/api/runtime/job")
def api_runtime_job():
    return jsonify(runtime.job_snapshot())


@app.post("/api/runtime/mode")
def api_runtime_mode():
    data = request.get_json(silent=True) or {}
    try:
        runtime.set_mode(str(data.get("mode") or ""))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(runtime.status())


@app.post("/api/runtime/install")
def api_runtime_install():
    try:
        runtime.start_install()
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    return jsonify(runtime.job_snapshot())


@app.post("/api/dirty")
def api_dirty():
    global DIRTY, DICT_DIRTY
    data = request.get_json(silent=True) or {}
    if "dirty" in data:
        DIRTY = bool(data.get("dirty"))
    if "dictionary" in data:
        DICT_DIRTY = bool(data.get("dictionary"))
    return jsonify({"ok": True, "dirty": DIRTY, "dictionary": DICT_DIRTY})


@app.post("/api/autosave")
def api_autosave():
    data = request.get_json(silent=True) or {}
    enabled = bool(data.get("enabled"))
    storage.set_autosave(enabled)
    applog.add("Автосохранение включено" if enabled else "Автосохранение выключено", where="Настройки", actor=_log_actor())
    version = REMOTE.notify() if REMOTE.enabled else 0
    return jsonify({"ok": True, "autosave": enabled, "version": version})


@app.post("/api/history")
def api_history():
    data = request.get_json(silent=True) or {}
    path = str(data.get("path") or "")
    if not path:
        return jsonify({"error": "Нет пути файла."}), 400
    if _is_desk_call() and not _desk_can_read(path):
        return jsonify({"error": "История только для отчётов главного компьютера."}), 403
    if data.get("read"):
        saved = storage.load_doc_history(path)
        return jsonify({"ok": True, "history": saved, "history_limit": storage.history_limit()})
    saved = storage.save_doc_history(path, data)
    return jsonify({"ok": True, "history": saved, "history_limit": storage.history_limit()})


@app.get("/api/history/library")
def api_history_library():
    path = str((request.args.get("path") if request.args else "") or "")
    return jsonify({"ok": True, **storage.list_histories(path)})


@app.post("/api/history/delete")
def api_history_delete():
    data = request.get_json(silent=True) or {}
    name = str(data.get("folder") or "")
    try:
        storage.delete_history_folder(name)
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, **storage.list_histories(str(data.get("path") or ""))})


@app.post("/api/history/snap")
def api_history_snap():
    data = request.get_json(silent=True) or {}
    path = str(data.get("path") or "")
    if not path:
        return jsonify({"error": "Нет пути файла."}), 400
    if _is_desk_call() and not _desk_can_read(path):
        return jsonify({"error": "История только для отчётов главного компьютера."}), 403
    doc = storage.read_history_document(path, str(data.get("id") or ""))
    if doc is None:
        return jsonify({"error": "Снимок не найден."}), 404
    return jsonify({"ok": True, "doc": doc})


@app.post("/api/history/limit")
def api_history_limit():
    n = storage.set_history_limit((request.get_json(silent=True) or {}).get("limit"))
    return jsonify({"ok": True, "history_limit": n})


@app.post("/api/backups")
def api_backups_list():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    try:
        return jsonify({"ok": True, **report_backup.describe(data.get("document") if isinstance(data.get("document"), dict) else {}, str(data.get("path") or ""))})
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.post("/api/backups/read")
def api_backups_read():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    try:
        doc = report_backup.read_backup(str(data.get("id") or ""), str(data.get("name") or ""))
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, "doc": doc})


@app.post("/api/backups/create")
def api_backups_create():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    document = data.get("document")
    try:
        doc = normalize_document(document)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    try:
        info = report_backup.create_backup(doc, str(data.get("path") or ""))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, **info})


@app.post("/api/desk/daily-backup")
def api_desk_daily_backup():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только на этом компьютере."}), 403
    if not storage.daily_backup_enabled():
        return jsonify({"ok": True, "created": False, "enabled": False})
    data = request.get_json(silent=True) or {}
    document = data.get("document")
    try:
        doc = normalize_document(document)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    try:
        info = report_desk.ensure_daily(doc, str(data.get("path") or ""))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, "enabled": True, **info})


@app.post("/api/desk/daily-flag")
def api_desk_daily_flag():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    enabled = storage.set_daily_backup(bool(data.get("enabled")))
    return jsonify({"ok": True, "enabled": enabled})


@app.post("/api/desk/search")
def api_desk_search():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    return jsonify({"ok": True, "hits": report_desk.search_library(str(data.get("query") or ""))})


@app.post("/api/backups/delete")
def api_backups_delete():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    try:
        if data.get("all"):
            report_backup.delete_report_backups(str(data.get("id") or ""))
        else:
            report_backup.delete_backup(str(data.get("id") or ""), str(data.get("name") or ""))
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    document = data.get("document") if isinstance(data.get("document"), dict) else {}
    try:
        info = report_backup.describe(document, str(data.get("path") or ""))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, **info})


@app.post("/api/theme")
def api_theme():
    data = request.get_json(silent=True) or {}
    theme = storage.set_theme(data.get("theme") or "light")
    return jsonify({"ok": True, "theme": theme})


@app.post("/api/ask")
def api_ask():
    """Тот же разбор просьбы, что у бота. Документ приходит из открытого окна."""
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Доступ запрещён."}), 403
    data = request.get_json(silent=True) or {}
    query = str(data.get("query") or "").strip()
    doc = data.get("doc") if isinstance(data.get("doc"), dict) else None
    if not query:
        return jsonify({"error": "Введите запрос."}), 400
    raw_book = data.get("book")
    book = dictionary.normalize_book(raw_book) if isinstance(raw_book, dict) else None
    reply = ask.parse(query, doc, voice=True, surface="desk", book=book)
    return jsonify(ask.api_body(reply, query, doc, "desk", book))


def _dictionary_payload(book: dict[str, Any], status: str) -> dict[str, Any]:
    return {
        "ok": status != "broken",
        "status": status,
        "broken": status == "broken",
        "path": dictionary.working_path(),
        "book": book,
        "catalog": dictionary.catalog(),
    }


@app.get("/api/dictionary")
def api_dictionary_get():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Доступ запрещён."}), 403
    book, status = dictionary.load()
    return jsonify(_dictionary_payload(book, status))


@app.post("/api/dictionary")
def api_dictionary_save():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Доступ запрещён."}), 403
    data = request.get_json(silent=True) or {}
    raw = data.get("book")
    if isinstance(raw, dict):
        raw = dict(raw)
        raw["kind"] = dictionary.KIND
    book = dictionary.validate(raw)
    if book is None:
        return jsonify({"error": "Это не словарь FinMaster."}), 400
    dictionary.save(book)
    global DICT_DIRTY
    DICT_DIRTY = False
    applog.add("Словарь записан", where="dictionary.fmwb", actor=_log_actor())
    return jsonify(_dictionary_payload(book, "ok"))


@app.post("/api/dictionary/reset")
def api_dictionary_reset():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Доступ запрещён."}), 403
    global DICT_DIRTY
    data = request.get_json(silent=True) or {}
    if data.get("all"):
        book = dictionary.restore_all()
        DICT_DIRTY = False
        applog.add("Заводской словарь", where="dictionary.fmwb", actor=_log_actor())
        return jsonify(_dictionary_payload(book, "ok"))
    raw = data.get("book")
    current = None
    if isinstance(raw, dict):
        raw = dict(raw)
        raw["kind"] = dictionary.KIND
        current = dictionary.validate(raw)
    if current is None:
        current, _status = dictionary.load()
    kind = {"commands": "command", "keywords": "keyword", "synonyms": "synonym"}.get(
        str(data.get("kind") or ""), str(data.get("kind") or "")
    )
    book = dictionary.restore_entry(current, kind, str(data.get("id") or ""))
    dictionary.save(book)
    DICT_DIRTY = False
    return jsonify(_dictionary_payload(book, "ok"))


@app.post("/api/dictionary/export")
def api_dictionary_export():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    path = save_dictionary_dialog("Словарь.fmwb", storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    book, _status = dictionary.load()
    dictionary.save(book, path)
    return jsonify({"ok": True, "path": path, "cancelled": False})


@app.post("/api/dictionary/pick")
def api_dictionary_pick():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    path = open_dictionary_dialog(storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    if dictionary.same_working(path):
        book, status = dictionary.load()
        return jsonify({"cancelled": False, "working": True, **_dictionary_payload(book, status)})
    book, error = dictionary.read_import(path)
    if book is None:
        return jsonify({"cancelled": False, "ok": False, "error": error or "Это не словарь FinMaster."})
    return jsonify({"cancelled": False, "ok": True, "working": False, "book": book, "path": path})


@app.post("/api/dictionary/inspect")
def api_dictionary_inspect():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    path = str(data.get("path") or "")
    if dictionary.same_working(path):
        book, status = dictionary.load()
        return jsonify({"working": True, **_dictionary_payload(book, status)})
    book, error = dictionary.read_import(path)
    if book is None:
        return jsonify({"ok": False, "working": False, "error": error or "Это не словарь FinMaster."})
    return jsonify({"ok": True, "working": False, "book": book, "path": path})


@app.post("/api/dictionary/probe")
def api_dictionary_probe():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Доступ запрещён."}), 403
    data = request.get_json(silent=True) or {}
    query = str(data.get("query") or "").strip()
    surface = "bot" if data.get("surface") == "bot" else "desk"
    doc = data.get("doc") if isinstance(data.get("doc"), dict) else None
    raw_book = data.get("book")
    book = None
    if isinstance(raw_book, dict):
        raw_book = dict(raw_book)
        raw_book["kind"] = dictionary.KIND
        book = dictionary.validate(raw_book)
    if not query:
        return jsonify({"title": "Проба", "lead": "", "chips": [], "sections": [], "hints": [], "hintOnly": False, "template": ""})
    reply = ask.parse(query, doc, voice=False, surface=surface, book=book)
    html = str(reply.html or "") if reply else ""
    help = html.startswith("<b>Что можно спросить</b>") or html.startswith("<b>Спросите по открытому отчёту</b>")
    if doc is None and not (reply and (reply.action or help)):
        return jsonify(
            {
                "title": "Проба",
                "lead": "Отчёт не открыт.",
                "chips": [],
                "sections": [{"title": "Проба", "rows": [{"kind": "text", "text": "Отчёт не открыт."}]}],
                "hints": [],
                "hintOnly": False,
                "template": "",
            }
        )
    if reply and reply.action and not str(reply.html or "").strip():
        names = {
            "reports": "Открываю список отчётов.",
            "orders": "Открываю заказы.",
            "snap": "Открываю снимок.",
            "link": "Присылаю ссылку.",
            "pc": "Открываю отчёт на компьютере.",
            "open_report": "Открываю отчёт.",
        }
        return jsonify(
            {
                "title": "Проба",
                "lead": "",
                "chips": [],
                "sections": [{"title": "Действие", "rows": [{"kind": "text", "text": names.get(reply.action, reply.action)}]}],
                "hints": [],
                "hintOnly": False,
                "template": "",
            }
        )
    payload = ask.api_body(reply, query, doc, surface, book)
    if reply is not None and str(reply.html or "").strip():
        payload["html"] = str(reply.html)
    if surface == "bot" and payload.get("html"):
        from backend import telegram as tg

        payload["rich"] = tg._rich_markdown(str(payload.get("html") or ""))
    if surface == "bot" and reply is not None and reply.action in {"snap", "snap_send"}:
        payload["snap"] = ask.snap_preview(doc, reply)
    return jsonify(payload)


@app.post("/api/ui-pref")
def api_ui_pref():
    data = request.get_json(silent=True) or {}
    key = str(data.get("key") or "")
    try:
        prefs = storage.set_ui_pref(key, data.get("value"))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    if key in {"share_profiles", "cal_hide_pause"}:
        REMOTE.notify()
    return jsonify({"ok": True, "ui_prefs": prefs})


@app.post("/api/recent/remove")
def api_recent_remove():
    data = request.get_json(silent=True) or {}
    path = data.get("path") or ""
    storage.remove_recent(path)
    return jsonify({"ok": True, "recent": _recent_payload()})


@app.get("/api/library")
def api_library():
    return jsonify(storage.list_library_reports())


def _on_library_change() -> None:
    if REMOTE.enabled:
        REMOTE.notify()


def _ensure_library_watch() -> None:
    WATCHER.set_hook(_on_library_change)
    WATCHER.start()


@app.get("/api/library/watch")
def api_library_watch():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Список папки можно слушать только на компьютере."}), 403
    _ensure_library_watch()
    since = request.args.get("since", type=int) or 0
    version = WATCHER.wait(since)
    return jsonify(
        {
            "ok": True,
            "version": version,
            "library": storage.list_library_reports(),
            "recent": _recent_payload(),
        }
    )


def _delete_library_file(path: str) -> dict[str, Any]:
    full = storage.delete_library_report(path)
    closed = storage.same_path(REMOTE.path, full)
    if closed:
        REMOTE.clear_document()
    library = storage.list_library_reports()
    recent = _recent_payload()
    if REMOTE.enabled:
        REMOTE.issue_command("delete", path=full, closed=closed, library=library, recent=recent)
    return {
        "ok": True,
        "path": full,
        "closed": closed,
        "library": library,
        "recent": recent,
    }


@app.post("/api/library/delete")
def api_library_delete():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Удалять с телефона можно через сессию."}), 403
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(_delete_library_file(str(data.get("path") or "")))
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except OSError as exc:
        return jsonify({"error": f"Не удалось удалить файл: {exc}"}), 500


@app.post("/api/open-folder")
def api_open_folder():
    if not _is_local():
        return jsonify({"error": "Папку можно открыть только на компьютере."}), 403
    path = storage.default_reports_dir()
    try:
        if os.name == "nt":
            os.startfile(path)
        else:
            webbrowser.open(path)
    except OSError as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"ok": True, "path": os.path.abspath(path)})


@app.post("/api/dialog/open")
def api_dialog_open():
    path = open_report_dialog(storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    return jsonify(_open_path(path))


@app.post("/api/instance/open")
def api_instance_open():
    """Вторая копия просит уже открытое окно выйти на передний план и открыть отчёт."""
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    if not check_token(str(data.get("token") or "")):
        return jsonify({"error": "Чужая копия."}), 403
    path = str(data.get("path") or "").strip()
    if path:
        queue_instance(path)
    focus_window()
    return jsonify({"ok": True})


@app.get("/api/instance/pending")
def api_instance_pending():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify({"paths": take_pending()})


@app.post("/api/open-path")
def api_open_path():
    data = request.get_json(silent=True) or {}
    path = data.get("path") or ""
    if _is_desk_call() and not _desk_can_read(str(path)):
        return jsonify({"error": "Файл можно открыть только из папки главного компьютера."}), 403
    try:
        payload = _open_path(path)
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(payload)


def _open_path(path: str) -> dict[str, Any]:
    if not path or not os.path.exists(path):
        raise FileNotFoundError("Файл отчёта не найден.")
    raw = json.loads(storage.read_text(path))
    doc = normalize_document(raw)
    abs_path = os.path.abspath(path)
    preview = is_backup_path(abs_path)
    if not preview:
        report_backup.ensure_id(doc, abs_path)
    recent = storage.add_recent(abs_path, doc.get("title") or "")
    if not preview and not _is_desk_call():
        REMOTE.note_desktop(abs_path)
        if REMOTE.enabled:
            REMOTE.publish(doc, abs_path, "desktop", False)
    applog.add(
        "Открыт просмотр копии" if preview else "Открыт отчёт",
        where=os.path.basename(abs_path),
        actor=_log_actor(),
    )
    return {
        "path": abs_path,
        "document": doc,
        "recent": recent,
        "cancelled": False,
        "preview": preview,
        "history": storage.load_history_meta(abs_path) if _is_desk_call() else storage.load_doc_history(abs_path),
        "history_limit": storage.history_limit(),
    }


@app.post("/api/dialog/save")
def api_dialog_save():
    data = request.get_json(silent=True) or {}
    suggested = data.get("suggested") or "Отчёт.fmaster"
    path = save_report_dialog(suggested, storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    return jsonify({"path": path, "cancelled": False})


@app.post("/api/dialog/export")
def api_dialog_export():
    data = request.get_json(silent=True) or {}
    suggested = data.get("suggested") or "Экспорт.csv"
    path = save_csv_dialog(suggested, storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    return jsonify({"path": path, "cancelled": False})


def _apply_lines_patch(lines: list, patch: dict) -> list:
    items = [dict(line) for line in lines if isinstance(line, dict)]
    by_id = {str(line.get("id")): line for line in items if line.get("id") is not None}
    for line in patch.get("upsert") or []:
        if isinstance(line, dict) and line.get("id") is not None:
            by_id[str(line.get("id"))] = line
    for line_id in patch.get("delete") or []:
        by_id.pop(str(line_id), None)
    order = patch.get("order")
    if isinstance(order, list) and order:
        return [by_id[str(line_id)] for line_id in order if str(line_id) in by_id]
    seen: set[str] = set()
    out = []
    for line in items:
        line_id = str(line.get("id"))
        if line_id in by_id and line_id not in seen:
            out.append(by_id[line_id])
            seen.add(line_id)
    for line_id, line in by_id.items():
        if line_id not in seen:
            out.append(line)
    return out


def _merge_order(prev: dict, item: dict) -> dict:
    merged = dict(prev)
    for key, value in item.items():
        if key == "lines_patch":
            continue
        merged[key] = value
    lines_patch = item.get("lines_patch")
    if isinstance(lines_patch, dict) and "lines" not in item:
        merged["lines"] = _apply_lines_patch(list(prev.get("lines") or []), lines_patch)
    return merged


def _apply_orders_patch(orders: list, patch: dict) -> list:
    if isinstance(patch.get("replace"), list):
        return patch["replace"]
    items = [order for order in orders if isinstance(order, dict)]
    by_id = {str(order.get("id")): order for order in items if order.get("id") is not None}
    for item in patch.get("upsert") or []:
        if not isinstance(item, dict) or item.get("id") is None:
            continue
        order_id = str(item.get("id"))
        prev = by_id.get(order_id)
        by_id[order_id] = item if prev is None else _merge_order(prev, item)
    for order_id in patch.get("delete") or []:
        by_id.pop(str(order_id), None)
    order = patch.get("order")
    if isinstance(order, list) and order:
        return [by_id[str(order_id)] for order_id in order if str(order_id) in by_id]
    seen: set[str] = set()
    out = []
    for item in items:
        order_id = str(item.get("id"))
        if order_id in by_id and order_id not in seen:
            out.append(by_id[order_id])
            seen.add(order_id)
    for order_id, item in by_id.items():
        if order_id not in seen:
            out.append(item)
    return out


def _apply_doc_patch(current: dict, patch: dict) -> dict:
    doc = json.loads(json.dumps(current))
    raw_set = patch.get("set") if isinstance(patch.get("set"), dict) else {}
    for key, value in raw_set.items():
        if key == "modified_at":
            continue
        doc[key] = value
    orders = patch.get("orders")
    if isinstance(orders, dict):
        doc["orders"] = _apply_orders_patch(list(doc.get("orders") or []), orders)
    return doc


def _history_for_client(saved: dict) -> dict:
    if not _is_desk_call():
        return saved
    items = []
    for item in saved.get("items") or []:
        if not isinstance(item, dict):
            continue
        items.append({key: item.get(key) for key in ("id", "at", "label", "source", "device", "file", "unsaved")})
    return {
        "index": saved.get("index"),
        "items": items,
        "folder": saved.get("folder"),
        "saved_id": str(saved.get("saved_id") or ""),
    }


@app.post("/api/write")
def api_write():
    data = request.get_json(silent=True) or {}
    path = data.get("path") or ""
    document = data.get("document")
    if not path:
        return jsonify({"error": "Не указан путь файла."}), 400
    if _is_desk_call() and not _desk_can_write(str(path), (".fmaster",)):
        return jsonify({"error": "Сохранять можно только в папку FinMaster на главном компьютере."}), 403
    if is_backup_path(path):
        return jsonify({"error": "Резервную копию нельзя изменять. Сохраните её как новый отчёт."}), 400
    patch = data.get("patch")
    if _is_desk_call() and isinstance(patch, dict) and not isinstance(document, dict):
        try:
            with open(path, encoding="utf-8") as fh:
                current = json.load(fh)
        except (OSError, json.JSONDecodeError):
            current = None
        if not isinstance(current, dict):
            return jsonify({"error": "Файл отчёта не найден.", "stale": True}), 409
        document = _apply_doc_patch(current, patch)
    if not isinstance(document, dict):
        return jsonify({"error": "Нет данных отчёта."}), 400
    doc = normalize_document(document)
    doc["modified_at"] = now_iso()
    abs_path = os.path.abspath(path)
    if data.get("new_id") and report_backup.refuses_overwrite(str(doc.get("id") or ""), abs_path):
        return jsonify({"error": "Это файл исходного отчёта. Сохраните копию под другим именем."}), 400
    report_backup.ensure_id(doc, abs_path, fresh=bool(data.get("new_id")))
    storage.atomic_write(path, json.dumps(doc, ensure_ascii=False, indent=2))
    recent = storage.add_recent(path, doc.get("title") or "")
    abs_path = os.path.abspath(path)
    history = data.get("history")
    if isinstance(history, dict):
        history = {**history, "title": doc.get("title") or history.get("title") or ""}
        snap = history.get("snap")
        if history.get("append") and isinstance(snap, dict) and not isinstance(snap.get("doc"), dict):
            history = {**history, "snap": {**snap, "doc": doc}}
        storage.save_doc_history(abs_path, history)
    desk_patch = _is_desk_call() and isinstance(data.get("patch"), dict)
    saved_history = storage.load_history_meta(abs_path) if _is_desk_call() else storage.load_doc_history(abs_path)
    if not _is_desk_call():
        REMOTE.note_desktop(abs_path)
    elif REMOTE.enabled and storage.same_path(abs_path, REMOTE.path):
        REMOTE.publish(doc, abs_path, f"web:{_desk_cid() or 'desk'}", False)
    payload = {
        "path": abs_path,
        "recent": recent,
        "history": saved_history if _is_desk_call() else _history_for_client(saved_history),
        "history_limit": storage.history_limit(),
    }
    if desk_patch:
        payload["modified_at"] = doc.get("modified_at") or ""
    else:
        payload["document"] = doc
    return jsonify(payload)


@app.post("/api/write-text")
def api_write_text():
    data = request.get_json(silent=True) or {}
    path = data.get("path") or ""
    content = data.get("content") or ""
    if not path:
        return jsonify({"error": "Не указан путь файла."}), 400
    if _is_desk_call() and not _desk_can_write(str(path), (".csv", ".txt")):
        return jsonify({"error": "Файл можно записать только в папку FinMaster на главном компьютере."}), 403
    storage.atomic_write(path, content)
    return jsonify({"ok": True})


@app.post("/api/dialog/png")
def api_dialog_png():
    data = request.get_json(silent=True) or {}
    suggested = data.get("suggested") or "Заказ.png"
    path = save_png_dialog(suggested, storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    return jsonify({"path": path, "cancelled": False})


@app.post("/api/dialog/pdf")
def api_dialog_pdf():
    data = request.get_json(silent=True) or {}
    suggested = data.get("suggested") or "Заказы.pdf"
    path = save_pdf_dialog(suggested, storage.load_config().get("last_dir") or "")
    if not path:
        return jsonify({"cancelled": True})
    return jsonify({"path": path, "cancelled": False})


_PDF_FONT_FILES = {
    "segoeui.ttf",
    "segoeuib.ttf",
    "arial.ttf",
    "arialbd.ttf",
    "calibri.ttf",
    "calibrib.ttf",
    "georgia.ttf",
    "georgiab.ttf",
    "times.ttf",
    "timesbd.ttf",
}


@app.get("/api/pdf-font/<name>")
def api_pdf_font(name: str):
    """Системный шрифт Windows для текстового PDF. Только локальное окно."""
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только в окне программы."}), 403
    safe = os.path.basename(str(name or "")).lower()
    if safe not in _PDF_FONT_FILES:
        return jsonify({"error": "Неизвестный шрифт."}), 404
    folder = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")
    path = os.path.join(folder, safe)
    if not os.path.isfile(path):
        return jsonify({"error": "Шрифт не найден."}), 404
    return send_from_directory(folder, safe, mimetype="font/ttf")


@app.get("/api/desktop/pdf-job")
def api_desktop_pdf_job():
    """Окно программы забирает задание PDF от Telegram-бота."""
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    job = PDF_BRIDGE.take()
    return jsonify(job or {})


@app.post("/api/desktop/pdf-job")
def api_desktop_pdf_job_done():
    """Окно возвращает готовый PDF (base64) или ошибку."""
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    data = request.get_json(silent=True) or {}
    job_id = str(data.get("id") or "")
    if not job_id:
        return jsonify({"error": "Нет id задания."}), 400
    err = str(data.get("error") or "").strip()
    if err:
        PDF_BRIDGE.complete(job_id, error=err)
        return jsonify({"ok": True})
    raw = data.get("base64") or ""
    try:
        pdf = base64.b64decode(raw)
    except Exception:
        return jsonify({"error": "Некорректный PDF."}), 400
    if not pdf:
        return jsonify({"error": "Пустой PDF."}), 400
    PDF_BRIDGE.complete(job_id, data=pdf)
    return jsonify({"ok": True})


@app.post("/api/write-bytes")
def api_write_bytes():
    import base64

    data = request.get_json(silent=True) or {}
    path = data.get("path") or ""
    payload = data.get("base64") or ""
    if not path:
        return jsonify({"error": "Не указан путь файла."}), 400
    if _is_desk_call() and not _desk_can_write(str(path), (".png", ".pdf")):
        return jsonify({"error": "Файл можно записать только в папку FinMaster на главном компьютере."}), 403
    raw = base64.b64decode(payload)
    directory = os.path.dirname(os.path.abspath(path)) or "."
    os.makedirs(directory, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as fh:
        fh.write(raw)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
    return jsonify({"ok": True})


@app.post("/api/clipboard-text")
def api_clipboard_text():
    from backend.clipboard import copy_text_to_clipboard

    data = request.get_json(silent=True) or {}
    text = data.get("text")
    if text is None:
        return jsonify({"error": "Нет текста."}), 400
    try:
        copy_text_to_clipboard(str(text))
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"ok": True})


@app.post("/api/clipboard-png")
def api_clipboard_png():
    import base64

    from backend.clipboard import copy_png_to_clipboard

    data = request.get_json(silent=True) or {}
    payload = data.get("base64") or ""
    if not payload:
        return jsonify({"error": "Нет изображения."}), 400
    try:
        copy_png_to_clipboard(base64.b64decode(payload))
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"ok": True})


@app.post("/api/remote/windows-login")
def api_remote_windows_login():
    """Тумблер автозагрузки: программа открывается при входе в Windows."""
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    data = request.get_json(silent=True) or {}
    try:
        on = set_windows_login(ROOT, bool(data.get("enabled")))
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, "windows_login": on})


def _settings_folder() -> str:
    return storage.load_config().get("last_dir") or ""


@app.get("/api/settings/bundle")
def api_settings_bundle():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify({"ok": True, "parts": settings_pack.list_parts()})


@app.get("/api/settings/job")
def api_settings_job():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    snap = settings_pack.job_snapshot()
    if snap.get("ok") and snap.get("dictionary"):
        global DICT_DIRTY
        DICT_DIRTY = False
    return jsonify(snap)


@app.post("/api/settings/export")
def api_settings_export():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    path = save_settings_dialog("Настройки.fms", _settings_folder())
    if not path:
        return jsonify({"ok": True, "cancelled": True})
    try:
        snap = settings_pack.start_export(path, list(data.get("ids") or []))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    snap["path"] = path
    return jsonify(snap)


@app.post("/api/settings/import/pick")
def api_settings_import_pick():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    path = open_settings_dialog(_settings_folder())
    if not path:
        return jsonify({"ok": True, "cancelled": True})
    try:
        parts = settings_pack.inspect_archive(path)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, "path": path, "parts": parts})


@app.post("/api/settings/import")
def api_settings_import():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    path = str(data.get("path") or "")
    try:
        snap = settings_pack.start_import(path, list(data.get("ids") or []))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    return jsonify(snap)


def _tell_telegram(chat_id: str, text: str) -> None:
    settings = storage.remote_settings()
    token = str(settings.get("telegram_bot_token") or TELEGRAM.token() or "").strip()
    if not token or not chat_id:
        return
    try:
        telegram_send_html(token, chat_id, text)
    except Exception:
        pass


@app.get("/api/tokens/bundle")
def api_tokens_bundle():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify({"ok": True, "parts": secrets.export_parts()})


@app.post("/api/tokens/export")
def api_tokens_export():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    path = save_tokens_dialog("Токены.fmt", _settings_folder())
    if not path:
        return jsonify({"ok": True, "cancelled": True})
    try:
        secrets.write_export(path, list(data.get("ids") or []))
    except (ValueError, OSError) as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, "path": path})


@app.post("/api/tokens/import/pick")
def api_tokens_import_pick():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    path = open_tokens_dialog(_settings_folder())
    if not path:
        return jsonify({"ok": True, "cancelled": True})
    try:
        parts = secrets.inspect_export(path)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify({"ok": True, "path": path, "parts": parts})


@app.post("/api/tokens/import")
def api_tokens_import():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    ids = list(data.get("ids") or [])
    was_running = bool("ngrok" in ids and storage.remote_settings().get("ngrok") and REMOTE.enabled)
    if "ngrok" in ids:
        TUNNEL.stop()
        for _ in range(12):
            if not ngrok_process_running():
                break
            time.sleep(0.25)
        if ngrok_process_running():
            return jsonify({"error": "ngrok.exe ещё работает. Его нужно завершить принудительно через ngrok_stop.bat.", "force_required": True}), 409
    try:
        secrets.apply_export(
            str(data.get("path") or ""),
            ids,
            keep_unique_ngrok=bool(data.get("keep_unique_ngrok", True)),
        )
    except (ValueError, OSError) as exc:
        if was_running:
            _ensure_tunnel(storage.remote_settings())
        return jsonify({"error": str(exc)}), 400
    settings = storage.remote_settings()
    if settings.get("telegram_bot_token"):
        _start_telegram(settings)
    if settings.get("ngrok") and REMOTE.enabled:
        _ensure_tunnel(settings)
    payload = _remote_public()
    payload["ok"] = True
    return jsonify(payload)


@app.get("/api/telegram/access")
def api_telegram_access():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    settings = storage.remote_settings()
    return jsonify(
        {
            "ok": True,
            "telegram_users": settings.get("telegram_users") or [],
            "telegram_pending": settings.get("telegram_pending") or [],
            "telegram_hidden_pending": settings.get("telegram_hidden_pending") or [],
        }
    )


@app.post("/api/telegram/users")
def api_telegram_users():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403

    data = request.get_json(silent=True) or {}
    action = str(data.get("action") or "")
    chat_id = str(data.get("id") or "").strip()

    if not chat_id:
        return jsonify({"error": "Не указан пользователь."}), 400

    if action not in {"approve", "decline", "remove", "hide", "restore"}:
        return jsonify({"error": "Неизвестное действие."}), 400

    token = str(
        storage.remote_settings().get("telegram_bot_token")
        or TELEGRAM.token()
        or ""
    )

    if action == "approve":
        person = secrets.approve(chat_id)
        if person:
            nick = _telegram_nick(person)
            _tell_telegram(
                chat_id,
                f"Доступ открыт{nick}. Можно писать боту. Если меню не активировалось, напишите /start ещё раз."
            )

        _telegram_sync_menu()

    elif action == "decline":
        person = secrets.decline(chat_id)
        if person and token:
            try:
                telegram_send_html(
                    token,
                    chat_id,
                    "В доступе отказано.",
                    {"remove_keyboard": True},
                )
            except Exception:
                pass

        if token:
            telegram_set_menu(token, "", force=True, chat_id=chat_id)

    elif action == "hide":
        person = secrets.hide_pending(chat_id)
        if person is None:
            return jsonify({"error": "Заявка не найдена."}), 404

    elif action == "restore":
        person = secrets.restore_pending(chat_id)
        if person is None:
            return jsonify({"error": "Скрытая заявка не найдена."}), 404

    elif action == "remove":
        person = secrets.remove_user(chat_id)
        if person and token:
            try:
                telegram_send_html(
                    token,
                    chat_id,
                    "Доступ к боту закрыт. Чтобы попросить снова, напишите /start.",
                    {"remove_keyboard": True},
                )
            except Exception:
                pass

        if token:
            telegram_set_menu(token, "", force=True, chat_id=chat_id)

        if bool(data.get("rotate")):
            _rotate_remote_link()

    payload = _remote_public()
    payload["ok"] = True
    return jsonify(payload)


@app.get("/api/telegram/users/log")
def api_telegram_user_log():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только в окне программы."}), 403

    chat_id = str(request.args.get("id") or "").strip()
    if not chat_id:
        return jsonify({"error": "Не указан пользователь."}), 400

    events = []
    for event in bridge.since("telegram").get("events") or []:
        body = event.get("ask_body")
        if isinstance(body, dict) and str(body.get("chat_id") or "") == chat_id:
            events.append(event)
    return jsonify({"ok": True, "events": list(reversed(events[-80:]))})


def _telegram_nick(person: dict[str, Any]) -> str:
    username = str(person.get("username") or "").strip()
    name = str(person.get("name") or "").strip()
    if username:
        return f", @{username}"
    if name:
        return f", {name}"
    return ""


@app.get("/api/voice/more")
def api_voice_more():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify(voice.more_models())


@app.get("/api/voice/models")
def api_voice_models():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify(voice.catalog())


@app.get("/api/voice/job")
def api_voice_job():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify(voice.job_snapshot())


@app.post("/api/voice/use")
def api_voice_use():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    try:
        voice.set_active(str(data.get("id") or ""))
    except voice.VoiceError as exc:
        return jsonify({"error": str(exc)}), 400
    applog.add(f"Рабочая модель: {data.get('id') or '—'}", where="Голос", actor=_log_actor())
    return jsonify(voice.catalog())


@app.post("/api/voice/delete")
def api_voice_delete():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    try:
        voice.remove_model(str(data.get("id") or ""))
    except voice.VoiceError as exc:
        return jsonify({"error": str(exc)}), 400
    applog.add(f"Удалена модель: {data.get('id') or '—'}", where="Голос", actor=_log_actor())
    return jsonify(voice.catalog())


@app.post("/api/voice/download")
def api_voice_download():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    try:
        snap = voice.start_download(str(data.get("id") or ""))
    except voice.VoiceError as exc:
        return jsonify({"error": str(exc)}), 400
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    applog.add(f"Скачивание модели: {data.get('id') or '—'}", where="Голос", actor=_log_actor())
    return jsonify(snap)


@app.post("/api/voice/cancel")
def api_voice_cancel():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    return jsonify(voice.cancel_download())


@app.post("/api/remote/start")
def api_remote_start():
    data = request.get_json(silent=True) or {}
    settings = storage.save_remote_settings(autostart=True)
    token = REMOTE.start(settings["token"])
    REMOTE.publish(data.get("document"), data.get("path") or "", "desktop", bool(data.get("dirty")))
    payload = _remote_public(str(data.get("ip") or "") or None)
    payload["ok"] = True
    payload["token"] = token
    _telegram_sync_menu()
    return jsonify(payload)


@app.post("/api/remote/address")
def api_remote_address():
    """Перерисовать QR для другого сетевого адреса, не разрывая сессию."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия не запущена."}), 409
    data = request.get_json(silent=True) or {}
    via = str(data.get("via") or "")
    ip = str(data.get("ip") or "")
    if via == "ngrok":
        storage.save_remote_settings(via="ngrok")
        payload = _remote_public(via="ngrok")
        if not payload.get("public_url"):
            return jsonify({"error": payload.get("tunnel", {}).get("error") or "Интернет-туннель ещё не готов."}), 409
        payload["ok"] = True
        g.netlog_text = "QR переключён на интернет"
        g.netlog_level = "ok"
        g.netlog_key = "addr-ngrok"
        _telegram_sync_menu()
        return jsonify(payload)
    if ip not in lan_candidates():
        return jsonify({"error": "Неизвестный адрес."}), 400
    storage.save_remote_settings(via="lan")
    payload = _remote_public(ip, via="lan")
    payload["ok"] = True
    g.netlog_text = f"QR переключён на {ip}"
    g.netlog_key = "addr-lan"
    return jsonify(payload)


@app.post("/api/remote/ngrok")
def api_remote_ngrok():
    data = request.get_json(silent=True) or {}
    updates: dict[str, Any] = {}
    if "authtoken" in data:
        token = str(data.get("authtoken") or "").strip()
        if token and not storage.valid_ngrok_token(token):
            return jsonify({"error": "Это не токен ngrok. Скопируйте Authtoken с dashboard.ngrok.com."}), 400
        if storage.valid_ngrok_token(token):
            updates["ngrok_token"] = token
    if "enabled" in data:
        if data.get("enabled") and not storage.remote_settings().get("ngrok_token"):
            return jsonify({"error": "Сначала добавьте и выберите токен ngrok."}), 400
        updates["ngrok"] = bool(data.get("enabled"))
        if updates["ngrok"]:
            updates["via"] = "ngrok"
        else:
            updates["via"] = "lan"
    settings = storage.save_remote_settings(**updates) if updates else storage.remote_settings()
    if "enabled" in data:
        applog.add(
            "Интернет через ngrok включён" if data.get("enabled") else "Интернет через ngrok выключен",
            where="Телефон",
            actor=_log_actor(),
        )
    elif updates.get("ngrok_token"):
        applog.add("Токен ngrok сохранён", where="Телефон", actor=_log_actor())
    if settings.get("ngrok") and REMOTE.enabled:
        _ensure_tunnel(settings)
    elif not settings.get("ngrok"):
        TUNNEL.stop()
    payload = _remote_public()
    payload["ok"] = True
    _telegram_sync_menu()
    return jsonify(payload)


@app.get("/api/remote/ngrok/tokens")
def api_remote_ngrok_tokens():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    items = secrets.ngrok_token_list(include_usage=True)
    active = next((x for x in items if x.get("active")), None)
    return jsonify({"ok": True, "tokens": items, "active_id": active.get("id") if active else "",
                    "active_label": (active.get("name") or active.get("prefix")) if active else ""})


@app.post("/api/remote/ngrok/tokens")
def api_remote_ngrok_tokens_update():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    data = request.get_json(silent=True) or {}
    action = str(data.get("action") or "")
    token_id = str(data.get("id") or "")

    if action == "limits":
        try:
            usage = secrets.set_ngrok_limits(token_id, data.get("requests_limit"), data.get("traffic_limit"))
            return jsonify({"ok": True, **usage, "tokens": secrets.ngrok_token_list(include_usage=True)})
        except (ValueError, OSError) as exc:
            return jsonify({"error": str(exc)}), 400

    if action == "clear_history":
        try:
            usage = secrets.clear_ngrok_history(token_id)
            return jsonify({"ok": True, **usage, "tokens": secrets.ngrok_token_list(include_usage=True)})
        except (ValueError, OSError) as exc:
            return jsonify({"error": str(exc)}), 400

    if action == "select":
        try:
            payload = _select_ngrok_token(token_id)
        except RuntimeError as exc:
            return jsonify({"error": str(exc), "force_required": True}), 409
        except (ValueError, OSError) as exc:
            return jsonify({"error": str(exc)}), 400

        payload.update(
            {
                "ok": True,
                "tokens": secrets.ngrok_token_list(include_usage=True),
                "ngrok_active_id": next(
                    (item["id"] for item in secrets.ngrok_token_list() if item.get("active")),
                    "",
                ),
            }
        )
        return jsonify(payload)

    was_running = bool(storage.remote_settings().get("ngrok") and REMOTE.enabled)
    if action == "delete" and token_id:
        TUNNEL.stop()
        if ngrok_process_running():
            return jsonify(
                {
                    "error": "ngrok.exe ещё работает. Его нужно завершить принудительно через ngrok_stop.bat.",
                    "force_required": True,
                }
            ), 409

    try:
        if action == "add":
            secrets.add_ngrok_token(str(data.get("token") or ""), str(data.get("name") or ""))
        elif action == "rename":
            secrets.rename_ngrok_token(token_id, str(data.get("name") or ""))
        elif action == "delete":
            secrets.delete_ngrok_token(token_id)
        else:
            return jsonify({"error": "Неизвестное действие."}), 400
    except (ValueError, OSError) as exc:
        return jsonify({"error": str(exc)}), 400

    settings = storage.remote_settings()
    if not settings.get("ngrok_token") and settings.get("ngrok"):
        settings = storage.save_remote_settings(ngrok=False, via="lan")
    if was_running and settings.get("ngrok") and settings.get("ngrok_token"):
        _ensure_tunnel(settings)

    payload = _remote_public()
    payload.update(
        {
            "ok": True,
            "tokens": secrets.ngrok_token_list(include_usage=True),
            "ngrok_active_id": next(
                (item["id"] for item in secrets.ngrok_token_list() if item.get("active")),
                "",
            ),
        }
    )
    return jsonify(payload)

@app.post("/api/remote/telegram")
def api_remote_telegram():
    """Сохраняет токен бота и шлёт актуальную ссылку в Telegram."""
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Доступ запрещён."}), 403
    data = request.get_json(silent=True) or {}
    updates: dict[str, Any] = {}
    if "token" in data:
        token = str(data.get("token") or "").strip()
        if token and not storage.valid_telegram_token(token):
            return jsonify({"error": "Это не токен бота. Скопируйте его целиком у @BotFather."}), 400
        if storage.valid_telegram_token(token):
            updates["telegram_bot_token"] = token
    settings = storage.save_remote_settings(**updates) if updates else storage.remote_settings()
    if updates.get("telegram_bot_token"):
        applog.add("Токен Telegram сохранён", where="Телефон", actor=_log_actor())
    _start_telegram(settings)
    if data.get("send"):
        if not REMOTE.enabled:
            REMOTE.start(settings["token"])
        if settings.get("ngrok"):
            _ensure_tunnel(settings)
        payload = _remote_public()
        people = [item for item in (settings.get("telegram_users") or []) if isinstance(item, dict) and item.get("id")]
        if not people:
            return jsonify({**payload, "error": "Нет подтверждённых пользователей. Пусть человек напишет боту."}), 400
        try:
            for person in people:
                telegram_send_link(
                    str(settings.get("telegram_bot_token") or ""),
                    str(person.get("id") or ""),
                    str(payload.get("url") or ""),
                    {"access": True, "ngrok": bool(settings.get("ngrok")), "url": payload.get("url") or ""},
                )
        except RuntimeError as exc:
            return jsonify({**payload, "error": str(exc)}), 400
        g.netlog_text = "Ссылка отправлена в Telegram"
        g.netlog_level = "ok"
        g.netlog_key = "tg-send"
    payload = _remote_public()
    payload["ok"] = True
    _telegram_sync_menu()
    return jsonify(payload)


@app.post("/api/remote/stop")
def api_remote_stop():
    REMOTE.stop()
    TUNNEL.stop()
    storage.save_remote_settings(autostart=False)
    _telegram_sync_menu()
    return jsonify({"ok": True, **_remote_public()})


def _rotate_remote_link() -> dict[str, Any]:
    """Выпускает новую ссылку и отправляет её только подтверждённым пользователям."""
    settings = storage.rotate_remote_token()

    if REMOTE.enabled:
        REMOTE.start(settings["token"])

    payload = _remote_public()
    link = str(payload.get("public_url") or payload.get("url") or "")

    chats = [
        str(item.get("id") or "").strip()
        for item in (settings.get("telegram_users") or [])
        if isinstance(item, dict) and str(item.get("id") or "").strip()
    ]

    telegram_push_open(
        str(settings.get("telegram_bot_token") or TELEGRAM.token() or ""),
        chats,
        link,
        "Новая ссылка готова. Старая закладка больше не работает — нажмите <b>Открыть</b>.",
    )

    netlog.add("session", "Выпущена новая ссылка", level="warn", key="rotate")
    applog.add("Новая ссылка для телефона", where="Телефон", actor=_log_actor())
    return payload


@app.post("/api/remote/rotate")
def api_remote_rotate():
    payload = _rotate_remote_link()
    payload["ok"] = True
    g.netlog_text = "Выпущена новая ссылка"
    g.netlog_level = "warn"
    g.netlog_key = "rotate"
    return jsonify(payload)


@app.post("/api/remote/forget")
def api_remote_forget():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    cid = str(data.get("id") or "").strip()
    if not cid:
        return jsonify({"error": "Не указано устройство."}), 400
    devices = storage.revoke_device(cid)
    REMOTE.drop(cid)
    rotated = bool(data.get("rotate"))
    payload = _rotate_remote_link() if rotated else _remote_public()
    applog.add(f"Доступ устройства закрыт: {cid[:12]}", where="Телефон", actor=_log_actor())
    g.netlog_text = "Доступ устройства закрыт и ссылка обновлена" if rotated else "Доступ устройства закрыт"
    g.netlog_level = "warn"
    g.netlog_key = f"revoke-{cid}"
    return jsonify({"ok": True, **payload, "devices": devices})

@app.get("/api/remote/device/history")
def api_remote_device_history():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    cid = str(request.args.get("id") or "").strip()
    if not cid:
        return jsonify({"error": "Не указано устройство."}), 400
    devices = storage.remote_settings()["devices"]
    if not any(str(item.get("id") or "") == cid for item in devices):
        return jsonify({"error": "Устройство не найдено."}), 404
    return jsonify({"ok": True, "history": storage.device_history(cid)})


@app.post("/api/remote/device/delete")
def api_remote_device_delete():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    cid = str(data.get("id") or "").strip()
    if not cid:
        return jsonify({"error": "Не указано устройство."}), 400

    devices_before = storage.remote_settings()["devices"]
    if not any(str(item.get("id") or "") == cid for item in devices_before):
        return jsonify({"error": "Устройство не найдено в истории."}), 404

    devices = storage.forget_device(cid)
    REMOTE.drop(cid)

    applog.add(
        f"Устройство удалено из истории: {cid[:12]}",
        where="Телефон",
        actor=_log_actor(),
    )
    g.netlog_text = f"Устройство удалено из истории: {cid[:12]}"
    g.netlog_level = "warn"
    g.netlog_key = f"device-delete-{cid}"

    return jsonify({"ok": True, **_remote_public(), "devices": devices})


@app.post("/api/remote/restore")
def api_remote_restore():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403
    data = request.get_json(silent=True) or {}
    cid = str(data.get("id") or "").strip()

    if not cid:
        return jsonify({"error": "Не указано устройство."}), 400

    devices_before = storage.remote_settings()["devices"]
    device = next(
        (item for item in devices_before if str(item.get("id") or "") == cid),
        None,
    )

    revoked_ids = storage.remote_settings().get("revoked_devices") or []
    if device is None and cid not in revoked_ids:
        return jsonify({"error": "Устройство не найдено в списке блокировок."}), 404

    if device is not None and not device.get("revoked_at") and cid not in revoked_ids:
        return jsonify({"error": "Устройство уже имеет доступ."}), 409

    # Поддерживает и старые блокировки, у которых запись устройства уже была удалена.
    devices = storage.restore_device(cid)

    applog.add(
        f"Доступ устройства восстановлен: {cid[:12]}",
        where="Телефон",
        actor=_log_actor(),
    )
    g.netlog_text = f"Доступ устройства восстановлен: {cid[:12]}"
    g.netlog_level = "info"
    g.netlog_key = f"restore-{cid}"

    return jsonify({"ok": True, **_remote_public(), "devices": devices})

def _desk_name_from(data: dict[str, Any]) -> str:
    return str(data.get("name") or request.args.get("name") or "Браузер")[:80]


@app.get("/api/remote/desk")
def api_desk_state():
    cid = _desk_cid()
    name = _desk_name_from({})
    if cid and cid != "pc":
        REMOTE.touch(cid, "desk", name)
    return jsonify(REMOTE.desk_snapshot(cid))


@app.post("/api/remote/desk/beat")
def api_desk_beat():
    data = request.get_json(silent=True) or {}
    cid = _desk_cid()
    name = _desk_name_from(data)
    if cid and cid != "pc":
        REMOTE.touch(cid, "desk", name)
    return jsonify(REMOTE.desk_beat(cid, name))


@app.post("/api/remote/desk/take")
def api_desk_take():
    data = request.get_json(silent=True) or {}
    cid = _desk_cid()
    if not cid:
        return jsonify({"error": "Нет окна."}), 400
    name = _desk_name_from(data)
    if cid != "pc":
        REMOTE.touch(cid, "desk", name)
    g.netlog_skip = True
    return jsonify(REMOTE.desk_take(cid, name))


@app.post("/api/remote/desk/leave")
def api_desk_leave():
    data = request.get_json(silent=True) or {}
    cid = _desk_cid() or str(data.get("cid") or "")[:80]
    REMOTE.desk_leave(cid)
    g.netlog_skip = True
    return jsonify({"ok": True})


@app.post("/api/remote/desk/path")
def api_desk_path():
    data = request.get_json(silent=True) or {}
    ext = str(data.get("ext") or ".fmaster").lower()
    if ext not in {".fmaster", ".csv", ".png", ".pdf"}:
        return jsonify({"error": "Такой файл сюда не записывается."}), 400
    path = _desk_unique(str(data.get("suggested") or "Отчёт"), ext)
    return jsonify({"path": path, "cancelled": False})


@app.post("/api/remote/desk/import")
def api_desk_import():
    data = request.get_json(silent=True) or {}
    raw = data.get("content")
    if not isinstance(raw, str) or not raw.strip():
        return jsonify({"error": "Пустой файл."}), 400
    if len(raw) > 15_000_000:
        return jsonify({"error": "Файл слишком большой."}), 400
    try:
        doc = normalize_document(json.loads(raw))
    except (json.JSONDecodeError, ValueError, TypeError):
        return jsonify({"error": "Это не файл отчёта FinMaster."}), 400
    path = _desk_unique(str(data.get("name") or doc.get("title") or "Отчёт"), ".fmaster")
    doc["modified_at"] = now_iso()
    storage.atomic_write(path, json.dumps(doc, ensure_ascii=False, indent=2))
    report_backup.ensure_id(doc, path)
    storage.add_recent(path, str(doc.get("title") or ""))
    if REMOTE.enabled:
        REMOTE.notify()
    g.netlog_text = "Браузер добавил отчёт на компьютер"
    g.netlog_level = "ok"
    g.netlog_key = "desk-import"
    try:
        return jsonify(_open_path(path))
    except (OSError, ValueError, FileNotFoundError) as exc:
        return jsonify({"error": str(exc)}), 400


@app.get("/api/console")
def api_console():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только в окне программы."}), 403
    view = str(request.args.get("view") or "net")
    since = request.args.get("since", type=int) or 0
    if view == "log":
        return jsonify(applog.since(since))
    if view in {"tg", "telegram"}:
        return jsonify(bridge.since("telegram", since))
    if view == "ngrok":
        return jsonify(bridge.since("ngrok", since))
    if view == "disk":
        return jsonify(disklog.since(since))
    if view == "edge":
        return jsonify(disklog.edge_since(since))
    if view == "perf-system":
        if not _is_local():
            return jsonify({"error": "Системная диагностика доступна только локально."}), 403
        return jsonify(disklog.performance_snapshot())
    return jsonify(netlog.since(since))


@app.post("/api/console/clear")
def api_console_clear():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    view = str((request.get_json(silent=True) or {}).get("view") or "net")
    if view == "log":
        return jsonify(applog.clear())
    if view in {"tg", "telegram"}:
        return jsonify(bridge.clear("telegram"))
    if view == "ngrok":
        return jsonify(bridge.clear("ngrok"))
    if view == "disk":
        return jsonify(disklog.clear())
    if view == "edge":
        return jsonify(disklog.edge_clear())
    if view == "perf":
        return jsonify(disklog.performance_clear())
    return jsonify(netlog.clear())


@app.get("/api/remote/log")
def api_remote_log():
    if not _is_local() and not _desk_reader():
        return jsonify({"error": "Только в окне программы."}), 403
    since = request.args.get("since", type=int) or 0
    return jsonify(netlog.since(since))


@app.post("/api/remote/log/clear")
def api_remote_log_clear():
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    return jsonify(netlog.clear())


@app.get("/api/remote/info")
def api_remote_info():
    if request.args.get("probe") == "1":
        settings = storage.remote_settings()
        if settings.get("ngrok") and settings.get("ngrok_token"):
            TUNNEL.probe(SERVER_PORT, wanted=True, timeout=2.5)
    snap = REMOTE.snapshot(with_doc=False)
    snap.update(_remote_public())
    snap["autosave"] = _autosave_on()
    return jsonify(snap)


@app.post("/api/remote/check")
def api_remote_check():
    """Явная проверка ngrok или Telegram: запрос в сервис и свежие индикаторы."""
    if not _is_local() and not _desk_editor():
        return jsonify({"error": "Только в окне программы."}), 403
    data = request.get_json(silent=True) or {}
    kind = str(data.get("kind") or "")
    settings = storage.remote_settings()
    if kind == "ngrok":
        if not settings.get("ngrok"):
            payload = _remote_public()
            payload["ok"] = True
            payload["check"] = "Туннель выключен."
            return jsonify(payload)
        if not settings.get("ngrok_token"):
            payload = _remote_public()
            payload["ok"] = False
            payload["check"] = "Токен ngrok не сохранён."
            return jsonify(payload)
        TUNNEL.probe(SERVER_PORT, wanted=True, force=True)
        payload = _remote_public()
        tunnel = payload.get("tunnel") or {}
        if settings.get("ngrok") and payload.get("public_url") and (payload.get("tunnel") or {}).get("online", True):
            text = "Туннель открыт. Связь с ngrok есть."
            ok = True
        elif not settings.get("ngrok"):
            text = "Туннель выключен. Токен сохранён."
            ok = True
        else:
            text = str(tunnel.get("error") or "Туннель сейчас не открыт.")
            ok = False
        payload["ok"] = ok
        payload["check"] = text
        g.netlog_text = text
        g.netlog_level = "ok" if ok else "err"
        g.netlog_key = "ngrok-check"
        return jsonify(payload)
    if kind == "telegram":
        token = str(data.get("token") or settings.get("telegram_bot_token") or "").strip()
        result = TELEGRAM.probe(token)
        payload = _remote_public()
        username = str(result.get("username") or "")
        who = f"@{username}" if username else "бот"
        if result.get("ok") and result.get("listening"):
            text = f"Связь есть: {who} слушает сообщения."
            ok = True
        elif result.get("ok"):
            text = f"Токен верный ({who}), но бот сейчас не слушает."
            ok = False
        else:
            text = str(result.get("error") or "Нет связи с Telegram.")
            ok = False
        payload["ok"] = ok
        payload["check"] = text
        g.netlog_text = text
        g.netlog_level = "ok" if ok else "err"
        g.netlog_key = "tg-check"
        return jsonify(payload)
    return jsonify({"error": "Нечего проверять."}), 400


@app.post("/api/remote/publish")
def api_remote_publish():
    """Компьютер отдаёт свежий документ подключённым телефонам."""
    if not REMOTE.enabled:
        return jsonify({"ok": False, "enabled": False})
    data = request.get_json(silent=True) or {}
    if not isinstance(data.get("document"), dict):
        return jsonify({"ok": True, "version": REMOTE.set_history(data.get("history"))})
    version = REMOTE.publish(
        data.get("document"),
        data.get("path") or "",
        "desktop",
        bool(data.get("dirty")),
        data.get("history"),
    )
    return jsonify({"ok": True, "version": version})


@app.get("/api/remote/pull")
def api_remote_pull():
    """Длинный опрос: ждём изменений документа с любой стороны."""
    if not REMOTE.enabled:
        return jsonify({"enabled": False, "version": REMOTE.version, "changed": False})
    since = request.args.get("since", type=int) or 0
    cid = request.args.get("cid") or ""
    kind = request.args.get("kind") or "mobile"
    if kind not in {"mobile", "bank", "desktop"}:
        kind = "mobile"
    name = request.args.get("name") or ""
    info = _device_info()
    name = name or str(info.get("name") or "")
    # Фоновый опрос из основного приложения ПК не является удалённым клиентом.
    # Браузерный интерфейс ПК регистрируется отдельно через _note_desk_client().
    if kind != "desktop":
        new_connection = REMOTE.touch(cid, kind, name)
        if kind in {"mobile", "bank"} and cid:
            _remember_client(cid, name, kind, record_history=new_connection)
    snap = REMOTE.wait(since)
    if "clients" not in snap:
        snap["clients"] = REMOTE.clients()
    snap["devices"] = storage.remote_settings().get("devices") or []
    snap["recent"] = _recent_payload()
    snap["library"] = storage.list_library_reports()
    snap["autosave"] = _autosave_on()
    snap["share_profiles"] = _share_profiles()
    snap["cal_hide_pause"] = _cal_hide_pause()
    return jsonify(snap)


@app.get("/api/remote/session")
def api_remote_session():
    """Стартовые данные мобильного клиента."""
    snap = REMOTE.snapshot(with_doc=True)
    snap["recent"] = _recent_payload()
    snap["library"] = storage.list_library_reports()
    snap["desktop_online"] = bool(REMOTE.clients("desktop"))
    snap["autosave"] = _autosave_on()
    snap["share_profiles"] = _share_profiles()
    snap["cal_hide_pause"] = _cal_hide_pause()
    cid = request.args.get("cid") or ""
    name = request.args.get("name") or ""
    kind = request.args.get("kind") or "mobile"
    if kind not in {"mobile", "bank"}:
        kind = "mobile"
    if cid:
        info = _device_info()
        name = name or str(info.get("name") or "")
        new_connection = REMOTE.touch(cid, kind, name)
        _remember_client(cid, name, kind, record_history=new_connection)
        g.netlog_text = (
            f"Хранилище открыло сессию: {name or cid[:8]}"
            if kind == "bank"
            else f"Телефон открыл сессию: {name or cid[:8]}"
        )
        g.netlog_level = "ok"
        g.netlog_key = f"sess-{cid}"
    return jsonify(snap)


@app.post("/api/remote/push")
def api_remote_push():
    """Телефон присылает изменённый документ."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия закрыта."}), 409
    data = request.get_json(silent=True) or {}
    document = data.get("document")
    if not isinstance(document, dict):
        return jsonify({"error": "Нет документа."}), 400
    cid = str(data.get("cid") or "mobile")
    kind = str(data.get("kind") or request.args.get("kind") or "mobile")
    if kind not in {"mobile", "bank"}:
        kind = "mobile"
    REMOTE.touch(cid, kind, str(data.get("name") or ""))
    version = REMOTE.publish(document, REMOTE.path, cid, True)
    return jsonify({"ok": True, "version": version})


@app.post("/api/remote/command")
def api_remote_command():
    """Телефон просит компьютер сохранить отчёт или открыть другой файл."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия закрыта."}), 409
    data = request.get_json(silent=True) or {}
    kind = str(data.get("type") or "")
    if kind not in {"save", "open", "new", "undo", "redo", "delete", "history_jump", "history_limit"}:
        return jsonify({"error": "Неизвестная команда."}), 400
    payload: dict[str, Any] = {}
    if kind == "open":
        path = str(data.get("path") or "")
        if not path or not os.path.exists(path):
            return jsonify({"error": "Файл не найден."}), 404
        payload["path"] = os.path.abspath(path)
    if kind == "history_jump":
        payload["id"] = str(data.get("id") or "")
    if kind == "history_limit":
        payload["limit"] = storage.set_history_limit(data.get("limit"))
    if kind == "delete":
        try:
            result = _delete_library_file(str(data.get("path") or ""))
        except FileNotFoundError as exc:
            return jsonify({"error": str(exc)}), 404
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        except OSError as exc:
            return jsonify({"error": f"Не удалось удалить файл: {exc}"}), 500
        return jsonify({**result, "version": REMOTE.version})
    if kind == "new":
        title = storage.safe_report_title(str(data.get("title") or "Новый отчёт"))
        path = storage.default_report_path(title)
        if os.path.exists(path):
            return (
                jsonify(
                    {
                        "error": "Файл с таким названием уже есть.",
                        "code": "exists",
                        "title": title,
                        "suggested": storage.suggest_report_title(title),
                    }
                ),
                409,
            )
        try:
            doc = empty_document(title)
            storage.atomic_write(path, json.dumps(doc, ensure_ascii=False, indent=2))
            storage.add_recent(path, title)
        except OSError as exc:
            return jsonify({"error": f"Не удалось сохранить отчёт: {exc}"}), 500
        version = REMOTE.issue_command("open", path=os.path.abspath(path))
        return jsonify({"ok": True, "version": version, "path": os.path.abspath(path), "title": title})
    version = REMOTE.issue_command(kind, **payload)
    return jsonify({"ok": True, "version": version})


@app.post("/api/remote/nav")
def api_remote_nav():
    """Телефон открыл экран или заказ — компьютер показывает то же самое."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия закрыта."}), 409
    data = request.get_json(silent=True) or {}
    view = str(data.get("view") or "")
    if view not in {"orders", "order", "stats", "files", "snapshot", "calendar"}:
        return jsonify({"error": "Неизвестный экран."}), 400
    version = REMOTE.set_nav(
        view,
        str(data.get("order_id") or ""),
        str(data.get("cid") or ""),
        period=str(data.get("period") or ""),
        order_filter=str(data.get("filter") or ""),
        status=str(data.get("status") or ""),
        line_id=str(data.get("line_id") or ""),
        cal_mode=str(data.get("cal_mode") or ""),
        cal_day=str(data.get("cal_day") or ""),
        cal_pick=str(data.get("cal_pick") or ""),
        cal_filter=str(data.get("cal_filter") or ""),
    )
    return jsonify({"ok": True, "version": version})


@app.post("/api/remote/cal-hide-pause")
def api_remote_cal_hide_pause():
    """Телефон переключает ту же кнопку «скрывать на паузе», что и календарь на компьютере."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия закрыта."}), 409
    data = request.get_json(silent=True) or {}
    enabled = bool(data.get("hide"))
    storage.set_ui_pref("cal_hide_pause", enabled)
    version = REMOTE.notify()
    g.netlog_text = "Паузы в календаре скрыты" if enabled else "Паузы в календаре видны"
    g.netlog_level = "ok"
    g.netlog_key = "cal-hide-pause"
    return jsonify({"ok": True, "cal_hide_pause": enabled, "version": version})


@app.post("/api/remote/autosave")
def api_remote_autosave():
    """Телефон включает или выключает автосохранение на компьютере."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия закрыта."}), 409
    data = request.get_json(silent=True) or {}
    enabled = bool(data.get("enabled"))
    storage.set_autosave(enabled)
    version = REMOTE.notify()
    g.netlog_text = "Автосохранение включено" if enabled else "Автосохранение выключено"
    g.netlog_level = "ok"
    g.netlog_key = "autosave"
    return jsonify({"ok": True, "autosave": enabled, "version": version})


@app.post("/api/remote/leave")
def api_remote_leave():
    data = request.get_json(silent=True) or {}
    REMOTE.drop(str(data.get("cid") or ""), str(data.get("kind") or "mobile"))
    return jsonify({"ok": True})


@app.post("/api/remote/snapshot-png")
def api_remote_snapshot_png():
    """Mini App не умеет сохранить blob в Загрузки — бот кладёт PNG в Telegram."""
    if not REMOTE.enabled:
        return jsonify({"error": "Сессия закрыта."}), 409
    data = request.get_json(silent=True) or {}
    raw = str(data.get("png") or "").strip()
    if raw.startswith("data:") and "," in raw:
        raw = raw.split(",", 1)[1]
    try:
        png = base64.b64decode(raw, validate=False)
    except (ValueError, TypeError):
        return jsonify({"error": "Не удалось прочитать картинку."}), 400
    if len(png) < 32 or png[:8] != b"\x89PNG\r\n\x1a\n":
        return jsonify({"error": "Это не PNG-снимок."}), 400
    if len(png) > 6 * 1024 * 1024:
        return jsonify({"error": "Снимок слишком большой для Telegram."}), 400
    mode = str(data.get("mode") or "share").strip().lower()
    if mode not in {"share", "save"}:
        mode = "share"
    try:
        user_id = int(data.get("user_id") or 0)
    except (TypeError, ValueError):
        user_id = 0
    try:
        result = TELEGRAM.deliver_webapp_snapshot(
            png,
            str(data.get("filename") or "finmaster-snapshot.png"),
            str(data.get("caption") or "Снимок заказа"),
            mode,
            user_id,
        )
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    g.netlog_text = "Mini App отправил снимок в Telegram"
    g.netlog_level = "ok"
    g.netlog_key = "snap-png"
    return jsonify(result)


def _window_is_fullscreen() -> bool:
    window = WINDOW
    native = getattr(window, "native", None) if window is not None else None
    if native is not None and hasattr(native, "is_fullscreen"):
        try:
            return bool(native.is_fullscreen)
        except Exception:
            pass
    return WINDOW_FULLSCREEN


@app.post("/api/window/fullscreen")
def api_window_fullscreen():
    global WINDOW_FULLSCREEN
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    window = WINDOW
    if window is None or not hasattr(window, "toggle_fullscreen"):
        return jsonify({"ok": False, "desktop": False, "fullscreen": False})
    current = _window_is_fullscreen()
    data = request.get_json(silent=True) or {}
    want = data.get("on")
    target = (not current) if want is None else bool(want)
    if target != current:
        try:
            window.toggle_fullscreen()
        except Exception as exc:
            return jsonify({"ok": False, "error": str(exc), "fullscreen": current}), 500
        WINDOW_FULLSCREEN = target
    return jsonify({"ok": True, "desktop": True, "fullscreen": _window_is_fullscreen()})


@app.get("/api/update")
def api_update_status():
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    from backend.setup import (
        _local_version,
        _remote_commit_count,
        format_program_version,
        installed_commit_count,
        installed_year,
        update_status,
    )

    payload = update_status(ROOT)
    count = installed_commit_count(ROOT)
    latest_count = _remote_commit_count(3)
    payload["year"] = installed_year(ROOT)
    payload["commit_count"] = count
    payload["program_version"] = format_program_version(count)
    payload["latest_program_version"] = format_program_version(latest_count)
    payload["build_date"] = _local_version(ROOT)
    return jsonify(payload)


@app.get("/api/license")
def api_program_license():
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    try:
        with open(os.path.join(ROOT, "LICENSE"), "r", encoding="utf-8") as license_file:
            return jsonify({"text": license_file.read()})
    except OSError:
        return jsonify({"error": "Текст лицензии недоступен."}), 404


@app.get("/api/update/log")
def api_update_log():
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    try:
        from backend.setup import update_log

        raw = request.args.get("page", "1")
        try:
            page = int(raw)
        except (TypeError, ValueError):
            page = 1
        return jsonify(update_log(ROOT, page))
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400


_ABOUT_LINKS = {
    "telegram": "https://t.me/Var_production",
    "github": "https://github.com/vladvarp/FinMaster",
}


@app.post("/api/open-link")
def api_open_link():
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    data = request.get_json(silent=True) or {}
    url = _ABOUT_LINKS.get(str(data.get("id") or ""))
    if not url:
        return jsonify({"error": "Неизвестная ссылка."}), 400
    webbrowser.open(url)
    return jsonify({"ok": True})


@app.post("/api/integrity")
def api_integrity():
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    try:
        from backend.setup import check_integrity

        data = request.get_json(silent=True) or {}
        return jsonify(check_integrity(ROOT, remember=bool(data.get("remember"))))
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400


@app.post("/api/update")
def api_update():
    if not _is_local():
        return jsonify({"error": "Только в окне программы."}), 403
    try:
        from backend.setup import launch_update_script

        launch_update_script(ROOT, os.getpid())
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400
    return api_quit()

@app.post("/api/ngrok/force-stop")
def api_ngrok_force_stop():
    if not _is_local():
        return jsonify({"error": "Только на этом компьютере."}), 403

    if os.name != "nt":
        return jsonify({"error": "Действие доступно только в Windows."}), 400

    bat_path = os.path.join(ROOT, "ngrok_stop.bat")

    if not os.path.isfile(bat_path):
        return jsonify({"error": "Файл ngrok_stop.bat не найден."}), 404

    try:
        os.startfile(bat_path)
    except OSError as exc:
        return jsonify({"error": f"Не удалось запустить батник: {exc}"}), 500

    return jsonify({"ok": True})

@app.post("/api/quit")
def api_quit():
    global FORCE_CLOSE, DIRTY, DICT_DIRTY
    FORCE_CLOSE = True
    DIRTY = False
    DICT_DIRTY = False
    _close_guide_window()
    REMOTE.stop()
    TUNNEL.stop()
    TELEGRAM.stop()
    window = WINDOW
    if window is not None:
        threading.Timer(0.05, window.destroy).start()
    return jsonify({"ok": True})


def _port_free(port: int) -> bool:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("0.0.0.0", port))
        except OSError:
            return False
    return True


def pick_port() -> int:
    import socket

    settings = storage.remote_settings()
    preferred = int(settings.get("port") or storage.DEFAULT_REMOTE_PORT)
    candidates = [preferred] + [p for p in range(storage.DEFAULT_REMOTE_PORT, storage.DEFAULT_REMOTE_PORT + 12) if p != preferred]
    for port in candidates:
        if _port_free(port):
            if port != settings.get("port"):
                storage.save_remote_settings(port=port)
            return port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("0.0.0.0", 0))
        port = int(sock.getsockname()[1])
    storage.save_remote_settings(port=port)
    return port


def run_server(port: int) -> None:
    # Слушаем всю локальную сеть, но чужие адреса пускает только guard_remote_clients.
    app.run(host="0.0.0.0", port=port, threaded=True, use_reloader=False)


def main(splash=None) -> None:
    global WINDOW, WINDOW_FULLSCREEN, FORCE_CLOSE, DIRTY, SERVER_PORT

    if sys.platform == "win32" and not owns_instance() and claim_or_handoff(requested_handoff()):
        if splash is not None:
            try:
                splash.close()
            except Exception:
                pass
        return

    def report(text: str, progress: float | None = None) -> None:
        if splash is not None:
            splash.step(text, progress)

    report("Чтение настроек…", 40)
    try:
        settings_pack.apply_pending_python()
    except Exception:
        pass
    cfg = storage.load_config()
    recent = cfg.get("recent") or []
    report(f"Недавних отчётов: {len(recent)}", 46)
    _ensure_library_watch()

    port = pick_port()
    SERVER_PORT = port
    report(f"Свободный порт {port}", 52)
    settings = storage.remote_settings()
    if settings.get("autostart"):
        report("Включаю доступ с телефона…", 56)
        REMOTE.start(settings["token"])
    url = f"http://127.0.0.1:{port}/"
    report("Запуск локального сервера…", 60)
    thread = threading.Thread(target=run_server, args=(port,), daemon=True)
    thread.start()

    ready = False
    for i in range(50):
        try:
            import urllib.request

            urllib.request.urlopen(url, timeout=0.2)
            ready = True
            break
        except Exception:
            # Soft climb 60→82 while waiting — display eases, so no hard jumps
            report("Ожидание ответа сервера…", min(60 + i * 0.45, 82))
            time.sleep(0.1)
    if ready:
        report("Сервер готов", 86)
    else:
        report("Сервер ещё поднимается…", 86)

    try:
        register_reports(ROOT)
    except Exception:
        pass
    try:
        dictionary.ensure()
    except Exception:
        pass
    try:
        publish_instance(port)
    except Exception:
        pass

    if settings.get("autostart") and settings.get("ngrok"):
        report("Подключение интернет-туннеля…", 90)
        threading.Thread(target=lambda: _ensure_tunnel(settings), daemon=True).start()
    if settings.get("telegram_bot_token"):
        report("Запуск Telegram-бота…", 92)
        threading.Thread(target=lambda: _start_telegram(settings), daemon=True).start()

    try:
        import webview
    except ImportError:
        if splash is not None:
            if hasattr(splash, "finish"):
                splash.finish(1.0)
            else:
                splash.close()
        print("pywebview не установлен — открываю системный браузер.")
        print("Для отдельного окна выполните: pip install -r requirements.txt")
        webbrowser.open(url)
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            return

    report("Открываю окно…", 96)
    WINDOW = webview.create_window(
        "FinMaster — учёт заказов",
        url,
        width=1440,
        height=920,
        min_size=(1180, 740),
        maximized=storage.window_maximized(),
        background_color="#0b1220",
        js_api=DesktopBridge(),
    )
    WINDOW_FULLSCREEN = False
    INTERFACE_SCALE_PENDING = max(25, min(200, int(storage.load_config().get('interface_scale', 100) or 100)))
    INTERFACE_SCALE_PREVIOUS = INTERFACE_SCALE_PENDING

    def remember_maximized(value: bool) -> None:
        try:
            storage.set_window_maximized(value)
        except Exception:
            pass

    def persist_window_state() -> None:
        try:
            native = getattr(WINDOW, "native", None)
            state = getattr(native, "WindowState", None) if native is not None else None
            if state is not None:
                remember_maximized(str(state) in ("Maximized", "2"))
                return
            if hasattr(WINDOW, "maximized"):
                remember_maximized(bool(WINDOW.maximized))
        except Exception:
            pass

    try:
        def pause_ui(paused: bool) -> None:
            window = WINDOW

            def run() -> None:
                try:
                    window.evaluate_js(f"window.finmasterPause&&window.finmasterPause({str(bool(paused)).lower()})")
                except Exception:
                    pass

            threading.Thread(target=run, daemon=True).start()

        WINDOW.events.maximized += lambda: remember_maximized(True)
        WINDOW.events.minimized += lambda: pause_ui(True)
        WINDOW.events.restored += lambda: (remember_maximized(False), pause_ui(False))
    except Exception:
        pass

    try:
        def restore_window_state() -> None:
            capture_hwnd(WINDOW)
            focus_window()
            if storage.window_maximized():
                try:
                    WINDOW.maximize()
                except Exception:
                    pass

        WINDOW.events.loaded += restore_window_state
        WINDOW.events.shown += lambda: _apply_native_interface_scale(INTERFACE_SCALE_PENDING)
    except Exception:
        pass

    def on_closing():
        persist_window_state()
        # Never call evaluate_js on this stack: WebView2 deadlocks the window.
        if FORCE_CLOSE or not (DIRTY or DICT_DIRTY):
            TUNNEL.stop()
            threading.Timer(0.05, _close_guide_window).start()
            return True

        window = WINDOW

        def ask():
            time.sleep(0.2)
            try:
                window.evaluate_js("window.__finmasterAskClose && window.__finmasterAskClose()")
            except Exception:
                try:
                    window.destroy()
                except Exception:
                    pass

        threading.Thread(target=ask, daemon=True).start()
        return False

    WINDOW.events.closing += on_closing
    WINDOW.events.closed += _destroy_map_window
    start_opts = {}
    if os.path.exists(ICON_PATH):
        start_opts["icon"] = ICON_PATH
    report("Открываю окно…", 100)
    if splash is not None:
        if hasattr(splash, "finish"):
            splash.finish(0.1)
        else:
            time.sleep(0.1)
            splash.close()
    webview.start(**start_opts)


if __name__ == "__main__":
    from backend.splash import Splash, hide_console

    hide_console()
    boot = Splash(os.path.join(FRONTEND, "favicon.png"))
    try:
        boot.step("Запуск FinMaster…", 8)
        sys.exit(main(boot) or 0)
    except Exception as exc:
        boot.fail(str(exc))
        sys.exit(1)
