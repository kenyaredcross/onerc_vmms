# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""Telling an applicant what just happened to their own application.

Before this module the app sent no transactional mail at all: `frappe.sendmail`
appeared once, in `announce.py`, and a person who registered heard nothing until
somebody told them in person. This is the other half of registration.

**Driven by the state change, not by the verb.** Every service that moves an
application is idempotent and several of them are called repeatedly on purpose —
`engine.submit` re-syncs a queue, `application.submit` is re-asked to turn an
insert into a DTO. Hanging an email off any of those would send it again every
time. So the trigger is `on_update` comparing the state Frappe already loaded
before the save with the state after it: a save that did not move the
application sends nothing, and a save that moved it sends exactly one message.
That is the same reasoning `direct.py` gives for its own exactly-once — the
transition is the thing that happens once, so notification follows the
transition.

**States are code, so dispatching on them is allowed.** `_ON_ENTERING` is keyed
by `states.py`'s closed set, the same shape as `announce._URGENCY` and
`member.approval._BEGIN`. The rule this app enforces is that nothing branches on
a **stage label**, which is a society's word; a state is ours and there are
seven of them forever.

**Nothing here knows what a volunteer is.** The domain hands over a `subject`
dict — who to write to, what they are called, what the society calls this kind
of application, optionally a card to attach, and optionally who else to copy. A
third kind of registration is a third caller.

**Copying a guardian is the caller's answer, not this module's.** `subject["cc"]`
arrives already resolved, because who counts as a child and who their parent is
are questions about a *person*, and this module deliberately knows nothing about
people. `registration/services/guardian.py` owns both, and the two callers ask it
in one line each. The addresses go in `cc` rather than a second `sendmail`, so
the young person can see their parent was copied — which is the honest way to
copy somebody on a letter about them.

**A missing address is not an error.** Somebody enrolled at a branch desk from a
paper form may have no email at all, and refusing the state change over it would
make an address a precondition for being approved. It is the same asymmetry
`announce.py` documents between the in-app copy and the email: they reach
different people on purpose.
"""

import re

import frappe
from frappe import _
from frappe.email.doctype.email_template.email_template import get_email_template
from frappe.utils import get_url

from vmmsx.approvals import states
from vmmsx.notifications.seeds import lifecycle_emails

TEMPLATE_DOCTYPE = "Email Template"

# Which shipped message announces arrival in which state. Keyed by the state
# being *entered*; a state with no entry here is one nobody is written to about.
#
# Draft is in the table and is the "more information requested" case: the engine
# returns an application to Draft when an approver asks for something, which is
# the one way an application goes backwards. Draft is also where an application
# starts, and `notify` guards that with `previous`: entering Draft from nothing
# is somebody opening a form, not a decision.
_ON_ENTERING = {
	states.IN_REVIEW: lifecycle_emails.RECEIVED,
	states.SUBMITTED: lifecycle_emails.RECEIVED,
	states.APPROVED: lifecycle_emails.APPROVED,
	states.REJECTED: lifecycle_emails.REJECTED,
	states.DRAFT: lifecycle_emails.MORE_INFO,
}

# Submitted normally resolves to In Review inside the same transaction, so both
# map to the acknowledgement and only one of them is ever the state a save ends
# in. Belt and braces against a workflow whose stages all resolve nobody.
_ACKNOWLEDGEMENTS = (states.SUBMITTED, states.IN_REVIEW)

# What each of the four events says in a text message.
#
# **Deliberately not the email, cut down.** A text is read on a lock screen,
# possibly by somebody standing next to the person it is for, so none of these
# carries a reason for a refusal, a name, or anything a person would mind being
# read over a shoulder. Each says what happened, gives the reference so it can be
# quoted at a branch office, and points at the letter that has the detail.
#
# **Society-neutral, like the email bodies.** `{0}` is what the society calls
# this kind of application — "volunteer", "membership" — and `{1}` is the
# reference. Nothing here names a country, a currency or a society.
#
# **Rejection is absent on purpose.** Being turned down is not something to
# learn from a notification tone in a queue at a bus stop; that one is a letter
# and only a letter. Same for the request for more information, which is
# unactionable in 160 characters: the email says what is actually needed.
_SMS_ON_ENTERING = {
	states.IN_REVIEW: "We have your {0} application. Reference {1}. We will email you when there is a decision.",
	states.SUBMITTED: "We have your {0} application. Reference {1}. We will email you when there is a decision.",
	states.APPROVED: "Good news — your {0} application has been approved. Reference {1}. Check your email for the details.",
}


def install() -> dict:
	"""Seed the four shipped messages. Additive only, on every migrate.

	The welcome email's rules, for the welcome email's reasons: created when the
	site has none by that name and **never** edited afterwards, so a society that
	has reworded its acknowledgement keeps it through every deploy. Here rather
	than in a patch because a patch runs once per site by name and could not
	reach a site that migrated before these existed.
	"""
	created = []
	upgraded = []

	from vmmsx.notifications.seeds import transfer_emails

	for template in (*lifecycle_emails.TEMPLATES, *transfer_emails.TEMPLATES):
		if frappe.db.exists(TEMPLATE_DOCTYPE, template["name"]):
			if _upgrade_untouched(template):
				upgraded.append(template["name"])

			continue

		frappe.get_doc(
			{
				"doctype": TEMPLATE_DOCTYPE,
				"__newname": template["name"],
				"subject": template["subject"],
				# `use_html` is what makes Frappe read `response_html` rather than
				# the Text Editor field, so the Jinja conditionals in the body are
				# not rewritten by a rich-text editor's markup normalisation.
				"use_html": 1,
				"response_html": template["body"],
			}
		).insert(ignore_permissions=True)

		created.append(template["name"])

	return {
		"created": created,
		"upgraded": upgraded,
		"repaired": _repair_broken_greeting(),
	}


def _upgrade_untouched(template: dict) -> bool:
	"""Replace a shipped body with the current shipped body. Never a society's.

	**The problem this solves.** These records are created once and never edited
	again, so a society that reworded its acknowledgement keeps that wording
	through every deploy. That is the right rule, and its cost is that improving
	the shipped wording could never reach a site that had already migrated: the
	first site ever installed would carry the first draft forever.

	**The test is byte-identity against what this app has shipped.**
	`lifecycle_emails.SHIPPED` lists every body each template has previously been
	seeded with. If the record on the site matches one of them exactly, then what
	is there is this app's wording that nobody has touched, and replacing it takes
	nothing from anybody. If it matches none — a single edited word is enough — a
	human wrote it and it is left alone.

	The subject moves with the body and only with it. A society that reworded the
	body and kept the subject has still made this message theirs, and swapping
	half of it would produce a message neither party wrote.
	"""
	from vmmsx.notifications.seeds import transfer_emails

	previous = {**lifecycle_emails.SHIPPED, **transfer_emails.SHIPPED}.get(template["name"], ())

	if not previous:
		return False

	doc = frappe.get_doc(TEMPLATE_DOCTYPE, template["name"])
	current = doc.get("response_html") or ""

	if current == template["body"] or current not in previous:
		return False

	doc.subject = template["subject"]
	doc.use_html = 1
	doc.response_html = template["body"]
	doc.save(ignore_permissions=True)

	return True


# What a `str.format` over a Jinja frame left behind: `{{ holder_name }}`
# collapsed to a literal `{ holder_name }`, which Jinja never substitutes.
#
# **Matched with a regex rather than a substring, and that is not fastidious.**
# The correct form *contains* the broken one — `{{ holder_name }}` has
# `{ holder_name }` inside it from its second character — so a plain
# `str.replace` repairs a broken template on the first migrate and corrupts the
# repaired one into `{{{ holder_name }}}` on the second. This runs on every
# deploy, so "works once" is the one thing it may not be. The lookarounds say
# "a single brace with no brace beside it", which is true of the damage and
# false of the fix.
BROKEN_GREETING = re.compile(r"(?<!\{)\{ (holder_name|society_name) \}(?!\})")


def _repair_broken_greeting() -> list[str]:
	"""Put the applicant's name back into messages already seeded broken.

	The rule for these templates is that they are created once and never edited
	again, so a society that has reworded its acknowledgement keeps it. This is
	the one exception, and it is narrow enough to be safe: it rewrites exactly
	the literal `{ holder_name }` that this app shipped by mistake, and only
	where that literal is present. A society that has reworded the greeting has
	no such string and is not touched; a society that has not was sending
	**"Dear { holder_name },"** to every applicant, which is not wording anybody
	chose and not wording anybody would want kept.

	Editing rather than replacing, so the rest of a reworded body survives.
	"""
	repaired = []

	for name in frappe.get_all(TEMPLATE_DOCTYPE, pluck="name"):
		doc = frappe.get_doc(TEMPLATE_DOCTYPE, name)
		fields = {"response_html": doc.get("response_html"), "response": doc.get("response")}
		changed = False

		for field, value in fields.items():
			if not value:
				continue

			fixed = BROKEN_GREETING.sub(r"{{ \1 }}", value)

			if fixed != value:
				doc.set(field, fixed)
				changed = True

		if not changed:
			continue

		doc.save(ignore_permissions=True)
		repaired.append(name)

	return repaired


def notify(doc, previous: str | None, current: str | None, subject: dict) -> str | None:
	"""Send the one message this state change calls for. Returns which, or None.

	`previous` and `current` are the approval state before and after the save.
	Nothing is sent when they are equal, when the new state has no message, or
	when the applicant has no address.

	`subject["cc"]` is copied in — a young volunteer's guardian, in the only case
	that populates it today. Deliberately dependent on there being a message to
	the applicant at all: a copy of a letter nobody was sent is not a courtesy,
	and an applicant with no address is not a reason to write to their parent
	about them instead.

	Never raises. A message that could not be built or queued must not roll back
	the approval it was reporting: somebody being approved matters, and the email
	about it is how they hear rather than the thing itself.
	"""
	try:
		template = _message_for(previous, current)

		if not template:
			return None

		recipient = (subject.get("email") or "").strip()

		if not recipient:
			return None

		# **Rendered here, not handed to `sendmail(template=...)`.** That argument
		# means a *file* under `templates/emails/`, which is exactly what these are
		# not: they are `Email Template` records precisely so a society can edit
		# them without a deploy. `get_email_template` is the framework's own way of
		# rendering one, and it returns the subject and the body already rendered
		# against the context.
		rendered = get_email_template(template, _context(doc, subject))

		frappe.sendmail(
			recipients=[recipient],
			# Deduplicated, and never the recipient themselves: a guardian who is
			# also the applicant's own contact address would otherwise be sent the
			# same letter twice, once in each header.
			cc=_copies(subject, recipient),
			subject=rendered["subject"],
			message=rendered["message"],
			attachments=_attachments(subject),
			# Queued, like every other message this app sends. An SMTP hiccup is
			# not a reason for an approval to fail.
			now=False,
			reference_doctype=doc.doctype,
			reference_name=doc.name,
		)

		# The nudge, after the letter and never instead of it. Its own failures
		# are its own — `sms.tell` never raises — so a gateway that is down costs
		# a text message and not the email that was already queued above.
		_text(doc, previous, current, subject)

		return template
	except Exception:
		# Deliberately broad and deliberately swallowed. See the docstring: the
		# alternative is a decision that rolls back because a mail server blinked.
		frappe.log_error(
			title="vmmsx: could not send a registration email",
			message=frappe.get_traceback(),
		)

		return None


def announce_payment(doc, subject: dict, amount=None, receipt=None) -> bool:
	"""Tell somebody their fee reached us. Returns whether anything was sent.

	**A receipt, and not an activation.** The four messages above are keyed to
	approval states and none of them fires when money arrives: a fee confirmed
	on a membership that still needs an approver moved nothing, so the person who
	had just paid heard nothing at all until somebody got round to reviewing
	them. This is the message that was missing, and it says plainly that there is
	still an approval to come rather than implying the membership is now live.

	**Sent once, because the caller is called once.** `record_confirmation` is
	idempotent and returns False for a repeat, and the membership only reaches
	here when it returned True — so a gateway that retries or an administrator
	who presses confirm twice produces one letter.

	**Never raises**, for the reason `notify` gives at length: an email about a
	payment must not be able to roll back the payment.
	"""
	try:
		recipient = (subject.get("email") or "").strip()

		if not recipient:
			return False

		rendered = get_email_template(
			lifecycle_emails.PAYMENT_RECEIVED,
			{
				**_context(doc, subject),
				# Formatted by the caller, which is the only place that knows the
				# currency. A bare number here would be a figure with no unit on
				# a document somebody keeps as proof of what they paid.
				"amount": subject.get("amount") or "",
				"receipt": subject.get("receipt") or receipt or "",
				"receipt_url": get_url(subject["receipt_path"]) if subject.get("receipt_path") else "",
				"awaiting_approval": bool(subject.get("awaiting_approval")),
			},
		)

		frappe.sendmail(
			recipients=[recipient],
			cc=_copies(subject, recipient),
			subject=rendered["subject"],
			message=rendered["message"],
			now=False,
			reference_doctype=doc.doctype,
			reference_name=doc.name,
		)

		_sms_payment(subject, doc)

		return True
	except Exception:
		frappe.log_error(
			title="vmmsx: could not send a payment receipt",
			message=frappe.get_traceback(),
		)

		return False


def _sms_payment(subject: dict, doc) -> bool:
	"""The one-line version, for the phone. Same rules as `_text`."""
	from vmmsx.notifications.services import sms

	return sms.tell(
		subject.get("phone"),
		_("We have received your {0} fee. Reference {1}. Your branch will confirm the rest by email.").format(
			subject.get("kind") or "", doc.name
		),
	)


def _text(doc, previous: str | None, current: str | None, subject: dict) -> bool:
	"""Send the short version to the person's phone, if there is one to send.

	Three ways this quietly does nothing, and all three are ordinary: the site
	has no SMS app, the person has no number on file, or this event is one of the
	two that is a letter and not a text. See `_SMS_ON_ENTERING`.
	"""
	from vmmsx.notifications.services import sms

	if previous == current:
		return False

	if current in _ACKNOWLEDGEMENTS and previous in _ACKNOWLEDGEMENTS:
		return False

	wording = _SMS_ON_ENTERING.get(current or "")

	if not wording:
		return False

	return sms.tell(subject.get("phone"), _(wording).format(subject.get("kind") or "", doc.name))


def _copies(subject: dict, recipient: str) -> list[str]:
	"""Who else gets this letter, cleaned up.

	Empty is the ordinary case and costs nothing. The recipient is removed rather
	than left to the mail server, because a household where the young person's
	registered address *is* the parent's is common, and two copies of the same
	message is how a courtesy starts reading as a fault.
	"""
	addresses = {(address or "").strip() for address in subject.get("cc") or []}

	return sorted(addresses - {"", recipient.strip()})


def _message_for(previous: str | None, current: str | None) -> str | None:
	"""Which shipped message announces this move, if any.

	Three refusals, each for a different wrong send:

	1. **No move.** An ordinary save that touched something else.
	2. **Into Draft from nothing.** That is a form being opened, not an approver
	   asking for more. Only a move *back* into Draft is the latter, and the only
	   state you can reach Draft from is In Review.
	3. **Between the two acknowledgement states.** Submitted resolves to In
	   Review in the same transaction, and both mean "we have it"; without this
	   an applicant would get the same acknowledgement twice.
	"""
	if previous == current:
		return None

	if current == states.DRAFT and previous != states.IN_REVIEW:
		return None

	if current in _ACKNOWLEDGEMENTS and previous in _ACKNOWLEDGEMENTS:
		return None

	return _ON_ENTERING.get(current or "")


def _context(doc, subject: dict) -> dict:
	"""What the templates render against, built field by field.

	An explicit dict and never the document: a message body is written by an
	administrator, and handing it a live document would let a template reach into
	the ORM from inside the sandbox.
	"""
	from vmmsx.notifications.services import branding

	lockup = branding.lockup()

	return {
		"holder_name": subject.get("name") or "",
		"kind": subject.get("kind") or "",
		"record_id": doc.name,
		"geo_path": subject.get("geo_path") or "",
		"reason": _latest_reason(doc),
		"has_card": bool(subject.get("attachment")),
		"held_for_payment": bool(subject.get("held_for_payment")),
		"awaiting_payment": bool(subject.get("awaiting_payment")),
		"portal_url": get_url(subject.get("portal_path") or "/portal/dashboard"),
		"society_name": lockup.get("brand_name") or "",
	}


def _latest_reason(doc) -> str:
	"""What the approver said, from the decision they just recorded.

	Read off the document's own audit trail rather than passed in, so the reason
	in the email is by construction the reason on the record. The last row is the
	decision that caused this state change: the engine appends one and then moves
	the state, in that order, in the same save.
	"""
	rows = doc.get("approval_decisions") or []

	return (rows[-1].reason or "") if rows else ""


def _attachments(subject: dict) -> list[dict] | None:
	"""The card, when the domain built one. Frappe's own attachment shape.

	Built by the caller rather than here, because only the domain knows whether
	the thing that was just approved has a card and what it looks like. A domain
	that has none passes nothing and the message goes without.
	"""
	card = subject.get("attachment")

	if not card:
		return None

	filename, content = card

	return [{"fname": filename, "fcontent": content}]
