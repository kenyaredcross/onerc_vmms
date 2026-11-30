# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""A person's professions: up to five, from the society's own register.

Somebody can be a nurse and a driver. The single `vmms_profession` Link this
replaced could only say one of those, so a coordinator searching for drivers
never found the nurse who also drives. `patches/install_profession_list.py`
puts a `Table MultiSelect` beside it, copies every held answer across and hides
the old field; this module is the only place that reads or writes the list, so
every screen and every search agrees about what a person holds.

**A person matches any profession they hold.** Every filter goes through
`profiles_holding` or `sql_holds`, which ask "is this one of theirs", never
"is this their first".

**"Other" stays one register row.** The free text behind it
(`vmms_other_profession`) is one person's wording; it is shown in place of
"Other" on their own record and never becomes a row, a count or a filter.
"""

import frappe
from frappe import _

PROFILE_DOCTYPE = "Red Profile"
PROFESSION_DOCTYPE = "Profession"
FIELD = "vmms_professions"
SELECTOR_DOCTYPE = "VMMS Profession Selector"
OTHER_FIELD = "vmms_other_profession"
OTHER = "Other"

# Enough for a real double or triple career, and few enough that ticking
# everything to appear in every search is not an option.
MAX_PROFESSIONS = 5

# `in (...)` lists stay a size every database accepts.
_CHUNK = 1000


def installed() -> bool:
	"""Whether this site has the list yet. False between a code deploy and its migrate."""
	return frappe.get_meta(PROFILE_DOCTYPE).has_field(FIELD)


def of_profile(profile: str) -> list[str]:
	"""The professions one person holds, in the order they chose them."""
	return of_profiles([profile]).get(profile, [])


def of_profiles(profiles) -> dict[str, list[str]]:
	"""{red_profile: [profession, ...]} for these people. People holding none are absent."""
	held: dict[str, list[str]] = {}
	names = [name for name in dict.fromkeys(profiles or []) if name]

	if not names or not installed():
		return held

	for start in range(0, len(names), _CHUNK):
		for row in frappe.get_all(
			SELECTOR_DOCTYPE,
			filters={
				"parenttype": PROFILE_DOCTYPE,
				"parentfield": FIELD,
				"parent": ("in", names[start : start + _CHUNK]),
			},
			fields=["parent", "profession"],
			order_by="parent asc, idx asc",
		):
			if row.profession and row.profession not in held.get(row.parent, []):
				held.setdefault(row.parent, []).append(row.profession)

	return held


def labels(held: list[str], other_text: str | None) -> list[str]:
	"""What to show for these professions: "Other" becomes what the person typed, when they typed something."""
	other_text = (other_text or "").strip()
	return [other_text if profession == OTHER and other_text else profession for profession in held]


def label_of_profile(profile: str) -> str | None:
	"""One line naming everything this person does — "Nurse, Driver" — or None."""
	return described(profile)["profession"]


def described(profile: str) -> dict:
	"""`{professions, profession}`: the register names, and the one line a person reads.

	A screen shows the line; a control that needs a real register value — the
	surge roster's profession, say — reads the names.
	"""
	held = of_profile(profile)

	if not held:
		return {"professions": [], "profession": None}

	other_text = (
		frappe.db.get_value(PROFILE_DOCTYPE, profile, OTHER_FIELD)
		if OTHER in held and frappe.get_meta(PROFILE_DOCTYPE).has_field(OTHER_FIELD)
		else None
	)
	return {"professions": held, "profession": ", ".join(labels(held, other_text))}


def profiles_holding(wanted, among=None) -> set[str]:
	"""Profiles holding any of `wanted`. Limited to `among` when it is given."""
	wanted = [value for value in dict.fromkeys(wanted or []) if value]

	if not wanted or not installed():
		return set()

	filters = {"parenttype": PROFILE_DOCTYPE, "parentfield": FIELD, "profession": ("in", wanted)}

	if among is None:
		return set(frappe.get_all(SELECTOR_DOCTYPE, filters=filters, pluck="parent", distinct=True))

	found: set[str] = set()
	names = sorted(set(among))

	for start in range(0, len(names), _CHUNK):
		found.update(
			frappe.get_all(
				SELECTOR_DOCTYPE,
				filters={**filters, "parent": ("in", names[start : start + _CHUNK])},
				pluck="parent",
				distinct=True,
			)
		)

	return found


def sql_holds(profile_column: str, placeholder: str) -> str:
	"""An `exists (...)` condition: the profile in `profile_column` holds one of `placeholder`.

	`placeholder` is the query's own parameter for a value or a tuple — `%s` or
	`%(professions)s` — and the caller supplies the value. `profile_column` is
	always a column reference written in code, never user input.
	"""
	return f"""exists (
		select 1 from `tab{SELECTOR_DOCTYPE}` held_profession
		where held_profession.parent = {profile_column}
			and held_profession.parenttype = '{PROFILE_DOCTYPE}'
			and held_profession.parentfield = '{FIELD}'
			and held_profession.profession in {placeholder}
	)"""


def rows(supplied) -> list[dict]:
	"""The rows the list stores, from plain register names sent by a browser.

	Unknown names are dropped rather than refused, the rule `_disability_rows`
	follows: an applicant is not asked to account for a register row deleted
	since their form loaded. Duplicates collapse. More than `MAX_PROFESSIONS` is
	refused, because silently keeping the first five would drop a choice the
	person made without telling them.
	"""
	if isinstance(supplied, str):
		supplied = frappe.parse_json(supplied) if supplied.strip().startswith("[") else [supplied]

	keys = [key for key in dict.fromkeys(str(value or "").strip() for value in supplied or []) if key]
	assert_within_limit(len(keys))

	if not keys:
		return []

	known = set(
		frappe.get_all(PROFESSION_DOCTYPE, filters={"name": ("in", keys)}, pluck="name", ignore_permissions=True)
	)
	return [{"profession": key} for key in keys if key in known]


def assert_within_limit(count: int) -> None:
	if count > MAX_PROFESSIONS:
		frappe.throw(
			_("Choose up to {0} professions.").format(MAX_PROFESSIONS),
			frappe.ValidationError,
			title=_("Too Many Professions"),
		)


def validate_profile(doc, method=None) -> None:
	"""Red Profile `validate`: the same list rules on the desk as on the portal.

	Duplicates collapse, the limit holds, and the free text behind "Other" is
	cleared once "Other" is no longer chosen — otherwise it would come back the
	day somebody chose "Other" again, describing a job they no longer said.
	"""
	if not doc.meta.has_field(FIELD):
		return

	seen: set[str] = set()
	kept = []

	for row in doc.get(FIELD) or []:
		if row.profession and row.profession not in seen:
			seen.add(row.profession)
			kept.append(row)

	if len(kept) != len(doc.get(FIELD) or []):
		doc.set(FIELD, kept)

	assert_within_limit(len(kept))

	if OTHER not in seen and doc.meta.has_field(OTHER_FIELD) and doc.get(OTHER_FIELD):
		doc.set(OTHER_FIELD, None)
