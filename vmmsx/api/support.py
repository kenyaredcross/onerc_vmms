# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""A person's own support tickets, inside the portal's Help page.

**Helpdesk keeps the tickets; this only opens a window onto them.** Staff answer
where they always have, in Helpdesk. Somebody who could not find an answer
raises a ticket here, reads the replies and answers them, without being sent to
another app.

**Possessive, every method.** A ticket is reached by its number *and* by having
raised it, so another person's number reads the same as one that does not exist.
That holds for staff as well: this page is their own tickets, not the queue.

**What staff write to each other never leaves.** Only the conversation itself is
returned: no internal comments, no automatic emails, no addresses.

**Absent is ordinary.** Helpdesk is not a required app. Without it `my_tickets`
says so and the page draws the answers alone.
"""

import frappe
from frappe import _
from frappe.utils import add_to_date, cint, escape_html, now_datetime, sanitize_html, strip_html

APP = "helpdesk"
TICKET = "HD Ticket"
FEEDBACK = "HD Ticket Feedback Option"

#: Helpdesk's own role for somebody who raises tickets. It opens their own
#: tickets and nothing else, and Helpdesk saves a reply as the person writing
#: it, so without the role the reply is refused.
REQUESTER_ROLE = "HD Customer"

#: More than anybody with a real problem raises in an hour.
HOURLY_LIMIT = 10
MAX_FILES = 5


@frappe.whitelist()
def my_tickets() -> dict:
	"""The caller's tickets, latest activity first, and whether there are any to have."""
	_assert_signed_in()

	if not _installed():
		return {"available": False, "tickets": []}

	rows = frappe.get_all(
		TICKET,
		filters={"raised_by": ("in", _addresses())},
		fields=["name", "subject", "status", "status_category", "creation", "modified"],
		order_by="modified desc",
		limit=200,
	)

	return {
		"available": True,
		"tickets": [
			{
				"name": str(row.name),
				"subject": row.subject,
				"state": _state(row),
				"raised_on": row.creation,
				"updated_on": row.modified,
			}
			for row in rows
		],
	}


@frappe.whitelist()
def my_ticket(name: str) -> dict:
	"""One of the caller's tickets, with its conversation oldest first."""
	return _detail(_own(name))


@frappe.whitelist(methods=["POST"])
def raise_ticket(subject: str, message: str, attachments: list | None = None) -> dict:
	"""Raise a ticket as the caller and return its number."""
	_assert_signed_in()

	if not _installed():
		frappe.throw(_("Tickets are not available here."), frappe.DoesNotExistError)

	subject = strip_html(subject or "").strip()
	if not subject:
		frappe.throw(_("Enter a subject."), frappe.MandatoryError)
	body = _body(message)
	files = _files(attachments)

	recent = frappe.db.count(
		TICKET,
		{"raised_by": frappe.session.user, "creation": (">", add_to_date(now_datetime(), hours=-1))},
	)
	if recent >= HOURLY_LIMIT:
		frappe.throw(_("You have raised several tickets in the last hour. Try again later."))

	_let_them_raise()
	ticket = frappe.get_doc(
		{
			"doctype": TICKET,
			"subject": subject[:140],
			"description": body,
			"raised_by": frappe.session.user,
			"source": "Portal",
			"attachments": files,
		}
	).insert()

	return {"name": str(ticket.name)}


@frappe.whitelist(methods=["POST"])
def reply(name: str, message: str, attachments: list | None = None) -> dict:
	"""Answer on one of the caller's tickets, which puts it back in front of staff."""
	ticket = _own(name)
	if not _takes_replies(ticket):
		frappe.throw(_("This ticket is closed. Raise a new one if you still need help."))

	body = _body(message)
	files = _files(attachments)
	_let_them_raise()
	ticket.create_communication_via_contact(body, attachments=files)

	return _detail(_own(name))


@frappe.whitelist(methods=["POST"])
def close(name: str, feedback: str | None = None) -> dict:
	"""Close one of the caller's tickets, with their rating where one is wanted."""
	ticket = _own(name)
	if ticket.status == "Closed":
		return _detail(ticket)

	choices = _feedback_choices(ticket)
	if feedback and feedback not in choices:
		frappe.throw(_("Choose one of the options."))
	if not feedback and choices and _must_rate():
		frappe.throw(_("Say how the support was before closing."), frappe.MandatoryError)

	_let_them_raise()
	ticket.status = "Closed"
	if feedback and not ticket.feedback:
		ticket.feedback = feedback
	ticket.save()

	return _detail(_own(name))


@frappe.whitelist()
def attachment(name: str, file: str) -> None:
	"""Open a file from the conversation on one of the caller's tickets."""
	ticket = _own(name)
	if file not in {row.name for rows in _attached(_messages(ticket)).values() for row in rows}:
		frappe.throw(_("This file is not available."), frappe.DoesNotExistError)

	document = frappe.get_doc("File", file)
	frappe.local.response.filename = document.file_name
	frappe.local.response.filecontent = document.get_content()
	# Always a download: the file is whatever somebody chose to send, and a page
	# shown inline would run as part of this site.
	frappe.local.response.type = "download"


def _assert_signed_in() -> None:
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to see your tickets."), frappe.PermissionError)


def _installed() -> bool:
	return APP in frappe.get_installed_apps()


def _addresses() -> list[str]:
	"""How Helpdesk may have written this person down: their account, or its email."""
	user = frappe.session.user

	return list({user, frappe.db.get_value("User", user, "email") or user})


def _own(name: str):
	_assert_signed_in()

	if (
		not _installed()
		or not frappe.db.exists(TICKET, {"name": str(name), "raised_by": ("in", _addresses())})
	):
		frappe.throw(_("This ticket was not found."), frappe.DoesNotExistError)

	# A number, but kept as text: Helpdesk pads the early ones ("0006").
	return frappe.get_doc(TICKET, str(name))


def _let_them_raise() -> None:
	"""Give the caller Helpdesk's role for raising tickets, once."""
	if REQUESTER_ROLE in frappe.get_roles():
		return

	user = frappe.get_doc("User", frappe.session.user)
	user.flags.ignore_permissions = True
	user.append_roles(REQUESTER_ROLE)
	user.save(ignore_permissions=True)
	frappe.clear_cache(user=user.name)


def _state(ticket) -> str:
	"""Where a ticket stands, in the four ways a person asking for help cares about.

	A society names its own statuses ("On Hold", "To Test"), and Helpdesk files
	each under a category; the category is what is read here.
	"""
	if ticket.status == "Closed":
		return "closed"

	return {"Resolved": "resolved", "Paused": "answered"}.get(ticket.status_category, "open")


def _takes_replies(ticket) -> bool:
	# Helpdesk freezes a ticket once it is closed or rated.
	return ticket.status != "Closed" and not ticket.feedback


def _must_rate() -> bool:
	return bool(cint(frappe.db.get_single_value("HD Settings", "is_feedback_mandatory")))


def _feedback_choices(ticket) -> list[str]:
	"""The ratings on offer, best first; none until staff have replied, or once rated."""
	if ticket.feedback or ticket.feedback_rating or not ticket.has_agent_replied:
		return []

	return frappe.get_all(FEEDBACK, filters={"disabled": 0}, order_by="rating desc, name asc", pluck="name")


def _body(message: str) -> str:
	"""What somebody typed, as the paragraphs they typed it in."""
	text = (message or "").strip()
	if not text:
		frappe.throw(_("Enter a message."), frappe.MandatoryError)

	return "<p>" + escape_html(text).replace("\r\n", "\n").replace("\n", "<br>") + "</p>"


def _files(urls: list | None) -> list[dict]:
	"""The caller's own fresh uploads behind these addresses, as Helpdesk takes them."""
	urls = list(dict.fromkeys(urls or []))
	if len(urls) > MAX_FILES:
		frappe.throw(_("Attach at most {0} files.").format(MAX_FILES))

	files = []
	for url in urls:
		found = frappe.db.get_value(
			"File",
			{"file_url": url, "owner": frappe.session.user, "attached_to_name": ("is", "not set")},
			"name",
			order_by="creation desc",
		)
		if not found:
			frappe.throw(_("One of the files could not be attached. Upload it again."))
		files.append({"name": found})

	return files


def _messages(ticket) -> list:
	return frappe.get_all(
		"Communication",
		filters={
			"reference_doctype": TICKET,
			"reference_name": str(ticket.name),
			# Automatic emails are filed on the ticket as well.
			"communication_type": "Communication",
		},
		fields=["name", "content", "creation", "communication_date", "sender", "user", "sent_or_received"],
		order_by="creation asc",
	)


def _attached(messages: list) -> dict[str, list]:
	grouped: dict[str, list] = {}
	if messages:
		for row in frappe.get_all(
			"File",
			filters={
				"attached_to_doctype": "Communication",
				"attached_to_name": ("in", [message.name for message in messages]),
			},
			fields=["name", "file_name", "attached_to_name"],
			order_by="creation asc",
		):
			grouped.setdefault(row.attached_to_name, []).append(row)

	return grouped


def _detail(ticket) -> dict:
	messages = _messages(ticket)
	files = _attached(messages)
	conversation = [
		{
			"key": row.name,
			"mine": row.sent_or_received == "Received",
			"author": None if row.sent_or_received == "Received" else _staff_name(row),
			"content": sanitize_html(row.content or "", linkify=True),
			"sent_on": row.communication_date or row.creation,
			"files": [{"key": file.name, "name": file.file_name} for file in files.get(row.name, [])],
		}
		for row in messages
	]

	# Tickets brought over from an older system may hold their first message only
	# on the ticket itself.
	if not any(message["mine"] for message in conversation) and ticket.description:
		conversation.insert(
			0,
			{
				"key": "description",
				"mine": True,
				"author": None,
				"content": sanitize_html(ticket.description, linkify=True),
				"sent_on": ticket.creation,
				"files": [],
			},
		)

	choices = _feedback_choices(ticket)

	return {
		"name": str(ticket.name),
		"subject": ticket.subject,
		"state": _state(ticket),
		"raised_on": ticket.creation,
		"can_reply": _takes_replies(ticket),
		"can_close": _takes_replies(ticket),
		"feedback_choices": choices,
		"feedback_required": bool(choices) and _must_rate(),
		"messages": conversation,
	}


def _staff_name(message) -> str | None:
	return frappe.db.get_value("User", message.user or message.sender, "full_name")
