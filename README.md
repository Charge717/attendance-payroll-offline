# 出勤薪資管理系統 · Attendance Payroll Offline

Offline-first attendance and payroll software with a tested Taiwan payroll preset, configurable rules, and multilingual documentation.

離線優先的出勤薪資工具，內建已測試的台灣薪資規則預設，並提供公司規則調整與多語文件的擴充空間。

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Built with HTML](https://img.shields.io/badge/built%20with-HTML%20only-orange.svg)](src/index.html)
[![No Server](https://img.shields.io/badge/server-not%20required-brightgreen.svg)](#quick-start)
[![Offline First](https://img.shields.io/badge/offline-first-lightblue.svg)](#privacy-and-data)
[![Taiwan Preset](https://img.shields.io/badge/payroll%20preset-Taiwan%202026-red.svg)](#scope)
[![Online demo: v2.3.0](https://img.shields.io/badge/version-v2.3.0-informational.svg)](https://charge717.github.io/attendance-payroll-offline/)

<p align="center">
  <a href="https://github.com/Charge717/attendance-payroll-offline/releases/latest"><strong>下載最新離線版 / Download latest offline release</strong></a>
  ·
  <a href="https://charge717.github.io/attendance-payroll-offline/"><strong>線上示範 / Online demo (v2.3.0)</strong></a>
  ·
  <a href="docs/README.zh-TW.md">中文說明</a>
  ·
  <a href="docs/README.en.md">English overview</a>
</p>

> The app runs in your browser. Payroll data is stored locally by default and is not uploaded to any server.

## 版本資訊 / Releases

**最新離線版 / Latest offline release: [v2.4.1](https://github.com/Charge717/attendance-payroll-offline/releases/tag/v2.4.1)**

線上示範仍為 v2.3.0。以下新版功能請下載 ZIP 使用。 / The online demo remains on v2.3.0. Download the ZIP to use the newer features below.

### 繁體中文

- **[v2.4.0｜2027 台灣勞健保與資料移轉](https://github.com/Charge717/attendance-payroll-offline/releases/tag/v2.4.0)**：以獨立工作區接收 v2.3 JSON 副本，不覆寫舊資料或已鎖定月結。保險規則依結算月份和險別管理，支援從 Excel 貼上與預覽。內建已核對的一般全時、全月勞保＋就保及雇主勞退表；健保須使用已核對的資料或按月覆寫。
- **[v2.4.1｜本機備份提醒與資料保護](https://github.com/Charge717/attendance-payroll-offline/releases/tag/v2.4.1)**：預設每 7 天提醒，可改成 15 天、30 天或停用；月結鎖定可另提醒。JSON 下載後需確認檔案存好。讀取異常時停止寫入，不自動上傳或刪除備份。

### English

- **[v2.4.0 — Taiwan 2027 insurance and migration](https://github.com/Charge717/attendance-payroll-offline/releases/tag/v2.4.0):** Import a copy of your v2.3 JSON backup into a separate workspace without overwriting the old data or locked settlements. Manage effective-month tables by insurance type, with Excel paste and preview. Verified full-month labor/employment and employer pension tables are included; health insurance requires verified input or a monthly override.
- **[v2.4.1 — Local backup reminders and data protection](https://github.com/Charge717/attendance-payroll-offline/releases/tag/v2.4.1):** Choose reminders every 7, 15, or 30 days, or turn them off. Month-end reminders are separate. Confirm that your JSON download was saved; the app blocks writes if it cannot safely read the workspace. It does not upload or delete backups automatically.

**操作指南 / Guides:** [繁中圖解移轉 PDF / Illustrated migration guide](https://github.com/Charge717/attendance-payroll-offline/blob/v2.4.1/docs/v2.4-migration-guide.zh-TW.pdf) · [本機備份與還原 / Backup and recovery guide (Traditional Chinese)](https://github.com/Charge717/attendance-payroll-offline/blob/v2.4.1/docs/v2.4.1-local-recovery.zh-TW.md)

![操作演示（v2.3 示範畫面）](docs/demo.gif)

## Scope

The interface is currently in Traditional Chinese, with Traditional Chinese and English documentation. The built-in payroll preset is Taiwan-focused.

- The maintained preset is for Taiwan attendance and payroll workflows.
- Users outside Taiwan should treat the Taiwan preset as a reference implementation.
- Other jurisdictions require local review and Company Rules configuration.
- This project is not legal, tax, HR, or payroll compliance advice.

That boundary is intentional: translation can be community-driven, but payroll rules must stay explicit, testable, and jurisdiction-aware.

## Why This Project Exists

Small teams often need a transparent payroll tool that does not require a SaaS subscription, backend server, or external database. This project keeps the app portable as a single HTML file while preserving regression tests for sensitive payroll calculations.

| Need | This Project |
|---|---|
| Install | Open a single HTML file in a browser |
| Data storage | Local browser storage and user-controlled backups |
| Default rules | Tested Taiwan payroll preset |
| Customization | Company Rules tab, manual payroll adjustments, and future preset path |
| Privacy | No server upload by default |
| Reviewability | Open source code, tests, and documentation |

## Features

### Attendance and Employees

- Monthly and hourly employee records
- Attendance records with tardiness, early leave, and normal work hour calculation
- Lunch break handling that avoids double-counting absence
- Leave and attendance interaction for half-day leave scenarios
- Missing attendance warnings

### Payroll

- Monthly settlement workflow
- Taiwan labor insurance, national health insurance, and pension reference-table support
- Overtime, leave deduction, fixed allowance, meal allowance, and manual adjustment handling
- Printable payslips and `.xlsx` export
- Regression tests for payroll edge cases

### Company Rules

- Configurable standard start/end time and unpaid lunch break
- Configurable weekday overtime start, rest-day paid window, and overtime multipliers
- Configurable leave deduction percentages and default holiday handling mode
- Legacy backups automatically receive the maintained `tw-2026` defaults

### Data Safety

- Local-first storage
- JSON backup and restore
- Demo data for safe public testing
- Privacy audit script to reduce accidental payroll-data commits

### Saved Monthly Settlements (v2.3)

- Save and lock payroll results; reports, payslips and spreadsheets use the saved results.
- Reopen with a required reason and retain every saved revision.
- Schedule company rules by effective month, preserving earlier rules.
- Validate and preview JSON restores; retain the pre-import data for recovery.
- See [v2.3 workflow and limitations](docs/v2.3-workflow.md).

The current app interface is Traditional Chinese. English documentation remains available; the legacy i18n audit currently skips translation checks because the app has no translation runtime.

## Quick Start

1. Download the ZIP from the [latest release](https://github.com/Charge717/attendance-payroll-offline/releases/latest), extract it, and open `index.html` in a modern browser. / 從[最新版](https://github.com/Charge717/attendance-payroll-offline/releases/latest)下載 ZIP，解壓後開啟 `index.html`。
2. If upgrading, export a JSON backup in your old version first and keep that HTML file. Use the illustrated guide above before importing. / 升級前請先用舊版匯出 JSON 並保留舊版 HTML；匯入前請參考上方圖解手冊。
3. To explore without upgrading, try the [v2.3.0 hosted demo](https://charge717.github.io/attendance-payroll-offline/) with fictional data only. / 若只想試玩，可使用 [v2.3.0 線上示範](https://charge717.github.io/attendance-payroll-offline/)，請勿輸入正式薪資資料。

## Development

```bash
# Payroll regression tests
node --test tests/payroll-calculation.test.js

# Privacy scan before pushing
npm run privacy:audit

# i18n compatibility audit
npm run i18n:audit
```

## Project Structure

```text
attendance-payroll-offline/
├── src/
│   └── index.html
├── docs/
│   ├── README.zh-TW.md
│   ├── README.en.md
│   ├── glossary.zh-TW-en.md
│   ├── rule-presets.md
│   ├── manual.zh-TW.html
│   ├── manual.zh-TW.pdf
│   ├── manual.en.md
│   ├── spec.zh-TW.md
│   └── architecture.md
├── tests/
│   └── payroll-calculation.test.js
├── scripts/
│   ├── privacy-audit.js
│   └── i18n-audit.js
├── CHANGELOG.md
└── CONTRIBUTING.md
```

## Documentation

| Document | Link |
|---|---|
| 中文專案說明 | [docs/README.zh-TW.md](docs/README.zh-TW.md) |
| English overview | [docs/README.en.md](docs/README.en.md) |
| Jurisdiction and rule preset policy | [docs/rule-presets.md](docs/rule-presets.md) |
| Rule preset schema draft | [docs/rule-preset-schema.md](docs/rule-preset-schema.md) |
| Bilingual glossary | [docs/glossary.zh-TW-en.md](docs/glossary.zh-TW-en.md) |
| Traditional Chinese manual | [docs/manual.zh-TW.html](docs/manual.zh-TW.html) |
| Printable manual PDF | [docs/manual.zh-TW.pdf](docs/manual.zh-TW.pdf) |
| English manual | [docs/manual.en.md](docs/manual.en.md) |
| System specification | [docs/spec.zh-TW.md](docs/spec.zh-TW.md) |
| Architecture notes | [docs/architecture.md](docs/architecture.md) |
| Internationalization notes | [docs/i18n.md](docs/i18n.md) |

## Privacy and Data

This is an offline-first tool. Employee and payroll records stay in local browser storage unless the user explicitly exports or shares them.

Always export JSON backups before changing browsers, clearing browser data, or moving to another computer.

## Contributing

Contributions are welcome, especially:

- UI translation and copy editing
- Documentation improvements
- Accessibility improvements
- Test cases for payroll edge cases
- Clear, sourced proposals for future rule presets

Payroll-rule changes must include tests and documentation. Do not imply that the Taiwan payroll preset applies globally. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT License](LICENSE). You may use, modify, and distribute this project, including for commercial use.
