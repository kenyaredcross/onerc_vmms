# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""A person's own tickets, and nobody else's.

The first class runs on every site. The second needs Helpdesk installed, and is
skipped where it is not: what it checks is what Helpdesk itself lets a person do.
"""

import unittest
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from vmmsx.api import companions, support

EXTRA_TEST_RECORD_DEPENDENCIES = []


def person(slug: str) -> str:
	email = f"support.{slug}@example.com"
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": slug.title(),
				"send_welcome_email": 0,
				"user_type": "Website User",
			}
		).insert(ignore_permissions=True)
	return email


class TestTicketsAnywhere(IntegrationTestCase):
	def tearDown(self):
		frappe.set_user("Administrator")

	def test_a_guest_has_no_tickets(self):
		frappe.set_user("Guest")
		for call in (support.my_tickets, lambda: support.my_ticket("1"), lambda: support.raise_ticket("a", "b")):
			with self.assertRaises(frappe.PermissionError):
				call()

	def test_without_helpdesk_the_page_is_told_so(self):
		frappe.set_user(person("alone"))
		with patch.object(support, "_installed", return_value=False):
			self.assertEqual(support.my_tickets(), {"available": False, "tickets": []})
			with self.assertRaises(frappe.DoesNotExistError):
				support.my_ticket("1")
			with self.assertRaises(frappe.DoesNotExistError):
				support.raise_ticket("a", "b")

	def test_the_helpdesk_tab_is_for_the_people_who_answer(self):
		entry = {"helpdesk": {"name": "helpdesk", "route": "/helpdesk", "title": "Helpdesk"}}
		for answers, expected in ((True, ["helpdesk"]), (False, [])):
			with (
				patch.object(companions, "_declared", return_value=entry),
				patch.object(companions.frappe, "get_installed_apps", return_value=["helpdesk"]),
				patch.object(companions.frappe, "get_attr", return_value=lambda answers=answers: answers),
			):
				self.assertEqual([tab["app"] for tab in companions.available()["apps"]], expected)

	def test_a_message_is_text_and_never_markup(self):
		self.assertEqual(support._body("a <b>\nc"), "<p>a &lt;b&gt;<br>c</p>")


@unittest.skipUnless("helpdesk" in frappe.get_installed_apps(), "Helpdesk is not installed on this site")
class TestTicketsWithHelpdesk(IntegrationTestCase):
	def tearDown(self):
		frappe.set_user("Administrator")

	def raised(self, slug: str) -> tuple[str, str]:
		user = person(slug)
		frappe.set_user(user)
		return user, support.raise_ticket("My card", "Where is it?")["name"]

	def test_somebody_raises_reads_answers_and_closes_their_own(self):
		_user, name = self.raised("asks")
		self.assertEqual([row["name"] for row in support.my_tickets()["tickets"]], [name])
		self.assertEqual(len(support.reply(name, "Any news?")["messages"]), 2)
		self.assertEqual(support.close(name)["state"], "closed")
		with self.assertRaises(frappe.ValidationError):
			support.reply(name, "Hello?")

	def test_nobody_reaches_a_ticket_they_did_not_raise(self):
		_user, name = self.raised("owner")
		frappe.set_user(person("stranger"))
		for call in (
			lambda: support.my_ticket(name),
			lambda: support.reply(name, "x"),
			lambda: support.close(name),
			lambda: support.attachment(name, "x"),
		):
			with self.assertRaises(frappe.DoesNotExistError):
				call()
