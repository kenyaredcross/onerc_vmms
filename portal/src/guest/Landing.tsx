import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";

import { ContentProvider, useContent } from "../content/ContentProvider";
import { EditableImage, EditableLink, EditableText, useHasContent } from "../content/Editable";
import { EditToolbar } from "../content/EditToolbar";
import { API } from "../lib/api";
import { formatClock, formatDate } from "../lib/format";
import { BrandLockup } from "../ui/brand";
import { Icon } from "../ui/icons";
import { CountyMap, MAP_NAVY, type CountyShapes } from "../ui/CountyMap";
import { ErrorNote, Spinner, cx } from "../ui/primitives";
import { useSession } from "../lib/session";
import { JoinLink } from "../ui/JoinLink";
import type { EventCard, PricedType } from "../portal/types";
import { EventPicture } from "../ui/EventPicture";
import { PlanCards } from "../ui/PlanCards";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher";

/**
 * The public landing page, and the site's front door.
 *
 * **Not one sentence of it is in this file.** Every heading, paragraph, button
 * label, statistic, photograph and photo credit is a `VMMS Content Block` read
 * through the provider, and an administrator rewrites any of them in place with
 * the pencil. The society's name and mark are not even that: they come from
 * National Society Settings through `BrandLockup`, because identity has one home
 * and a page holding a second copy of it goes stale the day somebody uploads a
 * logo.
 *
 * What lives here is the composition: a focused editorial hero, live proof,
 * the ways to take part, the events coming up, the memberships and what they
 * cost, how volunteering works and one closing invitation. **Events and
 * memberships come before anything asks for an account**, because they are what
 * somebody is deciding about. Photography is contained
 * rather than used as a full-width backdrop, so words never depend on a society
 * uploading an image with a convenient empty third. The same structure stacks
 * without horizontal movement from a small phone through desktop.
 */
export default function Landing() {
	// Two surfaces in one request: the page's own slots and the shared chrome
	// that the header and footer draw from.
	return (
		<ContentProvider surface="chrome,landing">
			<LandingBody />
			<EditToolbar />
		</ContentProvider>
	);
}

function LandingBody() {
	const { isLoading, error } = useContent();

	if (isLoading) {
		return (
			<div className="mx-auto max-w-shell px-6">
				<Spinner label="Loading page…" />
			</div>
		);
	}

	if (error) {
		return (
			<div className="mx-auto max-w-shell px-6 py-16">
				<ErrorNote>{error}</ErrorNote>
			</div>
		);
	}

	return (
		<div className="movement-public min-h-screen overflow-x-clip bg-white text-ink">
			<Header />
			<main>
				<Hero />
				<StatStrip />
				<CardRow />
				<EventsTeaser />
				<Memberships />
				<VolunteeringBand />
				<ClosingPanel />
			</main>
			<Footer />
		</div>
	);
}

/* ------------------------------------------------------------------ header */

function Header() {
	const { isGuest, user } = useSession();

	// See-through over the hero photograph, so the navy wash runs to the top of
	// the page. The "Join us" button keeps the society's red.
	return (
		<header className="movement-header absolute inset-x-0 top-0 z-30 text-white">
			<div className="mx-auto flex h-[88px] max-w-[1320px] items-center gap-2 px-4 sm:gap-8 sm:px-6">
				<Link to="/" className="flex min-w-0 items-center">
					<BrandLockup tone="dark" />
				</Link>

				<nav
					aria-label="Main"
					className="ms-auto hidden items-center gap-8 lg:flex"
				>
					{[1, 2, 3, 4, 5].map((index) => (
						<EditableLink
							key={index}
							k={`landing.nav.item${index}`}
							className="relative py-2 text-[14px] font-semibold text-white/90 transition hover:text-white"
						/>
					))}
				</nav>

				<div className="ms-auto flex flex-none items-center gap-6">
					<LanguageSwitcher tone="dark" />
					{isGuest ? (
						<>
							<EditableLink
								k="chrome.action.signin"
								fallback="Sign in"
								className="relative whitespace-nowrap py-2 text-[14px] font-semibold text-white transition hover:text-white/75"
							/>
							<JoinLink
								to="/join"
								className="inline-flex min-h-[42px] items-center whitespace-nowrap bg-action px-5 text-[14px] font-bold text-white transition hover:bg-action-hover"
							>
								<EditableText k="chrome.action.join" fallback="Join us" />
							</JoinLink>
						</>
					) : (
						// Signed in, so neither control in the design applies: there
						// is nothing to sign into and nothing to join. One button
						// out to the part of the site that is theirs, and the page
						// itself is unchanged — this is still what the society says
						// about itself, and a member is allowed to read it.
						<Link
							to="/dashboard"
							className="movement-primary whitespace-nowrap rounded-full bg-action px-4 py-2.5 text-[12.5px] font-bold text-white transition hover:bg-action-hover"
							title={user ?? undefined}
						>
							Go to dashboard
						</Link>
					)}
				</div>
			</div>
		</header>
	);
}

/* -------------------------------------------------------------------- hero */

function Hero() {
	return (
		<section className="relative flex min-h-[810px] items-center overflow-hidden bg-rail text-white">
			<EditableImage
				k="landing.hero.image"
				className="h-full w-full"
				imgClassName="h-full w-full object-cover"
				objectPosition="center 45%"
				showCredit
				eager
				fill
				underHeader
			/>
			<div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(90deg,rgba(1,30,65,.98)_0%,rgba(1,30,65,.88)_38%,rgba(1,30,65,.25)_76%,rgba(1,30,65,.18)_100%),linear-gradient(0deg,rgba(1,20,46,.35),transparent_50%)]" />
			<div className="relative z-10 mx-auto w-full max-w-[1200px] px-4 pt-[82px] sm:px-6">
				<div className="max-w-[800px]">
					<div className="mb-5 flex items-center gap-3">
						<span aria-hidden="true" className="h-0.5 w-7 bg-aqua" />
						<EditableText
							k="landing.hero.eyebrow"
							as="div"
							className="relative text-[12px] font-bold uppercase tracking-[.16em] text-white/70"
						/>
					</div>
					<EditableText
						k="landing.hero.headline"
						as="h1"
					className="relative max-w-[9ch] font-display text-[52px] font-bold leading-[.97] tracking-[-.05em] text-white sm:text-[72px] lg:text-[94px]"
					/>
					<EditableText
						k="landing.hero.body"
						as="p"
					className="relative mt-7 max-w-[575px] text-pretty text-[17px] leading-[1.65] text-white/80 sm:text-[19px]"
					/>
					<div className="mt-8 flex flex-wrap items-center gap-3">
						<HeroPrimary />
						<a
							href="#membership"
							className="inline-flex min-h-[52px] items-center gap-2 whitespace-nowrap border border-white/65 px-6 text-[14px] font-bold text-white transition hover:bg-white/10"
						>
							<EditableText k="landing.hero.cta_secondary" fallback="See memberships" />
							<Icon.arrow size={15} />
						</a>
					</div>
				</div>

			</div>
		</section>
	);
}

/**
 * The hero's main call to action.
 *
 * Routed through the client router rather than an anchor, because it lands on
 * the join wizard inside this same app and a full page reload between the two
 * would throw away the prefill the wizard is about to fetch.
 */
function HeroPrimary() {
	return (
		<JoinLink
			to="/join?path=volunteer"
			className="inline-flex min-h-[52px] items-center gap-7 whitespace-nowrap bg-action px-6 text-[14px] font-bold text-white transition hover:bg-action-hover hover:-translate-y-0.5"
		>
			<EditableText k="landing.hero.cta_primary" fallback="Become a volunteer" />
			<Icon.arrow size={15} />
		</JoinLink>
	);
}

/* --------------------------------------------------------------- card row */

function CardRow() {
	return (
		<section id="volunteer" aria-label="Ways to participate" className="bg-surface py-14 sm:py-20">
			<div className="mx-auto max-w-shell px-4 sm:px-6">
				<div className="grid gap-5 lg:grid-cols-2">
					{[1, 2].map((index) => (
						<ParticipationCard key={index} index={index} featured />
					))}
				</div>
				<div className="mt-5 grid gap-5 md:grid-cols-2">
					{[3, 4].map((index) => (
						<ParticipationCard key={index} index={index} />
					))}
				</div>
			</div>
		</section>
	);
}

function ParticipationCard({ index, featured = false }: { index: number; featured?: boolean }) {
	return (
		<article
			className={
				featured
					? "group overflow-hidden rounded-2xl bg-white border border-card-line shadow-[0_1px_2px_rgba(30,50,73,0.025)] transition hover:shadow-[0_2px_10px_rgba(30,50,73,0.07)]"
					: "group grid grid-cols-[118px_1fr] overflow-hidden rounded-xl border border-card-line bg-white border border-card-line shadow-[0_1px_2px_rgba(30,50,73,0.025)] transition hover:shadow-[0_2px_10px_rgba(30,50,73,0.07)] sm:grid-cols-[210px_1fr]"
			}
		>
			<EditableImage
				k={`landing.card${index}.image`}
				className={featured ? "h-[220px] w-full sm:h-[310px]" : "h-full min-h-[220px] w-full"}
				imgClassName="transition duration-500 group-hover:scale-[1.02]"
			/>
			<div
				className={
					featured
						? "flex min-h-[215px] flex-col p-6 sm:min-h-[250px] sm:p-9"
						: "flex min-w-0 flex-col p-5 sm:p-7"
				}
			>
				<EditableText
					k={`landing.card${index}.title`}
					as="h2"
					className={
						featured
							? "relative text-[28px] font-semibold leading-tight tracking-[-.025em] text-ink sm:text-[32px]"
							: "relative text-[18px] font-semibold leading-tight tracking-[-.02em] text-ink sm:text-[21px]"
					}
				/>
				<EditableText
					k={`landing.card${index}.body`}
					as="p"
					className="relative mt-3 flex-1 text-pretty text-[13.5px] leading-[1.7] text-muted"
				/>
				<EditableLink
					k={`landing.card${index}.link`}
					chevron
					className="relative mt-6 inline-flex self-start rounded-full bg-blue-soft px-4 py-2.5 text-[12.5px] font-bold text-blue transition hover:bg-blue hover:text-white"
				/>
			</div>
		</article>
	);
}

/* ------------------------------------------------------------- membership */

/**
 * What the society offers a member, and what each one costs, before anybody is
 * asked for an account.
 *
 * The cards are the ones the membership tab and the registration form draw, from
 * the same fees, so the price here is the price there. Each button carries the
 * type through sign-up, and the form opens with it already chosen.
 *
 * The heading stays when there is nothing to list, because the navigation links
 * here.
 */
function Memberships() {
	const answer = useFrappeGetCall<{ message: { types: PricedType[] } }>(
		API.publicMembershipTypes,
		undefined,
		"landing:memberships",
	);
	const types = answer.data?.message?.types ?? [];

	return (
		<section id="membership" className="scroll-mt-6 bg-surface py-14 sm:py-20">
			<div className="mx-auto max-w-shell px-4 sm:px-6">
				<div className="mb-9 grid items-center gap-7 lg:grid-cols-2">
					<div>
						<EditableText
							k="landing.band2.eyebrow"
							as="div"
							className="relative text-[10.5px] font-semibold uppercase tracking-eyebrow text-blue"
						/>
						<EditableText
							k="landing.band2.heading"
							as="h2"
							className="relative mt-3 text-[30px] font-semibold leading-tight tracking-[-.03em] text-ink sm:text-[38px]"
						/>
						<EditableText
							k="landing.band2.body"
							as="p"
							className="relative mt-3 max-w-[48ch] text-pretty text-[14px] leading-[1.7] text-muted"
						/>
					</div>
					<EditableImage
						k="landing.band2.image"
						className="h-[200px] w-full overflow-hidden rounded-2xl sm:h-[240px]"
						objectPosition="center 55%"
						showCredit
					/>
				</div>

				{!answer.error && (
					<PlanCards
						types={types}
						loading={answer.isLoading}
						columns={4}
						empty="Contact your branch to become a member."
						action={(plan) => (
							<JoinLink
								to={`/join?path=member&type=${encodeURIComponent(plan.membership_type)}`}
								className="movement-primary flex w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-[12.5px] font-bold text-white transition hover:bg-action-hover"
							>
								<EditableText k="landing.band2.cta_primary" fallback="Join" />
								<span className="sr-only">: {plan.membership_type_name}</span>
							</JoinLink>
						)}
					/>
				)}
			</div>
		</section>
	);
}

/* ------------------------------------------------------------ volunteering */

function VolunteeringBand() {
	return (
		<section className="bg-white pt-14 sm:pt-20">
			<div className="mx-auto max-w-shell px-4 sm:px-6">
				<article className="grid overflow-hidden rounded-2xl border border-card-line bg-surface lg:grid-cols-2">
					<EditableImage
						k="landing.band1.image"
						className="h-[220px] w-full overflow-hidden sm:h-[300px] lg:h-full"
						objectPosition="center 40%"
						showCredit
						creditSide="left"
					/>
					<div className="p-6 sm:p-10">
						<EditableText
							k="landing.band1.eyebrow"
							as="div"
							className="relative text-[10.5px] font-semibold uppercase tracking-eyebrow text-blue"
						/>
						<EditableText
							k="landing.band1.heading"
							as="h2"
							className="relative mt-3 text-[28px] font-semibold leading-tight tracking-[-.03em] text-ink sm:text-[34px]"
						/>
						<EditableText
							k="landing.band1.body"
							as="p"
							className="relative mt-4 text-pretty text-[14px] leading-[1.75] text-muted"
						/>
						<EditableLink
							k="landing.band1.cta"
							chevron
							className="movement-primary relative mt-7 inline-flex rounded-full bg-action px-5 py-3 text-[13px] font-bold text-white transition hover:bg-action-hover"
						/>
					</div>
				</article>
			</div>
		</section>
	);
}

/* -------------------------------------------------------------- statistics */

/**
 * Four figures, and the first of them nobody types.
 *
 * **Statistic one is the register's own count of volunteers**, from
 * `api/society.py::figures`, and there is no content block behind it — the
 * pencil is absent because there is nothing to edit. A society used to type
 * that number onto the page, which meant it was correct on the day somebody
 * typed it and wrong the day after: every application a branch verifies moves
 * it. The endpoint rounds it down and suffixes it, so the claim on the page
 * stays true between one volunteer and the next; see its docstring for why the
 * rounding is on that side and not this one.
 *
 * Its *caption* is still a block, because what a society calls its volunteers
 * is a society's own word.
 *
 * The other three are unchanged: a society fills in as many as it has numbers
 * for, and an unfilled one is dropped rather than rendered as a gap.
 *
 * **A society's whole strength and its register are two different numbers.**
 * Most volunteers were there before this site, so a society may state its total
 * in `landing.stat1.total`; that leads, and the live count goes beneath it as
 * how many are registered here. With no total stated the live count leads.
 *
 * The volunteer count reads as a sentence, "3,100+ volunteers across all 47
 * counties", beside the society's own counties. The second half is a block that
 * ships empty, because only the society knows whether it is everywhere. The map
 * is the locations page's, drawn here as a picture and nothing to press; a
 * society with no boundary file has the sentence alone.
 */
function StatStrip() {
	const has = useHasContent();
	const { editing } = useContent();

	const figures = useFrappeGetCall<{ message: { volunteers: string } }>(
		API.societyFigures,
		undefined,
		"landing:figures",
	);
	const map = useFrappeGetCall<{ message: CountyShapes }>(API.countyMap, undefined, "locations:county_map");
	const volunteers = figures.data?.message?.volunteers ?? "";
	const shapes = map.data?.message?.has_file ? map.data.message : null;

	// Waits for both rather than drawing the sentence in the middle of the page
	// and then moving it aside for the map.
	if (figures.isLoading || map.isLoading) return null;

	// A society with nobody on the register yet shows no volunteer figure rather
	// than a nought on its own front page — the same rule an unfilled statistic
	// follows. While editing it is drawn regardless, or the words beside it could
	// never be changed.
	// Drawn empty while editing, or nobody could ever fill it in.
	const total = has("landing.stat1.total") || editing;
	const counted = total || !!volunteers;
	const registered = total && !!volunteers;
	const others = [2, 3, 4].filter((index) => has(`landing.stat${index}.value`));

	if (!counted && others.length === 0) return null;

	const drawn = counted ? shapes : null;

	return (
		<section className="bg-white px-6 py-12 sm:px-10 lg:py-16">
			<div
				className={cx(
					"mx-auto grid max-w-shell items-center gap-10",
					drawn ? "md:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:gap-20" : "text-center",
				)}
			>
				<div>
					{counted && (
						<>
							<p className="text-ink">
								<span className="block text-[68px] font-semibold leading-none tracking-[-.05em] text-red-ink sm:text-[96px] lg:text-[120px]">
									{total ? (
										<EditableText k="landing.stat1.total" as="span" className="relative" />
									) : (
										volunteers
									)}
								</span>
								<span className="mt-4 block text-balance text-[26px] font-semibold leading-tight tracking-[-.03em] sm:text-[34px] lg:text-[40px]">
									<EditableText k="landing.stat1.label" as="span" className="relative" />{" "}
									{(has("landing.stat1.where") || editing) && (
										<EditableText k="landing.stat1.where" as="span" className="relative" />
									)}
								</span>
							</p>
							<Link
								to="/locations"
								className="chev mt-7 inline-flex text-[14px] font-semibold text-ink underline-offset-4 hover:underline"
							>
								Find your branch
							</Link>
						</>
					)}

					{(registered || others.length > 0) && (
						<dl
							className={cx(
								"flex flex-wrap gap-x-12 gap-y-6",
								counted && "mt-10 border-t border-card-line pt-8",
								!drawn && "justify-center",
							)}
						>
							{registered && (
								<div className="flex flex-col-reverse justify-end">
									<dt className="mt-2 text-[14px] text-muted">
										<EditableText k="landing.stat1.registered" as="span" className="relative" />
									</dt>
									<dd className="text-[32px] font-semibold leading-none tracking-[-.04em] text-ink">{volunteers}</dd>
								</div>
							)}
							{others.map((index) => (
								<div key={index} className="flex flex-col-reverse justify-end">
									<dt className="mt-2 text-[14px] text-muted">
										<EditableText k={`landing.stat${index}.label`} as="span" className="relative" />
									</dt>
									<dd className="text-[32px] font-semibold leading-none tracking-[-.04em] text-ink">
										<EditableText k={`landing.stat${index}.value`} as="span" className="relative" />
									</dd>
								</div>
							))}
						</dl>
					)}
				</div>

				{drawn && (
					<div>
						{/* The sentence says what the picture does, so it is not read out. */}
						<div aria-hidden="true">
							<CountyMap
								shapes={drawn}
								label=""
								maxHeight={400}
								fill={() => MAP_NAVY}
								interactive={() => false}
								onSelect={() => undefined}
								describe={() => undefined}
								readOut={() => null}
							/>
						</div>
						{drawn.credit && <p className="mt-3 text-center text-[11px] text-slate-faint">{drawn.credit}</p>}
					</div>
				)}
			</div>
		</section>
	);
}

/* ------------------------------------------------------------------ events */

/**
 * The public events teaser: the society's next events, as it published
 * them.
 *
 * **It is a query now.** It was three rows an administrator typed, with a note
 * in this file saying that was honest because the app had no events. The app has
 * events: `api/events.py::teaser` returns the next few Buzz events with
 * `is_published` set, which is the same flag Buzz's own public pages read, so
 * nothing appears here that the society has not already published to the world.
 * A society that schedules something has it on its front page without opening
 * the content editor.
 *
 * **The typed rows are still the fallback**, drawn only when there is nothing
 * live: a site without Buzz, or a season with nothing in it. A society that has
 * always kept a hand-written teaser keeps it, and one that has not gets a band
 * that hides itself rather than a heading over an empty row.
 *
 * **A few, and then the way in.** A signed-out visitor sees what is open to
 * everybody and then a line saying the rest of the calendar — and saying you
 * mean to be there — belongs to people who have joined. That is not a paywall
 * dressed up: `api/events.py` genuinely refuses a guest everything except
 * these, and the portal's events screen is where the rest of it lives. The
 * "all events" link is the signed-in half of the same slot, so a visitor is
 * never offered a link to a page that would only bounce them to a login.
 */
function EventsTeaser() {
	const has = useHasContent();
	const { editing, get } = useContent();
	const { isGuest } = useSession();

	const live = useFrappeGetCall<{ message: { available: boolean; events: EventCard[] } }>(
		API.eventsTeaser,
		undefined,
		"landing:events",
	);

	const events = live.data?.message?.events ?? [];
	// The society's own "Join an event" photograph stands in for an event that has none.
	const fallback = get("landing.card4.image")?.image ?? undefined;
	const typed = [1, 2, 3].filter((index) => has(`landing.event${index}.date`));

	// Coming back from an event lands on the row it was chosen from. The browser's
	// own jump happens before the events have arrived, so it is made again here.
	const { hash } = useLocation();
	const drawn = events.length > 0;
	useEffect(() => {
		if (drawn && hash === "#events") document.getElementById("events")?.scrollIntoView();
	}, [drawn, hash]);

	// Nothing at all until the answer is in. Drawing the typed fallback first and
	// swapping it for live rows a moment later would show a visitor two different
	// sets of events on one visit, and the second would look like a correction.
	if (live.isLoading) return null;
	if (events.length === 0 && typed.length === 0) return null;

	const heading = (
		<div className="mb-8 flex items-end justify-between gap-4">
			<EditableText
				k="landing.events.heading"
				as="h2"
				className="relative max-w-[18ch] text-[30px] font-semibold leading-tight tracking-[-.03em] text-ink sm:text-[38px]"
			/>
			{(!isGuest || editing) && (
				<EditableLink
					k="landing.events.link"
					chevron
					className="relative whitespace-nowrap rounded-full border border-card-line bg-white px-4 py-2.5 text-[12.5px] font-bold text-ink transition hover:border-blue-line hover:bg-blue-soft"
				/>
			)}
		</div>
	);

	if (events.length > 0) {
		return (
			<section id="events" className="scroll-mt-6 bg-white py-14 sm:py-20">
				<div className="mx-auto max-w-shell px-4 sm:px-6">
					{heading}

					<ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
						{events.map((row) => (
							<LiveEvent key={row.event} row={row} fallback={fallback} />
						))}
					</ul>

					{(isGuest || editing) && (
						<p className="mt-7 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12.5px] leading-relaxed text-muted">
							<EditableText k="landing.events.more" as="span" className="relative" />
							<JoinLink to="/join" className="chev font-bold text-blue hover:underline">
								<EditableText k="landing.events.join" fallback="Create an account" />
							</JoinLink>
						</p>
					)}
				</div>
			</section>
		);
	}

	return (
		<section id="events" className="bg-surface py-14 sm:py-20">
			<div className="mx-auto max-w-shell px-4 sm:px-6">
				{heading}

				<ul className="grid gap-5 md:grid-cols-3">
					{typed.map((index) => (
						<li
							key={index}
							className="flex min-h-[185px] items-start gap-4 rounded-xl border border-card-line bg-white p-6 border border-card-line shadow-[0_1px_2px_rgba(30,50,73,0.025)]"
						>
						<EditableText
							k={`landing.event${index}.date`}
							as="div"
							className="relative flex h-14 w-14 flex-none flex-col items-center justify-center rounded-lg bg-blue-soft text-center"
							// One field, two treatments: a small red month over a
							// large day. Anything after the first word is the day,
							// so "AUG 20" and "20 AUG" both read as somebody meant.
							render={(value) => {
								const [month, ...rest] = value.split(/\s+/);
								return (
									<>
									<span className="block text-[9.5px] font-semibold text-blue">
											{month}
										</span>
										{rest.length > 0 && (
											<span className="block text-[26px] font-semibold leading-none text-ink">
												{rest.join(" ")}
											</span>
										)}
									</>
								);
							}}
						/>
						<div className="min-w-0 flex-1">
							<EditableText
								k={`landing.event${index}.title`}
								as="div"
								className="relative text-[15px] font-semibold leading-snug text-ink"
							/>
							<EditableText
								k={`landing.event${index}.meta`}
								as="div"
								className="relative mt-1 text-[12px] text-slate-faint"
							/>
							<EditableLink
								k={`landing.event${index}.cta`}
								chevron
								className="relative mt-4 inline-block text-[12.5px] font-bold text-blue hover:underline"
							/>
						</div>
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}

/**
 * One published event. The picture, the title, the day and the place are the
 * event's own; the card opens the same event page signed-in people see, and
 * registering is from there.
 */
function LiveEvent({ row, fallback }: { row: EventCard; fallback?: string }) {
	const when = [
		row.multi_day ? `${formatDate(row.start_date)} to ${formatDate(row.end_date)}` : formatDate(row.start_date),
		formatClock(row.start_time),
	].filter(Boolean).join(" · ");
	const where = row.venue || row.medium;

	return (
		<li className="group relative flex flex-col overflow-hidden rounded-2xl border border-card-line bg-white shadow-[0_1px_2px_rgba(30,50,73,0.025)] transition hover:shadow-[0_2px_10px_rgba(30,50,73,0.07)]">
			<EventPicture row={row} fallback={fallback} className="h-[190px]" />
			<div className="flex flex-1 flex-col p-5">
				<h3 className="text-[16px] font-semibold leading-snug text-ink">{row.title}</h3>
				{row.summary && <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted">{row.summary}</p>}
				<div className="mt-4 flex-1 space-y-1.5 text-[12.5px] text-muted">
					<p className="flex items-start gap-2"><Icon.calendar size={14} className="mt-0.5 flex-none text-slate-faint" />{when}</p>
					{where && <p className="flex items-start gap-2"><Icon.pin size={14} className="mt-0.5 flex-none text-slate-faint" />{where}</p>}
				</div>
				{/* The whole card is the link's hit area. */}
					<Link to={`/events/${encodeURIComponent(row.event)}`} className="chev mt-5 inline-block self-start text-[13px] font-bold text-blue before:absolute before:inset-0 before:content-[''] hover:underline">
						<EditableText k="landing.events.action" fallback="View event" />
						<span className="sr-only">: {row.title}</span>
					</Link>
			</div>
		</li>
	);
}

/* ----------------------------------------------------------------- closing */

function ClosingPanel() {
	const principles = [1, 2, 3, 4, 5, 6, 7];

	return (
		<section className="bg-white px-4 py-14 sm:px-6 sm:py-20">
			<div className="relative mx-auto max-w-shell overflow-hidden rounded-2xl bg-rail px-7 py-10 shadow-shell sm:px-12 sm:py-14 lg:px-16">
				<div
					aria-hidden="true"
					className="pointer-events-none absolute -right-24 -top-36 h-80 w-80 rounded-full border-[54px] border-blue/20"
				/>
				<div className="relative grid items-center gap-8 lg:grid-cols-[1fr_auto] lg:gap-16">
					<div>
						<EditableText
							k="landing.cta.heading"
							as="h2"
							className="relative max-w-[16ch] text-[34px] font-semibold leading-[1.05] tracking-[-.035em] text-white sm:text-[46px]"
						/>
						<EditableText
							k="landing.cta.body"
							as="p"
							className="relative mt-4 max-w-[570px] text-[14px] leading-[1.75] text-white/65 sm:text-[15px]"
						/>
					</div>
					<JoinLink
						to="/join"
						className="movement-primary inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-action px-6 py-3.5 text-[14px] font-bold text-white transition hover:bg-action-hover"
					>
						<EditableText k="landing.cta.button" fallback="Create an account" />
						<Icon.arrow size={16} />
					</JoinLink>
				</div>

				<ul className="relative mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/10 pt-6">
					{principles.map((index) => (
						<li key={index}>
							<EditableText
								k={`landing.principle${index}`}
								as="span"
								className="relative text-[9.5px] font-bold uppercase tracking-[.12em] text-white/40"
							/>
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}

/* ------------------------------------------------------------------ footer */

function Footer() {
	return (
		<footer className="border-t border-white/10 bg-rail text-white">
			{/* One row of three at desktop, as the design draws it. It only stays
			    one row because the society's block is the one allowed to shrink:
			    an emergency number is longer in some societies than in others,
			    and the alternative to letting it wrap inside its own column was
			    the copyright dropping onto a line of its own. */}
			<div className="mx-auto flex max-w-shell flex-wrap items-start justify-between gap-x-10 gap-y-7 px-4 py-10 sm:px-6 lg:flex-nowrap">
				<div className="flex min-w-0 items-center gap-[9px]">
					{/* The society's own mark and name, from National Society
					    Settings. The footer used to name the product beside a
					    generic cross, which put a vendor's name on a society's
					    page. Nothing in this app is branded but the society. */}
					<BrandLockup size="sm" tone="dark" />
					<EditableText
						k="landing.footer.emergency"
						as="span"
						className="relative border-l border-white/10 pl-2.5 text-[11px] leading-relaxed text-white/45"
					/>
				</div>

				<nav
					aria-label="Footer"
					className="flex w-full min-w-0 flex-wrap gap-x-[22px] gap-y-2 lg:w-auto lg:flex-none"
				>
					{[1, 2, 3, 4, 5, 6].map((index) => (
						<EditableLink
							key={index}
							k={`landing.footer.link${index}`}
							className="relative text-[11.5px] text-white/55 transition hover:text-white"
						/>
					))}
				</nav>

				<EditableText
					k="landing.footer.copyright"
					as="span"
					className="relative flex-none whitespace-nowrap text-[10.5px] text-white/30"
				/>
			</div>
		</footer>
	);
}
