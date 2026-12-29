# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""The application and transfer letters: short, and true of the person reading."""

import frappe
from frappe.tests import IntegrationTestCase

from vmmsx.notifications.seeds import lifecycle_emails, transfer_emails
from vmmsx.notifications.services import lifecycle

EXTRA_TEST_RECORD_DEPENDENCIES = []


def render(seeds, name, **context):
	body = next(row["body"] for row in seeds.TEMPLATES if row["name"] == name)
	facts = {"holder_name": "Asha", "kind": "membership", "record_id": "REF-1", "society_name": "The Society"}

	return " ".join(frappe.render_template(body, {**facts, **context}).split())


class TestLetters(IntegrationTestCase):
	def test_every_letter_names_the_person_and_the_reference(self):
		for seeds in (lifecycle_emails, transfer_emails):
			for row in seeds.TEMPLATES:
				with self.subTest(row["name"]):
					text = render(seeds, row["name"])
					self.assertIn("Dear Asha,", text)
					self.assertIn("Reference: <strong>REF-1</strong>", text)

	def test_an_unpaid_application_is_not_said_to_be_under_review(self):
		name = lifecycle_emails.RECEIVED
		held = render(lifecycle_emails, name, geo_path="Hill County Branch", held_for_payment=True)

		self.assertIn("once your fee is paid", held)
		self.assertNotIn("will now review", held)
		self.assertIn(
			"Hill County Branch will now review it",
			render(lifecycle_emails, name, geo_path="Hill County Branch"),
		)

	def test_the_approval_mentions_a_card_and_a_fee_only_when_there_is_one(self):
		plain = render(lifecycle_emails, lifecycle_emails.APPROVED)

		self.assertNotIn("card", plain)
		self.assertNotIn("fee", plain)
		self.assertIn("card is attached", render(lifecycle_emails, lifecycle_emails.APPROVED, has_card=True))
		self.assertIn(
			"active once your fee is paid",
			render(lifecycle_emails, lifecycle_emails.APPROVED, awaiting_payment=True),
		)

	def test_old_shipped_wording_is_replaced_and_a_society_s_own_is_kept(self):
		lifecycle.install()

		for seeds, name in (
			(lifecycle_emails, lifecycle_emails.APPROVED),
			(transfer_emails, transfer_emails.DECLINED),
		):
			current = next(row["body"] for row in seeds.TEMPLATES if row["name"] == name)

			for before, after in ((seeds.SHIPPED[name][-1], current), ("<p>Our own words</p>",) * 2):
				frappe.db.set_value("Email Template", name, "response_html", before)
				frappe.clear_document_cache("Email Template", name)
				lifecycle.install()
				self.assertEqual(frappe.db.get_value("Email Template", name, "response_html"), after)
