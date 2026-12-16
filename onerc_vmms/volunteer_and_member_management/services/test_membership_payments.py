import inspect
import json
import unittest
from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import frappe
from erpnext.accounts.doctype.payment_request.payment_request import PaymentRequest

from ..overrides.server.payment_request import VMMSPaymentRequest
from . import membership_payments as payments


def reject(message, *args, **kwargs):
	raise frappe.ValidationError(message)


class TestMembershipPaymentEntry(unittest.TestCase):
	def setUp(self):
		self.fake = MagicMock()
		self.fake.throw.side_effect = reject
		self.invoice = frappe._dict(
			name="INV-1", membership="MEM-1", company="Bomet", docstatus=1, outstanding_amount=500
		)
		self.request = object.__new__(VMMSPaymentRequest)
		self.request.__dict__.update(
			name="PR-1",
			reference_doctype="Sales Invoice",
			reference_name="INV-1",
			payment_account="HQ",
			mode_of_payment="Mpesa",
			currency="KES",
			outstanding_amount=500,
		)
		self.generated_accounts = []
		self.existing = None
		self.fake.get_doc.side_effect = lambda *args, **kwargs: self.invoice
		self.fake.db.get_value.side_effect = self.lookup
		self.fake.db.exists.return_value = None
		self.fake.get_all.return_value = [
			frappe._dict(company="Bomet", debit=500, credit=0),
			frappe._dict(company="Bomet", debit=0, credit=500),
		]
		self.base = patch.object(
			PaymentRequest, "create_payment_entry", autospec=True, side_effect=self.generate
		)
		self.base.start()
		self.addCleanup(self.base.stop)
		for module in (payments, __import__(VMMSPaymentRequest.__module__, fromlist=["*"])):
			p = patch.object(module, "frappe", self.fake)
			p.start()
			self.addCleanup(p.stop)
			translation_patch = patch.object(module, "_", lambda message: message)
			translation_patch.start()
			self.addCleanup(translation_patch.stop)

	def lookup(self, doctype, name, fields="name", **kwargs):
		if doctype == "Payment Entry Reference":
			return self.existing
		if doctype == "Payment Entry":
			return None
		if doctype == "Mode of Payment Account":
			return "BMT"
		if doctype == "Account":
			return frappe._dict(
				company="Bomet" if name == "BMT" else "Kenya Red Cross Society",
				account_currency="KES",
				disabled=0,
				is_group=0,
			)
		return None

	def generate(self, request, submit=True):
		self.generated_accounts.append(request.payment_account)
		self.existing = "PAY-1"
		return frappe._dict(name="PAY-1", docstatus=int(submit))

	def test_membership_uses_branch_account_without_changing_collection_gateway(self):
		self.request.create_payment_entry()
		self.assertEqual(self.generated_accounts, ["BMT"])
		self.assertEqual(self.request.payment_account, "HQ")

	def test_request_validation_does_not_require_branch_ledger_for_stk(self):
		for kind in ("membership", "event"):
			with self.subTest(kind=kind):
				self.invoice.membership = "MEM-1" if kind == "membership" else None
				self.invoice.event_booking = "BOOK-1" if kind == "event" else None
				with (
					patch.object(PaymentRequest, "validate", autospec=True) as validate,
					patch(
						f"{VMMSPaymentRequest.__module__}.get_receiving_account",
						side_effect=AssertionError("Accounting must not block STK initiation"),
					),
				):
					self.request.validate()
				validate.assert_called_once_with(self.request)

	def test_missing_branch_ledger_still_blocks_accounting(self):
		original_lookup = self.lookup

		def lookup(doctype, *args, **kwargs):
			if doctype == "Mode of Payment Account":
				return None
			return original_lookup(doctype, *args, **kwargs)

		self.fake.db.get_value.side_effect = lookup
		with patch.object(payments, "create_receiving_account") as create:
			with self.assertRaises(frappe.ValidationError):
				self.request.create_payment_entry()
		create.assert_called_once_with("Mpesa", "Bomet", "KES")
		self.assertEqual(self.generated_accounts, [])

	def test_retry_returns_existing_payment_without_posting_again(self):
		self.request.create_payment_entry()
		self.request.create_payment_entry()
		self.assertEqual(len(self.generated_accounts), 1)

	def test_manually_paid_invoice_is_not_paid_again(self):
		self.invoice.outstanding_amount = 0
		with self.assertRaises(frappe.ValidationError):
			self.request.create_payment_entry()
		self.assertEqual(self.generated_accounts, [])

	def test_other_invoices_keep_standard_erpnext_behavior(self):
		self.invoice.membership = None
		self.request.create_payment_entry()
		self.assertEqual(self.generated_accounts, ["HQ"])

	def test_event_invoice_also_uses_company_account(self):
		self.invoice.membership = None
		self.invoice.event_booking = "BOOK-1"
		self.request.create_payment_entry()
		self.assertEqual(self.generated_accounts, ["BMT"])

	def test_event_invoice_retry_does_not_post_twice(self):
		self.invoice.membership = None
		self.invoice.event_booking = "BOOK-1"
		self.request.create_payment_entry()
		self.request.create_payment_entry()
		self.assertEqual(len(self.generated_accounts), 1)

	def test_incomplete_existing_ledger_requires_review_without_reposting(self):
		self.existing = "OLD-PAY"
		self.fake.get_all.return_value = [frappe._dict(company="Bomet", debit=0, credit=500)]
		with self.assertRaises(frappe.ValidationError):
			self.request.create_payment_entry()
		self.assertEqual(self.generated_accounts, [])


class TestReceivingAccountCreation(unittest.TestCase):
	def setUp(self):
		self.fake = MagicMock()
		self.fake.throw.side_effect = reject
		self.fake.db.get_value.side_effect = self.lookup
		self.fake.get_doc.side_effect = self.get_doc
		self.mode = MagicMock(accounts=[frappe._dict(company="Bomet", default_account="Mpesa-KRCS - BMT")])
		self.mode.append.side_effect = lambda field, row: self.mode.accounts.append(frappe._dict(row))
		self.is_group = 0
		self.existing = None
		self.parent = "Bank Accounts - K"
		self.inserted = []
		for name, value in (("frappe", self.fake), ("_", lambda message: message)):
			p = patch.object(payments, name, value)
			p.start()
			self.addCleanup(p.stop)

	def lookup(self, doctype, filters, fields="name", **kwargs):
		if doctype == "Company":
			return self.is_group
		if doctype == "Mode of Payment Account":
			rows = [row.default_account for row in self.mode.accounts if row.company == filters["company"]]
			return rows[0] if rows else None
		if filters == "HQ":
			return frappe._dict(company="HQ", account_currency="KES", disabled=0, is_group=0)
		if isinstance(filters, str):
			if fields == "account_name":
				return "Bank Accounts"
			return frappe._dict(company="Kirinyaga", account_currency="KES", disabled=0, is_group=0)
		if "name" in filters:
			return frappe._dict(account_name="Mpesa-KRCS", parent_account="Bank Accounts - BMT")
		return self.parent if filters.get("is_group") else self.existing

	def get_doc(self, doctype, *args, **kwargs):
		if doctype == "Mode of Payment":
			return self.mode
		self.inserted.append(doctype)
		document = MagicMock()
		document.name = "Mpesa-KRCS - K"
		document.insert.return_value = document
		return document

	def resolve(self, company="Kirinyaga", create_missing=True):
		return payments.get_receiving_account("HQ", "Mpesa-KRCS", company, "KES", create_missing)

	def test_missing_account_copies_the_working_companies(self):
		self.assertEqual(self.resolve(), "Mpesa-KRCS - K")
		self.assertEqual(self.inserted[0]["account_name"], "Mpesa-KRCS")
		self.assertEqual(self.inserted[0]["parent_account"], "Bank Accounts - K")
		self.assertEqual(self.mode.accounts[-1].company, "Kirinyaga")
		self.mode.save.assert_called_once_with(ignore_permissions=True)
		self.assertEqual(self.resolve(), "Mpesa-KRCS - K")
		self.assertEqual(len(self.inserted), 1)

	def test_existing_unlinked_account_is_linked_not_duplicated(self):
		self.existing = "Mpesa-KRCS - LKP"
		self.assertEqual(self.resolve(), "Mpesa-KRCS - LKP")
		self.assertEqual(self.inserted, [])

	def test_empty_mapping_row_is_filled_not_repeated(self):
		self.mode.accounts.append(frappe._dict(company="Kirinyaga", default_account=None))
		self.assertEqual(self.resolve(), "Mpesa-KRCS - K")
		self.assertEqual(len(self.mode.accounts), 2)

	def test_inspection_never_creates_an_account(self):
		with self.assertRaises(frappe.ValidationError):
			self.resolve(create_missing=False)
		self.assertEqual(self.inserted, [])
		self.mode.save.assert_not_called()

	def test_unsafe_setups_are_left_for_finance(self):
		for attribute, value in (("is_group", 1), ("parent", None)):
			with self.subTest(attribute=attribute), patch.object(self, attribute, value):
				with self.assertRaises(frappe.ValidationError):
					self.resolve()
		self.assertEqual(self.inserted, [])
		self.mode.save.assert_not_called()


class TestPaymentRequestValidation(unittest.TestCase):
	def validate(self, invoice, phone_number="254712345678"):
		request = object.__new__(VMMSPaymentRequest)
		request.__dict__.update(
			reference_doctype="Sales Invoice",
			reference_name="INV-1",
			company="Kenya Red Cross Society",
			phone_number=phone_number,
		)
		module = VMMSPaymentRequest.__module__
		with (
			patch(f"{module}.get_vmms_invoice", return_value=invoice),
			patch(f"{module}.PaymentRequest.validate") as standard,
		):
			request.validate()
		standard.assert_called_once_with()
		return request

	def test_branch_company_replaces_site_default(self):
		request = self.validate(frappe._dict(company="Nairobi", membership="MEM-1"))
		self.assertEqual(request.company, "Nairobi")
		self.assertEqual(request.phone_number, "0712345678")

	def test_other_invoices_are_untouched(self):
		request = self.validate(None)
		self.assertEqual(request.company, "Kenya Red Cross Society")
		self.assertEqual(request.phone_number, "254712345678")

	def test_phone_formats(self):
		for given in ("254712345678", "+254712345678", "+254 712 345 678"):
			self.assertEqual(payments.normalize_phone_number(given), "0712345678")
		self.assertEqual(payments.normalize_phone_number("0712345678"), "0712345678")
		self.assertIsNone(payments.normalize_phone_number(None))


class TestMembershipCallback(unittest.TestCase):
	def test_ambiguous_dry_run_input_cannot_enable_posting(self):
		for value in (True, "true", "True", "", None, "unexpected"):
			with self.subTest(value=value):
				self.assertTrue(payments._is_dry_run(value))
		for value in (False, 0, "0", "false"):
			with self.subTest(value=value):
				self.assertFalse(payments._is_dry_run(value))

	def setUp(self):
		session_patch = patch.object(payments, "system_session", side_effect=nullcontext)
		session_patch.start()
		self.addCleanup(session_patch.stop)
		self.express = frappe._dict(
			name="EXP-1",
			amount=500,
			reference_name="PR-1",
			transaction_id=None,
			checkout_request_id="CHECKOUT-1",
		)
		self.payload = {
			"Body": {
				"stkCallback": {
					"CheckoutRequestID": "CHECKOUT-1",
					"ResultCode": 0,
					"ResultDesc": "Success",
					"CallbackMetadata": {
						"Item": [
							{"Name": "Amount", "Value": 500},
							{"Name": "MpesaReceiptNumber", "Value": "RECEIPT-1"},
						]
					},
				}
			}
		}

	def test_nonmembership_callback_is_delegated(self):
		with (
			patch.object(payments, "_find_vmms_request", return_value=None),
			patch.object(payments, "_original_callback", return_value="delegated") as original,
		):
			result = inspect.unwrap(payments.stk_push_callback)(**self.payload)
		self.assertEqual(result, "delegated")
		original.assert_called_once_with(**self.payload)

	def test_confirmation_is_saved_before_attempting_accounting(self):
		order = []
		fake = MagicMock()
		fake._dict = frappe._dict
		with (
			patch.object(payments, "frappe", fake),
			patch.object(payments, "_find_vmms_request", return_value=self.express),
			patch.object(payments, "_store_confirmation", side_effect=lambda *a: order.append("stored")),
			patch.object(
				payments, "_recover_confirmed_payment", side_effect=lambda *a: order.append("recover")
			),
		):
			inspect.unwrap(payments.stk_push_callback)(**self.payload)
		self.assertEqual(order, ["stored", "recover"])

	def test_wrong_callback_amount_cannot_reach_accounting(self):
		self.payload["Body"]["stkCallback"]["CallbackMetadata"]["Item"][0]["Value"] = 1
		fake = MagicMock()
		fake.throw.side_effect = reject
		with (
			patch.object(payments, "frappe", fake),
			patch.object(payments, "_", lambda message: message),
			patch.object(payments, "_find_vmms_request", return_value=self.express),
			patch.object(payments, "_recover_confirmed_payment") as recover,
		):
			with self.assertRaises(frappe.ValidationError):
				inspect.unwrap(payments.stk_push_callback)(**self.payload)
		recover.assert_not_called()

	def test_unconfirmed_provider_response_never_posts(self):
		with (
			patch.object(payments, "frappe", MagicMock()),
			patch.object(payments, "_query_provider_status", return_value={"ResultCode": "1032"}),
			patch.object(payments, "_finish_accounting") as finish,
		):
			result = payments._recover_confirmed_payment(self.express)
		self.assertEqual(result["status"], "Unconfirmed")
		finish.assert_not_called()

	def test_success_for_a_different_checkout_cannot_post(self):
		with (
			patch.object(payments, "frappe", MagicMock()),
			patch.object(
				payments,
				"_query_provider_status",
				return_value={"ResultCode": "0", "CheckoutRequestID": "OTHER-CHECKOUT"},
			),
			patch.object(payments, "_finish_accounting") as finish,
		):
			result = payments._recover_confirmed_payment(self.express)
		self.assertEqual(result["status"], "Unconfirmed")
		finish.assert_not_called()

	def test_status_query_does_not_erase_callback_receipt_evidence(self):
		fake = MagicMock()
		fake.db.get_value.side_effect = ["LOG-1", json.dumps({"callback_result": {"receipt": "RECEIPT-1"}})]
		fake.as_json.side_effect = json.dumps
		with patch.object(payments, "frappe", fake):
			payments._confirmation_log(self.express, {"verified_query": {"ResultCode": "0"}})
		stored = json.loads(fake.db.set_value.call_args.args[3])
		self.assertEqual(stored["callback_result"]["receipt"], "RECEIPT-1")
		self.assertEqual(stored["verified_query"]["ResultCode"], "0")

	def test_accounting_failure_rolls_back_but_keeps_confirmation(self):
		fake = MagicMock()
		with (
			patch.object(payments, "frappe", fake),
			patch.object(
				payments,
				"_query_provider_status",
				return_value={"ResultCode": "0", "CheckoutRequestID": "CHECKOUT-1"},
			),
			patch.object(payments, "_store_query_confirmation") as store,
			patch.object(payments, "_finish_accounting", side_effect=frappe.ValidationError("bad account")),
		):
			result = payments._recover_confirmed_payment(self.express)
		self.assertEqual(result["status"], "Accounting Pending")
		store.assert_called_once()
		fake.db.rollback.assert_called_once_with(save_point="vmms_membership_payment")

	def test_recovery_requires_finance_permission(self):
		fake = MagicMock()
		fake.only_for.side_effect = frappe.PermissionError
		with patch.object(payments, "frappe", fake):
			with self.assertRaises(frappe.PermissionError):
				inspect.unwrap(payments.recover_membership_payment)("EXP-1", dry_run=False)
		fake.get_doc.assert_not_called()
