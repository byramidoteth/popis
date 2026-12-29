# Popis — design

Approved by the owner on 2026-12-29, with his answers to the seven proposals
folded in below.

## Intent and why

Balkan Group's store in Kumanovo does a full stock count (popis) once a year.
The count has to establish the actual stock: for every article, how many are
physically on the shelf, and which articles are not there at all.

Several people count at the same time with their own phones (iPhone and
Samsung), and someone watches and corrects on a PC.

## Goals

- A worker scans a barcode with the phone camera (or types it), sees the
  article name, types the quantity and an optional note, taps Next, sees
  "U ruajt me sukses", and the form is empty again.
- A second tab lists everything registered so far, by everyone.
- All records land in one shared table that the PC sees live and that
  downloads as Excel.
- The Collab article list is the reference database. After the count, one
  sheet says for every article how many were counted; 0 means not in stock.

## Non-goals

- No prices, no stock values, no comparison with the accounting program's quantities.
- No writing back to Collab.
- No editing or deleting records from the phone in this version. Corrections
  are made in the sheet on the PC.
- No native app, no app store.

## Anti-goals

- A record that looks saved on the phone but never reaches the sheet.
- The same record landing twice in the sheet.
- The app changing the article database.
- Barcodes or codes turning into numbers (lost leading zeros, 1.23E+12).

## Constraints

- Works in Safari on iPhone and in Chrome / Samsung Internet on Samsung.
- Used once a year, so nothing to install and nothing that expires.
- The store's internet can drop; counting must not stop because of it.
- UI language: Albanian. Article names stay as exported (Macedonian, Cyrillic).
- The page's code is public (GitHub Pages); article data must never be in the
  repository.

## Approaches

1. **Page with a link + Google Sheets (chosen).** A static web page opened by
   link on every phone; records go to a Google Sheet in the owner's Drive through a
   small Apps Script web app. PC sees the sheet live; File → Download gives
   Excel. Free, permanent, nothing to install. Needs internet to sync.
2. **Android app (APK) + cloud database.** Faster scanner and full offline,
   but must be installed on every phone and excludes iPhones. Too much for a
   once-a-year job. Rejected by the iPhone requirement.
3. **Everything inside Apps Script (page served by Google too).** One fewer
   moving part, but the page then runs inside Google's iframe, where camera
   access is fragile (reports of it breaking in late 2026) and nothing can be
   cached for offline. Rejected.

the owner picked 1 ("faqe me link").

## What the owner decided

- Popis records live in a new sheet, separate from the article list and from
  the store workbook. More sheets may be added as needed.
- Duplicate rule: if a barcode listed on article B is the code (Шифра) of
  another article A, B is the real article and A stays unused.
- The 66 barcodes that exist only on unused articles are **not** moved to the
  main article.
- A barcode that is not in the database: the worker types the name and the row
  is marked "i ri"; the database is not touched.
- Articles without a barcode are found by name or code.
- Who registered and when: yes, as long as it costs nothing extra.
- The two "Тест" articles are removed.
- Source list: the Collab export of 2026-12-05, no new articles since.

## My calls (not asked, stated to the owner at handover)

- Hosting on GitHub Pages; Apps Script as the bridge to the sheet.
- A shared access code (PIN) typed once per phone, because the page and the
  script URL are public.
- Records are saved on the phone first and sent in the background; the header
  shows how many are still waiting.
- Each phone asks once for the worker's name.

## Data

Source: `Artikli_….xls`, 4,383 articles. After removing the 2 test articles:
4,381. By the duplicate rule 192 are unused, 4,189 active.

Lookup keys of an active article: its code plus every barcode in its
Баркодови cell (split on `,` and `;`). Keys are compared trimmed and
case-insensitively. No key points to two active articles.

## The spreadsheet

One Google Sheets file, "Popis – Balkan Group".

**Artikujt** (database, read by the app, never written by it)
`Shifra | Emri | Njësia | Barkodet | Statusi | Shifra kryesore`
All 4,381 articles. Statusi is `Aktiv` or `I papërdorur`; for unused ones
Shifra kryesore names the article that replaces it.

**Popis 2026** (written by the app)
`Nr. | Barkodi | Emri | Sasia | Shënim | Shifra | Njësia | I ri | Kush | Koha | ID`
The first five columns are exactly what the owner asked for. Shifra is the
article code for matched rows and empty for "i ri" rows. I ri is `PO` or
empty. Koha is `dd.MM.yyyy HH:mm:ss` in Europe/Skopje. ID is the phone's
record id, used to refuse duplicates.

**Gjendja** (formulas)
`Shifra | Emri | Njësia | Sasia e numëruar | Statusi`
One row per active article. Sasia = sum of Sasia in Popis 2026 where Shifra
matches. Statusi = `Ka` if > 0, else `S'ka`. A small summary block to the
right: articles counted, articles with 0, rows marked "i ri".

**Cilësimet**
`Fleta aktive | Popis 2026` and `Kodi i hyrjes | <PIN>`. Next year: add a
sheet "Popis 2027" and change the first setting.

All code and barcode columns are plain text.

## The script (Apps Script web app)

Executes as the owner, open to anyone, answers only `POST` with a JSON body sent
as `text/plain`. Every action needs the PIN.

- `ping` → `{ok, sheet}`
- `articles` → `{ok, articles: [[code, name, unit, [barcodes…]], …]}` (active only)
- `add {entries: [{id, barcode, code, name, unit, qty, note, isNew, who}]}`
  → `{ok, results: [{id, nr}]}`; under a script lock; an id already in the
  sheet returns its existing nr and writes nothing.
- `entries {after}` → `{ok, total, rows}` with rows after position `after`.

Errors: `{ok:false, error}` with `bad_pin`, `bad_request`, `busy`, `server`.

## The page

First run: name and access code. Then two tabs.

**Regjistro.** Barkodi (text field + camera button), Emri, Sasia, Shënim,
Next. Scanning or typing a known barcode fills Emri and shows the unit, focus
jumps to Sasia. Unknown barcode: a notice, Emri becomes required, row is saved
as "i ri". Typing in Emri with no barcode searches the database by name or
code and offers matches. Next saves, shows "U ruajt me sukses", clears the
form and returns focus to Barkodi.

**Lista.** Everything registered, newest first, with a search box; records
still waiting to be sent are marked. Refreshes while open.

Header: the worker's name, online/offline, number waiting.

Scanner: the browser's own BarcodeDetector where it supports EAN-13 (Chrome,
Samsung Internet), otherwise ZXing compiled to WebAssembly, served from the
page itself. A 12-digit UPC-A and the same code with a leading 0 are treated
as the same barcode.

## Left to the builder

Visual design within the Balkan Group palette, exact wording of notices,
file layout, test tooling.
