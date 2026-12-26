# Copyright (c) 2026, Lennox Mwita and contributors
# For license information, please see license.txt

"""HRMS fixes for MariaDB 12, kept here because HRMS is third party.

MariaDB 12 made TO_DATE a reserved word. HRMS has raw SQL that names its
`to_date` columns without backticks, which MariaDB 12 refuses as a syntax
error. vmmsx only needs two of those spots to work:

- Leave Application's `on_doctype_update` adds an index on `to_date`, which
  stops HRMS from installing or migrating on a fresh site.
- `get_active_staffing_plan_details` runs whenever a Job Opening is saved,
  and vmmsx's opportunities are Job Openings.

`apply()` swaps in quoted copies of just those two functions. It is called
from the before_request, before_job, before_migrate and before_app_install
hooks, is idempotent, and never raises: if HRMS is missing or has changed
shape, the fix is skipped and HRMS behaves as shipped.
"""

import datetime

import frappe
from frappe import _
from frappe.utils import getdate, nowdate

_applied = False


def apply(*args, **kwargs) -> None:
	global _applied
	if _applied:
		return
	_applied = True
	try:
		_patch_leave_application_index()
		_patch_staffing_plan_lookup()
	except Exception:
		frappe.log_error(title="vmmsx: HRMS MariaDB fix not applied")


def _patch_leave_application_index() -> None:
	try:
		from hrms.hr.doctype.leave_application import leave_application
	except ImportError:
		return
	leave_application.on_doctype_update = leave_application_on_doctype_update


def _patch_staffing_plan_lookup() -> None:
	try:
		from hrms.hr.doctype.job_opening import job_opening
		from hrms.hr.doctype.staffing_plan import staffing_plan
	except ImportError:
		return
	staffing_plan.get_active_staffing_plan_details = get_active_staffing_plan_details
	# Job Opening imported the function by name, so rebind it there too.
	if hasattr(job_opening, "get_active_staffing_plan_details"):
		job_opening.get_active_staffing_plan_details = get_active_staffing_plan_details


def leave_application_on_doctype_update() -> None:
	# Same index HRMS creates (same name), with the column quoted.
	frappe.db.add_index(
		"Leave Application",
		["employee", "from_date", "`to_date`"],
		index_name="employee_from_date_to_date_index",
	)


@frappe.whitelist()
def get_active_staffing_plan_details(
	company: str,
	designation: str,
	from_date: str | datetime.date | None = None,
	to_date: str | datetime.date | None = None,
) -> list[dict] | None:
	"""HRMS's function of the same name, with its date columns qualified."""
	if from_date is None:
		from_date = getdate(nowdate())
	if to_date is None:
		to_date = getdate(nowdate())
	if not company or not designation:
		frappe.throw(_("Please select Company and Designation"))

	staffing_plan = frappe.db.sql(
		"""
		select sp.name, spd.vacancies, spd.total_estimated_cost
		from `tabStaffing Plan Detail` spd join `tabStaffing Plan` sp on spd.parent=sp.name
		where sp.company=%s and spd.designation=%s and sp.docstatus=1
		and sp.`to_date` >= %s and sp.from_date <= %s """,
		(company, designation, from_date, to_date),
		as_dict=1,
	)

	if not staffing_plan:
		parent_company = frappe.get_cached_value("Company", company, "parent_company")
		if parent_company:
			staffing_plan = get_active_staffing_plan_details(parent_company, designation, from_date, to_date)

	# Only a single staffing plan can be active for a designation on given date
	return staffing_plan if staffing_plan else None
