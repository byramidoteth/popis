import json, os, sys, tempfile, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import build_workbook as bw
from openpyxl import load_workbook


def art(code, name="Artikull", unit="Kom", barcodes=()):
    return {"code": code, "name": name, "unit": unit, "barcodes": list(barcodes)}


class SplitBarcodes(unittest.TestCase):
    def test_splits_on_comma_space_and_keeps_inner_commas(self):
        self.assertEqual(bw.split_barcodes("5310428007433, 107115"), ["5310428007433", "107115"])
        self.assertEqual(bw.split_barcodes("NS1,5-10026"), ["NS1,5-10026"])
        self.assertEqual(bw.split_barcodes("  "), [])


class Rule(unittest.TestCase):
    def test_article_whose_code_is_another_articles_barcode_is_unused(self):
        rows = bw.apply_rule([
            art("6928073673348", "BONSEK stari"),
            art("10139026", "BONSEK", barcodes=["6928073673348"]),
        ])
        self.assertEqual(rows[0]["status"], "I papërdorur")
        self.assertEqual(rows[0]["main_code"], "10139026")
        self.assertEqual(rows[1]["status"], "Aktiv")
        self.assertEqual(rows[1]["main_code"], "")

    def test_article_with_barcode_equal_to_own_code_stays_active(self):
        rows = bw.apply_rule([art("233410", barcodes=["233410"])])
        self.assertEqual(rows[0]["status"], "Aktiv")

    def test_barcodes_of_unused_article_are_not_moved_to_the_main_one(self):
        rows = bw.apply_rule([
            art("8605021371973", barcodes=["2016574615234"]),
            art("18933901026", barcodes=["8605021371973"]),
        ])
        self.assertEqual(rows[0]["status"], "I papërdorur")
        self.assertEqual(rows[1]["barcodes"], ["8605021371973"])

    def test_rule_compares_codes_case_insensitively(self):
        rows = bw.apply_rule([art("wg213"), art("555", barcodes=["WG213"])])
        self.assertEqual(rows[0]["status"], "I papërdorur")


class Validate(unittest.TestCase):
    def test_key_shared_by_two_active_articles_is_refused(self):
        rows = bw.apply_rule([art("1", barcodes=["999"]), art("2", barcodes=["999"])])
        with self.assertRaisesRegex(ValueError, "999"):
            bw.validate(rows)

    def test_wildcard_characters_in_a_code_are_refused(self):
        for bad in ("AB*1", "AB?1", "AB~1"):
            with self.assertRaisesRegex(ValueError, "wildcard"):
                bw.validate(bw.apply_rule([art(bad)]))

    def test_clean_rows_pass(self):
        bw.validate(bw.apply_rule([art("000826"), art("826"), art("X", barcodes=["0012345"])]))


class Workbook(unittest.TestCase):
    def setUp(self):
        self.rows = bw.apply_rule([
            art("0012345", "ЛЕПАК", "Kom", ["590779830387541546516518"]),
            art("6928073673348", "BONSEK stari"),
            art("10139026", "БОНСЕК ИНГЦО", "Pako", ["6928073673348", "ANKER 12X120"]),
        ])
        self.tmp = tempfile.mkdtemp()
        self.path = os.path.join(self.tmp, "popis.xlsx")
        bw.write_workbook(self.rows, self.path, pin="482913")
        self.wb = load_workbook(self.path)

    def header(self, name):
        return [c.value for c in self.wb[name][1] if c.value is not None]

    def test_sheets_and_headers(self):
        self.assertEqual(self.wb.sheetnames, ["Popis 2026", "Gjendja", "Artikujt", "Shuma", "Cilësimet"])
        self.assertEqual(self.header("Popis 2026"),
                         ["Nr.", "Barkodi", "Emri", "Sasia", "Shënim", "Shifra", "Njësia", "I ri", "Kush", "Koha", "ID"])
        self.assertEqual(self.header("Artikujt"),
                         ["Shifra", "Emri", "Njësia", "Barkodet", "Statusi", "Shifra kryesore"])
        self.assertEqual(self.header("Gjendja")[:5],
                         ["Shifra", "Emri", "Njësia", "Sasia e numëruar", "Statusi"])

    def test_codes_and_barcodes_survive_as_text(self):
        ws = self.wb["Artikujt"]
        self.assertEqual(ws["A2"].value, "0012345")
        self.assertEqual(ws["A2"].data_type, "s")
        self.assertEqual(ws["A2"].number_format, "@")
        self.assertEqual(ws["D2"].value, "590779830387541546516518")
        self.assertEqual(ws["D4"].value, "6928073673348, ANKER 12X120")
        self.assertEqual(ws["E3"].value, "I papërdorur")
        self.assertEqual(ws["F3"].value, "10139026")

    def test_popis_text_columns_are_preformatted_as_text(self):
        ws = self.wb["Popis 2026"]
        for col in "BCEFGHIJK":
            self.assertEqual(ws[col + "2"].number_format, "@", col)
            self.assertEqual(ws[col + "5000"].number_format, "@", col)

    def test_gjendja_has_one_formula_row_per_active_article(self):
        ws = self.wb["Gjendja"]
        codes = [ws.cell(r, 1).value for r in range(2, ws.max_row + 1) if ws.cell(r, 1).value]
        self.assertEqual(codes, ["0012345", "10139026"])
        self.assertEqual(ws["A2"].data_type, "s")
        self.assertEqual(ws["D2"].value, "=IFERROR(VLOOKUP($A2,Shuma!$A:$B,2,FALSE),0)")
        self.assertEqual(ws["E2"].value, '=IF($D2>0,"Ka","S\'ka")')

    def test_shuma_is_left_for_the_script_to_fill(self):
        ws = self.wb["Shuma"]
        self.assertEqual([ws["A1"].value, ws["B1"].value], ["Shifra", "Sasia"])
        self.assertIsNone(ws["A2"].value)

    def test_settings_hold_sheet_name_and_pin(self):
        ws = self.wb["Cilësimet"]
        self.assertEqual([ws["A1"].value, ws["B1"].value], ["Fleta aktive", "Popis 2026"])
        self.assertEqual([ws["A2"].value, ws["B2"].value], ["Kodi i hyrjes", "482913"])
        self.assertEqual(ws["B2"].data_type, "s")

    def test_seed_holds_only_active_articles(self):
        seed_path = os.path.join(self.tmp, "seed.json")
        bw.write_seed(self.rows, seed_path)
        with open(seed_path, encoding="utf-8") as f:
            seed = json.load(f)
        self.assertEqual(seed, [
            ["0012345", "ЛЕПАК", "Kom", ["590779830387541546516518"]],
            ["10139026", "БОНСЕК ИНГЦО", "Pako", ["6928073673348", "ANKER 12X120"]],
        ])


if __name__ == "__main__":
    unittest.main()
