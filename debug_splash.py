"""Standalone preview of all splash-screen mode labels.

Run from the repository root:
    python debug_splash.py

The preview cycles through the normal build year and every operational mode.
Each label is shown for three seconds in the exact year position.
"""

from __future__ import annotations

import time

from backend.splash import Splash


PREVIEW_MODES = (
    ("", "Год сборки (обычное состояние)"),
    ("Testing", "Запуск из Git-репозитория"),
    ("Update", "Обновление программы"),
    ("Recovery", "Восстановление файлов"),
    ("Downloading", "Загрузка полного пакета"),
)
SECONDS_PER_MODE = 3.0


def main() -> None:
    splash = Splash()
    if splash._headless:
        raise RuntimeError("Для предпросмотра заставки требуется графическая среда Windows.")

    try:
        for mode, description in PREVIEW_MODES:
            splash.set_mode(mode)
            splash.step(description)
            deadline = time.perf_counter() + SECONDS_PER_MODE
            while not splash._closed and time.perf_counter() < deadline:
                splash.pump()
                time.sleep(0.02)
            if splash._closed:
                break
    finally:
        splash.close()


if __name__ == "__main__":
    main()
