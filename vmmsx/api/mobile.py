# Copyright (c) 2026, Lennox Mwita and contributors
# For license information, please see license.txt

"""The native mobile app's door into vmmsx.

The portal signs in with a Frappe session cookie and CSRF token. A native app
cannot hold either comfortably, so it signs in once with a password and keeps a
per-user API key and secret, sent as `Authorization: token key:secret` on every
later call. Frappe already honours that header on every whitelisted method, so
everything past sign-in is the same `vmmsx.api.*` surface the portal uses.

This module adds only what the portal has no need for:

- `login` / `logout`: issue and revoke the token.
- `bootstrap`: the home screen's nine reads in one round trip, so a volunteer on
  a slow connection waits for one request rather than nine.
- `my_cards`: the caller's cards as fields rather than rendered HTML, so the app
  can draw the card and its QR natively and keep it offline.
- `register_device`: the phone's push token, so invitations, tasks and branch
  announcements also arrive as a push (`notifications/services/push.py`).

Nothing here decides anything. Each read is the existing possessive endpoint,
called as a function.
"""

import frappe
from frappe import _
from frappe.auth import get_login_attempt_tracker, validate_ip_address
from frappe.core.doctype.activity_log.activity_log import add_authentication_log
from frappe.rate_limiter import rate_limit
from frappe.twofactor import should_run_2fa
from frappe.utils.password import set_encrypted_password

from vmmsx.api import cards as cards_api
from vmmsx.api import consent as consent_api
from vmmsx.api import deployment as deployment_api
from vmmsx.api import events as events_api
from vmmsx.api import member as member_api
from vmmsx.api import notifications as notifications_api
from vmmsx.api import opportunities as opportunities_api
from vmmsx.api import registration as registration_api
from vmmsx.api import tasks as tasks_api
from vmmsx.api import volunteer as volunteer_api
from vmmsx.cards.services import card as card_frame
from vmmsx.member.services import card as member_card
from vmmsx.notifications.services import push
from vmmsx.volunteer.services import card as volunteer_card

KEY_LENGTH = 15
SECRET_LENGTH = 32
INVALID = "Invalid login credentials"


# --- sign in and out ------------------------------------------------------


@frappe.whitelist(allow_guest=True, methods=["POST"])
@rate_limit(limit=10, seconds=5 * 60)
def login(usr: str, pwd: str) -> dict:
	"""Check a password and hand back an API key and a fresh secret.

	The secret is rotated on every sign-in, so signing in on a new phone signs the
	old one out. That is the safe default for a device that can be lost.

	Authentication follows `frappe.auth.LoginManager.authenticate` step for step
	(credential lookup, enabled check, login-attempt lockouts, IP allowlist,
	authentication log) without creating a session, because the app never uses
	one.
	"""
	user = _authenticate(usr, pwd)

	if should_run_2fa(user):
		frappe.throw(
			_("This account uses two-step sign-in, which the app does not support yet. Sign in on the web."),
			frappe.AuthenticationError,
		)

	api_key = frappe.db.get_value("User", user, "api_key")

	if not api_key:
		api_key = frappe.generate_hash(length=KEY_LENGTH)
		frappe.db.set_value("User", user, "api_key", api_key, update_modified=False)

	api_secret = frappe.generate_hash(length=SECRET_LENGTH)
	set_encrypted_password("User", user, api_secret, "api_secret")

	add_authentication_log(_("{0} signed in to the mobile app").format(user), user)

	return {
		"api_key": api_key,
		"api_secret": api_secret,
		"user": user,
		"full_name": frappe.db.get_value("User", user, "full_name") or user,
	}


@frappe.whitelist(methods=["POST"])
def logout(device_token: str | None = None) -> dict:
	"""Rotate the caller's secret so the token the app held stops working.

	Pushes to the phone stop too: the one named, or every phone of theirs when
	the app has no push token to name.
	"""
	user = frappe.session.user

	if user and user != "Guest":
		push.unregister(user, device_token)
		set_encrypted_password("User", user, frappe.generate_hash(length=SECRET_LENGTH), "api_secret")
		add_authentication_log(_("{0} signed out of the mobile app").format(user), user, operation="Logout")

	return {"ok": True}


def _authenticate(usr: str, pwd: str) -> str:
	"""The user these credentials belong to, or an AuthenticationError."""
	from frappe.core.doctype.user.user import User

	if not (usr and pwd):
		_fail(_("Incomplete login details"), usr)

	ip_tracker = get_login_attempt_tracker(getattr(frappe.local, "request_ip", None) or "unknown")
	found = User.find_by_credentials(usr, pwd)

	if not found:
		ip_tracker and ip_tracker.add_failure_attempt()
		_fail(INVALID, usr)

	user_tracker = get_login_attempt_tracker(found.name)

	if not found.is_authenticated or not found.enabled:
		user_tracker and user_tracker.add_failure_attempt()
		ip_tracker and ip_tracker.add_failure_attempt()
		_fail(INVALID, found.name)

	user_tracker and user_tracker.add_success_attempt()
	ip_tracker and ip_tracker.add_success_attempt()

	validate_ip_address(found.name)

	return found.name


def _fail(message: str, user: str | None) -> None:
	add_authentication_log(message, user or _("Unknown User"), status="Failed")

	# The failure log must survive the rollback the error causes, as it does in
	# LoginManager.fail. Not inside a test, whose transaction is the test's own.
	if not frappe.flags.in_test:
		frappe.db.commit()  # nosemgrep
	frappe.throw(_(message), frappe.AuthenticationError)


@frappe.whitelist(methods=["GET"])
@rate_limit(limit=30, seconds=60 * 10)
def web_session(redirect: str = "/") -> None:
	"""Open a page of this site, signed in, from the app.

	The app holds a token, not a browser session, and companion apps such as
	Elections (`/elections`) are web pages that read the browser session. The
	app opens this URL in its web view with the token in the Authorization
	header; it becomes an ordinary session for the same user and the web view
	lands on `redirect`, signed in, without a second login.

	Only a token-authenticated request may do this. A browser cannot be made to
	send the header, so a link on another site cannot start a session here.
	`redirect` must be a path on this site.
	"""
	user = frappe.session.user
	header = frappe.get_request_header("Authorization") or ""

	if user == "Guest" or not header.lower().startswith("token "):
		frappe.throw(_("Sign in to the app first."), frappe.PermissionError)

	target = (redirect or "/").strip()

	if not target.startswith("/") or target.startswith("//") or "\\" in target:
		frappe.throw(_("Only a page on this site can be opened."), frappe.ValidationError)

	frappe.local.login_manager.login_as(user)
	# A GET is not committed by the request cycle; the new session must be.
	frappe.db.commit()  # nosemgrep

	frappe.local.response["type"] = "redirect"
	frappe.local.response["location"] = target


@frappe.whitelist(methods=["POST"])
def register_device(token: str, platform: str | None = None) -> dict:
	"""Remember the caller's phone for push notifications. Idempotent."""
	push.register(frappe.session.user, token, platform)

	return {"ok": True}


# --- the home screen ------------------------------------------------------


@frappe.whitelist()
def bootstrap() -> dict:
	"""Everything the app's home screen draws, in one call (about fourteen reads).

	Each key is exactly what the same-named portal endpoint returns, so the app's
	types are the portal's types. Every one of them answers None or empty for
	somebody who is not yet a volunteer or member, which the home screen reads
	as "show the join choice".
	"""
	return {
		"user": frappe.session.user,
		"volunteer": volunteer_api.my_volunteer(),
		"profile": registration_api.my_profile(),
		"account": registration_api.my_account(),
		"unread": notifications_api.unread_count()["unread"],
		"invitations": deployment_api.my_invitations(),
		"tasks": tasks_api.my_tasks(include_closed=0),
		"memberships": member_api.my_memberships(),
		"open_registrations": registration_api.my_open_registrations(),
		"outstanding_declarations": consent_api.my_outstanding_declarations(),
		# The home screen's content beyond the counts, each capped small: the
		# screen shows a few of each and links to the full list.
		"deployments": deployment_api.my_deployments(),
		"hours": volunteer_api.my_time_logs(limit=3),
		"notifications": notifications_api.my_notifications(limit=3)["notifications"],
		"events": events_api.upcoming(limit=4),
		"opportunities": opportunities_api.browse(limit=3),
	}


# --- cards ----------------------------------------------------------------


@frappe.whitelist()
def my_cards() -> dict:
	"""The caller's volunteer and member cards as plain fields, for drawing natively.

	The same facts `cards.verify` discloses to a stranger who scans the card, plus
	the holder's photo and the QR target. A card the society does not issue, or the
	caller does not hold, is None, matching `cards.my_volunteer_card`.
	"""
	volunteer = cards_api._my_volunteer()
	membership = cards_api._my_membership()

	return {
		"volunteer": _volunteer_card(volunteer) if volunteer else None,
		"member": _member_card(membership) if membership else None,
	}


def _volunteer_card(volunteer) -> dict | None:
	if not volunteer_card.holds_card(volunteer):
		return None

	return _card("volunteer", volunteer, volunteer.red_profile, volunteer_card.verify_dto(volunteer))


def _member_card(membership) -> dict:
	profile = frappe.db.get_value("VMMS Member", membership.member, "red_profile")

	return _card("member", membership, profile, member_card.verify_dto(membership))


def _card(kind: str, doc, red_profile: str | None, facts: dict) -> dict:
	frame = card_frame.frame(doc)

	return {
		**facts,
		"type": kind,
		"name": doc.name,
		"photo": frappe.db.get_value("Red Profile", red_profile, "profile_photo") if red_profile else None,
		"society_name": frame["society_name"],
		"society_logo": frame["society_logo"],
		"verify_url": frame["verify_url"],
	}


# --- browsing before signing in ---------------------------------------------
#
# The app lets people look before they sign in: what the society is recruiting
# for, what membership costs, what events are coming up. Each endpoint below is
# a guest door onto a read that is already public in substance (published Job
# Openings, published Buzz events, active membership types and their prices),
# delegating to the existing function so there is one answer, not two. Nothing
# here names a person or reads anything about one. Acting (applying, joining,
# booking) still needs a session and goes through the signed-in endpoints.

from vmmsx.api import society as society_api  # noqa: E402


@frappe.whitelist(allow_guest=True)
def public_home() -> dict:
	"""The signed-out home screen in one call."""
	return {
		"branding": society_api.branding(),
		"figures": society_api.figures(),
		"events": events_api.upcoming(limit=4),
		"opportunities": opportunities_api.browse(limit=4),
		"membership_types": member_api.membership_types()["types"],
	}


@frappe.whitelist(allow_guest=True)
def public_opportunities(search: str | None = None, department: str | None = None) -> dict:
	return opportunities_api.browse(search=search, department=department)


@frappe.whitelist(allow_guest=True)
def public_opportunity(name: str) -> dict | None:
	return opportunities_api.detail(name)


@frappe.whitelist(allow_guest=True)
def public_opportunity_filters() -> dict:
	return opportunities_api.filters()


@frappe.whitelist(allow_guest=True)
def public_events(
	search: str | None = None,
	category: str | None = None,
	venue: str | None = None,
	host: str | None = None,
	date_from: str | None = None,
	date_to: str | None = None,
) -> dict:
	return events_api.upcoming(
		search=search, category=category, venue=venue, host=host, date_from=date_from, date_to=date_to
	)


@frappe.whitelist(allow_guest=True)
def public_event(event: str) -> dict | None:
	return events_api.detail(event)


@frappe.whitelist(allow_guest=True)
def public_event_filters() -> dict:
	return events_api.filters()


@frappe.whitelist(allow_guest=True)
def public_membership_types() -> dict:
	"""Active types with their prices, plus the questions and declarations a joiner sees."""
	return member_api.membership_types()


# --- event bookings ----------------------------------------------------------
#
# Registration itself goes through Buzz's own booking API (buzz.api.booking:
# get_event_booking_data, process_booking, get_booking_details), which the app
# calls directly as the signed-in user. Buzz has no "my bookings" read for an
# app, so this is it: the caller's own Event Bookings and their tickets.

BOOKING_DOCTYPE = "Event Booking"


@frappe.whitelist()
def my_event_bookings() -> list[dict]:
	"""The caller's own event bookings, newest first, with their tickets.

	Possessive: filtered on `Event Booking.user` being the session user, so it can
	only ever answer for the caller. Cancelled bookings are left out.
	"""
	user = frappe.session.user
	if not user or user == "Guest" or "buzz" not in frappe.get_installed_apps():
		return []

	bookings = frappe.get_all(
		BOOKING_DOCTYPE,
		filters={"user": user, "docstatus": ["!=", 2]},
		fields=["name", "event", "status", "payment_status", "total_amount", "currency", "docstatus", "creation"],
		order_by="creation desc",
		limit_page_length=100,
		ignore_permissions=True,
	)
	if not bookings:
		return []

	event_ids = list({b.event for b in bookings})
	events = {
		str(e.name): e
		for e in frappe.get_all(
			"Buzz Event",
			filters={"name": ["in", event_ids]},
			fields=["name", "title", "route", "start_date", "end_date", "start_time", "end_time", "venue", "medium"],
			ignore_permissions=True,
		)
	}
	tickets = frappe.get_all(
		"Event Ticket",
		filters={"booking": ["in", [b.name for b in bookings]], "docstatus": ["!=", 2]},
		fields=["name", "booking", "attendee_name", "attendee_email", "ticket_type"],
		ignore_permissions=True,
	)
	# Ticket type names are integers on the doctype but strings on the ticket.
	type_titles = {
		str(t.name): t.title
		for t in frappe.get_all(
			"Event Ticket Type",
			filters={"name": ["in", list({t.ticket_type for t in tickets}) or [""]]},
			fields=["name", "title"],
			ignore_permissions=True,
		)
	}

	out = []
	for b in bookings:
		event = events.get(str(b.event)) or {}
		out.append(
			{
				"booking": b.name,
				"event": str(b.event),
				"event_title": event.get("title"),
				"route": event.get("route"),
				"start_date": str(event.get("start_date") or ""),
				"end_date": str(event.get("end_date") or ""),
				"start_time": str(event.get("start_time") or ""),
				"venue": event.get("venue") or event.get("medium") or "",
				"status": b.status,
				"payment_status": b.payment_status,
				"confirmed": b.docstatus == 1,
				"total_amount": b.total_amount or 0,
				"currency": b.currency,
				"tickets": [
					{
						"ticket": t.name,
						"attendee_name": t.attendee_name,
						"attendee_email": t.attendee_email,
						"ticket_type": type_titles.get(str(t.ticket_type), t.ticket_type),
					}
					for t in tickets
					if t.booking == b.name
				],
			}
		)
	return out
