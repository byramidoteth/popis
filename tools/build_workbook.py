"""Turn the Collab article export into the popis workbook.

Usage: python3 -I tools/build_workbook.py <export.xls> --out private --pin 123456
"""
import argparse
import json
import os
import re
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

ACTIVE = "Aktiv"
UNUSED = "I papërdorur"
POPIS_HEADER = ["Nr.", "Barkodi", "Emri", "Sasia", "Shënim", "Shifra", "Njësia", "I ri", "Kush", "Koha", "ID"]
ARTICLES_HEADER = ["Shifra", "Emri", "Njësia", "Barkodet", "Statusi", "Shifra kryesore"]
GJENDJA_HEADER = ["Shifra", "Emri", "Njësia", "Sasia e numëruar", "Statusi"]
PREFORMATTED_ROWS = 5000
TEST_ARTICLES = {("10001", "Тест продукт"), ("90001", "Тест услуга")}

def _key(value):
    return str(value).strip().upper()


def split_barcodes(cell):
    parts = re.split(r",\s+|;\s*", str(cell or ""))
    out = []
    for part in (p.strip() for p in parts):
        if part and part not in out:
            out.append(part)
    return out


def _cell_text(cell):
    value = cell.value
    if isinstance(value, float):
        return str(int(value)) if value == int(value) else repr(value)
    return str(value).strip()


def load_rows(xls_path):
    import xlrd

    sheet = xlrd.open_workbook(xls_path).sheet_by_index(0)
    header_row = next(r for r in range(sheet.nrows) if "Шифра" in [str(c.value).strip() for c in sheet.row(r)])
    header = [str(c.value).strip() for c in sheet.row(header_row)]
    col = {name: header.index(name) for name in ("Шифра", "Опис", "Единица мерка", "Баркодови")}
    rows = []
    for r in range(header_row + 1, sheet.nrows):
        code = _cell_text(sheet.cell(r, col["Шифра"]))
        name = _cell_text(sheet.cell(r, col["Опис"]))
        if not code or not name or (code, name) in TEST_ARTICLES:
            continue
        rows.append({
            "code": code,
            "name": name,
            "unit": _cell_text(sheet.cell(r, col["Единица мерка"])),
            "barcodes": split_barcodes(_cell_text(sheet.cell(r, col["Баркодови"]))),
        })
    return rows


def apply_rule(rows):
    """An article whose code is listed as a barcode of another article is unused."""
    holders = {}
    for i, row in enumerate(rows):
        for barcode in row["barcodes"]:
            holders.setdefault(_key(barcode), []).append(i)
    out = []
    for i, row in enumerate(rows):
        others = [j for j in holders.get(_key(row["code"]), []) if j != i]
        out.append({
            **row,
            "barcodes": list(row["barcodes"]),
            "status": UNUSED if others else ACTIVE,
            "main_code": rows[others[0]]["code"] if others else "",
        })
    return out


def lookup_keys(row):
    keys = [_key(row["code"])]
    for barcode in row["barcodes"]:
        if _key(barcode) not in keys:
            keys.append(_key(barcode))
    return keys


def validate(rows):
    seen = {}
    for row in rows:
        if not row["code"] or not row["name"]:
            raise ValueError("article without code or name: %r" % (row,))
        if row["status"] != ACTIVE:
            continue
        if re.search(r"[*?~]", row["code"]):
            raise ValueError("wildcard character in code %r" % row["code"])
        for key in lookup_keys(row):
            if key in seen and seen[key] != row["code"]:
                raise ValueError("key %s points to two active articles: %s and %s" % (key, seen[key], row["code"]))
            seen[key] = row["code"]


def active(rows):
    return [r for r in rows if r["status"] == ACTIVE]


def _text(ws, row, col, value):
    cell = ws.cell(row=row, column=col, value=str(value))
    cell.number_format = "@"
    cell.data_type = "s"
    return cell


def _header(ws, titles):
    fill = PatternFill("solid", fgColor="12233F")
    for i, title in enumerate(titles, start=1):
        cell = ws.cell(row=1, column=i, value=title)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = fill
        cell.alignment = Alignment(vertical="center")
    ws.freeze_panes = "A2"


def _widths(ws, widths):
    for letter, width in widths.items():
        ws.column_dimensions[letter].width = width


def write_workbook(rows, path, pin, popis_sheet="Popis 2026"):
    wb = Workbook()

    popis = wb.active
    popis.title = popis_sheet
    _header(popis, POPIS_HEADER)
    text_columns = [i for i, title in enumerate(POPIS_HEADER, start=1) if title not in ("Nr.", "Sasia")]
    for r in range(2, PREFORMATTED_ROWS + 1):
        for c in text_columns:
            popis.cell(row=r, column=c).number_format = "@"
    _widths(popis, {"A": 7, "B": 18, "C": 46, "D": 9, "E": 28, "F": 18, "G": 8, "H": 6, "I": 14, "J": 19, "K": 38})

    gjendja = wb.create_sheet("Gjendja")
    _header(gjendja, GJENDJA_HEADER)
    live = active(rows)
    for r, row in enumerate(live, start=2):
        _text(gjendja, r, 1, row["code"])
        _text(gjendja, r, 2, row["name"])
        _text(gjendja, r, 3, row["unit"])
        gjendja.cell(row=r, column=4, value="=IFERROR(VLOOKUP($A%d,Shuma!$A:$B,2,FALSE),0)" % r)
        gjendja.cell(row=r, column=5, value='=IF($D%d>0,"Ka","S\'ka")' % r)
    last = len(live) + 1
    quoted = "'%s'" % popis_sheet.replace("'", "''")
    summary = [
        ("Artikuj aktivë", "=COUNTA($A$2:$A$%d)" % last),
        ("Me gjendje", '=COUNTIF($D$2:$D$%d,">0")' % last),
        ("Pa gjendje", "=COUNTIF($D$2:$D$%d,0)" % last),
        ("Rreshta \"i ri\" në popis", '=COUNTIF(%s!$H:$H,"PO")' % quoted),
    ]
    for r, (label, formula) in enumerate(summary, start=1):
        gjendja.cell(row=r, column=7, value=label).font = Font(bold=True)
        gjendja.cell(row=r, column=8, value=formula)
    _widths(gjendja, {"A": 18, "B": 50, "C": 8, "D": 17, "E": 9, "G": 24, "H": 10})

    articles = wb.create_sheet("Artikujt")
    _header(articles, ARTICLES_HEADER)
    for r, row in enumerate(rows, start=2):
        values = [row["code"], row["name"], row["unit"], ", ".join(row["barcodes"]), row["status"], row["main_code"]]
        for c, value in enumerate(values, start=1):
            _text(articles, r, c, value)
    _widths(articles, {"A": 18, "B": 50, "C": 8, "D": 30, "E": 13, "F": 18})

    shuma = wb.create_sheet("Shuma")
    _header(shuma, ["Shifra", "Sasia"])
    # A2 is filled by the script (apps-script/Code.gs, ensureSummary_) with the totals query.
    shuma["D1"] = "Kjo fletë llogaritet vetë nga popisi. Mos e ndrysho."
    _widths(shuma, {"A": 18, "B": 10})

    settings = wb.create_sheet("Cilësimet")
    settings["A1"] = "Fleta aktive"
    _text(settings, 1, 2, popis_sheet)
    settings["A2"] = "Kodi i hyrjes"
    _text(settings, 2, 2, pin)
    settings["A4"] = "Vitin tjetër: shto një fletë të re popisi dhe shkruaj emrin e saj te B1."
    _widths(settings, {"A": 16, "B": 16})

    wb.save(path)


def write_seed(rows, path):
    seed = [[r["code"], r["name"], r["unit"], r["barcodes"]] for r in active(rows)]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False)


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("xls")
    parser.add_argument("--out", default="private")
    parser.add_argument("--pin", required=True)
    args = parser.parse_args(argv)
    rows = apply_rule(load_rows(args.xls))
    validate(rows)
    os.makedirs(args.out, exist_ok=True)
    write_workbook(rows, os.path.join(args.out, "popis.xlsx"), pin=args.pin)
    write_seed(rows, os.path.join(args.out, "seed.json"))
    unused = sum(1 for r in rows if r["status"] == UNUSED)
    print("%d articles, %d unused, %d active" % (len(rows), unused, len(rows) - unused))


if __name__ == "__main__":
    sys.exit(main())
