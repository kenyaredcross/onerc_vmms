# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""Let a person hold more than one profession.

`install_background_fields` gave Red Profile one `vmms_profession` Link, so a
nurse who also drives could only say one of the two, and a search for drivers
never found her. This puts a `Table MultiSelect` (`vmms_professions`) beside it
on the existing `VMMS Profession Selector` child, copies every held answer into
it as the first row, and retires the old field.

**Retired, not deleted.** The old column stays in the database and on the
Custom Field, hidden and read-only, so the answer every profile held before this
ran is still there to compare against. Nothing in vmmsx reads it after this.

**"Other" moves with it.** `vmms_other_profession` now shows when "Other" is one
of the list's rows rather than when it was the single answer.

Idempotent: the field is created once, the copy only fills profiles whose list
is still empty, and the property changes are re-applied harmlessly.
"""

import frappe
from frappe.utils import now

PROFILE_DOCTYPE = "Red Profile"
OLD_FIELD = "vmms_profession"
FIELD = "vmms_professions"
OTHER_FIELD = "vmms_other_profession"
SELECTOR_DOCTYPE = "VMMS Profession Selector"

LIST_FIELD = {
	"fieldname": FIELD,
	"label": "Professions",
	"fieldtype": "Table MultiSelect",
	"options": SELECTOR_DOCTYPE,
	"insert_after": OLD_FIELD,
	"description": (
		"What kind of work this person does, from the society's own register. Up to five;"
		" a search for any one of them finds this person. Owned by vmmsx."
	),
}


def execute() -> None:
	if not frappe.get_meta(PROFILE_DOCTYPE).has_field(OLD_FIELD):
		# `install_background_fields` has not run here, so there is nothing to
		# sit beside. It runs before this in patches.txt; the guard is for a site
		# that has run neither.
		return

	frappe.reload_doc("vmms_volunteer", "doctype", "vmms_profession_selector")
	install_field()
	copy_held_answers()
	retire_old_field()
	frappe.clear_cache(doctype=PROFILE_DOCTYPE)


def install_field() -> None:
	from frappe.custom.doctype.custom_field.custom_field import create_custom_field

	if frappe.db.exists("Custom Field", {"dt": PROFILE_DOCTYPE, "fieldname": FIELD}):
		return

	create_custom_field(PROFILE_DOCTYPE, dict(LIST_FIELD), ignore_validate=True)


def copy_held_answers() -> None:
	"""Each profile's single answer becomes the first row of its list, written in bulk.

	Straight rows rather than a save per profile: a society with tens of
	thousands of people would otherwise run every Red Profile hook once each,
	and nothing about a person changes here except where the same answer lives.
	"""
	already = set(
		frappe.get_all(
			SELECTOR_DOCTYPE,
			filters={"parenttype": PROFILE_DOCTYPE, "parentfield": FIELD},
			pluck="parent",
			distinct=True,
		)
	)
	known = set(frappe.get_all("Profession", pluck="name"))
	held = frappe.get_all(
		PROFILE_DOCTYPE,
		filters={OLD_FIELD: ("is", "set")},
		fields=["name", OLD_FIELD],
		order_by="name asc",
	)

	stamp, user = now(), "Administrator"
	values = [
		(
			frappe.generate_hash(length=10),
			row.name,
			PROFILE_DOCTYPE,
			FIELD,
			1,
			row.get(OLD_FIELD),
			stamp,
			stamp,
			user,
			user,
		)
		for row in held
		if row.name not in already and row.get(OLD_FIELD) in known
	]

	# A value no longer on the register would be a row pointing at nothing, and
	# the person's next save would fail on it. Left on the retired field, and
	# said out loud so somebody can re-add the register row and run this again.
	orphaned = [row.name for row in held if row.name not in already and row.get(OLD_FIELD) not in known]
	if orphaned:
		print(
			f"install_profession_list: {len(orphaned)} profile(s) hold a profession no longer on the"
			f" register and were not copied, e.g. {', '.join(orphaned[:5])}"
		)

	if values:
		frappe.db.bulk_insert(
			SELECTOR_DOCTYPE,
			fields=[
				"name",
				"parent",
				"parenttype",
				"parentfield",
				"idx",
				"profession",
				"creation",
				"modified",
				"owner",
				"modified_by",
			],
			values=values,
			chunk_size=5000,
		)


def retire_old_field() -> None:
	"""Hide the single field and point "Other"'s wording at the list."""
	updates = {
		OLD_FIELD: {
			"hidden": 1,
			"read_only": 1,
			"label": "Profession (retired)",
			"description": "Replaced by Professions. Kept as it was on the day the list arrived. Owned by vmmsx.",
		},
		OTHER_FIELD: {
			"insert_after": FIELD,
			"depends_on": f"eval:(doc.{FIELD} || []).some(row => row.profession === 'Other')",
			"description": "The person's profession when Other is one of their Professions. Owned by vmmsx.",
		},
	}

	for fieldname, values in updates.items():
		name = frappe.db.get_value("Custom Field", {"dt": PROFILE_DOCTYPE, "fieldname": fieldname})

		if not name:
			continue

		field = frappe.get_doc("Custom Field", name)
		field.update(values)
		field.save(ignore_permissions=True)
