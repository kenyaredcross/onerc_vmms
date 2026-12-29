# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""Who a deployment's request was sent to: one row per request, then its people."""

import frappe

from vmmsx.api import deployment as deployment_api
from vmmsx.deployment.services import assignment
from vmmsx.deployment.tests import fixtures
from vmmsx.deployment.tests.test_operations import OperationsTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = []


def _name(row) -> str:
	return row["name"] if isinstance(row, dict) else row.name


class TestPeopleAsked(OperationsTestCase):
	def ask(self, deployment, *statuses: str) -> None:
		"""One person on this deployment per status, written past the grammar."""
		for index, status in enumerate(statuses):
			profile = fixtures.make_profile(f"Asked{index:02d}", "Person")
			volunteer = fixtures.make_volunteer(profile, self.society_a["post"])
			row = assignment.create(deployment, volunteer.name)
			frappe.db.set_value(fixtures.ASSIGNMENT_DOCTYPE, _name(row), "status", status)

	def test_every_status_is_in_exactly_one_reply(self):
		grouped = [status for statuses in assignment.REPLIES.values() for status in statuses]

		self.assertCountEqual(grouped, assignment.STATUSES)

	def test_a_request_is_one_row_however_many_were_asked(self):
		deployment = self.at("Active")
		self.at("Active")  # nobody asked, so not a request
		self.ask(deployment, "Pending", "Pending", "Expired")

		with fixtures.acting_as(self.here):
			answer = deployment_api.sent_requests()

		rows = [row for row in answer["requests"] if row["name"] == deployment.name]
		self.assertEqual(len(rows), 1)
		self.assertEqual(rows[0]["assignment_counts"]["total"], 3)
		self.assertTrue(rows[0]["sent_on"])
		self.assertEqual(answer["total"], 1)

	def test_the_people_come_a_page_at_a_time_and_nobody_is_missed(self):
		deployment = self.at("Active")
		self.ask(deployment, *assignment.STATUSES)

		seen = []
		with fixtures.acting_as(self.here):
			for offset in (0, 4, 8):
				answer = deployment_api.request_people(deployment.name, limit=4, offset=offset)
				self.assertEqual(answer["total"], len(assignment.STATUSES))
				seen += [row["status"] for row in answer["people"]]

		self.assertCountEqual(seen, assignment.STATUSES)
		self.assertEqual(sum(answer["counts"].values()), len(assignment.STATUSES))

	def test_people_are_found_by_reply_and_by_name(self):
		deployment = self.at("Active")
		self.ask(deployment, "Pending", "Expired", "Expired")

		with fixtures.acting_as(self.here):
			expired = deployment_api.request_people(deployment.name, reply="expired")
			named = deployment_api.request_people(deployment.name, search="Asked01")

		self.assertEqual({row["status"] for row in expired["people"]}, {"Expired"})
		self.assertEqual(expired["total"], 2)
		self.assertEqual(named["total"], 1)
		self.assertTrue(named["people"][0]["full_name"].startswith("Asked01"))

	def test_another_area_sees_neither_the_request_nor_its_people(self):
		deployment = self.at("Active")
		self.ask(deployment, "Pending")

		with fixtures.acting_as(self.elsewhere):
			self.assertEqual(deployment_api.sent_requests()["requests"], [])
			with self.assertRaises(frappe.PermissionError):
				deployment_api.request_people(deployment.name)
