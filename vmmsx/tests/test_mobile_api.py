# Copyright (c) 2026, Lennox Mwita and contributors
# For license information, please see license.txt

"""The mobile app's sign-in and its two composed reads.

What is held in place:

1. A right password yields a key and secret that Frappe's own token check
   accepts, and a wrong one yields nothing.
2. Signing in again, or signing out, kills the previous secret.
3. `bootstrap` is the possessive endpoints and nothing more: a person with no
   records gets empty answers, a volunteer gets their own record.
"""

import frappe
from frappe.utils.password import get_decrypted_password, update_password

from vmmsx.api import mobile
from vmmsx.volunteer.tests import fixtures
from vmmsx.volunteer.tests.base import VolunteerTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = []

PASSWORD = "Mobile-Test-Pass-2026!"


class MobileApiTestCase(VolunteerTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()

		cls.visitor = fixtures.make_user("mobile_visitor", [fixtures.APPLICANT_ROLE])
		update_password(cls.visitor, PASSWORD)

		cls.holder = fixtures.make_user("mobile_holder", [fixtures.APPLICANT_ROLE])
		update_password(cls.holder, PASSWORD)
		profile = fixtures.make_profile("Mobile", "Holder", user=cls.holder)
		cls.volunteer = fixtures.make_volunteer(profile, cls.society_a["ward"])

	def secret_of(self, user: str) -> str | None:
		return get_decrypted_password("User", user, "api_secret", raise_exception=False)


class TestLogin(MobileApiTestCase):
	def test_right_password_returns_a_working_token(self):
		frappe.set_user("Guest")
		result = mobile.login(self.visitor, PASSWORD)

		self.assertEqual(result["user"], self.visitor)
		self.assertTrue(result["api_key"])
		self.assertEqual(frappe.db.get_value("User", self.visitor, "api_key"), result["api_key"])
		self.assertEqual(self.secret_of(self.visitor), result["api_secret"])

	def test_wrong_password_is_refused(self):
		frappe.set_user("Guest")

		with self.assertRaises(frappe.AuthenticationError):
			mobile.login(self.visitor, "not-the-password")

	def test_unknown_user_is_refused(self):
		frappe.set_user("Guest")

		with self.assertRaises(frappe.AuthenticationError):
			mobile.login("nobody-at-all@example.invalid", PASSWORD)

	def test_signing_in_again_rotates_the_secret_but_keeps_the_key(self):
		frappe.set_user("Guest")
		first = mobile.login(self.visitor, PASSWORD)
		second = mobile.login(self.visitor, PASSWORD)

		self.assertEqual(first["api_key"], second["api_key"])
		self.assertNotEqual(first["api_secret"], second["api_secret"])
		self.assertEqual(self.secret_of(self.visitor), second["api_secret"])

	def test_logout_kills_the_secret(self):
		frappe.set_user("Guest")
		issued = mobile.login(self.visitor, PASSWORD)

		with fixtures.acting_as(self.visitor):
			mobile.logout()

		self.assertNotEqual(self.secret_of(self.visitor), issued["api_secret"])


class TestBootstrap(MobileApiTestCase):
	def test_a_visitor_with_no_records_gets_empty_answers(self):
		with fixtures.acting_as(self.visitor):
			result = mobile.bootstrap()

		self.assertEqual(result["user"], self.visitor)
		self.assertIsNone(result["volunteer"])
		self.assertIsNone(result["profile"])
		self.assertIsNone(result["invitations"])
		self.assertIsNone(result["tasks"])
		self.assertEqual(result["memberships"], [])

	def test_a_volunteer_gets_their_own_record(self):
		with fixtures.acting_as(self.holder):
			result = mobile.bootstrap()

		self.assertEqual(result["volunteer"]["name"], self.volunteer.name)
		self.assertIsNotNone(result["profile"])
		self.assertIsInstance(result["unread"], int)
		self.assertIn("waiting", result["invitations"])

	def test_my_cards_answers_for_both_kinds(self):
		with fixtures.acting_as(self.holder):
			result = mobile.my_cards()

		self.assertIn("volunteer", result)
		self.assertIsNone(result["member"])

		if result["volunteer"]:
			self.assertEqual(result["volunteer"]["record_id"], self.volunteer.name)
			self.assertIn("/verify/", result["volunteer"]["verify_url"])
