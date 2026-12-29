# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""What a terms of reference shows on its card in the register."""

import zipfile
from io import BytesIO
from unittest.mock import patch

import frappe
from frappe.core.doctype.file.file import File
from PIL import Image

from vmmsx.api import deployment as api
from vmmsx.deployment.services import tor_preview
from vmmsx.deployment.tests import fixtures
from vmmsx.deployment.tests.base import DeploymentTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = []

WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def picture(kind: str = "PDF") -> bytes:
	"""A page twice as tall as it is wide."""
	content = BytesIO()
	Image.new("RGB", (300, 600), "white").save(content, kind)

	return content.getvalue()


def word(*paragraphs: str) -> bytes:
	body = "".join(f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" for text in paragraphs)
	content = BytesIO()

	with zipfile.ZipFile(content, "w") as archive:
		archive.writestr(
			"word/document.xml",
			f'<w:document xmlns:w="{WORD}"><w:body>{body}</w:body></w:document>',
		)

	return content.getvalue()


class TestTermsPreview(DeploymentTestCase):
	def setUp(self):
		super().setUp()
		frappe.cache.delete_keys("vmmsx:tor_")

	def attached(self, file_name: str, content: bytes) -> str:
		"""Terms with this file attached, written past the submit rules."""
		name = fixtures.make_terms(f"{fixtures.TEST_PREFIX}-{frappe.generate_hash(length=8)}").name
		file = frappe.get_doc(
			{
				"doctype": "File",
				"file_name": file_name,
				"content": content,
				"is_private": 1,
				"attached_to_doctype": fixtures.TERMS_DOCTYPE,
				"attached_to_name": name,
			}
		).insert(ignore_permissions=True)
		frappe.db.set_value(fixtures.TERMS_DOCTYPE, name, "tor_attachment", file.file_url)

		return name

	def test_a_pdf_and_a_photograph_are_drawn(self):
		for file_name, content in (("tor.pdf", picture()), ("tor.jpg", picture("JPEG"))):
			with self.subTest(file_name):
				name = self.attached(file_name, content)
				page = Image.open(BytesIO(tor_preview.first_page(name)))

				self.assertEqual(page.format, "WEBP")
				self.assertAlmostEqual(page.height / page.width, 2, delta=0.02)
				self.assertTrue(tor_preview.attachments_of([name])[name]["has_page"])

	def test_a_word_file_gives_its_opening_words(self):
		name = self.attached("tor.docx", word("Burial coverage", "", "Two teams of six."))
		attachment = tor_preview.attachments_of([name])[name]

		self.assertFalse(attachment["has_page"])
		self.assertEqual(attachment["text"], "Burial coverage\nTwo teams of six.")
		self.assertIsNone(tor_preview.first_page(name))

	def test_a_damaged_file_gives_nothing_rather_than_an_error(self):
		# Damaged after it was uploaded: the upload itself refuses one that is.
		name = self.attached("tor.pdf", picture())
		with patch.object(File, "get_content", return_value=b"%PDF-1.4 not really"):
			self.assertIsNone(tor_preview.first_page(name))

		name = self.attached("tor.docx", b"not a zip")
		self.assertEqual(tor_preview.attachments_of([name])[name]["text"], "")

	def test_the_picture_needs_read_on_the_terms(self):
		name = self.attached("tor.pdf", picture())
		outsider = fixtures.make_user("tor_preview_outsider")

		with fixtures.acting_as(getattr(outsider, "name", outsider)):
			with self.assertRaises(frappe.PermissionError):
				api.terms_first_page(name)

		api.terms_first_page(name)
		self.assertEqual(frappe.local.response.content_type, "image/webp")
		self.assertEqual(frappe.local.response.display_content_as, "inline")

	def test_the_register_carries_what_each_card_shows(self):
		written = fixtures.make_terms(f"{fixtures.TEST_PREFIX}-{frappe.generate_hash(length=8)}").name
		attached = self.attached("tor.pdf", picture())
		rows = {row["name"]: row for row in api.branch_terms()["terms"]}

		self.assertIsNone(rows[written]["attachment"])
		self.assertIn("objectives", rows[written]["opening"])
		self.assertEqual(rows[attached]["attachment"]["file_name"].rsplit(".")[-1], "pdf")
