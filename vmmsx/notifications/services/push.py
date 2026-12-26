# Copyright (c) 2026, Lennox Mwita and contributors
# For license information, please see license.txt

"""Push notifications to the mobile app, alongside the in-app feed.

**Not a new source of notifications.** Everything a person is told already
lands in one of the two places `delivery.py` merges: `VMMS Notification`
(a branch announcement fanned out to them) or Frappe's `Notification Log`
(invitations, tasks, approvals, through `direct.tell`). This module listens to
both inserts and, when the recipient has a phone registered, sends the same
title to it. The feed stays the record; a push is only a nudge to open it.

**Sent after commit, in the background.** A push that went out for a row the
transaction then rolled back would tell somebody about nothing, and an HTTP
call to the push service has no business holding a request open.

**Expo's push service** carries the message to FCM and APNs, so the society
holds no Firebase or Apple keys here. A token the service reports as gone is
disabled so it is never tried again.
"""

import frappe
from frappe.utils import now_datetime

DEVICE_DOCTYPE = "VMMS Mobile Device"
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
PLATFORMS = ("android", "ios")
# Expo accepts up to 100 messages per request.
BATCH = 100


# --- devices --------------------------------------------------------------


def register(user: str, token: str, platform: str | None = None) -> None:
	"""Remember this phone for this user. A token moves to whoever signed in last."""
	if not token or not token.startswith(("ExponentPushToken[", "ExpoPushToken[")):
		frappe.throw(frappe._("That is not a push token this app can use."), frappe.ValidationError)

	platform = platform if platform in PLATFORMS else None
	existing = frappe.db.get_value(DEVICE_DOCTYPE, {"token": token}, "name")
	values = {"user": user, "platform": platform, "enabled": 1, "last_seen": now_datetime(), "disabled_reason": None}

	if existing:
		frappe.db.set_value(DEVICE_DOCTYPE, existing, values, update_modified=False)
		return

	doc = frappe.get_doc({"doctype": DEVICE_DOCTYPE, "token": token, **values})
	# Elevated: a person registering their own phone holds no permission on this
	# register, and the only user it can be written for is the session's own.
	doc.insert(ignore_permissions=True)


def unregister(user: str, token: str | None = None, reason: str = "Signed out") -> None:
	"""Stop pushing to this user's phone (or all their phones when no token is given)."""
	filters = {"user": user, "enabled": 1}
	if token:
		filters["token"] = token

	for name in frappe.get_all(DEVICE_DOCTYPE, filters=filters, pluck="name"):
		frappe.db.set_value(DEVICE_DOCTYPE, name, {"enabled": 0, "disabled_reason": reason}, update_modified=False)


def _tokens(user: str) -> list[str]:
	if not user or user in ("Guest", "Administrator"):
		return []
	return frappe.get_all(DEVICE_DOCTYPE, filters={"user": user, "enabled": 1}, pluck="token")


# --- the two listeners ----------------------------------------------------


def on_notification_log(doc, method=None) -> None:
	"""A framework notification (invitation, task, approval) for one user."""
	link = ""
	if doc.get("document_type") and doc.get("document_name"):
		link = _portal_link(doc.document_type, doc.document_name)

	notify(doc.get("for_user"), _plain(doc.get("subject")) or "You have a new notification", "", link)


def on_vmms_notification(doc, method=None) -> None:
	"""A branch announcement fanned out to one user."""
	announcement = frappe.db.get_value(
		"VMMS Announcement", doc.get("announcement"), ["title", "summary", "link_href"], as_dict=True
	)
	if not announcement:
		return

	notify(doc.get("recipient"), announcement.title or "", _plain(announcement.summary), announcement.link_href or "")


def notify(user: str | None, title: str, body: str = "", href: str = "") -> None:
	"""Queue one push to every enabled phone this user has. Cheap when they have none."""
	tokens = _tokens(user or "")
	if not tokens or not title:
		return

	frappe.enqueue(
		"vmmsx.notifications.services.push.send",
		queue="short",
		enqueue_after_commit=True,
		tokens=tokens,
		title=title[:180],
		body=(body or "")[:400],
		href=href,
	)


# --- sending --------------------------------------------------------------


def send(tokens: list[str], title: str, body: str = "", href: str = "") -> None:
	"""Background job: hand the messages to Expo and disable tokens it says are gone."""
	import requests

	messages = [
		{"to": token, "title": title, "body": body, "sound": "default", "data": {"href": href}}
		for token in tokens
	]

	for start in range(0, len(messages), BATCH):
		chunk = messages[start : start + BATCH]
		try:
			response = requests.post(EXPO_PUSH_URL, json=chunk, timeout=15)
			response.raise_for_status()
			tickets = response.json().get("data") or []
		except Exception:
			frappe.log_error(title="Mobile push failed", message=frappe.get_traceback())
			continue

		for message, ticket in zip(chunk, tickets, strict=False):
			details = ticket.get("details") or {}
			if ticket.get("status") == "error" and details.get("error") == "DeviceNotRegistered":
				name = frappe.db.get_value(DEVICE_DOCTYPE, {"token": message["to"]}, "name")
				if name:
					frappe.db.set_value(
						DEVICE_DOCTYPE, name, {"enabled": 0, "disabled_reason": "Token no longer registered"}
					)

	frappe.db.commit()  # nosemgrep: background job, token updates must persist


# --- helpers --------------------------------------------------------------

# Where the app has a screen for a record, the portal path that `links.ts` in the
# app turns into that screen.
_PORTAL_PATHS = {
	"VMMS Deployment Assignment": "/portal/deployments/requests/{name}",
	"VMMS Task": "/portal/tasks/{name}",
	"VMMS Membership": "/portal/membership",
}


def _portal_link(doctype: str, name: str) -> str:
	path = _PORTAL_PATHS.get(doctype)
	return path.format(name=name) if path else ""


def _plain(value: str | None) -> str:
	from frappe.utils import strip_html

	return " ".join(strip_html(value or "").split())
