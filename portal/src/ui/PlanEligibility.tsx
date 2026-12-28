import { Modal } from "../portal/ui/overlays";
import type { PricedType } from "../portal/types";
import { Button } from "./primitives";

/*
 * Whether somebody's age lets them take a membership type, and how a screen says
 * so. Shared by the registration form and the Membership page, so a type is
 * grey, and explained, the same way in both. The server decides
 * (`membership.assert_age_eligibility`); this only says it sooner.
 */

/**
 * Whole years old today, by the same arithmetic the server uses.
 *
 * Local rather than fetched, because the answer has to change while somebody is
 * still typing their date of birth — but it decides nothing on its own: it only
 * chooses whether to *draw* the guardian block. The rule that actually governs
 * an approval is `application.is_minor`, on the server, and this cannot widen
 * or narrow it.
 */
export function ageOn(dateOfBirth: string): number {
	const born = new Date(dateOfBirth);
	if (Number.isNaN(born.getTime())) return Number.POSITIVE_INFINITY;

	const now = new Date();
	const hadBirthday =
		now.getMonth() > born.getMonth() ||
		(now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());

	return now.getFullYear() - born.getFullYear() - (hadBirthday ? 0 : 1);
}

/**
 * Why somebody of `age` may not take `plan`, or null when they may (or when
 * their age is not known, which the server then decides).
 */
export function whyNotEligible(plan: PricedType, age: number | null): string | null {
	if (!plan.requires_age_requirement || age === null) return null;
	const lower = plan.lower_age_limit ?? 0;
	const upper = plan.upper_age_limit ?? 150;
	if (age >= lower && age <= upper) return null;
	return `${plan.membership_type_name} is for ages ${lower} to ${upper}. You are ${age}.`;
}

/** The act on a card that is not open to them: grey, and pressing it says why. */
export function NotOpenButton({ plan, onPress }: { plan: PricedType; onPress: (plan: PricedType) => void }) {
	return (
		<button
			type="button"
			aria-disabled="true"
			onClick={() => onPress(plan)}
			className="min-h-[38px] w-full cursor-not-allowed rounded-lg bg-card-line px-2 text-[12.5px] font-bold text-muted"
		>
			Not open to you
		</button>
	);
}

/** Why the type they pressed is not open to them. */
export function NotOpenPopup({
	plan,
	age,
	onClose,
}: {
	plan: PricedType | null;
	age: number | null;
	onClose: () => void;
}) {
	return (
		<Modal
			open={Boolean(plan)}
			onClose={onClose}
			title={plan ? `${plan.membership_type_name} is not open to you` : ""}
			footer={<Button onClick={onClose}>Choose another type</Button>}
		>
			{plan && (
				<div className="space-y-3 text-[13.5px] leading-relaxed text-slate-body">
					<p className="font-semibold text-ink">{whyNotEligible(plan, age)}</p>
					{plan.description && <p>{plan.description}</p>}
				</div>
			)}
		</Modal>
	);
}
