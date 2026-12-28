import { useFrappeGetCall } from "frappe-react-sdk";
import { useNavigate } from "react-router-dom";

import { EditableText } from "../content/Editable";
import { FaqBody } from "../guest/Faq";
import { API } from "../lib/api";
import type { TicketList } from "./types";
import { ButtonLink, Card, PageHead, Tabs } from "./ui/kit";

/** The caller's tickets, shared by every screen under Help. */
export function useTickets() {
	return useFrappeGetCall<{ message: TicketList }>(API.myTickets, undefined, "portal:my_tickets");
}

/**
 * The head and the two tabs every Help screen opens with.
 *
 * My tickets is a tab here rather than a place of its own: it is where somebody
 * goes when the answers did not help. A site without Helpdesk has no tickets,
 * so it gets no tabs, and the page is the answers alone.
 */
export function HelpHead({ active }: { active: "answers" | "tickets" }) {
	const navigate = useNavigate();
	const list = useTickets().data?.message;
	const open = list?.tickets.filter((ticket) => ticket.state === "open" || ticket.state === "answered").length;

	return (
		<>
			<PageHead
				eyebrow={<EditableText k="portal.help.eyebrow" fallback="Help" />}
				title={
					active === "tickets" ? (
						<EditableText k="portal.help.tickets.heading" fallback="My tickets" />
					) : (
						<EditableText k="portal.help.heading" fallback="Questions and answers" />
					)
				}
				lead={
					active === "tickets" ? undefined : list?.available ? (
						<EditableText
							k="portal.help.lead.tickets"
							fallback="Frequently asked questions. If your question is not answered here, raise a ticket."
						/>
					) : (
						<EditableText
							k="portal.help.lead"
							fallback="Frequently asked questions. If your question is not answered here, contact your branch."
						/>
					)
				}
				actions={
					list?.available ? <ButtonLink to="/help/tickets/new">Raise a ticket</ButtonLink> : undefined
				}
			/>

			{list?.available && (
				<Tabs
					tabs={[
						{ key: "answers", label: "Questions and answers" },
						{ key: "tickets", label: "My tickets", count: open || undefined },
					]}
					active={active}
					onSelect={(key) => navigate(key === "tickets" ? "/help/tickets" : "/help")}
				/>
			)}
		</>
	);
}

/**
 * The society's answers, inside the portal.
 *
 * **The same body as the public page, deliberately.** `FaqBody` is imported from
 * `guest/Faq` rather than reimplemented here, so a society that publishes an
 * answer publishes it once and a volunteer and a stranger read the same words.
 * Only the chrome differs: the public page carries the site header, this one
 * sits inside the portal shell and takes the portal's page head.
 *
 * **The content is core's.** `FAQ` and `FAQ Category` belong to onerc_core, and
 * this app stores no copy of either — see `api/faq.py`.
 */
export default function Help() {
	const available = useTickets().data?.message?.available;

	return (
		<>
			<HelpHead active="answers" />

			{/* The heading is the page head above, so the body draws none of its
			    own — two titles on one screen is the same sentence twice. */}
			<FaqBody heading={false} />

			{available && (
				<Card className="mt-8 flex flex-wrap items-center justify-between gap-4">
					<p className="text-[13.5px] font-semibold text-ink">Did not find your answer?</p>
					<ButtonLink to="/help/tickets/new" tone="quiet">
						Raise a ticket
					</ButtonLink>
				</Card>
			)}
		</>
	);
}
