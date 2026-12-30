import { RecordCollection } from "../ui/RecordPagination";
import { MetricCard } from "../ui/MetricCard";
import { useContext, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FrappeContext, useFrappeGetCall, type FrappeConfig } from "frappe-react-sdk";

import { EditableText } from "../content/Editable";
import { API, errorMessage } from "../lib/api";
import { formatClock, formatDate } from "../lib/format";
import type { EventAttendee, EventCard, GeoNode } from "../portal/types";
import { EventPicture } from "../ui/EventPicture";
import { FilterSelect, SearchBox, Toolbar } from "./ui/kit";
import { GeoSelects, selectedNode } from "../ui/GeoSelects";
import { Icon } from "../ui/icons";
import { ImageUpload } from "../ui/ImageUpload";
import { RichText } from "../ui/RichText";
import {
	Button,
	ButtonLink,
	Card,
	Empty,
	ErrorNote,
	PageHeading,
	Pill,
	SectionTitle,
	Spinner,
	cx,
} from "../ui/primitives";

/**
 * The events console — what the society has published, and where it is run from.
 *
 * Every event here is a Buzz Event; Buzz validates and stores the document, and
 * publishing uses its own `is_published` flag. A coordinator creates, edits and
 * checks people in to the events in their own county; a Buzz event manager does
 * so for every event, and also has Buzz's desk for ticket prices and payment.
 * The server decides which events those are, and `managed` is its answer: the
 * buttons are drawn only on events in that list.
 *
 * The separate VMMS attendance response remains a planning signal and is
 * labelled as such.
 *
 * **Buzz absent is an ordinary state, not an error.** vmmsx does not declare
 * `buzz` in `required_apps`, so the seam answers `available: false` on a site
 * without it and this screen says that plainly instead of spinning forever.
 */
const LIST = "/admin/events";
const pageOf = (event: string) => `${LIST}/${encodeURIComponent(event)}`;

/** Where an event stands, worked out from what it already says about itself. */
const STATES = [
	{ value: "published", label: "Published" },
	{ value: "scheduled", label: "Scheduled" },
	{ value: "unpublished", label: "Unpublished" },
	{ value: "ended", label: "Ended" },
] as const;
type State = (typeof STATES)[number]["value"];

export default function AdminEvents() {
	// In the address, so coming back from an event finds the same list.
	const [params, setParams] = useSearchParams();
	const [search, setSearch] = useState("");
	const state = params.get("show") ?? "";
	const category = params.get("category") ?? "";
	const choose = (name: string, value: string) => setParams((old) => {
		if (value) old.set(name, value); else old.delete(name);
		return old;
	}, { replace: true });

	const { data, error, isLoading, mutate: refresh } = useFrappeGetCall<{
		message: { available: boolean; events: EventCard[] };
	}>(API.eventsUpcoming, { limit: 60 }, "admin:events");
	const options = useEventOptions().data?.message;
	const managed = useFrappeGetCall<{
		message: { events: ManagedEvent[] };
	}>(API.managedEvents, undefined, "admin:managed_events");

	const answer = data?.message;
	const events = answer?.events ?? [];

	const today = new Date().toISOString().slice(0, 10);
	const runningNow = events.filter(
		(event) => event.start_date <= today && event.end_date >= today,
	).length;

	// The caller's own events in every state, with the society's other published
	// ones beside them. What is coming first, soonest first; then what is over.
	const mine = managed.data?.message?.events ?? [];
	const mineNamed = new Set(mine.map((event) => event.event));
	const over = (event: EventCard) => event.end_date < today;
	const all = [
		...mine.map((event) => ({ event, managed: true, place: event.place, publishAt: event.publish_at, state: stateOf(event.is_published, over(event), event.publish_at) })),
		...events.filter((event) => !mineNamed.has(event.event))
			.map((event) => ({ event, managed: false, place: "", publishAt: "", state: stateOf(true, over(event)) })),
	].sort((one, other) => {
		const [a, b] = [over(one.event), over(other.event)];
		if (a !== b) return a ? 1 : -1;
		return one.event.start_date.localeCompare(other.event.start_date) * (a ? -1 : 1);
	});

	const words = search.trim().toLowerCase();
	const matching = all.filter(({ event, place }) =>
		(!category || event.category === category) &&
		(!words || `${event.title} ${event.venue} ${place}`.toLowerCase().includes(words)));
	const shown = matching.filter((row) => !state || row.state === state);
	const categories = [...new Set(all.map(({ event }) => event.category).filter(Boolean))].sort();

	// Everybody who told the society they mean to be at one of these, summed from
	// the rows already fetched rather than by a second query — so the figure and
	// the cards under it can never disagree. It is *not* a booking total: Buzz
	// owns those and they are a different number. See `attendance.counts`.
	const saidTheyAreComing = events.reduce((total, event) => total + (event.going ?? 0), 0);

	return (
		<>
			<PageHeading
				title={<EditableText k="admin.nav.events" fallback="Events" />}
				lead={options?.can_create ? (options.manages_all ? "Create and publish events." : "Create and manage events in your county.") : undefined}
				actions={options?.can_create ? <ButtonLink to={`${LIST}/new`}>New event</ButtonLink> : undefined}
			/>
			{isLoading && <Spinner label="Loading events…" />}
			{error && <ErrorNote>{errorMessage(error)}</ErrorNote>}

			{answer && !answer.available && (
				<Empty title="Events are not available on this site">
					The events listing has not been set up here yet, so there is nothing to show. The
					events named on the public landing page are wording you can edit under Page content.
				</Empty>
			)}
			{answer?.available && options && !options.can_create && (
				<p className="mb-5 text-[12.5px] text-muted">You can view events. County Coordinators create them.</p>
			)}

			{answer?.available && (
				<>
					<div className="mb-6 grid gap-4 sm:grid-cols-3">
						<MetricCard value={events.length} label="Published and upcoming" />
						<MetricCard value={runningNow} label="Running today" />
						<MetricCard value={saidTheyAreComing} label="Planning to attend" />
					</div>

					<div role="group" aria-label="Show" className="mb-3 flex flex-wrap gap-2">
						{[{ value: "", label: "All" }, ...STATES].map((option) => (
							<button
								key={option.value || "all"}
								type="button"
								aria-pressed={state === option.value}
								onClick={() => choose("show", option.value)}
								className={cx(
									"rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition",
									state === option.value
										? "border-blue bg-rail text-white"
										: "border-card-line bg-white text-muted hover:border-blue hover:text-ink",
								)}
							>
								<span>{option.label}</span>{" "}
								<span className="tabular-nums opacity-70">
									{option.value ? matching.filter((row) => row.state === option.value).length : matching.length}
								</span>
							</button>
						))}
					</div>
					<Toolbar>
						<SearchBox value={search} onChange={setSearch} placeholder="Search by event or place" />
						<FilterSelect
							label="Category"
							allLabel="All categories"
							value={category}
							onChange={(value) => choose("category", value)}
							options={categories.map((name) => ({ value: name, label: name }))}
						/>
					</Toolbar>

					{managed.error && <ErrorNote>{errorMessage(managed.error)}</ErrorNote>}
					{managed.isLoading && <Spinner label="Loading events…" />}
					{!managed.isLoading && shown.length === 0 && (
						<Empty title={all.length ? "No events match" : "No events yet"}>
							{all.length ? "Try another filter or search." : "Events appear here once they are created."}
						</Empty>
					)}
					{!managed.isLoading && shown.length > 0 && (
						<RecordCollection key={`${state}:${category}:${words}`} as="div" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
							{shown.map((row) => (
								<EventTile key={row.event.event} {...row} onChanged={() => Promise.all([refresh(), managed.mutate()])} />
							))}
						</RecordCollection>
					)}
				</>
			)}
		</>
	);
}

const TONES = { published: "navy", scheduled: "page", ended: "quiet", unpublished: "signal" } as const;

function stateOf(published: boolean, over: boolean, publishAt = ""): State {
	if (!published) return publishAt ? "scheduled" : "unpublished";
	return over ? "ended" : "published";
}

type EventOptions = { manages_all: boolean; categories: string[]; hosts: string[]; venues: string[] };
/** `managed_events`: a card, and what only its own coordinator is told. */
type ManagedEvent = EventCard & { place: string; is_published: boolean; publish_at: string };
type EventValues = {
	title: string; category: string; host: string; venue: string; medium: string;
	start_date: string; end_date: string; start_time: string; end_time: string;
	time_zone: string; short_description: string; about: string;
	banner_image: string; card_image: string; registrations_close_at: string;
	registration_url: string; external_registration_page: boolean;
	free_event: boolean; is_published: boolean; publish_at: string;
};

const EMPTY_EVENT: EventValues = {
	title: "", category: "", host: "", venue: "", medium: "In Person",
	start_date: "", end_date: "", start_time: "", end_time: "", time_zone: "",
	short_description: "", about: "", banner_image: "", card_image: "",
	registrations_close_at: "", registration_url: "", external_registration_page: false,
	free_event: true, is_published: false, publish_at: "",
};

const INPUT = "mt-1 block w-full rounded-xl border border-card-line bg-white px-3 py-2.5 text-[13px] text-ink focus:border-blue focus:outline-none";
const LABEL = "block text-[12px] font-semibold text-ink";

function useEventOptions() {
	return useFrappeGetCall<{ message: { available: boolean; can_create: boolean } & EventOptions }>(
		API.eventManagementOptions, undefined, "admin:event_management_options",
	);
}

/** The way back to the list, above the heading of every page under it. */
function BackToEvents() {
	return (
		<ButtonLink to={LIST} variant="quiet" className="mb-4">
			<Icon.back size={14} />
			Back to all events
		</ButtonLink>
	);
}

/** `/admin/events/new` */
export function EventCreate() {
	const navigate = useNavigate();
	const { data, error, isLoading } = useEventOptions();
	const options = data?.message;

	return (
		<>
			<BackToEvents />
			<PageHeading title="New event" trail={[{ label: "Events", to: LIST }, { label: "New event" }]} />
			{isLoading && <Spinner label="Loading…" />}
			{error && <ErrorNote>{errorMessage(error)}</ErrorNote>}
			{options && !options.can_create && <Empty title="You cannot create events">County Coordinators create them.</Empty>}
			{options?.can_create && (
				<EventForm
					options={options}
					onSaved={(name) => navigate(name ? pageOf(name) : LIST, { state: { saved: "Event created." } })}
					onCancel={() => navigate(LIST)}
				/>
			)}
		</>
	);
}

type OpenedEvent = EventValues & { name: string; place: string; page: string };

/** Always the saved answers: a cached copy would put old wording back. */
function useManagedEvent(name: string) {
	return useFrappeGetCall<{ message: OpenedEvent }>(
		API.managedEvent, { event: name }, `admin:managed_event:${name}`,
		{ revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: true, dedupingInterval: 0 },
	);
}

/** `/admin/events/:event/edit` */
export function EventEdit() {
	const { event: name = "" } = useParams();
	const navigate = useNavigate();
	const { data, error, isValidating } = useManagedEvent(name);
	const options = useEventOptions();
	const event = isValidating ? undefined : data?.message;
	const back = (saved?: string) => navigate(pageOf(name), saved ? { state: { saved } } : undefined);

	return (
		<>
			<BackToEvents />
			<PageHeading
				title="Edit event"
				trail={[{ label: "Events", to: LIST }, { label: event?.title || "Event", to: pageOf(name) }, { label: "Edit" }]}
			/>
			{(error || options.error) && <ErrorNote>{errorMessage(error || options.error)}</ErrorNote>}
			{!error && !options.error && (!event || !options.data) && <Spinner label="Loading…" />}
			{event && options.data && (
				<EventForm options={options.data.message} existing={event} onSaved={() => back("Event saved.")} onCancel={() => back()} />
			)}
		</>
	);
}

/** `/admin/events/:event` — one event the caller manages, and who is coming. */
export function EventRecord() {
	const { event: name = "" } = useParams();
	const saved = (useLocation().state as { saved?: string } | null)?.saved;
	const { data, error, isLoading, mutate } = useManagedEvent(name);
	const options = useEventOptions().data?.message;
	const event = data?.message;

	if (error) return <><BackToEvents /><ErrorNote>{errorMessage(error)}</ErrorNote></>;
	if (isLoading || !event) return <Spinner label="Loading…" />;

	const image = event.banner_image || event.card_image;
	const days = event.end_date && event.end_date !== event.start_date
		? `${formatDate(event.start_date)} – ${formatDate(event.end_date)}` : formatDate(event.start_date);
	const facts = [
		["Date", days],
		["Time", [event.start_time, event.end_time].filter(Boolean).map((time) => formatClock(time)).join(" – ")],
		["Venue", event.medium === "Online" ? "Online" : event.venue || "Not set"],
		["County", event.place],
		["Category", event.category],
		["Host", event.host],
	].filter(([, value]) => value);

	return (
		<>
			<BackToEvents />
			<PageHeading
				title={event.title}
				trail={[{ label: "Events", to: LIST }, { label: event.title }]}
				actions={
					<div className="flex flex-wrap items-center gap-2">
						{event.page && <ButtonLink to={event.page} variant="quiet" newTab>View registration page</ButtonLink>}
						{options?.manages_all && <ButtonLink to={`/app/buzz-event/${encodeURIComponent(name)}`} variant="quiet">Manage in Desk</ButtonLink>}
						<ButtonLink to={`${pageOf(name)}/edit`}>Edit event</ButtonLink>
					</div>
				}
			/>
			{saved && <div role="status" className="mb-5 rounded-xl bg-success-soft px-4 py-3 text-[12.5px] text-success">{saved}</div>}

			<Card pad={false} className="mb-6 overflow-hidden">
				{image
					? <img src={image} alt="" className="aspect-[10/3] max-h-[340px] w-full object-cover" />
					: <div aria-hidden="true" className="h-24 w-full bg-gradient-to-br from-rail via-rail to-blue/70" />}
				<div className="p-5">
					<StatusSelect event={name} title={event.title} published={event.is_published} publishAt={event.publish_at} onChanged={mutate} />
					<dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3">
						{facts.map(([label, value]) => (
							<div key={label}>
								<dt className="text-[11.5px] text-muted">{label}</dt>
								<dd className="mt-0.5 text-[13px] font-semibold text-ink">{value}</dd>
							</div>
						))}
					</dl>
					{event.short_description && <p className="mt-5 text-[13.5px] leading-relaxed text-slate-strong">{event.short_description}</p>}
				</div>
			</Card>

			<div className="grid items-start gap-6 lg:grid-cols-2">
				<Card>
					<SectionTitle>Confirmed registrations</SectionTitle>
					{event.external_registration_page
						? <p className="mt-3 text-[12.5px] text-muted">Registration is managed on the external site.</p>
						: <Registrations event={name} />}
				</Card>
				<Card>
					<SectionTitle>Planning to attend</SectionTitle>
					<Roster event={name} />
				</Card>
			</div>
		</>
	);
}

function EventForm({ options, existing, onSaved, onCancel }: {
	options: EventOptions;
	existing?: OpenedEvent;
	onSaved: (name?: string) => void;
	onCancel?: () => void;
}) {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const [values, setValues] = useState<EventValues>(
		existing ?? { ...EMPTY_EVENT, host: options.hosts.length === 1 ? options.hosts[0] : "" },
	);
	const [chain, setChain] = useState<GeoNode[]>([]);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [uploading, setUploading] = useState(0);
	const waitFor = (on: boolean) => setUploading((count) => count + (on ? 1 : -1));
	const [chosen, setChosen] = useState<Status>(statusOf(values.is_published, values.publish_at));
	const field = (name: keyof EventValues, value: string | boolean) => setValues((old) => ({ ...old, [name]: value }));
	// A paid event is published from Desk, once its ticket prices are set there.
	const paid = (event: EventValues) => !event.free_event && !event.external_registration_page;
	const held = paid(values) && !(existing?.is_published && paid(existing));
	const status = held ? "unpublished" : chosen;

	const save = async () => {
		if (!existing && !options.manages_all && !selectedNode(chain)) {
			setFailure("Choose the county this event is in.");
			return;
		}
		if (uploading > 0) {
			setFailure("Wait for the picture to finish uploading.");
			return;
		}
		setBusy(true);
		setFailure(null);
		const { title, category, host, venue, medium, start_date, end_date, start_time, end_time, time_zone,
			short_description, about, banner_image, card_image, registration_url } = values;
		try {
			const reply = await call.post<{ message?: { name?: string } }>(existing ? API.updateEvent : API.createEvent, {
				...(existing ? { event: existing.name } : { geo_node: selectedNode(chain)?.name ?? "" }),
				title, category, host, venue, medium, start_date, end_date, start_time, end_time, time_zone,
				short_description, about, banner_image, card_image, registration_url,
				is_published: status === "published" ? 1 : 0,
				publish_at: status === "scheduled" ? values.publish_at : "",
				free_event: values.free_event ? 1 : 0,
				external_registration_page: values.external_registration_page ? 1 : 0,
				registrations_close_at: values.registrations_close_at.replace("T", " "),
			});
			onSaved(reply.message?.name);
		} catch (problem) {
			setFailure(errorMessage(problem, existing ? "The event could not be saved." : "The event could not be created."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Card>
			<form onSubmit={(event) => { event.preventDefault(); void save(); }}>
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<SectionTitle>Event details</SectionTitle>
						{existing?.place && <p className="mt-1 text-[12px] text-muted">{existing.place}</p>}
					</div>
					{options.manages_all && <a href={existing ? `/app/buzz-event/${encodeURIComponent(existing.name)}` : "/app/buzz-event"} className="text-[12px] font-semibold text-blue hover:underline">Open in Desk →</a>}
				</div>

				<div className="mt-5 grid gap-4 sm:grid-cols-2">
					<label className={LABEL}>Title *<input className={INPUT} required value={values.title} onChange={(e) => field("title", e.target.value)} /></label>
					<label className={LABEL}>Category *<select className={INPUT} required value={values.category} onChange={(e) => field("category", e.target.value)}><option value="">Choose a category</option>{options.categories.map((name) => <option key={name}>{name}</option>)}</select></label>
					<label className={LABEL}>Host *<select className={INPUT} required value={values.host} onChange={(e) => field("host", e.target.value)}><option value="">Choose a host</option>{options.hosts.map((name) => <option key={name}>{name}</option>)}</select></label>
					<label className={LABEL}>Medium<select className={INPUT} value={values.medium} onChange={(e) => field("medium", e.target.value)}><option>In Person</option><option>Online</option></select></label>
					{values.medium !== "Online" && <label className={LABEL}>Venue<select className={INPUT} value={values.venue} onChange={(e) => field("venue", e.target.value)}><option value="">No venue selected</option>{options.venues.map((name) => <option key={name}>{name}</option>)}</select></label>}
					<label className={LABEL}>Time zone<input className={INPUT} placeholder="Africa/Nairobi" value={values.time_zone} onChange={(e) => field("time_zone", e.target.value)} /></label>
					<label className={LABEL}>Start date *<input className={INPUT} type="date" required value={values.start_date} onChange={(e) => field("start_date", e.target.value)} /></label>
					<label className={LABEL}>Start time *<input className={INPUT} type="time" required value={values.start_time} onChange={(e) => field("start_time", e.target.value)} /></label>
					<label className={LABEL}>End date<input className={INPUT} type="date" min={values.start_date || undefined} value={values.end_date} onChange={(e) => field("end_date", e.target.value)} /></label>
					<label className={LABEL}>End time *<input className={INPUT} type="time" required value={values.end_time} onChange={(e) => field("end_time", e.target.value)} /></label>
				</div>
				{!existing && <div className="mt-4"><GeoSelects scoped chain={chain} onChain={setChain} idPrefix="event-location" /></div>}
				<label className={`${LABEL} mt-4`}>Short description<textarea className={INPUT} rows={2} value={values.short_description} onChange={(e) => field("short_description", e.target.value)} /></label>
				<div className="mt-4"><RichText label="About" value={values.about} onChange={(html) => field("about", html)} /></div>
				<div className="mt-4 grid gap-4 sm:grid-cols-2">
					<ImageUpload label="Banner picture" hint="Shown at the top of the event page." shape="aspect-[10/3]" value={values.banner_image} onChange={(url) => field("banner_image", url)} onBusy={waitFor} />
					<ImageUpload label="Card picture" hint="Shown in the list of events. Leave empty to use the banner." shape="aspect-[10/3]" value={values.card_image} onChange={(url) => field("card_image", url)} onBusy={waitFor} />
					<label className={LABEL}>Registration closes at<input className={INPUT} type="datetime-local" value={values.registrations_close_at} onChange={(e) => field("registrations_close_at", e.target.value)} /></label>
				</div>
				<div className="mt-4 grid gap-4 sm:grid-cols-2">
					<label className={LABEL}>Status<select className={INPUT} value={status} disabled={held} onChange={(e) => setChosen(e.target.value as Status)}>{STATUSES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>
					{status === "scheduled" && <label className={LABEL}>Publish at *<input className={INPUT} type="datetime-local" required value={values.publish_at} onChange={(e) => field("publish_at", e.target.value)} /></label>}
				</div>
				<div className="mt-5 flex flex-wrap gap-5 text-[12.5px] font-semibold text-ink">
					<label><input className="mr-2" type="checkbox" checked={values.free_event} onChange={(e) => field("free_event", e.target.checked)} />Free event</label>
					<label><input className="mr-2" type="checkbox" checked={values.external_registration_page} onChange={(e) => field("external_registration_page", e.target.checked)} />External registration page</label>
				</div>
				{values.external_registration_page && <label className={`${LABEL} mt-4`}>Registration URL *<input className={INPUT} type="url" required value={values.registration_url} onChange={(e) => field("registration_url", e.target.value)} /></label>}
				{!values.free_event && !values.external_registration_page && <p className="mt-3 text-[12px] text-muted">{options.manages_all ? "Paid events start as drafts. Set ticket prices in Desk, then publish there." : "Paid events are set up by an administrator."}</p>}
				{options.hosts.length === 0 && <p className="mt-4 text-[12px] text-muted">An administrator needs to add an event host first.</p>}
				{failure && <div className="mt-4"><ErrorNote>{failure}</ErrorNote></div>}
				<div className="mt-5 flex items-center gap-3"><Button type="submit" busy={busy} disabled={options.categories.length === 0 || options.hosts.length === 0}>{existing ? "Save event" : "Create event"}</Button>{onCancel && <Button type="button" variant="quiet" onClick={onCancel}>Cancel</Button>}</div>
			</form>
		</Card>
	);
}

const STATUSES = [
	{ value: "unpublished", label: "Unpublished" },
	{ value: "published", label: "Published" },
	{ value: "scheduled", label: "Scheduled" },
];
type Status = "unpublished" | "published" | "scheduled";

function statusOf(published: boolean, publishAt: string): Status {
	if (published) return "published";
	return publishAt ? "scheduled" : "unpublished";
}

/** "2027-01-04T08:00", as people write it. */
function sayWhen(at: string): string {
	return `${formatDate(at.slice(0, 10))}, ${formatClock(at.slice(11))}`;
}

/** An event's status, changed where it is shown. Scheduled asks for the time first. */
function StatusSelect({ event, title, published, publishAt, onChanged }: {
	event: string; title: string; published: boolean; publishAt: string; onChanged: () => Promise<unknown>;
}) {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const [busy, setBusy] = useState(false);
	const [asking, setAsking] = useState(false);
	const [at, setAt] = useState(publishAt);
	const [failure, setFailure] = useState<string | null>(null);
	const status = statusOf(published, publishAt);

	const save = async (next: Status) => {
		setBusy(true);
		setFailure(null);
		try {
			await call.post(API.publishEvent, {
				event, is_published: next === "published" ? 1 : 0, publish_at: next === "scheduled" ? at : "",
			});
			await onChanged();
			setAsking(false);
		} catch (problem) {
			setFailure(errorMessage(problem, "The status could not be changed."));
		} finally {
			setBusy(false);
		}
	};
	const ask = () => { setAt(publishAt); setFailure(null); setAsking(true); };
	const choose = (next: string) => {
		if (busy) return;
		if (next === "scheduled") return ask();
		setAsking(false);
		if (next !== status) void save(next as Status);
	};

	return (
		// Above the link that covers a card.
		<div className="relative z-10 w-fit" aria-busy={busy}>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
				<FilterSelect label={`Status of ${title}`} allLabel={null} value={asking ? "scheduled" : status} onChange={choose} options={STATUSES} />
				{busy && <span role="status" className="text-muted">Saving…</span>}
				{!busy && !asking && status === "scheduled" && (
					<>
						<span className="text-muted">{sayWhen(publishAt)}</span>
						<button type="button" onClick={ask} className="font-semibold text-blue hover:underline">Change time</button>
					</>
				)}
			</div>
			{asking && (
				<form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(submitted) => { submitted.preventDefault(); void save("scheduled"); }}>
					<label className={LABEL}>Publish at<input autoFocus className={INPUT} type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} /></label>
					<Button type="submit" busy={busy}>Schedule</Button>
					<Button type="button" variant="quiet" onClick={() => { setAsking(false); setFailure(null); }}>Cancel</Button>
				</form>
			)}
			{failure && <p role="alert" className="mt-1 text-[12px] text-danger">{failure}</p>}
		</div>
	);
}

/** One event, with its picture. One the caller manages opens its page. */
function EventTile({ event, managed, place, publishAt, state, onChanged }: {
	event: EventCard; managed: boolean; place: string; publishAt: string; state: State; onChanged: () => Promise<unknown>;
}) {
	return (
		<article className="group relative flex flex-col overflow-hidden rounded-card border border-card-line bg-white transition focus-within:border-blue hover:border-blue">
			<EventPicture row={event} className="aspect-[16/9]" />
			<div className="flex flex-1 flex-col p-4">
				<div className="mb-2">
					{managed && state !== "ended"
						? <StatusSelect event={event.event} title={event.title} published={state === "published"} publishAt={publishAt} onChanged={onChanged} />
						: <Pill tone={TONES[state]}>{STATES.find((one) => one.value === state)?.label}</Pill>}
				</div>
				<h3 className="text-[14px] font-semibold leading-snug text-ink">
					{managed
						// Covers the card, so all of it opens the event.
						? <Link to={pageOf(event.event)} className="after:absolute after:inset-0 focus:outline-none">{event.title}</Link>
						: event.title}
				</h3>
				<p className="mt-1 text-[12px] text-muted">
					{event.start_date ? formatDate(event.start_date) : "No date"}
					{event.multi_day && event.end_date ? ` – ${formatDate(event.end_date)}` : ""}
					{event.start_time ? ` · ${formatClock(event.start_time)}` : ""}
				</p>
				{(event.venue || place) && <p className="mt-0.5 text-[12px] text-muted">{event.venue || place}</p>}
				{event.summary && <p className="mt-2 line-clamp-2 text-[12.5px] text-muted">{event.summary}</p>}
				<div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4 text-[12px]">
					<span className="font-semibold text-ink">{event.going ?? 0} attending</span>
					{state === "published" && event.href && <a href={event.href} className="relative z-10 font-semibold text-blue hover:underline">View registration page</a>}
				</div>
			</div>
		</article>
	);
}

/** Confirmed Buzz tickets, paged so every registration remains reachable. */
function Registrations({ event }: { event: string }) {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const [arriving, setArriving] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [start, setStart] = useState(0);
	const { data, error, isLoading, mutate } = useFrappeGetCall<{
		message: { total: number; registrations: Array<{ ticket: string; name: string; email: string; checked_in: boolean }> };
	}>(
		API.eventRegistrations,
		{ event, start, limit: 25 },
		`admin:event_registrations:${event}:${start}`,
	);
	const total = data?.message?.total ?? 0;
	const rows = data?.message?.registrations ?? [];

	const checkIn = async (ticket: string) => {
		setArriving(ticket);
		setFailure(null);
		try {
			await call.post(API.checkInToEvent, { event, ticket });
			await mutate();
		} catch (problem) {
			setFailure(errorMessage(problem, "That person could not be checked in."));
		} finally {
			setArriving(null);
		}
	};

	return (
		<div className="mt-3">
			{isLoading && <Spinner label="Loading registrations…" />}
			{error && <ErrorNote>{errorMessage(error)}</ErrorNote>}
			{!isLoading && !error && (
				<>
					<p className="text-[11.5px] text-muted">{total} confirmed {total === 1 ? "registration" : "registrations"}</p>
					{failure && <div className="mt-2"><ErrorNote>{failure}</ErrorNote></div>}
					{rows.length === 0 && <p className="mt-2 text-[12px] italic text-slate-faint">No confirmed registrations yet.</p>}
					<ul className="mt-2 space-y-1.5">
						{rows.map((person) => (
							<li key={person.ticket} className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
								<span>
									<span className="font-semibold text-ink">{person.name}</span>
									{person.email && <span className="ml-2">{person.email}</span>}
								</span>
								{person.checked_in
									? <Pill tone="page">Checked in</Pill>
									: <Button variant="quiet" className="px-3 py-1.5 text-[12px]" busy={arriving === person.ticket} onClick={() => void checkIn(person.ticket)}>Check in</Button>}
							</li>
						))}
					</ul>
					<div className="mt-3 flex items-center gap-3 text-[12px]">
						{start > 0 && <button type="button" onClick={() => setStart(Math.max(0, start - 25))} className="font-semibold text-blue">Previous</button>}
						{start + rows.length < total && <button type="button" onClick={() => setStart(start + 25)} className="font-semibold text-blue">Next</button>}
					</div>
				</>
			)}
		</div>
	);
}

/**
 * Who from the society said they are coming.
 *
 * **These are intentions, not bookings.** Somebody who told their branch they
 * would be there is on this list whether or not they ever took a ticket; those
 * are the confirmed registrations beside it. A coordinator planning transport
 * wants this one.
 */
function Roster({ event }: { event: string }) {
	const { data, error, isLoading } = useFrappeGetCall<{
		message: { going: number; attendees: EventAttendee[] };
	}>(API.eventAttendees, { event }, `admin:event_attendees:${event}`);

	const attendees = data?.message?.attendees ?? [];

	return (
		<div className="mt-3">
			{isLoading && <Spinner label="Loading…" />}
			{error && <ErrorNote>{errorMessage(error)}</ErrorNote>}
			{!isLoading && !error && (
				<>
					<p className="text-[11.5px] text-muted">{data?.message?.going ?? 0} attending</p>
					{attendees.length === 0 && <p className="mt-2 text-[12px] italic text-slate-faint">No one is attending yet.</p>}
				</>
			)}
			<RecordCollection as="ul" className="mt-2 space-y-1.5">
				{attendees.map((person) => (
					<li key={person.red_profile} className="text-[12px] text-muted">
						<span className="font-semibold text-ink">{person.full_name}</span>
						{person.phone && <span className="ml-2">{person.phone}</span>}
					</li>
				))}
			</RecordCollection>
		</div>
	);
}
