# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""The events screen's door onto Buzz.

Every endpoint delegates to
`vmmsx/buzz/services/events.py`, the seam, and this file adds a DTO boundary and
nothing else. Naming Buzz's doctype here would break the rule
`vmmsx/buzz/tests/test_delegation.py` enforces, and the rule is worth the
indirection — it is what keeps the crossing findable in one place. Managers may
create Buzz events here; Buzz's document still owns permission and validation.

**There is no booking write endpoint here.** Every card's
call to action for a ticket is a full navigation to Buzz's booking page,
because Buzz owns ticket types, coupons, payment, guest verification and
check-in, and each of those is a flow with money or identity in it. A vmmsx
endpoint wrapping any of them would be a second implementation of a rule that
has to stay in step with Buzz's forever, and the first time the two disagreed
somebody would be charged the wrong amount.

**`attend` is not that, and the distinction is the whole reason it is allowed
to exist here.** It writes the society's own record of an intention — this
volunteer told us they mean to be there — which is a fact about a person the
society already holds a file on, not a claim about a seat, a payment or a place
held. The separate manager roster reads Buzz's confirmed tickets without
changing a booking.
`events/services/attendance.py` sets the line out in full, and
`vmmsx/buzz/tests/test_delegation.py` keeps Buzz's ticket read inside the seam.

**The possessive three take no person.** `attending`, `attend` and
`cancel_attendance` derive the profile from the session, the same shape as
`my_queue` and `my_memberships`, so a caller cannot answer on anybody's behalf
and there is no check here to get wrong.

**Signed in, deliberately — with one exception, and it is named.** Everything
here is for people who have joined. `teaser()` is the exception: three events
for the landing page, and its own docstring says why that is a different act
from browsing the society's calendar. Everything else refuses a guest.

**Buzz absent is an ordinary state, not an error.** vmmsx does not declare
`buzz` in `required_apps`. On a site without it readers answer empty, and
the screen says so rather than showing a spinner forever.
"""

import frappe

from vmmsx.buzz.services import events as seam
from vmmsx.events.services import attendance

#: How many events the public teaser shows. Six, because the landing page draws
#: them three to a row and two rows say what a society does without scrolling. It is a constant rather
#: than an argument on purpose: a guest-readable endpoint with nothing to pass
#: it has no input to validate and no limit to talk somebody's way past.
TEASER_ROWS = 6


@frappe.whitelist()
def management_options() -> dict:
	"""Desk's available event choices and whether this caller may create one."""
	return seam.management_options()


@frappe.whitelist()
def managed_events(limit: int = 300) -> dict:
	"""The events the caller manages, including drafts and finished ones."""
	return {"events": _with_counts(seam.managed_events(limit=limit))}


@frappe.whitelist()
def managed_event(event: str) -> dict:
	"""One event as its form edits it. Refused outside the caller's area."""
	return seam.managed_event(event)


@frappe.whitelist(methods=["POST"])
def check_in(event: str, ticket: str) -> dict:
	"""Record that somebody registered for the caller's event has arrived."""
	return seam.check_in(event, ticket)


@frappe.whitelist(methods=["POST"])
def create_event(
	title: str,
	category: str,
	host: str,
	start_date: str,
	start_time: str,
	end_time: str,
	end_date: str | None = None,
	medium: str = "In Person",
	venue: str | None = None,
	short_description: str | None = None,
	about: str | None = None,
	time_zone: str | None = None,
	banner_image: str | None = None,
	card_image: str | None = None,
	geo_node: str | None = None,
	free_event: int = 0,
	is_published: int = 0,
	external_registration_page: int = 0,
	registration_url: str | None = None,
	registrations_close_at: str | None = None,
	publish_at: str | None = None,
) -> dict:
	"""Create the same Buzz Event Desk creates, with Buzz's validation.

	Buzz's own event managers may place one anywhere; a coordinator only in their
	own area.
	"""
	return seam.create_event(locals())


@frappe.whitelist(methods=["POST"])
def update_event(
	event: str,
	title: str,
	category: str,
	host: str,
	start_date: str,
	start_time: str,
	end_time: str,
	end_date: str | None = None,
	medium: str = "In Person",
	venue: str | None = None,
	short_description: str | None = None,
	about: str | None = None,
	time_zone: str | None = None,
	banner_image: str | None = None,
	card_image: str | None = None,
	free_event: int = 0,
	is_published: int = 0,
	external_registration_page: int = 0,
	registration_url: str | None = None,
	registrations_close_at: str | None = None,
	publish_at: str | None = None,
) -> dict:
	"""Save changes to an event the caller manages, publishing or withdrawing it included."""
	return seam.update_event(event, locals())


@frappe.whitelist(methods=["POST"])
def set_published(event: str, is_published: int = 0, publish_at: str | None = None) -> dict:
	"""Change only whether an event the caller manages is published, or when it will be."""
	return seam.set_published(event, bool(frappe.utils.cint(is_published)), publish_at)


@frappe.whitelist(allow_guest=True)
def teaser() -> dict:
	"""The next few events, for the landing page a signed-out visitor reads.

	**This is the third `allow_guest` endpoint in the app**, after
	`content.surface` and `society.branding`, and it is worth saying out loud
	rather than slipping past. The justification is the same shape as theirs and
	rests on what is returned rather than on who asked: every row here is a Buzz
	event with `is_published` set, which is the flag Buzz's *own* public pages
	read. Buzz already serves each of these at `/b/<route>` to anybody with the
	address. Nothing is disclosed here that a society has not already published
	to the world.

	**It is a teaser, not the calendar, and the difference is the whole point.**
	Six rows, no search, no filters, no date window and no way to page. A
	visitor sees what is on soon; the society's full calendar, and saying you
	mean to be there, are for people who have joined — that is `upcoming()` and
	`attend()`, and both still refuse a guest. The landing page says so in as
	many words and offers the way in.

	The DTO is `_as_card`, unchanged, so a card on the landing page and a card in
	the portal are the same record described the same way. A narrower shape for
	guests would be a second answer to "what is an event" that has to be kept in
	step with the first, and every field on it is already public.

	`available` travels with the rows for the reason `upcoming()` gives: a
	society without Buzz and a society with nothing scheduled are different
	sentences, and the page decides what to draw once.
	"""
	return {
		"available": seam.is_available(),
		"events": seam.upcoming(limit=TEASER_ROWS),
	}


@frappe.whitelist()
def upcoming(
	search: str | None = None,
	category: str | None = None,
	near: str | None = None,
	venue: str | None = None,
	host: str | None = None,
	date_from: str | None = None,
	date_to: str | None = None,
	limit: int = 60,
) -> dict:
	"""Published events that have not finished, soonest first.

	`available` travels with the rows rather than being a second endpoint,
	because the screen needs it at the moment it decides what to draw: no events
	because Buzz is not installed and no events because none are scheduled are
	different sentences to put in front of somebody, and asking twice would mean
	a page that changes its mind after it has rendered.
	"""
	events = seam.upcoming(
		search=search,
		category=category,
		near=near,
		venue=venue,
		host=host,
		date_from=date_from,
		date_to=date_to,
		limit=limit,
	)

	return {
		"available": seam.is_available(),
		"events": _with_counts(events),
	}


@frappe.whitelist(allow_guest=True)
def detail(event: str) -> dict | None:
	"""One published event in full, for the screen a card opens.

	**Guest-readable**, so somebody can read about an event before deciding to
	have an account. It is the page Buzz already serves at `/b/<route>` to
	anybody, and nothing more: how many people said they are coming is the
	society's own planning figure and is left out for a visitor.

	**The card and this answer the same question at two depths, and the boundary
	is identical**: `is_published`, which is Buzz's own decision. Naming a
	docname buys nothing a caller could not already see in the listing, so there
	is no permission check to get wrong and none to forget.

	None rather than an error for an event that is not there or not published:
	an old link is an ordinary thing to follow, and the screen says so.

	Booking is still Buzz's. The detail screen has more room for the call to
	action than a card does and it is the same call to action — a full navigation
	to `href`. There is no ticket, price or availability in this DTO, because
	acquiring one is a flow with money in it that this app does not re-implement.
	"""
	found = seam.detail(event)

	if not found:
		return None

	# How many people have told the society they mean to be there. Ours, not
	# Buzz's — see `attendance.counts` for why the two are different numbers and
	# why this one is the one a branch plans around.
	if frappe.session.user == "Guest":
		return found

	return {**found, "going": attendance.count(event)}


@frappe.whitelist()
def attendees(event: str, limit: int = 200) -> dict:
	"""Who said they are coming. For the coordinator's screen, not the volunteer's.

	**The only endpoint in this file that names other people, and the only one
	with a permission check.** Everything else here is either public listing data
	or the caller's own answer derived from their session. This one hands back a
	roster, so it asks the framework the plain question — may this person read
	the attendance register, or do they manage this event — and refuses
	otherwise. No self-service role holds
	that permission and none should: somebody who ticked "I will be there" told
	their branch, not the whole site.

	The number is served beside the roster rather than counted from it, so a
	screen showing "20 going" above a list capped at `limit` says something true.
	"""
	if not (frappe.has_permission(attendance.ATTENDANCE_DOCTYPE, "read") or seam.can_manage(event)):
		frappe.throw(
			frappe._("You are not allowed to see who is attending."), frappe.PermissionError
		)

	return {
		"event": event,
		"going": attendance.count(event),
		"attendees": attendance.roster(event, limit=limit),
	}


@frappe.whitelist()
def registrations(event: str, start: int = 0, limit: int = 100) -> dict:
	"""Confirmed Buzz registrations for managers; Buzz remains the booking authority."""
	return seam.registrations(event, start=start, limit=limit)


def _with_counts(events: list[dict]) -> list[dict]:
	"""Put the society's own attendance number on each card, in one query."""
	tally = attendance.counts([row.get("event") for row in events])

	return [{**row, "going": tally.get(row.get("event"), 0)} for row in events]


@frappe.whitelist()
def attending(include_finished: int = 0) -> dict:
	"""What the logged-in person has said they are going to, soonest first.

	Takes no person, so it cannot be pointed at anybody else's diary.

	**The identifiers are ours and the events are Buzz's**, joined here and
	nowhere else. `attendance.my_events()` holds nothing but identifiers, so an
	event whose details changed after somebody said yes comes back changed, and
	one the society has since unpublished comes back not at all rather than as a
	card describing something that is no longer on.

	`include_finished` is what the calendar asks for and the events screen does
	not: looking back at what you turned up to last month is reasonable on a
	grid of days and confusing under a heading that says upcoming.
	"""
	names = attendance.my_events()

	return {
		"available": seam.is_available(),
		# The identifiers travel with the cards. A person may have answered for
		# an event that has since been unpublished, and the screen needs to be
		# able to tell "you are attending nothing" from "the one thing you were
		# attending is no longer listed" without asking a second time.
		"answered": names,
		"events": _with_counts(
			seam.by_names(names, include_finished=bool(int(include_finished or 0)))
		),
	}


@frappe.whitelist(methods=["POST"])
def attend(event: str) -> dict:
	"""Say you intend to be at an event. Idempotent.

	**Not a booking.** See this module's docstring: it records what the person
	told their society, which is the thing a coordinator plans a branch's week
	around. It holds no seat and takes no money, and the screen that calls it is
	careful never to say otherwise.

	The event is checked against the published listing before the answer is
	kept, so a docname somebody guessed or an event that has been withdrawn
	cannot leave a row pointing at nothing. An event that has already ended is
	refused too: the calendar shows past events, the old site's among them, and
	planning to attend one of those is not something a branch can use.
	"""
	found = seam.detail(event)

	if not found:
		frappe.throw(frappe._("That event is not on."), frappe.DoesNotExistError)

	if seam.has_ended(found):
		frappe.throw(frappe._("That event has ended."))

	return attendance.attend(event)


@frappe.whitelist(methods=["POST"])
def cancel_attendance(event: str) -> dict:
	"""Withdraw the intention. Idempotent, and it does not check the listing.

	Deliberately asymmetric with `attend`. Saying yes to something that is not
	on is a mistake worth refusing; taking back an answer is never one, and an
	event unpublished after somebody said they were coming is exactly when a
	person most wants the answer off their list.
	"""
	return attendance.cancel(event)


@frappe.whitelist()
def calendar(date_from: str, date_to: str) -> dict:
	"""Every published event touching a window, and which of them are yours.

	One request rather than two, because the grid cannot draw a single day
	correctly until it knows both: a day carrying an event the person is going
	to is marked differently from a day merely carrying an event, and asking
	separately would mean a calendar that changes its markings after it has
	rendered.

	`attending` is a list of identifiers rather than a flag on each card,
	because the same event appears on the grid whether or not it is theirs and a
	second DTO shape for the same record is how two screens start disagreeing
	about what an event is.
	"""
	return {
		"available": seam.is_available(),
		"events": seam.in_range(date_from, date_to),
		"attending": attendance.my_events(),
		# Holding a ticket is Buzz's record and saying yes is ours, so they stay
		# two lists. Either one puts the event on the person's own calendar.
		"registered": seam.registered_events(),
	}


@frappe.whitelist()
def filters() -> dict:
	"""What the pickers on the events screen offer.

	Categories come from Buzz. Places come from core's adapter through the geo
	endpoint the volunteer application's picker already uses, so this returns
	only the categories and leaves the geo picker to `api/geo.py` — one tree
	reader, not two.
	"""
	return {
		"available": seam.is_available(),
		"categories": seam.categories(),
		# Where something is on, and who is running it. Both are drawn from the
		# events that are actually upcoming rather than from the society's whole
		# venue book, so a picker never offers a place with nothing at it.
		"venues": seam.venues(),
		"hosts": seam.hosts(),
	}
