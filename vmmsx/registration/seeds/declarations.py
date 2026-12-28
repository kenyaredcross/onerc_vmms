# Copyright (c) 2026, Nigel and contributors
# For license information, please see license.txt

"""The declarations an applicant is asked to agree to, per registration.

**Shipped as a starting point, owned by the society from the moment they land.**
Every national society operates under its own data-protection law and its own
statutes. The wording below is modelled on what other National Societies ask of
their volunteers: a formal undertaking in the first person. A society's legal
officer is expected to review and rewrite it; `declarations.install` never edits a record
that already exists, so a rewrite survives every deploy afterwards.

What the app *does* insist on is the shape: separate declarations, agreed
to separately, each stored with its own version and its own text.

**Why several and not one tick.** Bundling them is the thing this is built to
prevent. Consenting to have your data processed so a society can consider your
application is a different act from agreeing to be contacted about other things,
which is a different act again from letting the society use your photograph in
its newsletter — and a person who wants the first two and not the third has no
way to say so if all three are one box. The accuracy declaration is different in
kind from all of them: it is a statement the applicant makes, not a permission
they give.

**Written in the first person, and short enough to be read.** A
declaration nobody reads is not consent, whatever the checkbox says. Each is a
few sentences, says what will happen rather than what is permitted to happen,
and names what the applicant can do about it later.

**Society-neutral.** No country, no law, no society name and no retention period
appears below, for the same reason none appears in the shipped email templates
or content blocks — the app does not know which society installed it. Where a
society must fill something in, the text says so in the plainest terms rather
than guessing.

**Each entry names the doctype it applies to.** `VMMS Declaration.applies_to` has
always been a Link to DocType and `declarations.py` has always been generic; this
list was the one place that assumed a volunteer application, and the
existing-membership proof is the second caller. A declaration is a fact about one
registration, and the two registrations ask for materially different things: a
volunteer is giving permissions, and somebody proving an existing membership is
making a statement about evidence they have uploaded.
"""

APPLICATION_DOCTYPE = "VMMS Volunteer Application"
MEMBERSHIP_DOCTYPE = "VMMS Membership"

# Opaque, stable keys. A society may rewrite every word of every title and body
# below; nothing looks a declaration up by what it says.
CONDUCT = "vmms-volunteer-conduct"
CONFIDENTIALITY = "vmms-volunteer-confidentiality"
PRIVACY = "vmms-volunteer-privacy"
CONTACT = "vmms-volunteer-contact"
PERSONAL_DATA = "vmms-volunteer-personal-data"
ACCURACY = "vmms-volunteer-accuracy"
MEMBERSHIP_PROOF = "vmms-membership-proof-accuracy"
MEMBERSHIP_JOIN = "vmms-membership-accuracy"

# When a membership declaration is asked: `VMMS Declaration.asked_when`. Blank
# means both.
WHEN_JOINING = "Joining"
WHEN_PROVING = "Proving a membership"

# The version every shipped declaration starts at. A society that edits a body
# must move this — `VMMS Declaration` refuses the save otherwise — so the number
# on an acceptance always identifies the wording that was accepted.
INITIAL_VERSION = "1"

DECLARATIONS = (
	{
		"declaration_key": CONDUCT,
		"applies_to": APPLICATION_DOCTYPE,
		"title": "Fundamental Principles and conduct",
		"sequence": 5,
		"body": (
			"<p>I will uphold the Fundamental Principles of the International Red Cross and Red"
			" Crescent Movement: Humanity, Impartiality, Neutrality, Independence, Voluntary Service,"
			" Unity and Universality.</p>"
			"<p>I will treat everyone with dignity and respect, without discrimination. I will follow"
			" the Society's policies, including those protecting children and vulnerable people, and"
			" will not use my role or the emblem for personal, political or commercial gain.</p>"
		),
	},
	{
		"declaration_key": CONFIDENTIALITY,
		"applies_to": APPLICATION_DOCTYPE,
		"title": "Confidentiality",
		"sequence": 7,
		"body": (
			"<p>I will not use or disclose confidential information I learn through my volunteering,"
			" except where authorised or required by law. This duty continues after my volunteering"
			" ends.</p>"
			"<p>It does not prevent me from reporting abuse, neglect, misconduct or a risk to"
			" someone's safety.</p>"
		),
	},
	{
		"declaration_key": PRIVACY,
		"applies_to": APPLICATION_DOCTYPE,
		"title": "Privacy notice",
		"sequence": 10,
		"body": (
			"<p>The Society collects the information in this form to assess my application, and does"
			" so in accordance with applicable data protection law. If I am accepted, it will form my"
			" volunteer record and be used to manage my volunteering, contact me and support my"
			" safety. If I am not accepted, the application is kept as a record of the decision.</p>"
			"<p>I may ask to see my information, have it corrected, or be told why it is still"
			" held.</p>"
		),
	},
	{
		"declaration_key": CONTACT,
		"applies_to": APPLICATION_DOCTYPE,
		"title": "Consent to be contacted",
		"sequence": 20,
		"body": (
			"<p>I consent to the Society contacting me by phone, SMS or email about my application"
			" and volunteering, including assignments, changes to arrangements and urgent notices.</p>"
			"<p>I may opt out of other communications at any time. Messages needed for my safety and"
			" service will continue.</p>"
		),
	},
	{
		"declaration_key": PERSONAL_DATA,
		"applies_to": APPLICATION_DOCTYPE,
		"title": "Use of personal information",
		"sequence": 30,
		"body": (
			"<p>I consent to the Society using my personal information, including my photograph,"
			" skills, languages and service record, to administer its volunteer programme. This"
			" includes issuing identification, matching me to assignments, introducing me to my team"
			" and reporting.</p>"
			"<p>This does not cover publicity or fundraising, for which separate consent will be"
			" requested.</p>"
		),
	},
	{
		"declaration_key": ACCURACY,
		"applies_to": APPLICATION_DOCTYPE,
		"title": "Declaration of accuracy",
		"sequence": 40,
		"body": (
			"<p>I declare that the information I have provided is true and complete to the best of my"
			" knowledge, and that all documents submitted are genuine and my own. I will inform the"
			" Society of any changes.</p>"
			"<p>I understand that false or misleading information may lead to refusal of my"
			" application or the end of my volunteering.</p>"
		),
	},
	{
		# Somebody proving a membership they already hold is asserting that a document
		# is theirs and its dates are right. One statement, so one declaration.
		"declaration_key": MEMBERSHIP_PROOF,
		"applies_to": MEMBERSHIP_DOCTYPE,
		"asked_when": WHEN_PROVING,
		"title": "Declaration of accuracy",
		"sequence": 10,
		"body": (
			"<p>I declare that the membership details I have provided are true and complete to the"
			" best of my knowledge, and that the document submitted is genuine and my own.</p>"
			"<p>I understand that the Society will verify the dates I have given against that"
			" document, and that the dates it confirms will determine my membership period.</p>"
			"<p>I understand that false or misleading information may lead to refusal or termination"
			" of my membership.</p>"
		),
	},
	{
		# Somebody joining submits no document, so theirs does not mention one.
		"declaration_key": MEMBERSHIP_JOIN,
		"applies_to": MEMBERSHIP_DOCTYPE,
		"asked_when": WHEN_JOINING,
		"title": "Declaration of accuracy",
		"sequence": 10,
		"body": (
			"<p>I declare that the information I have provided is true and complete to the best of my"
			" knowledge. I understand that false or misleading information may lead to refusal or"
			" termination of my membership.</p>"
		),
	},
)

# Added after the app was already in use. They change what people undertake, so a
# migrate never puts them on a site that already has declarations:
# `declarations.adopt_shipped` does, when the society decides to.
NEW_SITES_ONLY = (CONDUCT, CONFIDENTIALITY, MEMBERSHIP_JOIN)

# The title and fingerprint of the wording each key first shipped with, which is
# how `adopt_shipped` tells an untouched declaration from one a society rewrote.
FIRST_SHIPPED = {
	PRIVACY: (
		"How we will use your information",
		"a2d26cd5e4fe73fb0a82211930998ec85276fcd5b5cfc61192a5252da9aa3198",
	),
	CONTACT: (
		"Permission to contact you",
		"67392dee4d770fd2688b46addad1f4afed55322f2b09a0d61e9dc20a8550c6dd",
	),
	PERSONAL_DATA: (
		"Use of your personal and biographical details",
		"576815a9d9d98cb8fc7f70c1786f1d60519395acacb7e89ef1c741fef711d872",
	),
	ACCURACY: (
		"Your declaration",
		"21b4a735c8e787446f432f8e464a398e91f13c8115df8750a519cc89974559aa",
	),
	MEMBERSHIP_PROOF: (
		"Your declaration about this membership",
		"ce77b82180d2addc63e5bfd855e11f9cfc0c2b21c9bf68659c75669be9ea50d0",
	),
}
