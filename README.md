<div align="center">

<img src="frontend/favicon.svg" width="72" height="72" alt="FinMaster">

# FinMaster

<img src="https://private-user-images.githubusercontent.com/47262595/766820651-ed3e6f1c-1ced-4af8-b6dc-789cfc284f5d.png?jwt=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJnaXRodWIuY29tIiwiYXVkIjoicmF3LmdpdGh1YnVzZXJjb250ZW50LmNvbSIsImtleSI6ImtleTUiLCJleHAiOjE3OTg2Nzg2ODYsIm5iZiI6MTc5ODY3ODM4NiwicGF0aCI6Ii80NzI2MjU5NS83NjY4MjA2NTEtZWQzZTZmMWMtMWNlZC00YWY4LWI2ZGMtNzg5Y2ZjMjg0ZjVkLnBuZz9YLUFtei1BbGdvcml0aG09QVdTNC1ITUFDLVNIQTI1NiZYLUFtei1DcmVkZW50aWFsPUFLSUFWQ09EWUxTQTUzUFFLNFpBJTJGMjAyNjEyMzElMkZ1cy1lYXN0LTElMkZzMyUyRmF3czRfcmVxdWVzdCZYLUFtei1EYXRlPTIwMjYxMjMxVDAwNTMwNlomWC1BbXotRXhwaXJlcz0zMDAmWC1BbXotU2lnbmF0dXJlPWY2Y2EwZDYyODBlMmI0NDVkODM5MTU2ZDZlNTYwNTVmMTU5OTBmOTk2NDJjZjliN2ZiZTMzMTk3ZmRlYTAzNDEmWC1BbXotU2lnbmVkSGVhZGVycz1ob3N0JnJlc3BvbnNlLWNvbnRlbnQtdHlwZT1pbWFnZSUyRnBuZyJ9.vurP3c5oGHWbknizjT24IMYM9QamttlWyNin7c2wOJE" alt="FinMaster">

### Локальная финансовая система для заказов, денежных потоков и производственного планирования

**Единая модель данных, граф расчётов и аналитика поверх рабочего процесса.**

<div align="center">

<a href="https://github.com/vladvarp/FinMaster/releases/download/FinMaster/FinMaster.exe">
  <img src="https://img.shields.io/badge/⬇%20Скачать%20FinMaster-Windows%20%7C%20EXE-00C9A7?style=for-the-badge&logo=windows&logoColor=white" alt="Скачать FinMaster">
</a>

</div>

<p>
  <a href="https://vladvarp.github.io/FinMaster/#about"><strong>Технический FAQ</strong></a> ·
  <a href="https://github.com/vladvarp/FinMaster/releases">Релизы</a> ·
  <a href="https://github.com/vladvarp/FinMaster/issues">Обсуждения и ошибки</a> ·
  <a href="https://t.me/Var_production">Связь с разработчиком</a>
</p>

![Platform](https://img.shields.io/badge/platform-Windows-0B6E99?style=for-the-badge&logo=windows)
![Python](https://img.shields.io/badge/Python-3.12%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-API-111111?style=for-the-badge&logo=flask)
![WebView2](https://img.shields.io/badge/UI-WebView2-0078D4?style=for-the-badge&logo=microsoftedge)
![License](https://img.shields.io/badge/license-GPL--3.0-6A5ACD?style=for-the-badge)

</div>

---

## О проекте

FinMaster — настольное приложение для управления заказами и финансовой картиной небольшой мастерской или студии. Локальный Python/Flask backend обслуживает веб-интерфейс в отдельном окне WebView2; интерфейс и сервер работают с одним документом, а дополнительные экраны позволяют подключаться с телефона или браузера.

| Контур | Возможности |
| --- | --- |
| **Операции** | Заказы, позиции, статусы, сроки, заказчики, справочники |
| **Финансы** | Оплаты, задолженность, касса, налоги и затраты |
| **Аналитика** | Дашборд, динамика периодов, прогноз поступлений и затрат |
| **Планирование** | Календарь работ, платёжный календарь, таймлайн |
| **Расчётная модель** | Нодовый калькулятор, маршрутизация значений между ячейками, планировки |
| **Визуализация** | Презентации из блоков, графики, облако заказов, снимки для клиента |
| **Удалённый контур** | Мобильный интерфейс, браузерный доступ, Telegram Mini App и бот |
| **Надёжность данных** | Автосохранение, история изменений, резервные копии, восстановление и проверка целостности |

## Технический профиль

<div align="center">

| | |
|:--|--:|
| Backend | Python · Flask |
| Desktop shell | pywebview · WebView2 |
| Frontend | HTML · CSS · JavaScript |
| Документ | JSON в контейнере `.fmaster` |
| Конфигурация | `%APPDATA%\\FinMaster\\config.json` |
| Платформа | Windows |
| Лицензия | GNU GPL v3 |

</div>

### Архитектура

```mermaid
flowchart TB
    subgraph Clients["Клиентские интерфейсы"]
        Desktop["Настольное приложение · WebView2"]
        Mobile["Мобильный интерфейс · смартфон"]
        Browser["Браузерный интерфейс · /desk"]
        Telegram["Telegram · бот и Mini App"]
    end

    subgraph Runtime["Локальная среда выполнения"]
        Shell["FinMaster.exe · загрузчик"]
        Python["Среда Python"]
        Flask["Приложение Flask"]
        API["HTTP API · проверка сессий и токенов"]
    end

    subgraph Core["Ядро приложения"]
        Document["Модель документа · .fmaster"]
        Finance["Финансы и нормализация данных"]
        Remote["Удалённые сессии и синхронизация"]
        Storage["Хранилище · резервные копии · история"]
        Modules["Модули интерфейса"]
    end

    subgraph Persistence["Локальное хранение"]
        Reports["Файлы отчётов"]
        Config["config.json · настройки"]
        Secrets["secrets.bin · секреты"]
        Backups["История резервных копий"]
    end

    Desktop --> Flask
    Mobile --> API
    Browser --> API
    Telegram --> Remote
    Shell --> Python --> Flask
    Flask --> API
    API --> Document
    API --> Finance
    API --> Remote
    API --> Storage
    Desktop --> Modules
    Document --> Reports
    Storage --> Config
    Storage --> Secrets
    Storage --> Backups
```

> FinMaster не требует внешнего облачного сервера для обычной локальной работы: данные отчёта сохраняются на компьютере пользователя. Внешние каналы доступа включаются отдельно и используют механизмы сессий/токенов.

## Технический FAQ и документация

Руководство по интерфейсу вынесено в отдельную справочную систему. README описывает проект и его устройство; ответы на вопросы по настройкам, поведению модулей и рабочим сценариям находятся здесь:

<div align="center">

<a href="https://vladvarp.github.io/FinMaster/#about"><img src="https://img.shields.io/badge/FinMaster-Technical_FAQ-0F766E?style=for-the-badge&logo=readthedocs&logoColor=white" alt="Открыть технический FAQ"></a>

**[Открыть FAQ →](https://vladvarp.github.io/FinMaster/#about)**

</div>

## Репозиторий

<details>
<summary><strong>Backend · Python</strong></summary>

| Модуль | Зона ответственности |
| --- | --- |
| `app.py` | Flask, API, запуск окна pywebview, порт и интеграция |
| `backend/document.py` | Модель отчёта, значения по умолчанию, нормализация |
| `backend/finance.py` | Финансовые суммы и расчётная логика |
| `backend/storage.py` | Конфигурация, папка отчётов, корзина, атомарная запись |
| `backend/backup.py` | Резервные копии и восстановление |
| `backend/remote.py` | Сессии телефона, синхронизация, команды и навигация |
| `backend/tunnel.py` | Управление ngrok-туннелем |
| `backend/telegram.py` | Telegram Bot и Mini App-интеграция |
| `backend/setup.py` | Установка, обновление и проверка файлов приложения |
| `backend/secrets.py` | Работа с секретами и токенами |

</details>

<details>
<summary><strong>Frontend · HTML / CSS / JavaScript</strong></summary>

| Каталог / файл | Назначение |
| --- | --- |
| `frontend/index.html` | Desktop-интерфейс |
| `frontend/mobile.html` | Мобильный интерфейс |
| `frontend/bank.html` | Мобильное хранилище |
| `frontend/app/` | Логика desktop-разделов, разбитая на последовательные bundle-файлы |
| `frontend/mobile/` | Логика мобильного интерфейса |
| `frontend/modules/` | Графики, облако заказов, презентация, PDF, хранилище, календарь и калькулятор |
| `frontend/modules/calc/` | Нодовый калькулятор и планировщик |
| `frontend/styles/` | Стили интерфейса |

</details>

<details>
<summary><strong>Runtime · установка и запуск</strong></summary>

| Файл | Назначение |
| --- | --- |
| `FinMaster.exe` | Bootstrap: установка/обновление и запуск без консоли |
| `starter.py` | Исходник bootstrap-приложения |
| `launch.py` | Проверка окружения и запуск приложения |
| `run.vbs` / `launch.vbs` | Запуск через pythonw без консольного окна |
| `update.vbs` | Обновление после завершения приложения |
| `uninstall.vbs` | Удаление с выбором состава очистки |
| `requirements.txt` | Python-зависимости |
| `build/FinMaster.spec` | Конфигурация PyInstaller |

</details>

## Запуск из исходников

Требуется Python и Windows-окружение, поддерживающее pywebview/WebView2.

```powershell
python -m pip install -r requirements.txt
python launch.py
```

Для запуска Flask-приложения с диагностической консолью:

```powershell
$env:FINMASTER_CONSOLE = "1"
python launch.py
```

## Сборка bootstrap EXE

```powershell
py -m PyInstaller --noconfirm build/FinMaster.spec
```

Результат сборки — `dist/FinMaster.exe`. Сам интерфейс и Python backend остаются исходными файлами и не упаковываются в этот EXE: bootstrap отвечает за запуск, установку и обновление.

## API и модель данных

- HTTP API реализован во Flask и обслуживает desktop, мобильный клиент и браузерный режим.
- Основной рабочий документ — `.fmaster`, JSON-структура с заказами, позициями, справочниками, заказчиками и состоянием отдельных модулей.
- Пользовательские настройки приложения отделены от документа и хранятся в `config.json`.
- Секреты и токены удалённого доступа вынесены в отдельное хранилище.
- Сохранение документа, резервное копирование и история изменений реализованы локально.

<details>
<summary><strong>Основные HTTP endpoints</strong></summary>

| Endpoint | Назначение |
| --- | --- |
| `GET /` | Desktop UI |
| `GET /m` | Mobile UI |
| `GET /desk` | Browser desktop interface |
| `GET /api/bootstrap` | Инициализация клиента |
| `POST /api/dirty` · `/api/autosave` · `/api/theme` | Состояние документа и настройки |
| `POST /api/ui-pref` | Сохранение UI-предпочтений |
| `POST /api/dialog/open` · `/api/dialog/save` | Системные диалоги файлов |
| `POST /api/write` · `/api/write-text` · `/api/write-bytes` | Запись файлов |
| `GET /api/library` | Локальная библиотека отчётов |
| `POST /api/remote/start` · `/api/remote/stop` | Управление удалённым доступом |
| `GET /api/remote/info` | Состояние сессий и подключений |
| `POST /api/remote/command` · `/api/remote/nav` | Команды и синхронизация навигации |

</details>

## Принципы и ограничения

- **Local-first:** рабочие отчёты находятся на компьютере пользователя.
- **Разделение данных и настроек:** документ не смешивается с глобальной конфигурацией приложения.
- **Один runtime — несколько клиентов:** desktop и удалённые интерфейсы работают через локальный backend.
- **Без скрытого облачного хранения:** внешний доступ, Telegram и ngrok — дополнительные подключаемые механизмы.
- **Windows-first:** приложение разработано для Windows; другие ОС не являются проверенной платформой.

## Лицензия

Проект распространяется под **GNU General Public License v3**. Полный текст: [LICENSE](LICENSE).

<div align="center">

<sub>V.Ar Production · FinMaster · [GitHub](https://github.com/vladvarp/FinMaster) · [Telegram](https://t.me/Var_production)</sub>

</div>
