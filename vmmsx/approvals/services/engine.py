# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""The engine — submit, decide, withdraw, expire.

Every approval in vmmsx runs through here: volunteer applications, membership,
deployment requests, whatever a later module adds. The engine never names one.
It reads a `VMMS Approval Workflow` for the governed doctype, resolves people
through core, and moves state through `states.py`.

**The gate.** `authorised()` is the whole security story. Acting on an approval
is not "does the user hold County Coordinator" — Frappe's native Workflow can
ask that, which is exactly why it is not enough. It is "is this user among the
people *this document* resolved to, at *this* stage, right now", and the answer
is recomputed from Geo Assignment on every call. Nothing is trusted from the
document, the session, or a ToDo: an assignment is where the work appears, never
proof that somebody may do it.

**Idempotence.** Submitting an application that is already under review re-syncs
the queue and returns; recording the decision you already recorded returns the
same answer instead of a second audit row. Services here are safe to call
twice, because in a distributed desk they will be.

**One save per operation.** State is moved on the in-memory document, saved
once, and only then does the queue get synced — so a rejected save leaves no
ToDo pointing at an approval that did not happen.

**A missing workflow is a moment, not an error.** Registration is open from the
day a site is installed and the approval workflow is written some time after
that, so `submit` parks an application it cannot route — Submitted, assigned to
nobody, decided by nobody — and `repair.resync_pending` routes everything parked
the moment the workflow arrives. See `park`.
"""

import inspect

import frappe
from frappe import _
from frappe.utils import add_to_date, cint, get_datetime, now_datetime
from onerc_core.access.services import scope
from onerc_core.access.services.enforcement import guard
from onerc_core.geo.services import adapter

from vmmsx.approvals import states
from vmmsx.approvals.services import applicant, assignment, config, contract, routing, sla


def submit(doc, user: str | None = None) -> dict:
	"""Move a draft into review, re-sync one already there, or park one that cannot move.

	Enforces the anchor rules before anything else: an application with no Geo
	Node (ACC-02) or one anchored at a level this society does not allow
	(ACC-03) never enters review, because neither can be routed.

	Three entry states, and each is somebody arriving at a different moment:

	    Draft        the ordinary submission — the rules above, then routing
	    Submitted    parked before this society had a workflow, or until the
	                 document was ready. Routed now, without re-running rules it
	                 already passed
	    In Review    already moving: the queue is re-synced and nothing else

	A document that is not `contract.ready_for_review` is parked after the entry
	rules and stays parked, however often this is called, until it is.
	"""
	user = user or frappe.session.user
	workflow = config.optional(doc.doctype)

	if not workflow:
		return park(doc, user)

	state = contract.state(doc)

	if state == states.IN_REVIEW:
		# Already in review. Re-resolve and re-sync the queue — an assignment
		# somebody closed by hand comes back — and change no state.
		auth = authorised(doc, workflow)
		assignment.sync(doc.doctype, doc.name, auth["approvers"], _stage_description(doc, auth["stage"]))

		return status(doc, user, workflow)

	if state == states.SUBMITTED:
		if not contract.ready_for_review(doc):
			return status(doc, user, workflow)

		return _route_parked(doc, workflow, user)

	config.anchor(doc, workflow)
	config.assert_anchor_allowed(doc, workflow)
	assert_single_open(doc, workflow)
	assert_cooldown(doc, workflow)

	if not contract.ready_for_review(doc):
		# Accepted, and waiting on something only the document can report —
		# a fee the gateway has not confirmed. Parked past the entry rules, so
		# routing it later needs nothing more than the document saying yes.
		return park(doc, user)

	contract.set_state(doc, states.SUBMITTED)
	routed = _advance(doc, workflow, after=None)

	return _commit(doc, workflow, routed, user)


def park(doc, user: str | None = None) -> dict:
	"""Accept an application there is no workflow to route it through yet. Idempotent.

	**A society that has not written its approval workflow has not closed its
	doors.** A site is live from the day it is installed; deciding who signs off
	on what is an administrator's job that happens on its own timetable, and the
	person filling in the registration form is the one party who can do nothing
	about it. So the honest answer to them is *received, and waiting* — which is
	what Submitted already means — rather than a refusal that turns unfinished
	setup into a public door that appears broken.

	**Submitted, never Approved, and that is the opposite of what
	`deployment/services/approval.py` does with the same gap.** The two gaps are
	not the same question. A branch deploying its own volunteers can get on with
	it when no approver was configured, because the work is theirs either way.
	Nobody becomes a volunteer or a member without somebody deciding they should,
	so here a missing workflow *delays* the decision; it never makes it.

	Nothing is assigned, because there is nobody to assign it to. The moment a
	workflow is saved, `repair.resync_pending` routes everything parked — and it
	runs again on every migrate, every change of authority and once a day, so a
	workflow that arrives by a patch or a fixture picks them up just the same.
	"""
	user = user or frappe.session.user

	if contract.state(doc) != states.DRAFT:
		# Terminal, already parked, or in review under a workflow that has since
		# been deleted. None of those is something this may move.
		return status(doc, user)

	contract.set_state(doc, states.SUBMITTED)
	contract.set_stage(doc, None)
	_save_transition(doc)

	return status(doc, user)


def _route_parked(doc, workflow, user: str) -> dict:
	"""Route an application accepted before this workflow existed.

	**The entry rules are not re-run**, each for its own reason. The anchor is
	re-read by `_advance` itself, because nothing can be routed without one. The
	permitted anchor levels (ACC-03), the one-open-application rule and the
	re-application cooldown all govern *entry*, and this application entered
	already — applying them now could only strand somebody who did nothing wrong
	behind configuration written after they applied.
	"""
	return _commit(doc, workflow, _advance(doc, workflow, after=None), user)


def decide(doc, decision: str, reason: str | None = None, user: str | None = None) -> dict:
	"""Record one decision at the current stage, and move if that completes it.

	This is the gate. Everything before the audit row is a refusal waiting to
	happen: wrong state, wrong person, a rejection at a stage that may only
	endorse, a rejection with no reason.
	"""
	user = user or frappe.session.user
	states.assert_decision(decision)

	workflow = config.for_doctype(doc.doctype)

	if contract.state(doc) != states.IN_REVIEW:
		frappe.throw(
			_("{0} {1} is {2}, not under review. There is nothing to decide.").format(
				doc.doctype, frappe.bold(doc.name), frappe.bold(_(contract.state(doc)))
			),
			frappe.ValidationError,
			title=_("Not Under Review"),
		)

	auth = authorised(doc, workflow)
	stage = auth["stage"]

	if not stage:
		frappe.throw(
			_("{0} {1} points at a stage that no longer exists in its workflow.").format(
				doc.doctype, frappe.bold(doc.name)
			),
			title=_("Stage Missing"),
		)

	# Core's geo scope first: an approver must be able to reach the record at
	# all. A no-op for a doctype nobody registered as scopeable, and the two
	# checks agree by construction — routing only ever names holders whose
	# scope covers the node.
	# Read scope, because reaching the record is the question here: routing
	# below is the authority. A stage may route to a role that only reads this
	# doctype (a region's oversight role registered as its reading role), and
	# asking for the doctype's acting role would refuse the very person the
	# stage named.
	_guard_read(doc.doctype, doc.name, user)

	if user not in auth["approvers"]:
		frappe.throw(
			_(
				"This approval is routed to a specific approver and you are not one of them."
				" Holding the role is not enough — the document resolved to the person who holds"
				" {0} for {1}."
			).format(frappe.bold(stage.required_role), frappe.bold(adapter.get_full_path(auth["node"]))),
			frappe.PermissionError,
			title=_("Not Your Approval"),
		)

	if decision == states.DECISION_REJECTED:
		_assert_may_reject(stage, reason)
	elif decision == states.DECISION_MORE_INFO:
		_assert_more_information_has_reason(reason)

	already = [row for row in contract.decisions_at(doc, stage.name) if row.approver == user]

	if already:
		return _already_decided(doc, workflow, user, already[-1], decision)

	contract.record_decision(doc, stage, user, decision, reason)

	if decision == states.DECISION_REJECTED:
		# The application is refused; the applicant's record is untouched. A
		# rejection ends this application, not the person.
		contract.set_state(doc, states.REJECTED)
		contract.set_stage(doc, None)
		routed = []
	elif decision == states.DECISION_MORE_INFO:
		# Back to the applicant. Review restarts from the first stage when they
		# resubmit, because what the earlier stages endorsed is not what they
		# will be resubmitting.
		contract.set_state(doc, states.DRAFT)
		contract.set_stage(doc, None)
		routed = []
	else:
		routed = _after_approval(doc, workflow, stage, auth)

	return _commit(doc, workflow, routed, user, decided=True)


def withdraw(doc, reason: str | None = None, user: str | None = None) -> dict:
	"""The applicant takes their application back, where policy allows it.

	Allowed on a parked application too, and that is the point of reading the
	policy through `_governing`: somebody who applied before their society had a
	workflow must not be the one person who cannot change their mind, waiting on
	configuration only an administrator can write.
	"""
	user = user or frappe.session.user
	workflow = _governing(doc)

	if not workflow.allow_withdrawal:
		frappe.throw(
			_("{0} applications cannot be withdrawn once they exist.").format(frappe.bold(doc.doctype)),
			frappe.ValidationError,
			title=_("Withdrawal Not Allowed"),
		)

	if user != doc.owner and not scope.has_unrestricted_scope(user):
		frappe.throw(
			_("Only the applicant may withdraw this application."),
			frappe.PermissionError,
			title=_("Not Your Application"),
		)

	close_withdrawn(doc, reason, user)

	return status(doc, user, workflow)


def close_withdrawn(doc, reason: str | None = None, user: str | None = None) -> None:
	"""Move an application to Withdrawn. Asks nothing about who, or about policy.

	`withdraw` asks both first. The other caller is an unpaid membership, whose
	own rule is in `membership.cancel_application`.
	"""
	contract.set_state(doc, states.WITHDRAWN)
	contract.set_stage(doc, None)
	_save_transition(doc)
	assignment.clear(doc.doctype, doc.name)
	doc.add_comment("Comment", _("Withdrawn by {0}. {1}").format(user or frappe.session.user, reason or ""))


def expire(doc, workflow=None) -> dict:
	"""Close an application nobody moved. The terminal state for abandonment."""
	workflow = workflow or config.for_doctype(doc.doctype)

	contract.set_state(doc, states.EXPIRED)
	contract.set_stage(doc, None)
	_save_transition(doc)
	assignment.clear(doc.doctype, doc.name)
	doc.add_comment(
		"Comment",
		_("Expired after {0} day(s) without activity.").format(cint(workflow.application_expiry_days)),
	)

	return status(doc, frappe.session.user, workflow)


def expire_stale(now=None) -> dict:
	"""Expire open applications a society has said should not stay open forever.

	Scheduled daily alongside the SLA sweep. `application_expiry_days = 0` — the
	default — means never, so this does nothing at all until a society asks for
	it.
	"""
	now = now or now_datetime()
	summary = {"checked": 0, "expired": 0}

	for doctype in config.governed_doctypes():
		workflow = config.for_doctype(doctype)
		days = cint(workflow.application_expiry_days)

		if days <= 0:
			continue

		cutoff = add_to_date(now, days=-days)
		stale = frappe.get_all(
			doctype,
			filters={
				contract.STATE_FIELD: ("in", states.OPEN_STATES),
				"modified": ("<", cutoff),
			},
			pluck="name",
		)

		summary["checked"] += len(stale)

		for name in stale:
			expire(frappe.get_doc(doctype, name), workflow)
			summary["expired"] += 1

	return summary


# --- the gate -------------------------------------------------------------


def _governing(doc, workflow=None):
	"""The workflow governing `doc`, or the standing default until one is written.

	For the *read* paths only — what state is this in, who may act, may the
	applicant take it back. Every one of those has a true answer about an
	application that is waiting for a workflow, and `config.defaults()` is where
	the answers come from: the doctype's own field defaults, so not one of them
	is a second opinion written in Python.

	The paths that *move* an application never come through here. They ask
	`config.optional` and decide for themselves, because the difference between
	"no stages configured" and "no workflow configured" is the difference
	between approving somebody and keeping them waiting.
	"""
	return workflow or config.optional(doc.doctype) or config.defaults()


def authorised(doc, workflow=None) -> dict:
	"""Who may act on this document right now, and why.

	    routed      — the people the stage resolved to
	    escalated   — the nearest holders above, admitted in two cases below
	    effective   — who the completion rule counts. The routed people
	                  normally; the escalation target when the stage resolved
	                  nobody, which is what stops an `all_of` stage with no
	                  approvers from deadlocking instead of escalating.
	    approvers   — routed + escalated: everyone the gate admits

	The escalation is admitted when either:

	1. **the stage resolved nobody** — there is no other way for the
	   application to move, whatever the breach policy says; or
	2. **the stage is breached and the society asked for `escalate_up`** —
	   `notify_only` is a reminder and `none` is a deliberate decision to wait,
	   and neither of them hands anybody else authority. The configured breach
	   action governs the gate as well as the notification, so the two cannot
	   say different things.

	A breach only ever *widens* this set. Being late does not remove an
	approver's authority; it adds somebody else's.

	Recomputed from Geo Assignment on every call, deliberately. Caching it on
	the document would mean an approver who lost their assignment last week
	could still approve today, which is the failure the whole access model
	exists to prevent.
	"""
	workflow = _governing(doc, workflow)
	stage = config.stage_by_name(workflow, contract.stage(doc))

	if not stage:
		return {
			"stage": None,
			"node": None,
			"routed": [],
			"escalated": [],
			"effective": [],
			"approvers": [],
			"breached": False,
		}

	node = config.stage_anchor(doc, workflow, stage)
	routed = routing.routed(stage, node)
	breached = sla.is_breached(doc, stage)
	escalated = []

	if not routed or (breached and stage.on_sla_breach == sla.BREACH_ESCALATE_UP):
		escalated = routing.escalate(stage.required_role, node, exclude=set(routed))["approvers"]

	return {
		"stage": stage,
		"node": node,
		"routed": routed,
		"escalated": escalated,
		"effective": routed or escalated,
		"approvers": routed + [user for user in escalated if user not in routed],
		"breached": breached,
	}


def may_act(doc, user: str | None = None, workflow=None) -> bool:
	"""The gate as a predicate, for screens that need to show or hide a button."""
	user = user or frappe.session.user

	return user in authorised(doc, workflow)["approvers"]


# --- movement -------------------------------------------------------------


def _advance(doc, workflow, after: int | None) -> list[str]:
	"""Enter the next stage that can be entered. Returns who it routed to.

	Walks the stages in sequence and stops at the first one with somebody in
	it. A stage that resolves nobody is either:

	- **optional** — skipped, which is what a society means by optional; or
	- **not optional** — entered anyway, blocked and escalated. It does *not*
	  pass. A stage that requires an approver and cannot find one must be
	  visible, not silently satisfied; that is the difference between "nobody
	  needed to sign this" and "nobody could".

	Falling off the end means every remaining stage was optional and empty, and
	the application is approved — by a configuration that asked for no
	approvals, not by accident.
	"""
	for stage in config.stages_after(workflow, after):
		node = config.stage_anchor(doc, workflow, stage)
		routed = routing.routed(stage, node)

		if routed:
			contract.set_state(doc, states.IN_REVIEW)
			contract.set_stage(doc, stage.name)

			return routed

		if stage.is_optional:
			continue

		contract.set_state(doc, states.IN_REVIEW)
		contract.set_stage(doc, stage.name)

		return routing.escalate(stage.required_role, node, exclude=set())["approvers"]

	contract.set_state(doc, states.APPROVED)
	contract.set_stage(doc, None)

	return []


def _after_approval(doc, workflow, stage, auth) -> list[str]:
	"""Advance if the completion rule is satisfied; otherwise keep waiting.

	`single` and `any_of` are satisfied by the decision just recorded. `all_of`
	waits for every approver the stage counts on, and the queue shrinks to the
	ones who have not answered — the approver who just acted should not keep
	seeing it.
	"""
	approved_by = {
		row.approver
		for row in contract.decisions_at(doc, stage.name)
		if row.decision == states.DECISION_APPROVED
	}

	if routing.is_complete(stage, auth["effective"], approved_by):
		return _advance(doc, workflow, after=stage.sequence)

	return [user for user in auth["approvers"] if user not in approved_by]


def _commit(doc, workflow, routed: list[str], user: str, decided: bool = False) -> dict:
	"""Save once, then put the document in front of whoever it now belongs to.

	`decided` is `decide()` saving a decision it has already authorised against
	the routed approvers and core's geo scope. That check is the authority, so
	the save does not ask again whether the approver may *edit* the record: an
	approver needs to be able to decide an application, not to rewrite it. A
	County Coordinator who may only read volunteer applications, or a regional
	approver who may only read memberships, is exactly that person.
	"""
	_save_transition(doc, ignore_permissions=True if decided else None)
	assignment.sync(
		doc.doctype,
		doc.name,
		routed,
		_stage_description(doc, config.stage_by_name(workflow, contract.stage(doc))),
	)

	return status(doc, user, workflow)


def _already_decided(doc, workflow, user: str, existing, decision: str) -> dict:
	"""A second decision from the same person at the same stage.

	The same decision again is the idempotent case — a double-clicked button, a
	retried request — and returns the same answer without a second audit row. A
	*different* decision is refused: changing your mind is a new stage or a new
	application, not a rewritten history.
	"""
	if existing.decision == decision:
		return status(doc, user, workflow)

	frappe.throw(
		_("You already recorded {0} at this stage. A decision cannot be replaced.").format(
			frappe.bold(_(existing.decision))
		),
		frappe.ValidationError,
		title=_("Already Decided"),
	)


def _assert_may_reject(stage, reason: str | None) -> None:
	if not stage.can_reject:
		frappe.throw(
			_("{0} may only endorse this application onward, not reject it.").format(
				frappe.bold(stage.stage_label)
			),
			frappe.ValidationError,
			title=_("Stage Cannot Reject"),
		)

	if not (reason or "").strip():
		frappe.throw(
			_("A rejection needs a reason. The applicant is entitled to know why."),
			frappe.MandatoryError,
			title=_("Reason Required"),
		)


def _assert_more_information_has_reason(reason: str | None) -> None:
	"""A returned form must tell its applicant what needs changing."""
	if (reason or "").strip():
		return

	frappe.throw(
		_("A request for more information must say what the applicant needs to add or correct."),
		frappe.MandatoryError,
		title=_("Reason Required"),
	)


def assert_single_open(doc, workflow) -> None:
	"""One open application per applicant. Refuse a second while the first lives.

	**The rule that was missing, and what it cost.** `assert_cooldown` governs
	re-applying after a *rejection*, and nothing at all governed applying again
	while an application was still under review. So somebody could walk the
	registration wizard twice and put two live applications in front of the same
	approver, each routed, each assigned, each answerable — and approving one
	would create the volunteer record the other was still asking for. Every
	rule the engine has was about a single document; this is the first one about
	the *set*, which is why nothing caught it.

	**Open is "not terminal", asked of `states.py` rather than listed here.** A
	Draft, a Submitted and an In Review application are all things the society
	still owes an answer on. Approved, Rejected, Withdrawn and Expired are
	finished, and re-applying after one of those is a legitimate act the cooldown
	governs. Deriving it from the closed set means a state added later is
	classified once, in the module that owns states.

	**Only where the workflow names an applicant field, and that is the whole of
	when this rule is safe.** `config.applicant` falls back to `owner` when a
	workflow names none, and `owner` is the wrong question here: it is whoever
	*filed* the document, not whoever it is *about*. This app already states that
	distinction — "owner bypass is `Red Profile.user`, never `doc.owner`; a
	membership's owner is the clerk" — and applying a one-per-person rule to the
	fallback would mean a coordinator entering ten paper applications had the
	second one refused because they filed the first. So an unconfigured workflow
	gets no rule rather than a wrong one, and a module that wants this names its
	applicant field, which is the same act that makes `assert_cooldown` work.

	Checked at submission rather than at insert, deliberately: a coordinator may
	have several drafts on their desk, and a draft is not an application anybody
	has been asked to answer. It becomes one here.
	"""
	if not workflow.applicant_field:
		return

	field, value = config.applicant(doc, workflow)

	if not value:
		return

	open_states = [state for state in states.STATES if not states.is_terminal(state)]

	duplicate = frappe.db.exists(
		doc.doctype,
		{
			field: value,
			contract.STATE_FIELD: ("in", open_states),
			"name": ("!=", doc.name),
		},
	)

	if not duplicate:
		return

	frappe.throw(
		_(
			"There is already an open {0} for this applicant ({1}), and it has not been decided"
			" yet. A second one would put two live applications in front of the same approver."
			" Wait for that one to be decided, or withdraw it first."
		).format(_(doc.doctype), frappe.bold(duplicate)),
		frappe.ValidationError,
		title=_("Application Already Open"),
	)


def assert_cooldown(doc, workflow) -> None:
	"""Refuse a re-application inside the society's cooldown window.

	The applicant is identified by whichever field the workflow names — a Red
	Profile, a membership number, or the document's owner when it names none.
	"""
	days = cint(workflow.reapplication_cooldown_days)

	if days <= 0:
		return

	field, value = config.applicant(doc, workflow)

	if not value:
		return

	previous = frappe.get_all(
		doc.doctype,
		filters={field: value, contract.STATE_FIELD: states.REJECTED, "name": ("!=", doc.name)},
		pluck="name",
	)

	if not previous:
		return

	last = frappe.db.get_value(
		contract.DECISION_DOCTYPE,
		{
			"parenttype": doc.doctype,
			"parent": ("in", previous),
			"decision": states.DECISION_REJECTED,
		},
		"decided_on",
		order_by="decided_on desc",
	)

	if not last:
		return

	available_on = add_to_date(get_datetime(last), days=days)

	if now_datetime() >= available_on:
		return

	frappe.throw(
		_("A previous application was rejected on {0}. A new one may be made from {1}.").format(
			frappe.bold(frappe.format(get_datetime(last), {"fieldtype": "Datetime"})),
			frappe.bold(frappe.format(available_on, {"fieldtype": "Datetime"})),
		),
		frappe.ValidationError,
		title=_("Re-application Too Soon"),
	)


# --- the DTO --------------------------------------------------------------


def status(doc, user: str | None = None, workflow=None) -> dict:
	"""Everything a caller needs about this approval, as an explicit dict.

	Built field by field. A `Document` or a raw query result would leak fields
	nobody reviewed and turn every schema change into an API change.

	Approver *names* are shown to the people in the chain — whoever may act now,
	whoever has already acted, and users with unrestricted scope. Everyone else,
	the applicant included, gets the count: that their application is with two
	people is theirs to know; which two is not automatically theirs to know. An
	approver who has endorsed sees where it went next, because they are part of
	the decision, not an onlooker.

	**`applicant` travels with every status, and it is not a widening.** Whoever
	may read this DTO has already been allowed to read the document it describes
	— `api/approvals.py` checks that first — and the document links the person by
	name. What this adds is that the link is followed, so a queue lists people
	rather than docnames. See `applicant.py` for how it is resolved without this
	module learning what either governed doctype is.
	"""
	user = user or frappe.session.user
	workflow = _governing(doc, workflow)
	auth = authorised(doc, workflow)
	state = contract.state(doc)
	held = states.is_open(state) and not contract.ready_for_review(doc)
	node = doc.get(workflow.geo_node_field)
	decisions = contract.decisions(doc)
	in_the_chain = set(auth["approvers"]) | {row.approver for row in decisions}
	visible = user in in_the_chain or scope.has_unrestricted_scope(user)

	return {
		"doctype": doc.doctype,
		"name": doc.name,
		"state": state,
		"is_open": states.is_open(state),
		"is_terminal": states.is_terminal(state),
		# Sent, and waiting on configuration rather than on a person. `stage` is
		# None here exactly as it is on a draft, and a screen reading only that
		# would tell somebody who has applied that they have not — so the
		# difference is said out loud rather than left to be inferred.
		"awaiting_workflow": states.is_open(state) and not workflow.get("workflow_for"),
		# Sent, and held back by the document itself: a membership whose M-Pesa
		# fee has not come in. Not in anybody's queue and not theirs to decide.
		"held": held,
		"held_for": contract.held_for(doc) if held else None,
		# A draft a reviewer sent back for changes. The state still reads Draft —
		# that is what lets the applicant edit and resubmit — so the difference
		# from a draft never sent is said here. The same rule as the queue's
		# Changes requested band (`api/approvals._drafts`).
		"sent_back": state == states.DRAFT
		and any(row.decision == states.DECISION_MORE_INFO for row in decisions),
		# Sent back, corrected and sent again, and nobody has decided since:
		# resubmitting records no decision, so the send-back is still the last
		# row. The approver is told, because a second look is a check of what
		# was asked for, not a fresh read. Gone at the next decision.
		"resubmitted": states.is_open(state)
		and state != states.DRAFT
		and bool(decisions)
		and decisions[-1].decision == states.DECISION_MORE_INFO,
		"geo_node": node,
		"geo_path": adapter.get_full_path(node) if node else None,
		"applicant": applicant.of(doc, workflow),
		"stage": _stage_dto(doc, auth),
		"can_act": user in auth["approvers"],
		"approver_count": len(auth["approvers"]),
		"approvers": auth["approvers"] if visible else None,
		"escalated_to": auth["escalated"] if visible else None,
		"allow_withdrawal": bool(workflow.allow_withdrawal),
		"can_withdraw": bool(workflow.allow_withdrawal) and states.is_open(state) and user == doc.owner,
		"decisions": [
			{
				"stage": row.stage,
				"stage_sequence": row.stage_sequence,
				"stage_label": row.stage_label,
				"approver": row.approver,
				"decision": row.decision,
				"reason": row.reason,
				"decided_on": row.decided_on,
			}
			for row in decisions
		],
	}


def _stage_dto(doc, auth) -> dict | None:
	stage = auth["stage"]

	if not stage:
		return None

	return {
		"name": stage.name,
		"sequence": stage.sequence,
		"label": _(stage.stage_label),
		"required_role": stage.required_role,
		"completion_rule": stage.completion_rule,
		"can_reject": bool(stage.can_reject),
		"is_optional": bool(stage.is_optional),
		"entered_on": contract.stage_entered_on(doc),
		"due_on": sla.due_on(doc, stage),
		"is_breached": auth["breached"],
		"days_overdue": sla.days_overdue(doc, stage),
		# Nobody resolved and the stage is not optional: it is waiting on an
		# escalation, not on an approver. Surfaced so a queue screen can say so
		# rather than showing an approval with nobody's name against it.
		"is_blocked": not auth["routed"],
	}


def _stage_description(doc, stage) -> str:
	"""What the approver sees in their queue."""
	if not stage:
		return ""

	return _("{0}: {1} {2}").format(_(stage.stage_label), doc.doctype, doc.name)


def _save_transition(doc, ignore_permissions: bool | None = None):
	"""Let governed controllers distinguish engine transitions from ordinary edits.

	`None`, not `False`, when the caller does not say: Frappe's `save` treats any
	value but `None` as an instruction and overwrites `doc.flags.ignore_permissions`
	with it. A `False` here wiped the flag a governed controller had set before
	handing the document over — the service certificate request sets it, because
	owning the request is the applicant's permission to submit it — and every
	certificate request was refused on submission.
	"""
	previous = frappe.flags.vmms_approval_transition
	frappe.flags.vmms_approval_transition = (doc.doctype, doc.name)
	try:
		doc.save(ignore_permissions=ignore_permissions)
	finally:
		frappe.flags.vmms_approval_transition = previous


def _guard_read(doctype: str, name: str, user: str) -> None:
	"""Core's scope check, asked as a read where the installed core can be.

	Asking as a read lets an onerc_core carrying the reading-role patch (see
	`deploy/onerc_core-read-role/`) admit a regional oversight approver. An
	onerc_core without it takes no `ptype` and answers for the doctype's own
	role, which is how this was always asked before; a site there simply has no
	regional approvers who could need more.
	"""
	if GUARD_TAKES_PTYPE:
		guard(doctype, name, user, ptype="read")
	else:
		guard(doctype, name, user)


GUARD_TAKES_PTYPE = "ptype" in inspect.signature(guard).parameters
