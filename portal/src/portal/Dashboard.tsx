import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";

import { EditableImage, EditableText } from "../content/Editable";
import { API, errorMessage } from "../lib/api";
import { branchPath, formatClock, formatDate, formatHours } from "../lib/format";
import { firstName, useSession } from "../lib/session";
import { Icon } from "../ui/icons";
import { PhonePayment } from "../ui/PhonePayment";
import { AvailabilityNudge } from "./chrome/AvailabilityNudge";
import { CancelApplication } from "./ui/CancelApplication";
import { HomeDocument } from "./ui/HomeDocument";
import { HomeStatTile as StatTile } from "./ui/HomeStatTile";
import {
	Card,
	Empty,
	ErrorNote,
	SectionHead,
	Skeleton,
	StatusBadge,
	StatusChip,
	cx,
} from "./ui/kit";
import type {
	Account,
	DeploymentInvitation,
	EventCard,
	MembershipRow,
	MyTimeLogs,
	OpenRegistration,
	RedProfile,
	TaskSummary,
	VolunteerProfile,
} from "./types";

/**
 * The volunteer's front page.
 *
 * **One page, six standings, and the live record decides which.** The approved
 * concept draws home differently for somebody who has not started, somebody
 * mid-application, somebody waiting on a branch, somebody who has been asked
 * for a correction, and an active volunteer. Every one of those is a fact this
 * app already holds — an open registration and its state, a volunteer record, a
 * membership — so the page reads them rather than asking anybody which they
 * are.
 *
 * **The most important next action, first.** A deployment request waiting on an
 * answer, or a task a coordinator has sent back — whichever is live sits at the
 * top of the left column. Then what is coming, then the record this person
 * holds down the right.
 *
 * **Nothing is offered twice.** Somebody who already holds an approved
 * volunteer record is never shown "register as a volunteer"; somebody whose
 * membership application is with a branch is never invited to apply again.
 * Every read is possessive and takes no argument, so there is no permission
 * check in this file to get wrong.
 */
export default function Dashboard() {
	const { user } = useSession();

	const volunteer = useFrappeGetCall<{ message: VolunteerProfile | null }>(
		API.myVolunteer,
		undefined,
		"portal:my_volunteer",
	);
	const memberships = useFrappeGetCall<{ message: MembershipRow[] }>(
		API.myMemberships,
		undefined,
		"portal:my_memberships",
	);
	const logs = useFrappeGetCall<{ message: MyTimeLogs | null }>(
		API.myTimeLogs,
		undefined,
		"portal:my_time_logs",
	);
	const tasks = useFrappeGetCall<{ message: { volunteer: string; tasks: TaskSummary[] } | null }>(
		API.myTasks,
		{ include_closed: 0 },
		"portal:my_tasks:false",
	);
	const open = useFrappeGetCall<{ message: Record<string, OpenRegistration | null> }>(
		API.myOpenRegistrations,
		undefined,
		"portal:open_registrations",
	);
	const invitations = useFrappeGetCall<{
		message: {
			volunteer: string;
			waiting: DeploymentInvitation[];
			answered: DeploymentInvitation[];
		} | null;
	}>(API.myInvitations, undefined, "portal:my_invitations");
	const upcoming = useFrappeGetCall<{ message: { available: boolean; events: EventCard[] } }>(
		API.eventsUpcoming,
		undefined,
		"portal:events_upcoming",
	);

	// What to call this person. Three answers in descending order of authority,
	// and the keys are the shell's own, so a dashboard that asks for them costs
	// nothing on top of the chrome that has already asked.
	const me = useFrappeGetCall<{ message: RedProfile | null }>(
		API.myProfile,
		undefined,
		"portal:my_profile",
	);
	const account = useFrappeGetCall<{ message: Account | null }>(
		API.myAccount,
		undefined,
		"portal:my_account",
	);

	const profile = volunteer.data?.message ?? null;
	const rows = memberships.data?.message ?? [];
	const time = logs.data?.message ?? null;
	const work = tasks.data?.message?.tasks ?? [];
	const waiting = invitations.data?.message?.waiting ?? [];
	const answered = invitations.data?.message?.answered ?? [];
	const events = upcoming.data?.message?.events ?? [];
	const openVolunteer = open.data?.message?.volunteer ?? null;
	const openMember = open.data?.message?.member ?? null;
	const pending = [openVolunteer, openMember].filter(Boolean) as OpenRegistration[];

	const request = waiting[0] ?? null;
	const attention = attentionTasks(work);
	// The society's record of them first, then their own record of themselves,
	// then the login. The last is an email address and is the reason the other
	// two are asked for: greeting a new volunteer as "amina.hassan91" on their
	// first morning is the kind of thing nobody comes back from.
	const greeting = firstName(
		profile?.full_name?.trim() ||
			me.data?.message?.full_name?.trim() ||
			account.data?.message?.full_name?.trim() ||
			user,
	);
	const standing = standingOf(profile, rows, openVolunteer, openMember);

	// The concept's "choose a path" card, and the one rule that governs it: a
	// path is offered only where this person holds neither the record nor an
	// undecided application for it.
	const offerVolunteer = !profile && !openVolunteer;
	const offerMember = rows.length === 0 && !openMember;
	const settled = !volunteer.isLoading && !memberships.isLoading && !open.isLoading;

	return (
		<div className="home-dashboard">
			<header className="mb-5 min-w-0">
				<div className="min-w-0">
					<p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">
						{new Date().toLocaleDateString(undefined, {
							weekday: "long",
							day: "numeric",
							month: "long",
						})}
					</p>
					<h1 className="mt-2 font-display text-[28px] font-bold leading-[1.15] tracking-[-0.03em] text-ink sm:text-[31px]">
						{partOfDay()}
						{greeting ? (
							<>
								, <span className="text-red">{greeting}.</span>
							</>
						) : (
							"."
						)}
					</h1>
				</div>
			</header>

			<Welcome standing={standing} profile={profile} greeting={greeting} pending={pending} />

			{volunteer.error && (
				<div className="mb-5">
					<ErrorNote>{errorMessage(volunteer.error)}</ErrorNote>
				</div>
			)}

			{/* **Two columns from `xl`, not from `lg`, and the card is the reason.**
			    The society's card is drawn at 460px so it can be printed, and the
			    rail holds one now. A 440px rail at `lg` would leave about 230px
			    for the column the actual work is in; below `xl` the page is one
			    column instead, where the card has the whole width and the task
			    list is not a gutter. */}
			<div className="flex flex-col gap-[22px] xl:grid xl:grid-cols-[minmax(0,1fr)_440px] xl:items-start">
				{/* ------------------------------------------------------------- left */}
				<div className="flex min-w-0 flex-col gap-[22px]">
					{pending.map((row) => (
						<Application
							key={row.name}
							row={row}
							phone={rows.find((membership) => membership.name === row.name)?.payer_phone ?? null}
							onChanged={() => {
								void open.mutate();
								void memberships.mutate();
							}}
						/>
					))}

					{settled && (offerVolunteer || offerMember) && (
						<ChoiceCard
							offerVolunteer={offerVolunteer}
							offerMember={offerMember}
							hasApplication={pending.length > 0}
						/>
					)}

					{profile && (
						<div className="grid gap-3.5 sm:grid-cols-3">
							<StatTile
								label="Open tasks"
								value={tasks.isLoading ? "…" : work.length}
								to="/tasks"
								linkLabel="View tasks"
							/>
							<StatTile
								label="Response needed"
								value={invitations.isLoading ? "…" : waiting.length}
								to="/deployments"
								linkLabel="Deployment requests"
							/>
							<StatTile
								label="Verified service"
								value={logs.isLoading ? "…" : `${formatHours(time?.total_hours ?? 0)}h`}
								to="/hours"
								linkLabel="View hours"
							/>
						</div>
					)}

					{request && <Focus request={request} />}

					{/* Only for somebody who can have work. A task is assigned to a
					    volunteer record, so "nothing is waiting on you" over an empty
					    list is noise on the one screen a new arrival reads. */}
					{(profile || work.length > 0) && (
						<Card pad={false}>
							<SectionHead
								title="Needs your attention"
								link={{ to: "/tasks", label: "All tasks" }}
							/>
							<div>
								{tasks.isLoading ? (
									<div className="space-y-2 p-4">
										<Skeleton className="h-11" />
										<Skeleton className="h-11" />
									</div>
								) : attention.length > 0 ? (
									<ul className="divide-y divide-card-line">
										{attention.slice(0, 4).map((row) => (
											<li key={row.name}>
												<Link
													to={`/tasks/${encodeURIComponent(row.name)}`}
													className="flex items-center gap-3.5 px-[22px] py-3.5 transition hover:bg-canvas"
												>
													<span
														className={cx(
															"grid h-9 w-9 flex-none place-items-center rounded-lg",
															row.open_question || row.is_overdue
																? "bg-red-soft text-red-ink"
																: "bg-blue-soft text-blue-press",
														)}
														aria-hidden="true"
													>
														<Icon.check size={16} />
													</span>
													<span className="min-w-0 flex-1">
														<strong className="block truncate text-[13px] font-semibold text-ink">
															{row.subject}
														</strong>
														<span className="mt-0.5 block truncate text-[11.5px] text-muted">
															{taskMeta(row)}
														</span>
													</span>
													<StatusBadge state={row.status} />
												</Link>
											</li>
										))}
									</ul>
								) : (
									<Empty framed={false} icon={Icon.check} title="Nothing is waiting on you">
										A coordinator in your branch can assign you a piece of work, and it will arrive
										here and in your notifications.
									</Empty>
								)}
							</div>
						</Card>
					)}

					<Card pad={false}>
						<SectionHead
							title="Upcoming Events"
							link={{ to: "/calendar", label: "View calendar →" }}
						/>
						<div>
							{upcoming.isLoading ? (
								<Skeleton className="m-4 h-28" />
							) : (
								<ComingUp events={events} work={work} deployments={answered} />
							)}
						</div>
					</Card>
				</div>

				{/* ------------------------------------------------------------ right */}
				<div className="flex flex-col gap-[22px]">
					<AvailabilityNudge />

					{settled && standing === "new" && <Checklist />}

					<Card pad={false}>
						<SectionHead title="Your record" />
						<RecordVolunteer
							profile={profile}
							application={openVolunteer}
							loading={volunteer.isLoading}
						/>
						<RecordMembership
							rows={rows}
							application={openMember}
							loading={memberships.isLoading}
						/>
						<RecordHours time={time} loading={logs.isLoading} />
					</Card>

					<Card pad={false}>
						<SectionHead title="Discover" />
						<Discover
							to="/opportunities"
							label={
								<EditableText
									k="portal.home.discover.opportunities"
									fallback="Browse opportunities"
								/>
							}
						/>
						<Discover
							to="/events"
							label={
								events.length > 0
									? `${events.length} ${events.length === 1 ? "event" : "events"} coming up`
									: "Upcoming events"
							}
						/>
						<Discover
							to="/stories"
							label={<EditableText k="portal.home.discover.stories" fallback="Volunteer stories" />}
						/>
					</Card>
				</div>
			</div>
		</div>
	);
}

/* --------------------------------------------------------------- standing */

type StandingKey = "new" | "draft" | "payment" | "review" | "action" | "active" | "member";

/**
 * Where this person stands, from the records themselves.
 *
 * `reviewed` is the server's own answer to the one ambiguity: a `Draft` nobody
 * has submitted and a `Draft` an approver sent back are the same word for two
 * opposite situations.
 *
 * **A key and nothing else.** This used to carry a label and a colour for a
 * chip beside the greeting, and the chip is gone: "Active volunteer" over
 * somebody's own name is the software congratulating itself for knowing who
 * logged in. Everything the standing decides — which welcome, whether the
 * set-up list is drawn — reads this key, and a person who wants their standing
 * has their card and their record down the right of the page.
 */
function standingOf(
	profile: VolunteerProfile | null,
	memberships: MembershipRow[],
	openVolunteer: OpenRegistration | null,
	openMember: OpenRegistration | null,
): StandingKey {
	const application = openVolunteer ?? openMember;

	// Before anything else: a membership whose M-Pesa fee has not come in has
	// not gone to anybody, and paying is the one thing this person has to do.
	if (openMember?.awaiting_payment) return "payment";

	if (application) {
		if (application.state === "Draft") return application.reviewed ? "action" : "draft";
		return "review";
	}

	if (profile) return "active";
	if (memberships.length > 0) return "member";

	return "new";
}

/* ---------------------------------------------------------------- welcome */

const WELCOME: Record<StandingKey, { eyebrow: string; lead: string; accent: string }> = {
	new: {
		eyebrow: "Welcome to your portal",
		lead: "Join as a volunteer, become a member, or do both. Choose a path and we will guide you step by step.",
		accent: "serve.",
	},
	draft: {
		eyebrow: "Welcome back",
		lead: "Pick up exactly where you stopped. Your profile, documents and completed answers are still here.",
		accent: "saved",
	},
	payment: {
		eyebrow: "Your membership fee is not paid yet",
		lead: "Your registration goes to your branch for review once the fee is paid. You can pay it on your phone below.",
		accent: "fee.",
	},
	review: {
		eyebrow: "Your application is in",
		lead: "There is nothing you need to do right now. We will tell you as soon as the review moves forward, or if something is needed.",
		accent: "branch.",
	},
	action: {
		eyebrow: "A reviewer has replied",
		lead: "Your application has come back to you so you can correct what was asked for without starting again.",
		accent: "moving.",
	},
	active: {
		eyebrow: "Your volunteer workspace",
		lead: "Today's work, deployment requests, your readiness and your service record, together in one place.",
		accent: "impact",
	},
	member: {
		eyebrow: "Your member account",
		lead: "Your membership, the events you can join, and everything the society is doing near you.",
		accent: "member.",
	},
};

/** `[before the accent word, after it]`. The accent itself lives in `WELCOME`. */
const HEADLINE: Record<StandingKey, [string, string]> = {
	new: ["Start where your heart wants to", ""],
	draft: ["Your application is", " and waiting."],
	payment: ["One step left: pay your membership", ""],
	review: ["Your application is with your", ""],
	action: ["One update will keep your application", ""],
	active: ["Ready to make an", ", {name}?"],
	member: ["Thank you for standing with us as a", ""],
};

/**
 * The navy hero. Its photograph is a content block, so a society sets its own
 * and one that has not set anything gets the gradient rather than a broken
 * image or somebody else's picture.
 */
function Welcome({
	standing,
	profile,
	greeting,
	pending,
}: {
	standing: StandingKey;
	profile: VolunteerProfile | null;
	greeting: string;
	pending: OpenRegistration[];
}) {
	const copy = WELCOME[standing];
	const kind = pending.length === 1 ? applicationKind(pending[0]) : null;
	const [before, after] =
		kind && (standing === "draft" || standing === "review" || standing === "action")
			? [`Your ${kind} application is${standing === "review" ? " with your" : ""}`, HEADLINE[standing][1]]
			: HEADLINE[standing];

	return (
		<section className="movement-dark relative mb-[22px] grid overflow-hidden rounded-2xl bg-rail text-white shadow-[0_12px_34px_rgba(1,30,65,0.10)] md:grid-cols-[1.05fr_0.95fr]">
			<div className="relative z-10 flex flex-col justify-center px-7 py-9 sm:px-10 sm:py-11">
				<p className="text-[10px] font-bold uppercase tracking-[0.14em] text-aqua">
					{standing === "active" && profile?.geo_path
						? `${branchPath(profile.geo_path)} · ${profile.volunteer}`
						: copy.eyebrow}
				</p>
				<h2 className="mt-3 max-w-[520px] font-display text-[30px] font-bold leading-[1.08] tracking-[-0.04em] sm:text-[38px]">
					{before} <em className="font-serif font-normal not-italic text-aqua">{copy.accent}</em>
					{after.replace("{name}", greeting || "there")}
				</h2>
				<p className="mt-4 max-w-[520px] text-[13.5px] leading-relaxed text-white/70">
					{copy.lead}
				</p>
			</div>

			<div className="relative min-h-[120px] md:min-h-[300px]">
				<EditableImage k="portal.home.hero.image" fill />
				<span
					aria-hidden="true"
					className="absolute inset-0 bg-gradient-to-t from-rail via-rail/40 to-transparent md:bg-gradient-to-r md:from-rail md:via-rail/25 md:to-transparent"
				/>
			</div>
		</section>
	);
}

/* ------------------------------------------------------------ choice card */

function ChoiceCard({
	offerVolunteer,
	offerMember,
	hasApplication,
}: {
	offerVolunteer: boolean;
	offerMember: boolean;
	hasApplication: boolean;
}) {
	return (
		<Card className="grid items-center gap-8 p-7 sm:p-9 lg:grid-cols-[0.88fr_1.12fr]">
			<div>
				<p className="text-[10px] font-bold uppercase tracking-[0.15em] text-red">Your next step</p>
				<h2 className="mt-3 font-display text-[24px] font-bold leading-[1.16] tracking-[-0.03em] text-ink">
					<EditableText
						k="portal.home.choice.heading"
						fallback="How would you like to get involved?"
					/>
				</h2>
				<p className="mt-3.5 max-w-[390px] text-[12.5px] leading-relaxed text-slate-body">
					{hasApplication
						? "Membership and volunteering are separate. You can start the other path while this application is open."
						: offerVolunteer && offerMember
						? "Give your time as a volunteer or become a member of the society. You can add the other path later."
						: offerVolunteer
							? "You are already a member. Volunteering is a separate record, and you may hold both."
							: "You are already a volunteer. You can also become a member."}
				</p>
			</div>

			<div className="grid gap-3">
				{offerVolunteer && (
					<Path
						to="/join?path=volunteer"
						primary
						icon={<Icon.heart size={19} />}
						title="Register as a volunteer"
						note="Serve communities with your time and skills"
					/>
				)}
				{offerMember && (
					<Path
						to="/membership"
						primary={!offerVolunteer}
						icon={<Icon.people size={19} />}
						title="Become a member"
						note="Join and support our humanitarian mission"
					/>
				)}
			</div>
		</Card>
	);
}

function Path({
	to,
	primary,
	icon,
	title,
	note,
}: {
	to: string;
	primary?: boolean;
	icon: ReactNode;
	title: string;
	note: string;
}) {
	return (
		<Link
			to={to}
			className={cx(
				"grid min-h-[76px] grid-cols-[42px_1fr_32px] items-center gap-3.5 rounded-2xl border px-4 py-2.5 transition hover:-translate-y-px hover:shadow-[0_8px_20px_rgba(1,30,65,0.07)] motion-reduce:hover:translate-y-0",
				primary ? "border-rail-soft bg-rail-soft text-white" : "border-card-line bg-white text-ink",
			)}
		>
			<span
				className="grid h-[42px] w-[42px] place-items-center rounded-xl bg-red text-white"
				aria-hidden="true"
			>
				{icon}
			</span>
			<span className="min-w-0">
				<strong className="block font-display text-[14px] font-bold tracking-[-0.01em]">
					{title}
				</strong>
				<small
					className={cx("mt-0.5 block text-[11px]", primary ? "text-white/60" : "text-slate-body")}
				>
					{note}
				</small>
			</span>
			<span
				aria-hidden="true"
				className={cx(
					"grid h-8 w-8 place-items-center rounded-full text-[15px]",
					primary ? "bg-white text-rail" : "bg-rail text-white",
				)}
			>
				→
			</span>
		</Link>
	);
}

/* ------------------------------------------------------------- checklist */

/** The concept's set-up ring, for somebody who has not started anything. */
function Checklist() {
	const steps = [
		{ label: "Account created", done: true },
		{ label: "Choose your path", done: false },
		{ label: "Complete registration", done: false },
		{ label: "Submit for review", done: false },
	];
	const done = steps.filter((step) => step.done).length;

	return (
		<Card className="p-[22px]">
			<div
				className="relative mb-4 grid h-[58px] w-[58px] place-items-center rounded-full text-blue"
				style={{
					background: `conic-gradient(currentColor ${(done / steps.length) * 360}deg, #E8EDF3 0)`,
				}}
				aria-hidden="true"
			>
				<span className="absolute inset-[6px] rounded-full bg-white" />
				<strong className="relative text-[12px] font-bold text-ink">
					{done}/{steps.length}
				</strong>
			</div>
			<h3 className="font-display text-[16px] font-bold tracking-[-0.02em] text-ink">
				Set up your record
			</h3>
			<p className="mt-2 text-[12px] leading-relaxed text-slate-body">
				Complete these steps to unlock opportunities matched to you.
			</p>
			<ul className="mt-5 space-y-3">
				{steps.map((step, index) => (
					<li key={step.label} className="flex items-center gap-2.5 text-[12px]">
						<span
							className={cx(
								"grid h-5 w-5 flex-none place-items-center rounded-full text-[10px] font-bold",
								step.done ? "bg-success text-white" : "bg-surface text-muted",
							)}
							aria-hidden="true"
						>
							{step.done ? "✓" : index + 1}
						</span>
						<span className={step.done ? "text-ink" : "text-slate-body"}>{step.label}</span>
					</li>
				))}
			</ul>
		</Card>
	);
}

/* ----------------------------------------------------------------- focus */

/**
 * The one thing being asked of this person right now.
 *
 * **It says what it is.** "Your priority" was the page ranking somebody's day
 * for them in a word that named nothing; this is a branch asking a volunteer
 * whether they can go somewhere on a date, so the heading says so and the
 * badge beside it says what is outstanding.
 *
 * **The place is a place, not a reference.** `geo_path` comes down with the
 * invitation now. It used to print `geo_node`, which is a docname — "GEO-00067"
 * to somebody being asked whether they can travel there.
 */
function Focus({ request }: { request: DeploymentInvitation }) {
	const meta = [
		request.role || null,
		branchPath(request.geo_path) || null,
		request.start_date
			? `${formatDate(request.start_date)}${
					request.end_date ? ` to ${formatDate(request.end_date)}` : ""
				}`
			: null,
	].filter(Boolean);

	return (
		<Card className="p-6 sm:p-7">
			<div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
				<div className="min-w-0">
					<p className="text-[11px] font-semibold text-slate-body">
						You have been asked to join a deployment
					</p>
					<h3 className="mt-2 font-display text-[18px] font-bold leading-snug tracking-[-0.02em] text-ink">
						{request.title || request.deployment}
					</h3>
				</div>
				<StatusChip tone="warning">Awaiting your answer</StatusChip>
			</div>

			{meta.length > 0 && <p className="mt-2 text-[12px] text-slate-body">{meta.join(" · ")}</p>}
			{request.notes && (
				<p className="mt-2.5 line-clamp-2 max-w-2xl text-[12.5px] leading-relaxed text-slate-body">
					{request.notes}
				</p>
			)}

			<div className="mt-5 flex flex-wrap gap-2.5">
				<Link
					to={`/deployments/requests/${encodeURIComponent(request.assignment)}`}
					className="inline-flex min-h-[42px] items-center rounded-lg bg-rail px-4 text-[12.5px] font-bold text-white transition hover:bg-rail-soft"
				>
					Review invitation →
				</Link>
				<Link
					to="/tasks"
					className="inline-flex min-h-[42px] items-center rounded-lg border border-card-line bg-white px-4 text-[12.5px] font-bold text-ink transition hover:border-slate-faint"
				>
					See today's tasks
				</Link>
			</div>
		</Card>
	);
}

/* --------------------------------------------------------------- helpers */

function partOfDay(): string {
	const hour = new Date().getHours();
	if (hour < 12) return "Good morning";
	if (hour < 18) return "Good afternoon";
	return "Good evening";
}

/** Tasks a coordinator has sent back, or that are past their due date. */
function attentionTasks(rows: TaskSummary[]): TaskSummary[] {
	const flagged = rows.filter(
		(row) => row.open_question || row.status === "assigned" || row.is_overdue,
	);
	return flagged.length > 0 ? flagged : rows;
}

function taskMeta(row: TaskSummary): string {
	if (row.open_question) return "A question of yours is unanswered";
	if (row.is_overdue && row.due_on) return `Overdue since ${formatDate(row.due_on)}`;
	if (row.due_on) return `Due ${formatDate(row.due_on)}`;
	return "No due date";
}

/* ------------------------------------------------------------- coming up */

interface DatedItem {
	image?: string;
	iso: string;
	title: string;
	meta: string;
	to: string;
}

function ComingUp({
	events,
	work,
	deployments,
}: {
	events: EventCard[];
	work: TaskSummary[];
	deployments: DeploymentInvitation[];
}) {
	const today = new Date().toISOString().slice(0, 10);
	const items: DatedItem[] = [];

	for (const event of events) {
		if (!event.start_date || event.start_date < today) continue;
		items.push({
			iso: event.start_date,
			image: event.image,
			title: event.title,
			meta: [formatClock(event.start_time), event.venue || event.medium]
				.filter(Boolean)
				.join(" · "),
			to: `/events/${encodeURIComponent(event.event)}`,
		});
	}

	for (const task of work) {
		if (!task.due_on || task.due_on < today) continue;
		items.push({
			iso: task.due_on,
			title: task.subject,
			meta: "Task due",
			to: `/tasks/${encodeURIComponent(task.name)}`,
		});
	}

	for (const deployment of deployments) {
		if (
			deployment.response !== "Accepted" ||
			!deployment.start_date ||
			deployment.start_date < today
		)
			continue;
		items.push({
			iso: deployment.start_date,
			title: deployment.title ?? deployment.deployment,
			meta: "Deployment",
			to: `/deployments/${encodeURIComponent(deployment.deployment)}`,
		});
	}

	items.sort((a, b) => a.iso.localeCompare(b.iso));

	if (items.length === 0) {
		return (
			<Empty framed={false} icon={Icon.calendar} title="Nothing on the calendar yet">
				Registered events, dated tasks and accepted deployments appear here as they come up.
			</Empty>
		);
	}

	return (
		<ul className="divide-y divide-card-line">
			{items.slice(0, 4).map((item, index) => {
				const date = new Date(`${item.iso}T00:00:00`);
				return (
					<li key={`${item.to}-${index}`}>
						<Link
							to={item.to}
							className="home-upcoming-row grid min-h-[94px] grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:grid-cols-[54px_minmax(0,1fr)_auto] sm:gap-3.5 sm:px-[22px] transition hover:bg-canvas"
						>
							<time dateTime={item.iso} className="grid text-center leading-none">
								<span className="font-display text-[18px] font-extrabold text-ink tabular">
									{String(date.getDate()).padStart(2, "0")}
								</span>
								<span className="mt-1 text-[9px] font-bold uppercase tracking-[0.12em] text-muted">
									{date.toLocaleDateString(undefined, { month: "short" })}
								</span>
							</time>
							<span className="flex min-w-0 items-center gap-3 sm:gap-4">
								{item.image && (
									<img
										src={item.image}
										alt=""
										loading="lazy"
										className="h-[60px] w-[64px] shrink-0 rounded-lg object-cover sm:w-[88px]"
									/>
								)}
								<span className="min-w-0">
									<strong className="block text-[12.5px] font-semibold text-ink sm:truncate">
										{item.title}
									</strong>
									<span className="mt-1 block text-[11px] text-slate-body sm:truncate">{item.meta}</span>
								</span>
							</span>
							<span aria-hidden="true" className="text-[18px] leading-none text-slate-faint">
								›
							</span>
						</Link>
					</li>
				);
			})}
		</ul>
	);
}

/* -------------------------------------------------------------- discover */

function Discover({ to, label }: { to: string; label: ReactNode }) {
	return (
		<Link
			to={to}
			className="flex min-h-[48px] items-center justify-between gap-3 border-b border-card-line px-[22px] text-[12.5px] font-semibold text-ink transition last:border-b-0 hover:bg-canvas"
		>
			{label}
			<span aria-hidden="true" className="text-muted">
				→
			</span>
		</Link>
	);
}

/* -------------------------------------------------------------- record */

function RecordBlock({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="border-b border-card-line px-[22px] py-4 last:border-b-0">
			<div className="mb-2 text-[10px] font-bold uppercase tracking-[0.09em] text-rail-label">
				{label}
			</div>
			{children}
		</div>
	);
}

/** Where an undecided application stands, in one line. The same for both paths. */
function applicationLine(row: OpenRegistration): string {
	if (row.awaiting_payment) return "Your membership fee is not paid yet";
	if (row.state === "Draft") {
		return row.reviewed ? "Your branch has asked for changes" : "Your application is not finished";
	}
	return "Your application is with your branch for review.";
}

function RecordVolunteer({
	profile,
	application,
	loading,
}: {
	profile: VolunteerProfile | null;
	application: OpenRegistration | null;
	loading: boolean;
}) {
	if (loading) {
		return (
			<RecordBlock label="Volunteer">
				<Skeleton className="h-5 w-40" />
			</RecordBlock>
		);
	}

	if (!profile && application) {
		return (
			<RecordBlock label="Volunteer">
				<p className="text-[12.5px] leading-relaxed text-slate-body">
					{applicationLine(application)}
				</p>
			</RecordBlock>
		);
	}

	if (!profile) {
		return (
			<RecordBlock label="Volunteer">
				<p className="text-[12.5px] leading-relaxed text-slate-body">
					You are not registered as a volunteer.
				</p>
				<Link
					to="/join?path=volunteer"
					className="mt-2 inline-block text-[12px] font-bold text-blue hover:text-blue-hover"
				>
					Become a volunteer
				</Link>
			</RecordBlock>
		);
	}

	return (
		<RecordBlock label="Volunteer">
			<div className="flex flex-wrap items-center gap-2">
				<StatusBadge state={profile.status} />
			</div>
			{profile.geo_path && (
				<div className="mt-1.5 text-[12px] text-slate-body">{branchPath(profile.geo_path)}</div>
			)}
			{profile.issues_card !== false && <HomeDocument kind="volunteer" number={profile.volunteer} />}
		</RecordBlock>
	);
}

function RecordMembership({
	rows,
	application,
	loading,
}: {
	rows: MembershipRow[];
	application: OpenRegistration | null;
	loading: boolean;
}) {
	if (loading) {
		return (
			<RecordBlock label="Memberships">
				<Skeleton className="h-5 w-44" />
			</RecordBlock>
		);
	}

	if (rows.length === 0) {
		return (
			<RecordBlock label="Memberships">
				<p className="text-[12.5px] leading-relaxed text-slate-body">
					{application ? applicationLine(application) : "You do not hold a membership yet."}
				</p>
				{!application && (
					<Link
						to="/membership"
						className="mt-2 inline-block text-[12px] font-bold text-blue hover:text-blue-hover"
					>
						Become a member
					</Link>
				)}
			</RecordBlock>
		);
	}

	const primary = rows.find((row) => row.is_active) ?? rows[0];
	// Being applied for, not held: say so, and promise no term until it is approved.
	const undecided = !primary.is_active && application?.name === primary.name ? application : null;
	const refused = ["Rejected", "Withdrawn"].includes(primary.approval_state ?? "");

	return (
		<RecordBlock label="Memberships">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-[13px] font-semibold text-ink">
					{primary.membership_type_name || primary.membership_type}
				</span>
				{!undecided && (
					<StatusBadge state={refused ? primary.approval_state : primary.membership_status} />
				)}
			</div>
			<div className="mt-0.5 text-[12px] text-slate-body">
				{[
					branchPath(primary.geo_path),
					undecided || refused
						? null
						: primary.is_lifetime
							? "lifetime"
							: primary.valid_to
								? `valid to ${formatDate(primary.valid_to)}`
								: null,
					rows.length > 1 ? `+${rows.length - 1} more` : null,
				]
					.filter(Boolean)
					.join(" · ")}
			</div>
			{undecided && (
				<p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-body">
					{applicationLine(undecided)}
				</p>
			)}
			{primary.is_active && primary.certificate_available && (
				<HomeDocument kind="member" number={primary.member} membership={primary.name} />
			)}
			<Link
				to="/membership"
				className="mt-2 inline-block text-[12px] font-bold text-blue hover:text-blue-hover"
			>
				Manage memberships
			</Link>
		</RecordBlock>
	);
}

function RecordHours({ time, loading }: { time: MyTimeLogs | null; loading: boolean }) {
	if (loading) {
		return (
			<RecordBlock label="Service hours">
				<Skeleton className="h-5 w-32" />
			</RecordBlock>
		);
	}

	const total = time?.total_hours ?? 0;

	return (
		<RecordBlock label="Service hours">
			{total > 0 ? (
				<div className="text-[13px] text-ink">
					<span className="font-display text-[19px] font-extrabold tabular">
						{formatHours(total)}
					</span>{" "}
					<span className="text-slate-body">verified hours</span>
				</div>
			) : (
				<p className="text-[12.5px] leading-relaxed text-slate-body">
					No verified hours yet. Hours are added after a completed deployment is verified.
				</p>
			)}
			<Link
				to="/hours"
				className="mt-2 inline-block text-[12px] font-bold text-blue hover:text-blue-hover"
			>
				Service hours
			</Link>
		</RecordBlock>
	);
}

/* --------------------------------------------------------- application */

const RESUBMITTED = {
	tone: "info" as const,
	title: "Your application has been resubmitted",
	body: "Your branch has your changes and will review it again. You will be notified of the decision.",
};

const STATE_COPY: Record<string, { tone: "info" | "warn"; title: string; body: string }> = {
	Submitted: {
		tone: "info",
		title: "Your application is in",
		body: "It has reached your branch and is waiting to be picked up for review.",
	},
	"In Review": {
		tone: "info",
		title: "Your application is under review",
		body: "Your branch is reviewing it. You will be notified of the decision.",
	},
	Draft: {
		tone: "warn",
		title: "Your branch has asked for changes",
		body: "Update your application and send it again.",
	},
};

const UNSENT = {
	tone: "warn" as const,
	title: "Your application is not finished",
	body: "You have not sent this to your branch yet. Pick it up where you left off.",
};

/** The four stages a registration passes through, as the concept draws them. */
const STAGES = ["Submitted", "Branch review", "Next approval", "Activation"];

/** A membership paid by phone is not submitted until the fee comes in. */
const PAYMENT_STAGES = ["Payment", "Branch review", "Next approval", "Activation"];

function stageIndex(state: string, unsent: boolean): number {
	if (unsent) return -1;
	if (state === "Submitted") return 0;
	if (state === "In Review" || state === "Draft") return 1;
	if (state === "Approved") return 3;
	return 1;
}

function applicationKind(row: OpenRegistration): string {
	return row.path === "member" ? "membership" : "volunteer";
}

function Stages({ stages, at }: { stages: string[]; at: number }) {
	return (
		<ol className="mt-5 grid gap-2 border-t border-card-line pt-5 sm:grid-cols-4">
			{stages.map((stage, index) => (
				<li key={stage} className="flex items-center gap-2 text-[11.5px]">
					<span
						className={cx(
							"grid h-5 w-5 flex-none place-items-center rounded-full text-[10px] font-bold",
							index < at
								? "bg-success text-white"
								: index === at
									? "bg-blue text-white"
									: "bg-surface text-muted",
						)}
						aria-hidden="true"
					>
						{index < at ? "✓" : index + 1}
					</span>
					<span className={index <= at ? "font-semibold text-ink" : "text-muted"}>{stage}</span>
				</li>
			))}
		</ol>
	);
}

/**
 * A membership held back until its M-Pesa fee arrives.
 *
 * The approval state reads Submitted, but nothing has gone to the branch: the
 * engine parks it, with no stage and in nobody's queue, until the payment is
 * confirmed. Telling the applicant "your application is in" after they
 * cancelled the prompt was telling them the opposite of what had happened.
 */
function PaymentDue({
	row,
	phone,
	onChanged,
}: {
	row: OpenRegistration;
	phone?: string | null;
	onChanged?: () => void;
}) {
	return (
		<Card className="p-6 sm:p-7">
			<div className="flex items-start gap-4">
				<span
					className="grid h-10 w-10 flex-none place-items-center rounded-full bg-red-soft text-red-ink"
					aria-hidden="true"
				>
					<Icon.bell size={18} />
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-ink">
						Your membership fee is not paid yet
					</h2>
					<p className="mt-2 text-[12.5px] leading-relaxed text-slate-body">
						Your registration goes to your branch for review once the payment is received.
					</p>
					<div className="mt-4 max-w-lg">
						<PhonePayment membership={row.name} phone={phone} onSettled={onChanged} />
					</div>
					<div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
						<Link
							to="/membership#membership-types"
							className="text-[12px] font-bold text-blue hover:text-blue-hover"
						>
							Change membership type
						</Link>
						{row.can_cancel && <CancelApplication membership={row.name} onCancelled={onChanged} />}
					</div>
				</div>
			</div>

			<Stages stages={PAYMENT_STAGES} at={0} />
		</Card>
	);
}

function Application({
	row,
	phone,
	onChanged,
}: {
	row: OpenRegistration;
	/** The number the last prompt went to, offered again for the next one. */
	phone?: string | null;
	/** Paid, or taken back. */
	onChanged?: () => void;
}) {
	if (row.awaiting_payment) {
		return <PaymentDue row={row} phone={phone} onChanged={onChanged} />;
	}

	const unsent = row.state === "Draft" && !row.reviewed;
	const copy = (unsent ? UNSENT : row.resubmitted ? RESUBMITTED : STATE_COPY[row.state]) ?? {
		tone: "info" as const,
		title: `Your application is ${row.state.toLowerCase()}`,
		body: "",
	};
	const warn = copy.tone === "warn";
	const at = stageIndex(row.state, unsent);
	const kind = applicationKind(row);
	const title = copy.title.replace("Your application", `Your ${kind} application`);
	const body = copy.body.replace("your application", `your ${kind} application`);

	return (
		<Card className="p-6 sm:p-7">
			<div className="flex items-start gap-4">
				<span
					className={cx(
						"grid h-10 w-10 flex-none place-items-center rounded-full",
						warn ? "bg-red-soft text-red-ink" : "bg-success-soft text-success",
					)}
					aria-hidden="true"
				>
					{warn ? <Icon.bell size={18} /> : <Icon.check size={18} />}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-baseline justify-between gap-2">
						<h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-ink">
							{title}
						</h2>
						<StatusBadge state={row.state} />
					</div>
					{body && (
						<p className="mt-2 text-[12.5px] leading-relaxed text-slate-body">{body}</p>
					)}
					{row.reason && (
						<blockquote className="mt-3 rounded-lg bg-warning-soft px-4 py-3 text-[12.5px] leading-relaxed text-warning">
							{row.reason}
						</blockquote>
					)}
				</div>
			</div>

			{!unsent && <Stages stages={STAGES} at={at} />}

			{row.state === "Draft" && (
				<Link
					to={`/join?path=${row.path}`}
					className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-rail px-4 py-2.5 text-[12.5px] font-bold text-white transition hover:bg-rail-soft"
				>
					Continue application
					<Icon.chevron size={13} className="-rotate-90" />
				</Link>
			)}

			{row.can_cancel && (
				<div className="mt-5">
					<CancelApplication membership={row.name} onCancelled={onChanged} />
				</div>
			)}
		</Card>
	);
}
