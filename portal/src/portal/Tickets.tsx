import { useContext, useState } from "react";
import { FrappeContext, useFrappeGetCall, type FrappeConfig } from "frappe-react-sdk";
import { useNavigate, useParams } from "react-router-dom";

import { API, errorMessage } from "../lib/api";
import { formatDate } from "../lib/format";
import { FileLink } from "../ui/FilePreview";
import { Field, PrivateUpload, RemoveRowButton, SelectInput, TextArea, TextInput } from "../ui/form";
import { Icon } from "../ui/icons";
import { Button } from "../ui/primitives";
import { HelpHead, useTickets } from "./Help";
import type { TicketDetail, TicketState } from "./types";
import { BackLink, ButtonLink, Card, Empty, ErrorNote, FilterPills, List, ListRow, PageHead, Spinner, StatusBadge, cx } from "./ui/kit";
import { Modal, useToast } from "./ui/overlays";

/**
 * A person's own support tickets, as part of Help.
 *
 * Helpdesk holds them and staff answer there; `api/support.py` returns only the
 * caller's own, and only the conversation. Three screens, each with an address:
 * the list, raising one, and the conversation.
 */

const STATES: Record<TicketState, { label: string; tone: "info" | "warning" | "success" | "neutral" }> = {
	open: { label: "Open", tone: "info" },
	answered: { label: "Waiting for your reply", tone: "warning" },
	resolved: { label: "Resolved", tone: "success" },
	closed: { label: "Closed", tone: "neutral" },
};

/** What `api/support.py` accepts on one message. */
const MAX_FILES = 5;

function TicketBadge({ state }: { state: TicketState }) {
	return <StatusBadge tone={STATES[state].tone}>{STATES[state].label}</StatusBadge>;
}

const isDone = (state: TicketState) => state === "closed" || state === "resolved";

export default function Tickets() {
	const { data, error, isLoading } = useTickets();
	const [shown, setShown] = useState<"open" | "done">("open");

	const list = data?.message;
	const open = list?.tickets.filter((ticket) => !isDone(ticket.state)) ?? [];
	const done = list?.tickets.filter((ticket) => isDone(ticket.state)) ?? [];
	const rows = shown === "open" ? open : done;

	return (
		<>
			<HelpHead active="tickets" />

			{isLoading && <Spinner label="Loading your tickets…" />}
			{error && <ErrorNote>{errorMessage(error, "Your tickets could not be loaded.")}</ErrorNote>}
			{list && !list.available && <Empty title="Tickets are not available here">Contact your branch for help.</Empty>}

			{list?.available && list.tickets.length === 0 && (
				<Empty
					title="No tickets yet"
					icon={Icon.lifebuoy}
					action={<ButtonLink to="/help/tickets/new">Raise a ticket</ButtonLink>}
				>
					Your tickets and the replies to them appear here.
				</Empty>
			)}

			{list?.available && list.tickets.length > 0 && (
				<>
					<div className="mb-4">
						<FilterPills
							label="Show tickets"
							pills={[
								{ key: "open", label: "Open", count: open.length },
								{ key: "done", label: "Closed", count: done.length },
							]}
							active={shown}
							onSelect={(key) => setShown(key as "open" | "done")}
						/>
					</div>
					{rows.length === 0 ? (
						<Empty title={shown === "open" ? "No open tickets" : "No closed tickets"} />
					) : (
						<Card pad={false}>
							<List>
								{rows.map((ticket) => (
									<ListRow
										key={ticket.name}
										to={`/help/tickets/${ticket.name}`}
										title={ticket.subject}
										meta={`#${ticket.name} · ${formatDate(ticket.raised_on)}`}
										trailing={<TicketBadge state={ticket.state} />}
										chevron
									/>
								))}
							</List>
						</Card>
					)}
				</>
			)}
		</>
	);
}

/** Files to send with a message: one uploader, and what has been added so far. */
function Attachments({ id, files, onFiles }: { id: string; files: string[]; onFiles: (files: string[]) => void }) {
	return (
		<Field label="Attachments" htmlFor={id} hint={`Up to ${MAX_FILES} files.`}>
			{files.length > 0 && (
				<ul className="mb-3 space-y-2">
					{files.map((url, index) => (
						<li key={url} className="flex items-center justify-between gap-3 text-[12.5px]">
							<FileLink url={url} />
							<RemoveRowButton
								label={`Remove file ${index + 1}`}
								onClick={() => onFiles(files.filter((held) => held !== url))}
							/>
						</li>
					))}
				</ul>
			)}
			{files.length < MAX_FILES && (
				<PrivateUpload
					id={id}
					value=""
					choose="Add a file"
					onChange={(url) => url && !files.includes(url) && onFiles([...files, url])}
				/>
			)}
		</Field>
	);
}

export function RaiseTicket() {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const navigate = useNavigate();
	const toast = useToast();
	const { mutate } = useTickets();

	const [subject, setSubject] = useState("");
	const [message, setMessage] = useState("");
	const [files, setFiles] = useState<string[]>([]);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	const gap = !subject.trim()
		? { id: "ticket-subject", note: "Enter a subject" }
		: !message.trim()
			? { id: "ticket-message", note: "Describe the problem" }
			: null;

	const send = async () => {
		if (busy) return;
		if (gap) {
			setFailure(gap.note);
			document.getElementById(gap.id)?.focus();
			return;
		}
		setBusy(true);
		setFailure(null);
		try {
			const made = await call.post<{ message: { name: string } }>(API.raiseTicket, {
				subject,
				message,
				attachments: files,
			});
			void mutate();
			toast("Ticket sent.");
			navigate(`/help/tickets/${made.message.name}`, { replace: true });
		} catch (error) {
			setFailure(errorMessage(error, "Your ticket was not sent. Try again."));
			setBusy(false);
		}
	};

	return (
		<div className="max-w-2xl">
			<BackLink to="/help/tickets">My tickets</BackLink>
			<PageHead title="Raise a ticket" />
			<Card className="space-y-5">
				<Field label="Subject" required htmlFor="ticket-subject">
					<TextInput id="ticket-subject" value={subject} onChange={setSubject} />
				</Field>
				<Field label="What do you need help with?" required htmlFor="ticket-message">
					<TextArea id="ticket-message" value={message} onChange={setMessage} rows={7} />
				</Field>
				<Attachments id="ticket-files" files={files} onFiles={setFiles} />
				{failure && <ErrorNote>{failure}</ErrorNote>}
				<Button onClick={() => void send()} held={Boolean(gap)} busy={busy}>
					Send ticket
				</Button>
			</Card>
		</div>
	);
}

export function TicketRecord() {
	const { name = "" } = useParams();
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const toast = useToast();
	const list = useTickets();
	const read = useFrappeGetCall<{ message: TicketDetail }>(API.myTicket, { name }, `portal:my_ticket:${name}`);
	const ticket = read.data?.message;

	const [message, setMessage] = useState("");
	const [files, setFiles] = useState<string[]>([]);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [closing, setClosing] = useState(false);
	const [feedback, setFeedback] = useState("");

	/** One write, then both the conversation and the list read again. */
	const write = async (endpoint: string, payload: object, done: string, failed: string) => {
		if (busy) return;
		setBusy(true);
		setFailure(null);
		try {
			await call.post(endpoint, { name, ...payload });
			await read.mutate();
			void list.mutate();
			toast(done);
			setMessage("");
			setFiles([]);
			setClosing(false);
		} catch (error) {
			setFailure(errorMessage(error, failed));
		} finally {
			setBusy(false);
		}
	};

	const send = () => {
		if (!message.trim()) {
			setFailure("Enter a message");
			document.getElementById("ticket-reply")?.focus();
			return;
		}
		void write(API.replyToTicket, { message, attachments: files }, "Reply sent.", "Your reply was not sent. Try again.");
	};

	const confirmClose = () => {
		if (ticket?.feedback_required && !feedback) {
			setFailure("Say how the support was");
			document.getElementById("ticket-feedback")?.focus();
			return;
		}
		void write(API.closeTicket, { feedback: feedback || undefined }, "Ticket closed.", "The ticket was not closed. Try again.");
	};

	return (
		<div className="max-w-3xl">
			<BackLink to="/help/tickets">My tickets</BackLink>

			{read.isLoading && <Spinner label="Loading your ticket…" />}
			{read.error && <ErrorNote>{errorMessage(read.error, "This ticket could not be opened.")}</ErrorNote>}

			{ticket && (
				<>
					<PageHead
						eyebrow={`#${ticket.name} · ${formatDate(ticket.raised_on)}`}
						title={ticket.subject}
						actions={
							<>
								<TicketBadge state={ticket.state} />
								{ticket.can_close && (
									<Button
										variant="quiet"
										onClick={() => {
											setFailure(null);
											setClosing(true);
										}}
									>
										Close ticket
									</Button>
								)}
							</>
						}
					/>

					<ol className="space-y-4" aria-label="Conversation">
						{ticket.messages.map((row) => (
							<li key={row.key}>
								<Card className={cx(!row.mine && "bg-blue-soft")}>
									<div className="flex flex-wrap items-baseline justify-between gap-2">
										<p className="text-[13px] font-semibold text-ink">
											{row.mine ? "You" : (row.author ?? "Support")}
										</p>
										<p className="text-[11.5px] text-muted">{formatDate(row.sent_on)}</p>
									</div>
									{/* Sanitised on the server: `api/support.py::_detail`. */}
									<div
										className="prose-answer mt-2 break-words text-[13.5px] leading-relaxed text-slate-body"
										dangerouslySetInnerHTML={{ __html: row.content }}
									/>
									{row.files.length > 0 && (
										<ul className="mt-3 space-y-1.5 text-[12.5px]">
											{row.files.map((file) => (
												<li key={file.key}>
													<FileLink
														url={`/api/method/${API.ticketAttachment}?${new URLSearchParams({ name: ticket.name, file: file.key })}`}
														name={file.name}
													/>
												</li>
											))}
										</ul>
									)}
								</Card>
							</li>
						))}
					</ol>

					{ticket.can_reply ? (
						<Card className="mt-6 space-y-5">
							<Field label="Reply" required htmlFor="ticket-reply">
								<TextArea id="ticket-reply" value={message} onChange={setMessage} rows={4} />
							</Field>
							<Attachments id="ticket-reply-files" files={files} onFiles={setFiles} />
							{failure && !closing && <ErrorNote>{failure}</ErrorNote>}
							<Button onClick={send} held={!message.trim()} busy={busy && !closing}>
								Send reply
							</Button>
						</Card>
					) : (
						<Card className="mt-6 flex flex-wrap items-center justify-between gap-4">
							<p className="text-[13.5px] text-slate-body">This ticket is closed.</p>
							<ButtonLink to="/help/tickets/new" tone="quiet">
								Raise a ticket
							</ButtonLink>
						</Card>
					)}

					<Modal
						open={closing}
						onClose={() => setClosing(false)}
						title="Close this ticket?"
						footer={
							<>
								<Button variant="quiet" onClick={() => setClosing(false)}>
									Keep it open
								</Button>
								<Button onClick={confirmClose} held={ticket.feedback_required && !feedback} busy={busy}>
									Close ticket
								</Button>
							</>
						}
					>
						<div className="space-y-4">
							<p className="text-[13.5px] text-slate-body">You cannot reply to a closed ticket.</p>
							{ticket.feedback_choices.length > 0 && (
								<Field label="How was the support?" required={ticket.feedback_required} htmlFor="ticket-feedback">
									<SelectInput
										id="ticket-feedback"
										value={feedback}
										onChange={setFeedback}
										options={ticket.feedback_choices}
									/>
								</Field>
							)}
							{failure && <ErrorNote>{failure}</ErrorNote>}
						</div>
					</Modal>
				</>
			)}
		</div>
	);
}
