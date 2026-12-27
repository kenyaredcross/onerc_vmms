# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""Move the landing page from the first shipped photographs to the current ones.

Only where a slot still shows the exact picture this app shipped for it. A slot
holding a society's own upload, or cleared on purpose, is left alone. The
description and credit move with the picture, since they belong to it.
"""

import frappe

from vmmsx.content.seeds import default_content

BLOCK_DOCTYPE = "VMMS Content Block"

#: `{content_key: the file first shipped for it}`.
FIRST_SHIPPED = {
	"landing.hero.image": "community-outreach.jpg",
	"landing.card1.image": "first-aid-training.jpg",
	"landing.card2.image": "health-clinic.jpg",
	"landing.card3.image": "training-manual.jpg",
	"landing.card4.image": "community-session.jpg",
	"landing.band1.image": "community-gathering.jpg",
	"landing.band2.image": "ambulance.jpg",
}


def execute():
	for key, was in FIRST_SHIPPED.items():
		name = frappe.db.get_value(
			BLOCK_DOCTYPE,
			{"content_key": key, "image": f"{default_content.IMAGE_BASE}/{was}"},
			"name",
		)

		if not name:
			continue

		filename, alt, credit = default_content.DEFAULT_IMAGES[key]
		frappe.db.set_value(
			BLOCK_DOCTYPE,
			name,
			{
				"image": f"{default_content.IMAGE_BASE}/{filename}",
				"image_alt": alt,
				"image_credit": credit,
			},
		)
