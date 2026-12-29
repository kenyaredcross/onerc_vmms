# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""What a terms of reference looks like on the shelf: its opening, or its first page.

Terms written here are shown by their own opening words. Terms attached as a
file have no words on the record, so the file's first page is drawn as a picture.

Nothing here decides who may look. `api/deployment.py` checks that first.
"""

import html
import zipfile
from io import BytesIO
from xml.etree import ElementTree

import frappe

from vmmsx.deployment.services import terms

# Wide enough to stay sharp on a high-density screen at the card's width.
WIDTH = 800
MAX_HEIGHT = 2400
CACHE_SECONDS = 7 * 24 * 60 * 60

PICTURES = ("png", "jpg", "jpeg", "webp", "gif")
OPENING_ITEMS = 5
OPENING_LENGTH = 700

# A Word document unpacked larger than this is not read.
WORD_LIMIT = 20 * 1024 * 1024
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def opening(terms_of_reference: str) -> dict:
	"""The first objectives of written terms, or the start of their background."""
	record = terms.read(terms_of_reference)
	background = " ".join(html.unescape(frappe.utils.strip_html(record.mission_background or "")).split())

	return {
		"objectives": [row.objective for row in record.objectives if row.objective][:OPENING_ITEMS],
		"background": background[:OPENING_LENGTH],
	}


def attachments_of(names: list[str]) -> dict[str, dict]:
	"""{terms: {file_name, has_page, text}} for those attached as a file.

	`text` is a Word document's opening paragraphs, which has no page to draw.
	"""
	if not names:
		return {}

	attached = dict(
		frappe.get_all(
			terms.TERMS_DOCTYPE,
			filters={"name": ("in", names), "tor_attachment": ("is", "set")},
			fields=["name", "tor_attachment"],
			as_list=True,
		)
	)

	if not attached:
		return {}

	files = frappe.get_all(
		"File",
		filters={"attached_to_doctype": terms.TERMS_DOCTYPE, "attached_to_name": ("in", list(attached))},
		fields=["name", "attached_to_name", "file_url", "file_name", "content_hash"],
	)

	return {
		row.attached_to_name: {
			"file_name": row.file_name,
			"has_page": _drawable(row.file_name),
			"text": _word_opening(row) if _extension(row.file_name) == "docx" else "",
		}
		for row in files
		if attached[row.attached_to_name] == row.file_url
	}


def first_page(terms_of_reference: str) -> bytes | None:
	"""The attached document's first page as a WebP picture, or None if it has none to draw.

	Kept for a week under the file's own hash, so a replaced file is a new picture.
	"""
	url = frappe.db.get_value(terms.TERMS_DOCTYPE, terms_of_reference, "tor_attachment")
	found = url and frappe.db.get_value(
		"File",
		{
			"file_url": url,
			"attached_to_doctype": terms.TERMS_DOCTYPE,
			"attached_to_name": terms_of_reference,
		},
		["name", "file_name", "content_hash"],
		as_dict=True,
	)

	if not found or not _drawable(found.file_name):
		return None

	return (
		_kept(
			"page",
			found,
			lambda content: _draw(content, _extension(found.file_name)),
			b"",
		)
		or None
	)


def _kept(kind: str, file, make, nothing):
	"""What `make` gets from a file's content, kept for a week under the file's hash.

	A damaged or locked file gives `nothing`, and the card shows its name.
	"""
	key = f"vmmsx:tor_{kind}:{file.content_hash or file.name}"
	made = frappe.cache.get_value(key)

	if made is None:
		try:
			content = frappe.get_doc("File", file.name).get_content()
			made = make(content.encode("latin-1") if isinstance(content, str) else content)
		except Exception:
			frappe.log_error(title="Terms of reference preview could not be made")
			made = nothing

		# A failure is tried again in an hour: the file may only have been missing.
		frappe.cache.set_value(key, made, expires_in_sec=CACHE_SECONDS if made else 3600)

	return made


def _word_opening(file) -> str:
	return _kept("text", file, _read_word, "")


def _read_word(content: bytes) -> str:
	"""The first paragraphs of a .docx, one to a line."""
	with zipfile.ZipFile(BytesIO(content)) as archive:
		if archive.getinfo("word/document.xml").file_size > WORD_LIMIT:
			return ""

		body = ElementTree.fromstring(archive.read("word/document.xml"))

	lines, length = [], 0

	for paragraph in body.iter(f"{WORD}p"):
		line = " ".join("".join(node.text or "" for node in paragraph.iter(f"{WORD}t")).split())

		if line:
			lines.append(line)
			length += len(line)

		if length > OPENING_LENGTH:
			break

	return "\n".join(lines)[: OPENING_LENGTH * 2]


def _draw(content: bytes, extension: str) -> bytes:
	from PIL import Image, ImageOps

	if extension == "pdf":
		import pypdfium2

		document = pypdfium2.PdfDocument(content)

		try:
			page = document[0]
			width, height = page.get_size()
			image = page.render(scale=min(WIDTH / width, MAX_HEIGHT / height)).to_pil()
		finally:
			document.close()
	else:
		image = ImageOps.exif_transpose(Image.open(BytesIO(content)))
		image.thumbnail((WIDTH, MAX_HEIGHT))

	picture = BytesIO()
	image.convert("RGB").save(picture, "WEBP", quality=80)

	return picture.getvalue()


def _drawable(file_name: str | None) -> bool:
	extension = _extension(file_name)

	return extension in PICTURES or (extension == "pdf" and _reads_pdf())


def _reads_pdf() -> bool:
	"""ERPNext brings the PDF reader. A site without it shows file names instead."""
	from importlib.util import find_spec

	return find_spec("pypdfium2") is not None


def _extension(file_name: str | None) -> str:
	return (file_name or "").rsplit(".", 1)[-1].lower()
