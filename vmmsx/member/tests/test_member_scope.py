# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""A member is in a coordinator's scope where one of their memberships is.

`VMMS Member` holds no Geo Node — a person is not at a place, their membership
is — so it is scoped *through* its memberships (`vmmsx_anchored_through_doctypes`
in `hooks.py`, `vmmsx/multi_anchor.py`). Before this, the member record was not
scoped at all: a county coordinator could read every member's name, phone and
date of birth in the country, and write the branch's notes on any of them, while
the memberships beside those records were correctly hidden.

Proved here through every door: the list query, the document check, the two
read endpoints and the one write endpoint.
"""

import frappe

from vmmsx.api import member as member_api
from vmmsx.member.services import approval
from vmmsx.member.services import member as member_service
from vmmsx.member.tests import fixtures
from vmmsx.member.tests.base import MemberTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = []


class MemberScopeTestCase(MemberTestCase):
	"""Members held in society A, in society B, in both, and in neither."""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()

		fixtures.make_template()
		fixtures.make_type(fixtures.TYPE_FREE, approval.MODE_ROUTED, fee=0)
		fixtures.grant_membership_access(fixtures.SCOPE_ROLE)
		fixtures.grant_member_access(fixtures.SCOPE_ROLE)

		cls.here = fixtures.make_user("member_scope_here", [fixtures.SCOPE_ROLE])
		cls.elsewhere = fixtures.make_user("member_scope_elsewhere", [fixtures.SCOPE_ROLE])
		fixtures.make_assignment(cls.here, fixtures.SCOPE_ROLE, cls.society_a["county"])
		fixtures.make_assignment(cls.elsewhere, fixtures.SCOPE_ROLE, cls.society_b["district"])

		cls.member_here = cls.member_held_at(cls.society_a["ward"])
		cls.member_elsewhere = cls.member_held_at(cls.society_b["ward"])
		cls.member_both = cls.member_held_at(cls.society_a["ward"], cls.society_b["ward"])
		cls.member_nowhere = member_service.ensure(fixtures.make_profile("Unplaced", "Person")).name

	@classmethod
	def member_held_at(cls, *nodes: str) -> str:
		profile = fixtures.make_profile("Scoped", "Member")

		for node in nodes:
			membership = fixtures.make_membership(profile, fixtures.TYPE_FREE, node)

		return membership.member

	def setUp(self):
		super().setUp()
		self.addCleanup(fixtures.set_scope_role, fixtures.SCOPE_ROLE)

	def listed_by(self, user: str) -> set[str]:
		frappe.set_user(user)

		try:
			return set(frappe.get_list(fixtures.MEMBER_DOCTYPE, pluck="name", limit_page_length=0))
		finally:
			frappe.set_user("Administrator")

	def may(self, user: str, member: str, ptype: str = "read") -> bool:
		doc = frappe.get_doc(fixtures.MEMBER_DOCTYPE, member)

		return bool(frappe.has_permission(fixtures.MEMBER_DOCTYPE, doc=doc, user=user, ptype=ptype))


class TestTheListIsScoped(MemberScopeTestCase):
	def test_a_coordinator_lists_the_members_held_in_their_area(self):
		listed = self.listed_by(self.here)

		self.assertIn(self.member_here, listed)
		self.assertIn(self.member_both, listed)

	def test_a_member_held_only_elsewhere_is_not_listed(self):
		listed = self.listed_by(self.here)

		self.assertNotIn(self.member_elsewhere, listed, "another area's member LEAKED via the list")
		self.assertNotIn(self.member_nowhere, listed, "a member held nowhere LEAKED via the list")

	def test_the_other_coordinator_sees_the_mirror_image(self):
		listed = self.listed_by(self.elsewhere)

		self.assertIn(self.member_elsewhere, listed)
		self.assertIn(self.member_both, listed)
		self.assertNotIn(self.member_here, listed)

	def test_with_no_scope_role_chosen_a_coordinator_lists_nobody(self):
		fixtures.set_scope_role(None)

		listed = self.listed_by(self.here)

		self.assertFalse(listed & {self.member_here, self.member_elsewhere, self.member_both})

	def test_the_administrator_still_lists_everybody(self):
		listed = self.listed_by("Administrator")

		self.assertTrue(
			{self.member_here, self.member_elsewhere, self.member_both, self.member_nowhere} <= listed
		)


class TestTheDocumentIsScoped(MemberScopeTestCase):
	def test_a_member_held_here_is_readable_and_writable(self):
		self.assertTrue(self.may(self.here, self.member_here, "read"))
		self.assertTrue(self.may(self.here, self.member_here, "write"))

	def test_a_member_held_elsewhere_is_neither(self):
		self.assertFalse(self.may(self.here, self.member_elsewhere, "read"))
		self.assertFalse(self.may(self.here, self.member_elsewhere, "write"))

	def test_a_person_held_in_both_places_is_readable_by_both(self):
		self.assertTrue(self.may(self.here, self.member_both))
		self.assertTrue(self.may(self.elsewhere, self.member_both))

	def test_a_member_held_nowhere_is_the_administrators_alone(self):
		self.assertFalse(self.may(self.here, self.member_nowhere))
		self.assertTrue(self.may("Administrator", self.member_nowhere))

	def test_creating_a_member_is_not_this_layers_question(self):
		"""A counter enrolment creates the member before the membership that
		anchors it, so a scoped clerk must still be able to make one."""
		profile = fixtures.make_profile("Counter", "Enrolment")

		with fixtures.acting_as(self.here):
			member = member_service.ensure(profile)

		self.assertTrue(frappe.db.exists(fixtures.MEMBER_DOCTYPE, member.name))


class TestTheEndpointsAreScoped(MemberScopeTestCase):
	def test_get_member_refuses_another_areas_member(self):
		with fixtures.acting_as(self.here), self.assertRaises(frappe.PermissionError):
			member_api.get_member(self.member_elsewhere)

	def test_get_member_answers_for_their_own_area(self):
		with fixtures.acting_as(self.here):
			answer = member_api.get_member(self.member_here)

		self.assertTrue(answer)

	def test_the_dossier_refuses_another_areas_member(self):
		with fixtures.acting_as(self.here), self.assertRaises(frappe.PermissionError):
			member_api.get_dossier(self.member_elsewhere)

	def test_notes_cannot_be_written_on_another_areas_member(self):
		with fixtures.acting_as(self.here), self.assertRaises(frappe.PermissionError):
			member_api.set_member_notes(self.member_elsewhere, "Written from the wrong county")

		self.assertNotEqual(
			frappe.db.get_value(fixtures.MEMBER_DOCTYPE, self.member_elsewhere, "notes"),
			"Written from the wrong county",
		)

	def test_notes_can_be_written_on_their_own_areas_member(self):
		with fixtures.acting_as(self.here):
			member_api.set_member_notes(self.member_here, "Called on Tuesday")

		self.assertEqual(
			frappe.db.get_value(fixtures.MEMBER_DOCTYPE, self.member_here, "notes"), "Called on Tuesday"
		)
