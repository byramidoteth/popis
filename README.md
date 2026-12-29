# Popis

Stock-count page for the Balkan Group store in Kumanovo. Workers open a link on
their phones (iPhone and Samsung), scan or type a barcode, type the quantity,
and every record lands in one shared Google Sheet.

## Parts

- **The page** (`index.html`, `src/`): static, hosted on GitHub Pages. Albanian
  UI. Keeps the article list and a send queue on the phone, so counting goes on
  when the internet drops.
- **The script** (`apps-script/Code.gs`): Apps Script web app attached to the
  spreadsheet. The only thing that writes the popis sheet.
- **The workbook builder** (`tools/build_workbook.py`): turns the Collab article
  export into the spreadsheet (Artikujt, Popis, Gjendja, Shuma, Cilësimet).

Design: `docs/superpowers/specs/2026-12-29-popis-design.md`

## Where it runs

- Page: https://byramidoteth.github.io/popis/ (the `gh-pages` branch holds the built `dist/`).
- Spreadsheet: "Popis – Balkan Group" in the company Google account.
- Script: the Apps Script project "Popis" attached to that spreadsheet
  (Extensions → Apps Script), deployed as a web app, version 1.
- Access code: sheet "Cilësimet", cell B2. Change it there at any time.

To publish a change to the page: `npm run build`, then replace the contents of
the `gh-pages` branch with `dist/`. To publish a change to the script: paste
`apps-script/Code.gs` into the editor, then Deploy → Manage deployments →
edit → New version (the web address stays the same).

## Decisions already made

- Popis records live in their own sheet; the article list is read-only.
- Duplicate rule: an article whose code is another article's barcode is unused.
- Unknown barcode: pick the article by name, or save as "i ri".
- Scanner: the browser's own reader where it handles EAN-13, otherwise ZXing
  (WebAssembly) served from the page itself.
- No article data, export file or access code in this repository (`private/`
  is ignored).
- Brand: Balkan Group functional level. Navy #12233F, orange #F9632E as accent
  only, Geologica.

## Commands

```
npm install
npm test              # workbook tests, unit tests, browser tests
npm run dev           # local page + stand-in for the Google script on :8765
python3 -I tools/build_workbook.py private/artikli.xls --out private --pin 123456
```

## A new count next year

1. In the spreadsheet add a sheet, e.g. "Popis 2027", with the same header row.
2. In "Cilësimet" change "Fleta aktive" to that name.
3. In "Shuma" and "Gjendja" point the formulas at the new sheet.
4. If the article list changed, rebuild the workbook from a fresh Collab export.
