import importlib.util
import pathlib
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("upload", ROOT / "upload.py")
upload = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(upload)


class HeaderMappingTests(unittest.TestCase):
    def test_legacy_export_without_invoice_still_maps_bank(self):
        """Protects legacy daily files that have Bank but no invoice-number column."""
        headers = ["Customer Name", "Phone", "Transaction Type", "Bank", "Gold Weight", "Date"]

        mapping = upload.map_headers(headers)

        self.assertEqual(mapping["bank"], 3)
        self.assertNotIn("bank_invoice_number", mapping)

    def test_new_bank_and_invoice_headers_remain_distinct_when_columns_are_reordered(self):
        """Fails if a bank-invoice header overwrites the real bank mapping."""
        headers = [
            "Date",
            "Bank Invoice Number",
            "Customer Name",
            "Gold Weight",
            "Bank",
            "Transaction Type",
        ]

        self.assertEqual(
            upload.map_headers(headers),
            {
                "created_at": 0,
                "bank_invoice_number": 1,
                "customer_name": 2,
                "gold_weight": 3,
                "bank": 4,
                "transaction_type": 5,
            },
        )

    def test_duplicate_critical_headers_are_rejected_instead_of_silently_overwriting(self):
        """Fails if two Bank columns are accepted and one silently wins."""
        with self.assertRaisesRegex(ValueError, "Duplicate mapping.*bank"):
            upload.map_headers(["Customer Name", "Transaction Type", "Gold Weight", "Date", "Bank", "Bank"])

    def test_parser_uploads_bank_and_invoice_to_separate_fields(self):
        """Fails if parsed payloads omit the invoice or assign it to Bank."""
        csv_data = (
            "Customer Name,Transaction Type,Bank Invoice Number,Gold Weight,Date,Bank\n"
            "Noy,BUY_GOLD,FT263344P7MQ,0.7134,2026-11-29 23:52:00,BCEL\n"
        )
        with tempfile.NamedTemporaryFile(mode="w", suffix=".csv", encoding="utf-8", delete=False) as f:
            f.write(csv_data)
            file_path = f.name

        try:
            records, _ = upload.parse_excel_file(file_path)
        finally:
            pathlib.Path(file_path).unlink(missing_ok=True)

        self.assertEqual(records[0]["bank"], "BCEL")
        self.assertEqual(records[0]["bank_invoice_number"], "FT263344P7MQ")

    def test_parser_converts_blank_invoice_placeholder_to_null(self):
        """Fails if the export's '-' placeholder is stored as an invoice value."""
        csv_data = (
            "Customer Name,Transaction Type,Bank Invoice Number,Gold Weight,Date,Bank\n"
            "Noy,SALE_GOLD,-,0.7134,2026-11-29 23:52:00,BCEL\n"
        )
        with tempfile.NamedTemporaryFile(mode="w", suffix=".csv", encoding="utf-8", delete=False) as f:
            f.write(csv_data)
            file_path = f.name

        try:
            records, _ = upload.parse_excel_file(file_path)
        finally:
            pathlib.Path(file_path).unlink(missing_ok=True)

        self.assertIsNone(records[0]["bank_invoice_number"])


if __name__ == "__main__":
    unittest.main()
