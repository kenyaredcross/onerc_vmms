# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""Core's scope check, asked in the way the installed onerc_core understands.

An onerc_core carrying the reading roles (`deploy/onerc_core-read-role/`) takes a
`ptype`, so a regional or national reader can be let in to read. One without them
takes none, and passing it is a TypeError on every call. There the doctype's own
role answers alone, which is never more than the reading roles would allow.
"""

import inspect

from onerc_core.access.services import enforcement


def is_in_scope(
	doctype: str, geo_node: str | None, user: str | None = None, ptype: str | None = None
) -> bool:
	if "ptype" in inspect.signature(enforcement.is_in_scope).parameters:
		return enforcement.is_in_scope(doctype, geo_node, user, ptype=ptype)

	return enforcement.is_in_scope(doctype, geo_node, user)
