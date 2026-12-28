# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""Geo scoping for a record that is about more than one place.

Core's `onerc_scopeable_doctypes` scopes a doctype on **one** Geo Node field.
Some records are about two places at once — a branch transfer is released by
the branch a volunteer is leaving and accepted by the branch they are joining —
and anchoring one on either field alone hides it from the other branch.

So such a doctype is not registered with core (whose handlers then have no
opinion on it: `enforcement.get_permission_query_conditions` returns "" and
`has_permission` True, and Frappe ANDs every app's answer), and is declared
here instead, through this app's own hook:

    vmmsx_multi_anchor_doctypes = [
        {
            "doctype": "VMMS Branch Transfer",
            "read_fields": ("from_geo_node", "to_geo_node"),
            "write_field": "from_geo_node",
            "role_from_setting": "vmms_branch_transfer_scope_role",
        },
    ]

- **read** (and report, print, export, email, share): the caller holds the role
  at or above *any* of `read_fields`;
- **create, write, delete, submit, cancel**: at or above `write_field`.

Domain-agnostic infrastructure, outside every module package, for the reason
`elevation.py` is: it answers one question for whoever declares a doctype, and
no domain module grows a scope model of its own. It is built entirely from
core's reads — `scope.has_unrestricted_scope` and `scope.get_user_geo_scope`,
the same assignment query core's own scoping uses — so "holds the role at or
above this node" means exactly what it means everywhere else. onerc_core is not
changed.

The role is the society's setting, read on every call. Empty means nobody but an
unrestricted user, the fail-closed answer core gives.
"""

import frappe

HOOK = "vmmsx_multi_anchor_doctypes"
READ_TYPES = ("read", "report", "print", "export", "email", "share", None)


def registration(doctype: str | None) -> dict | None:
	for entry in frappe.get_hooks(HOOK) or []:
		if entry.get("doctype") == doctype:
			return entry

	return None


def role(doctype: str) -> str | None:
	from onerc_core.society.services import config

	entry = registration(doctype)

	if not entry:
		return None

	return config.settings().get(entry["role_from_setting"]) or None


def reach(doctype: str, user: str | None = None) -> set[str] | None:
	"""The nodes `user` covers for `doctype`. None means everywhere."""
	from onerc_core.access.services import scope

	user = user or frappe.session.user

	if scope.has_unrestricted_scope(user):
		return None

	held = role(doctype)

	if not held:
		return set()

	return set(scope.get_user_geo_scope(user, held))


def get_permission_query_conditions(user: str | None = None, doctype: str | None = None, **kwargs) -> str:
	entry = registration(doctype)

	if not entry:
		return ""

	nodes = reach(doctype, user)

	if nodes is None:
		return ""

	if not nodes:
		return "1=0"

	allowed = ", ".join(frappe.db.escape(node) for node in sorted(nodes))
	clauses = [f"`tab{doctype}`.`{field}` IN ({allowed})" for field in entry["read_fields"]]

	return "(" + " OR ".join(clauses) + ")"


def has_permission(doc=None, ptype: str | None = None, user: str | None = None, **kwargs) -> bool:
	if doc is None:
		return True

	doctype = doc.get("doctype") if not isinstance(doc, str) else kwargs.get("doctype")
	entry = registration(doctype)

	if not entry:
		return True

	if isinstance(doc, str):
		doc = frappe.db.get_value(doctype, doc, list(entry["read_fields"]), as_dict=True) or {}

	nodes = reach(doctype, user)

	if nodes is None:
		return True

	if ptype in READ_TYPES:
		return any(doc.get(field) in nodes for field in entry["read_fields"])

	return doc.get(entry["write_field"]) in nodes


# --- anchored through another record -----------------------------------------
#
# The second shape core's one-field scoping cannot say: a record with **no
# place of its own**, whose place is wherever its anchored records are. A member
# is not at a place — their memberships are — so a member record is in a
# coordinator's scope when one of that person's memberships is, and in no
# scope at all through any other route:
#
#     vmmsx_anchored_through_doctypes = [
#         {"doctype": "VMMS Member", "through": "VMMS Membership", "link_field": "member"},
#     ]
#
# - **read** (and report, print, export, email, share): the caller may read at
#   least one `through` record pointing at it, by core's own rule for that
#   doctype — its scope role, its regional reading role, its national one;
# - **write, delete, submit, cancel**: the caller may act on at least one;
# - **create** is not this layer's question. A new record has no anchored record
#   yet, and the first one it gets is scoped on its own when it is written.
#
# Built entirely from core's verdicts (`enforcement.is_in_scope` and
# `enforcement.get_permission_query_conditions` for the `through` doctype), so
# "may read a membership" means here exactly what it means on the membership.
# An unrestricted user, and a national reader for a read, are answered by core
# before any record is looked at — which is what keeps a member with no
# memberships at all visible to them and to nobody else.

THROUGH_HOOK = "vmmsx_anchored_through_doctypes"


def through_registration(doctype: str | None) -> dict | None:
	for entry in frappe.get_hooks(THROUGH_HOOK) or []:
		if entry.get("doctype") == doctype:
			return entry

	return None


def through_query_conditions(user: str | None = None, doctype: str | None = None, **kwargs) -> str:
	from onerc_core.access.services import enforcement

	entry = through_registration(doctype)

	if not entry:
		return ""

	through = entry["through"]
	inner = enforcement.get_permission_query_conditions(user, doctype=through)

	if not inner:
		return ""

	if inner == enforcement.DENY_ALL:
		return enforcement.DENY_ALL

	return (
		f"exists (select 1 from `tab{through}`"
		f" where `tab{through}`.`{entry['link_field']}` = `tab{doctype}`.`name` and ({inner}))"
	)


def through_has_permission(doc=None, ptype: str | None = None, user: str | None = None, **kwargs) -> bool:
	from onerc_core.access.services import registry

	from vmmsx import core_scope

	if doc is None:
		return True

	doctype = doc.get("doctype") if not isinstance(doc, str) else kwargs.get("doctype")
	entry = through_registration(doctype)

	if not entry or ptype == "create":
		return True

	name = doc if isinstance(doc, str) else doc.get("name")

	if not name or not frappe.db.exists(doctype, name):
		return True

	through = entry["through"]
	asked = "read" if ptype in READ_TYPES else ptype

	# Unrestricted, or a national reader asking to read: core says yes before
	# any place is consulted, and a record with no anchored records yet is still
	# theirs to see.
	if core_scope.is_in_scope(through, None, user, ptype=asked):
		return True

	field = registry.geo_node_field(through)
	nodes = set(
		frappe.get_all(
			through,
			filters={entry["link_field"]: name},
			pluck=field,
			# The question is where this person's records are, asked so that
			# the answer can be checked against the caller's scope one by one;
			# what the caller may see is decided by `is_in_scope` below.
			ignore_permissions=True,
		)
	)

	return any(core_scope.is_in_scope(through, node, user, ptype=asked) for node in nodes if node)
