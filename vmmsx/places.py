# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""A place by its own name, the way printed and emailed documents show it.

"Baringo", not "Baringo — KRCS South Rift — Kenya Red Cross Society". The
region and the society above a branch are the society's own structure, and
everybody reading a card, a certificate or a letter already knows them. The
portal applies the same rule to every path it shows (`format.ts::geoPath`).

Read through core's adapter, which owns the geo tree: the place is the first
rung of the path it renders, deepest first. A node at the society itself has a
one-rung path, and that rung is its name.
"""

import frappe
from frappe import _


def place_name(node: str | None) -> str:
	"""The node's own name, or "" when there is no node."""
	if not node:
		return ""

	from onerc_core.geo.services import adapter

	path = adapter.get_full_path(node) or ""

	return path.split(adapter.PATH_SEPARATOR.strip())[0].strip()


def branch_name(node: str | None) -> str:
	"""The office at a place, as a letter names it: "Nairobi County Branch".

	Built from the society's own level name, so a society whose level is already
	called "Branch" reads "Arusha Branch" and not "Arusha Branch Branch". The top
	of the tree is the society itself and keeps its own name.
	"""
	place = place_name(node)
	row = frappe.db.get_value("Geo Node", node, ["geo_level", "parent_geo_node"], as_dict=True) if place else None

	if not row or not row.parent_geo_node:
		return place

	level = (frappe.db.get_value("Geo Level", row.geo_level, "geo_level_name") or "").strip()
	parts = [place]

	if level and not place.casefold().endswith(level.casefold()):
		parts.append(level)
	if not parts[-1].casefold().endswith("branch"):
		parts.append(_("Branch"))

	return " ".join(parts)
