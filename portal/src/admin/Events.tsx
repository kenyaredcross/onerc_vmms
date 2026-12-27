import { RecordCollection } from "../ui/RecordPagination";
import { MetricCard } from "../ui/MetricCard";
import { useContext, useState } from "react";
import { FrappeContext, useFrappeGetCall, type FrappeConfig } from "frappe-react-sdk";

import { EditableText } from "../content/Editable";
import { API, errorMessage } from "../lib/api";
import { formatClock, formatDate } from "../lib/format";
import type { EventAttendee, EventCard } from "../portal/types";
import type { GeoNode } from "../portal/types";
import { GeoSelects, selectedNode } from "../ui/GeoSelects";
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
export default function AdminEvents() {
	const [category, setCategory] = useState("");
	const [creating, setCreating] = useState(false);
	const [editing, setEditing] = useState<string | null>(null);
	const [saved, setSaved] = useState<string | null>(null);

	const { data, error, isLoading, mutate } = useFrappeGetCall<{
		message: { available: boolean; events: EventCard[] };
	}>(API.eventsUpcoming, category ? { category, limit: 60 } : { limit: 60 }, `admin:events:${category}`);

	const filters = useFrappeGetCall<{
		message: {
			available: boolean;
			categories: Array<{ category: string; label: string; description: string }>;
		};
	}>(API.eventFilters, undefined, "admin:event_filters");
	const management = useFrappeGetCall<{
		message: { available: boolean; can_create: boolean } & EventOptions;
	}>(API.eventManagementOptions, undefined, "admin:event_management_options");
	const managed = useFrappeGetCall<{
		message: { events: ManagedEvent[] };
	}>(API.managedEvents, undefined, "admin:managed_events");

	const answer = data?.message;
	const events = answer?.events ?? [];

	// Counted from the rows already fetched rather than by a second query, so the
	// figures and the list can never disagree.
	const today = new Date().toISOString().slice(0, 10);
	const runningNow = events.filter(
		(event) => event.start_date <= today && event.end_date >= today,
	).length;

	const categories = filters.data?.message?.categories ?? [];
	const options = management.data?.message;
	const mine = managed.data?.message?.events ?? [];
	const drafts = mine.filter((event) => !event.is_published);
	const finished = mine.filter((event) => event.is_published && event.end_date < today);
	const managedNames = new Set(mine.map((event) => event.name));

	const edit = (name: string) => {
		setSaved(null);
		setCreating(false);
		setEditing(name);
		window.scrollTo({ top: 0 });
	};
	const done = (message: string) => {
		setSaved(message);
		setCreating(false);
		setEditing(null);
		void mutate();
		void managed.mutate();
	};

	// Everybody who told the society they mean to be at one of these, summed from
	// the rows already fetched rather than by a second query — so the figure and
	// the cards under it can never disagree. It is *not* a booking total: Buzz
	// owns those and they are a different number. See `attendance.counts`.
	const saidTheyAreComing = events.reduce((total, event) => total + (event.going ?? 0), 0);

	return (
		<>
			<PageHeading title={<EditableText k="admin.nav.events" fallback="Events" />} />
			{options?.can_create && !editing && (
				<div className="mb-5 flex flex-wrap items-center justify-between gap-3">
					<p className="text-[12.5px] text-muted">{options.manages_all ? "Create and publish events." : "Create and manage events in your county."}</p>
					<Button onClick={() => { setSaved(null); setCreating((open) => !open); }}>{creating ? "Close form" : "New event"}</Button>
				</div>
			)}
			{saved && <div className="mb-5 rounded-xl bg-success-soft px-4 py-3 text-[12.5px] text-success">{saved}</div>}
			{options?.can_create && creating && (
				<div className="mb-6">
					<EventForm options={options} onSaved={() => done("Event created.")} />
				</div>
			)}
			{options?.can_create && editing && (
				<div className="mb-6">
					<EditEvent key={editing} name={editing} options={options} onSaved={() => done("Event saved.")} onCancel={() => setEditing(null)} />
				</div>
			)}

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
				<ManagedList title="Unpublished events" events={drafts} onEdit={edit} />
					<div className="mb-6 grid gap-4 sm:grid-cols-3">
						<MetricCard value={events.length} label="Published and upcoming" />
						<MetricCard value={runningNow} label="Running today" />
						<MetricCard value={saidTheyAreComing} label="Planning to attend" />
					</div>

					{categories.length > 0 && (
						<div className="mb-4 flex flex-wrap gap-2">
							{[{ category: "", label: "All" }, ...categories].map((option) => (
								<button
									key={option.category || "all"}
									type="button"
									onClick={() => setCategory(option.category)}
									className={cx(
										"rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition",
										category === option.category
											? "border-blue bg-rail text-white"
											: "border-card-line bg-white text-muted hover:border-blue hover:text-ink",
									)}
								>
									{option.label}
								</button>
							))}
						</div>
					)}

					{events.length === 0 ? (
						<Empty title="Nothing published">
							No published event is still to come. An event appears here once it is published
							in Buzz — publishing is Buzz's decision, and this screen shows what that
							decision produced rather than holding a second flag of its own.
						</Empty>
					) : (
						<RecordCollection as="div" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
							{events.map((event) => (
								<EventTile
									key={event.event}
									event={event}
									managed={managedNames.has(event.event)}
									desk={Boolean(options?.manages_all)}
									onEdit={edit}
								/>
							))}
						</RecordCollection>
					)}
				</>
			)}

			{answer?.available && (
				<div className="mt-8">
					<ManagedList title="Past events" events={finished} onEdit={edit} roster />
				</div>
			)}
		</>
	);
}

type EventOptions = { manages_all: boolean; categories: string[]; hosts: string[]; venues: string[] };
type ManagedEvent = {
	name: string; title: string; start_date: string; end_date: string; place: string; is_published: boolean; route: string;
};
type EventValues = {
	title: string; category: string; host: string; venue: string; medium: string;
	start_date: string; end_date: string; start_time: string; end_time: string;
	time_zone: string; short_description: string; about: string;
	banner_image: string; card_image: string; registrations_close_at: string;
	registration_url: string; external_registration_page: boolean;
	free_event: boolean; is_published: boolean;
};

const EMPTY_EVENT: EventValues = {
	title: "", category: "", host: "", venue: "", medium: "In Person",
	start_date: "", end_date: "", start_time: "", end_time: "", time_zone: "",
	short_description: "", about: "", banner_image: "", card_image: "",
	registrations_close_at: "", registration_url: "", external_registration_page: false,
	free_event: true, is_published: false,
};

const INPUT = "mt-1 block w-full rounded-xl border border-card-line bg-white px-3 py-2.5 text-[13px] text-ink focus:border-blue focus:outline-none";
const LABEL = "block text-[12px] font-semibold text-ink";

/** The caller's drafts, or their finished events, each with its own way back in. */
function ManagedList({ title, events, onEdit, roster = false }: { title: string; events: ManagedEvent[]; onEdit: (name: string) => void; roster?: boolean }) {
	if (events.length === 0) return null;

	return (
		<Card className="mb-5">
			<SectionTitle>{title}</SectionTitle>
			<RecordCollection as="ul" className="mt-3 divide-y divide-card-line">
				{events.map((event) => (
					<li key={event.name} className="py-3 text-[12.5px]">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<span>
								<strong className="text-ink">{event.title}</strong>
								<span className="ml-2 text-muted">{[formatDate(event.start_date), event.place].filter(Boolean).join(" · ")}</span>
							</span>
							<Button variant="quiet" className="px-3 py-1.5 text-[12px]" onClick={() => onEdit(event.name)}>Edit</Button>
						</div>
						{roster && <Registrations event={event.name} />}
					</li>
				))}
			</RecordCollection>
		</Card>
	);
}

/** The form over an event that exists, once its answers have arrived. */
function EditEvent({ name, options, onSaved, onCancel }: { name: string; options: EventOptions; onSaved: () => void; onCancel: () => void }) {
	const { data, error, isLoading } = useFrappeGetCall<{ message: EventValues & { name: string; place: string } }>(
		API.managedEvent,
		{ event: name },
		`admin:managed_event:${name}`,
		// Always the saved answers: a cached copy would put old wording back.
		{ revalidateOnFocus: false, revalidateIfStale: true, dedupingInterval: 0 },
	);

	if (error) return <ErrorNote>{errorMessage(error)}</ErrorNote>;
	if (isLoading || !data?.message) return <Spinner label="Loading…" />;

	return <EventForm options={options} existing={data.message} onSaved={onSaved} onCancel={onCancel} />;
}

function EventForm({ options, existing, onSaved, onCancel }: {
	options: EventOptions;
	existing?: EventValues & { name: string; place: string };
	onSaved: () => void;
	onCancel?: () => void;
}) {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const [values, setValues] = useState<EventValues>(
		existing ?? { ...EMPTY_EVENT, host: options.hosts.length === 1 ? options.hosts[0] : "" },
	);
	const [chain, setChain] = useState<GeoNode[]>([]);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const field = (name: keyof EventValues, value: string | boolean) => setValues((old) => ({
		...old,
		[name]: value,
		...(name === "free_event" && value === false && !old.external_registration_page ? { is_published: false } : {}),
		...(name === "external_registration_page" && value === false && !old.free_event ? { is_published: false } : {}),
	}));

	const save = async () => {
		if (!existing && !options.manages_all && !selectedNode(chain)) {
			setFailure("Choose the county this event is in.");
			return;
		}
		setBusy(true);
		setFailure(null);
		const { title, category, host, venue, medium, start_date, end_date, start_time, end_time, time_zone,
			short_description, about, banner_image, card_image, registration_url } = values;
		try {
			await call.post(existing ? API.updateEvent : API.createEvent, {
				...(existing ? { event: existing.name } : { geo_node: selectedNode(chain)?.name ?? "" }),
				title, category, host, venue, medium, start_date, end_date, start_time, end_time, time_zone,
				short_description, about, banner_image, card_image, registration_url,
				is_published: values.is_published ? 1 : 0,
				free_event: values.free_event ? 1 : 0,
				external_registration_page: values.external_registration_page ? 1 : 0,
				registrations_close_at: values.registrations_close_at.replace("T", " "),
			});
			onSaved();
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
						<SectionTitle>{existing ? "Edit event" : "New event"}</SectionTitle>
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
				<label className={`${LABEL} mt-4`}>About<textarea className={INPUT} rows={5} value={values.about} onChange={(e) => field("about", e.target.value)} /></label>
				<div className="mt-4 grid gap-4 sm:grid-cols-2">
					<label className={LABEL}>Banner image URL<input className={INPUT} value={values.banner_image} onChange={(e) => field("banner_image", e.target.value)} /></label>
					<label className={LABEL}>Card image URL<input className={INPUT} value={values.card_image} onChange={(e) => field("card_image", e.target.value)} /></label>
					<label className={LABEL}>Registration closes at<input className={INPUT} type="datetime-local" value={values.registrations_close_at} onChange={(e) => field("registrations_close_at", e.target.value)} /></label>
				</div>
				<div className="mt-5 flex flex-wrap gap-5 text-[12.5px] font-semibold text-ink">
					<label><input className="mr-2" type="checkbox" checked={values.free_event} onChange={(e) => field("free_event", e.target.checked)} />Free event</label>
					<label><input className="mr-2" type="checkbox" checked={values.external_registration_page} onChange={(e) => field("external_registration_page", e.target.checked)} />External registration page</label>
					<label><input className="mr-2" type="checkbox" checked={values.is_published} disabled={!values.free_event && !values.external_registration_page && !existing?.is_published} onChange={(e) => field("is_published", e.target.checked)} />{existing ? "Published" : "Publish now"}</label>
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

/** One published event. What can be done with it is offered only to whoever manages it. */
function EventTile({ event, managed, desk, onEdit }: { event: EventCard; managed: boolean; desk: boolean; onEdit: (name: string) => void }) {
	const external = Boolean(event.href && !event.href.startsWith("/b/register/"));

	return (
		<Card>
			<div className="flex items-start justify-between gap-2">
				<SectionTitle>{event.title}</SectionTitle>
				{event.category && <Pill tone="page">{event.category}</Pill>}
			</div>

			<p className="text-[12px] text-muted">
				{event.start_date ? formatDate(event.start_date) : "No date"}
				{event.multi_day && event.end_date ? ` → ${formatDate(event.end_date)}` : ""}
				{event.start_time ? ` · ${formatClock(event.start_time)}` : ""}
			</p>

			{event.venue && <p className="mt-0.5 text-[12px] text-slate-faint">{event.venue}</p>}

			{event.summary && (
				<p className="mt-2 line-clamp-3 text-[12.5px] text-muted">{event.summary}</p>
			)}

			{managed && (external
				? <p className="mt-3 text-[12px] text-muted">Registration is managed on the external site.</p>
				: <Registrations event={event.event} />)}
			{managed && <Roster event={event} />}

			<div className="mt-3 flex flex-wrap items-center gap-3">
				{managed && <Button onClick={() => onEdit(event.event)}>Edit</Button>}
				{desk && <ButtonLink to={`/app/buzz-event/${encodeURIComponent(event.event)}`}>Manage in Desk</ButtonLink>}
				{event.href && <a href={event.href} className="text-[12px] font-semibold text-blue hover:underline">View registration page →</a>}
			</div>
		</Card>
	);
}

/** Confirmed Buzz tickets, paged so every registration remains reachable. */
function Registrations({ event }: { event: string }) {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const [arriving, setArriving] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [open, setOpen] = useState(false);
	const [start, setStart] = useState(0);
	const { data, error, isLoading, mutate } = useFrappeGetCall<{
		message: { total: number; registrations: Array<{ ticket: string; name: string; email: string; checked_in: boolean }> };
	}>(
		API.eventRegistrations,
		{ event, start, limit: 25 },
		open ? `admin:event_registrations:${event}:${start}` : null,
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
		<div className="mt-3 border-t border-card-line pt-3">
			<button type="button" onClick={() => setOpen((shown) => !shown)} className="text-[12px] font-semibold text-blue hover:underline">
				Confirmed registrations {open ? "· hide" : "· show"}
			</button>
			{open && (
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
			)}
		</div>
	);
}

/**
 * Who from the society said they are coming, on demand.
 *
 * **The count is always shown; the names are asked for.** The number rides on
 * the listing and costs nothing, and it is what a coordinator glances at. The
 * roster is a request per event, made only when somebody opens it, because a
 * page of twenty cards eagerly fetching twenty rosters is twenty queries to
 * draw a screen most of which nobody reads.
 *
 * **These are intentions, not bookings**, and the wording says so. Somebody who
 * told their branch they would be there is on this list whether or not they ever
 * took a ticket; those are the confirmed registrations above it. The two lists
 * answer different questions and a coordinator planning transport wants this one.
 */
function Roster({ event }: { event: EventCard }) {
	const [open, setOpen] = useState(false);

	const { data, error, isLoading } = useFrappeGetCall<{
		message: { going: number; attendees: EventAttendee[] };
	}>(
		API.eventAttendees,
		{ event: event.event },
		// Null until asked for. `useFrappeGetCall` treats a null key as "do not
		// fetch", which is what keeps a listing to one request.
		open ? `admin:event_attendees:${event.event}` : null,
	);

	const attendees = data?.message?.attendees ?? [];

	return (
		<div className="mt-3 border-t border-card-line pt-3">
			<button
				type="button"
				onClick={() => setOpen((shown) => !shown)}
				className="text-[12px] font-semibold text-ink transition hover:text-blue"
			>
				{event.going ?? 0} attending
				<span className="ml-1.5 text-slate-faint">{open ? "· hide" : "· show who"}</span>
			</button>

			{open && (
				<div className="mt-2">
					{isLoading && <Spinner label="Loading…" />}
					{error && <ErrorNote>{errorMessage(error)}</ErrorNote>}

					{!isLoading && !error && attendees.length === 0 && (
						<p className="text-[12px] italic text-slate-faint">
							No one is attending yet.
						</p>
					)}

					<RecordCollection as="ul" className="space-y-1">
						{attendees.map((person) => (
							<li key={person.red_profile} className="text-[12px] text-muted">
								<span className="font-semibold text-ink">{person.full_name}</span>
								{person.phone && <span className="ml-2 text-slate-faint">{person.phone}</span>}
							</li>
						))}
					</RecordCollection>
				</div>
			)}
		</div>
	);
}
