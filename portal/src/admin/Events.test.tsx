import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { API } from "../lib/api";
import { mount } from "../test/harness";

const reads = new Map<string, unknown>();
const posted: Array<{ path: string; body: Record<string, unknown> }> = [];
const uploads: { file: File; args: Record<string, unknown>; finish: (value: { file_url: string }) => void }[] = [];
const place: { chosen: { name: string } | null } = { chosen: null };

vi.mock("frappe-react-sdk", async (importOriginal) => {
	const actual = (await importOriginal()) as { default: Record<string, unknown> };
	const { createContext } = await import("react");
	return {
		...actual.default,
		default: actual.default,
		FrappeContext: createContext({
			call: {
				post: (path: string, body: Record<string, unknown>) => {
					posted.push({ path, body });
					return Promise.resolve({ message: {} });
				},
			},
		}),
		useFrappeFileUpload: () => ({
			loading: false,
			progress: 0,
			upload: (file: File, args: Record<string, unknown>) =>
				new Promise((finish) => uploads.push({ file, args, finish })),
		}),
		useFrappeGetCall: (path: string) => ({
			data: { message: reads.get(path) },
			error: null,
			isLoading: false,
			isValidating: false,
			mutate: () => Promise.resolve(undefined),
		}),
	};
});

vi.mock("../ui/GeoSelects", () => ({ GeoSelects: () => null, selectedNode: () => place.chosen }));

const { default: AdminEvents, EventCreate, EventEdit, EventRecord } = await import("./Events");

const open = (path: string) => mount(
	<Routes>
		<Route path="/admin/events" element={<AdminEvents />} />
		<Route path="/admin/events/new" element={<EventCreate />} />
		<Route path="/admin/events/:event" element={<EventRecord />} />
		<Route path="/admin/events/:event/edit" element={<EventEdit />} />
	</Routes>,
	{ route: `/admin/events${path}` },
);

beforeEach(() => {
	reads.clear();
	uploads.length = 0;
	place.chosen = null;
	posted.length = 0;
	reads.set(API.eventsUpcoming, { available: true, events: [] });
	reads.set(API.eventFilters, { available: true, categories: [] });
	reads.set(API.managedEvents, { events: [] });
});

const managed = (event: string, more = {}) => ({
	event, title: "First aid training", start_date: "2099-10-01", end_date: "2099-10-01", place: "Nairobi", is_published: true, publish_at: "", going: 0, ...more,
});
const saved = (more = {}) => ({
	name: "7", place: "Nairobi", page: "", title: "Old title", category: "Training", host: "Society", venue: "", medium: "In Person",
	start_date: "2099-10-01", end_date: "", start_time: "09:00", end_time: "12:00", time_zone: "", short_description: "", about: "",
	banner_image: "", card_image: "", registrations_close_at: "", registration_url: "",
	external_registration_page: false, free_event: true, is_published: false, publish_at: "", ...more,
});
const COUNTY = { available: true, can_create: true, manages_all: false, categories: ["Training"], hosts: ["Society"], venues: [] };
const card = (event: string, title: string) => ({
	event, title, start_date: "2099-10-01", end_date: "2099-10-01", href: `/b/register/${event}`, going: 0,
});

describe("a coordinator's own county", () => {
	it("opens their own events and not another county's", () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.eventsUpcoming, { available: true, events: [card("1", "Ours"), card("2", "Theirs")] });
		reads.set(API.managedEvents, { events: [managed("1", { title: "Ours", image: "/files/ours.jpg" })] });
		open("");
		expect(screen.getByRole("link", { name: "Ours" }).getAttribute("href")).toBe("/admin/events/1");
		expect(document.querySelector('img[src="/files/ours.jpg"]')).toBeTruthy();
		expect(screen.getByText("Theirs")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "Theirs" })).toBeNull();
		// Desk would refuse them, so nothing sends them there.
		expect(screen.queryByRole("link", { name: /desk/i })).toBeNull();
	});

	it("changes an event's status from its card, but not another county's or an ended one's", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.eventsUpcoming, { available: true, events: [card("1", "Ours"), card("2", "Theirs")] });
		reads.set(API.managedEvents, { events: [managed("1", { title: "Ours" }), managed("3", { title: "Over", start_date: "2020-01-01", end_date: "2020-01-01" })] });
		open("");
		expect(screen.queryByLabelText("Status of Theirs")).toBeNull();
		expect(screen.queryByLabelText("Status of Over")).toBeNull();
		fireEvent.change(screen.getByLabelText("Status of Ours"), { target: { value: "unpublished" } });
		await waitFor(() => expect(posted[0]).toMatchObject({ path: API.publishEvent, body: { event: "1", is_published: 0 } }));

		// Scheduled is not sent until it has a time.
		fireEvent.change(screen.getByLabelText("Status of Ours"), { target: { value: "scheduled" } });
		expect(posted).toHaveLength(1);
		fireEvent.change(screen.getByLabelText("Publish at"), { target: { value: "2099-01-04T08:00" } });
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
		await waitFor(() => expect(posted[1]?.body).toEqual({ event: "1", is_published: 0, publish_at: "2099-01-04T08:00" }));
	});

	it("shows when a scheduled event publishes, and saves the time from the form", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvents, { events: [managed("1", { is_published: false, publish_at: "2099-01-04T08:00" })] });
		const { unmount } = open("");
		expect(screen.getByRole("button", { name: "Scheduled 1" })).toBeTruthy();
		expect(screen.getByText(/2099, 08:00/)).toBeTruthy();
		unmount();

		reads.set(API.managedEvent, saved({ publish_at: "2099-01-04T08:00" }));
		open("/7/edit");
		expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("scheduled");
		fireEvent.change(screen.getByLabelText(/publish at/i), { target: { value: "2099-01-05T09:30" } });
		fireEvent.click(screen.getByRole("button", { name: "Save event" }));
		await waitFor(() => expect(posted[0]?.body).toMatchObject({ is_published: 0, publish_at: "2099-01-05T09:30" }));
	});

	it("shows every event together, and narrows by state", () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.eventsUpcoming, { available: true, events: [card("1", "Coming")] });
		reads.set(API.managedEvents, { events: [
			managed("3", { title: "Over", start_date: "2020-01-01", end_date: "2020-01-01" }),
			managed("2", { title: "Not out yet", start_date: "2099-12-01", end_date: "2099-12-01", is_published: false }),
			managed("1", { title: "Coming" }),
		] });
		open("");
		const titles = () => screen.getAllByRole("heading", { level: 3 }).map((title) => title.textContent);
		expect(titles()).toEqual(["Coming", "Not out yet", "Over"]);

		for (const [filter, title] of [["Published 1", "Coming"], ["Ended 1", "Over"], ["Unpublished 1", "Not out yet"]]) {
			fireEvent.click(screen.getByRole("button", { name: filter }));
			expect(titles()).toEqual([title]);
		}
		fireEvent.click(screen.getByRole("button", { name: "All 3" }));
		fireEvent.change(screen.getByPlaceholderText("Search by event or place"), { target: { value: "over" } });
		expect(titles()).toEqual(["Over"]);
	});

	it("asks for the county before creating", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		open("/new");
		const form = screen.getByRole("button", { name: "Create event" }).closest("form")!;
		fireEvent.submit(form);
		expect(await screen.findByText("Choose the county this event is in.")).toBeTruthy();
		expect(posted).toHaveLength(0);

		place.chosen = { name: "GEO-1" };
		fireEvent.submit(form);
		await waitFor(() => expect(posted[0]?.path).toBe(API.createEvent));
		expect(posted[0].body).toMatchObject({ geo_node: "GEO-1", host: "Society" });
	});

	it("saves an edit over the event it opened, and returns to the event", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvent, saved());
		open("/7/edit");
		fireEvent.change(screen.getByLabelText(/title/i), { target: { value: "New title" } });
		fireEvent.click(screen.getByRole("button", { name: "Save event" }));
		await waitFor(() => expect(posted[0]?.path).toBe(API.updateEvent));
		expect(posted[0].body).toMatchObject({ event: "7", title: "New title" });
		expect(await screen.findByText("Event saved.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Edit event" })).toBeTruthy();
	});

	it("takes a picture from the device, and waits for it before saving", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvent, saved({ about: "<p>Kept as it was</p>", card_image: "/files/old.jpg" }));
		open("/7/edit");
		const banner = screen.getByLabelText("Banner picture", { selector: "input" });

		fireEvent.change(banner, { target: { files: [new File(["x"], "notes.pdf", { type: "application/pdf" })] } });
		expect(uploads).toHaveLength(0);
		expect(screen.getByRole("alert").textContent).toMatch(/JPG, PNG or WebP/);

		fireEvent.change(banner, { target: { files: [new File(["x"], "day.jpg", { type: "image/jpeg" })] } });
		expect(uploads[0].args).toMatchObject({ isPrivate: false });
		fireEvent.click(screen.getByRole("button", { name: "Save event" }));
		expect(await screen.findByText("Wait for the picture to finish uploading.")).toBeTruthy();
		expect(posted).toHaveLength(0);

		uploads[0].finish({ file_url: "/files/day.jpg" });
		await waitFor(() => expect(document.querySelector('img[src="/files/day.jpg"]')).toBeTruthy());
		fireEvent.click(screen.getAllByRole("button", { name: "Remove picture" })[1]);
		fireEvent.click(screen.getByRole("button", { name: "Save event" }));
		await waitFor(() =>
			expect(posted[0]?.body).toMatchObject({ banner_image: "/files/day.jpg", card_image: "", about: "<p>Kept as it was</p>" }),
		);
	});

	it("checks somebody in", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvent, saved({ is_published: true }));
		reads.set(API.eventRegistrations, {
			total: 2,
			registrations: [
				{ ticket: "T1", name: "Amina", email: "", checked_in: false },
				{ ticket: "T2", name: "Brian", email: "", checked_in: true },
			],
		});
		open("/7");
		expect(screen.getByText("Checked in")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Check in" }));
		await waitFor(() => expect(posted[0]).toMatchObject({ path: API.checkInToEvent, body: { event: "7", ticket: "T1" } }));
	});
});

describe("event creation in the portal", () => {
	it("shows Desk's required event fields to a Buzz event creator", () => {
		reads.set(API.eventManagementOptions, {
			available: true,
			can_create: true,
			manages_all: true,
			categories: ["Training"],
			hosts: ["Society"],
			venues: ["Branch Hall"],
		});
		open("/new");

		for (const label of [/title/i, /category/i, /host/i, /start date/i, /start time/i, /end time/i]) {
			expect(screen.getByLabelText(label)).toBeTruthy();
		}
		expect(screen.getByRole("button", { name: "Create event" })).toBeTruthy();
		expect((screen.getByLabelText("Free event") as HTMLInputElement).checked).toBe(true);
		fireEvent.click(screen.getByLabelText("Free event"));
		expect((screen.getByLabelText("Status") as HTMLSelectElement).disabled).toBe(true);
	});

	it("does not offer creation to someone without Buzz create permission", () => {
		reads.set(API.eventManagementOptions, {
			available: true,
			can_create: false,
			categories: [], hosts: [], venues: [],
		});
		open("");
		expect(screen.queryByRole("link", { name: "New event" })).toBeNull();
	});

	it.each(["/new", "/7", "/7/edit"])("leads back to all events from %s", (at) => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvent, saved());
		open(at);
		expect(screen.getByRole("link", { name: "Back to all events" }).getAttribute("href")).toBe("/admin/events");
	});

	it("opens the Desk record for management even when registration uses another site", () => {
		reads.set(API.eventManagementOptions, { ...COUNTY, manages_all: true });
		reads.set(API.managedEvent, saved({ page: "https://registration.example.org/event/42", external_registration_page: true, is_published: true }));
		open("/42");
		expect(screen.getByRole("link", { name: "Manage in Desk" }).getAttribute("href")).toBe("/app/buzz-event/42");
		expect(screen.getByRole("link", { name: /view registration page/i }).getAttribute("href")).toBe("https://registration.example.org/event/42");
		expect(screen.getByText("Registration is managed on the external site.")).toBeTruthy();
	});

	it("shows confirmed Buzz registrations separately from attendance intentions", () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvent, saved({ is_published: true }));
		reads.set(API.eventRegistrations, {
			total: 1,
			registrations: [{ ticket: "TICKET-1", name: "Amina Otieno", email: "amina@example.org", checked_in: false }],
		});
		reads.set(API.eventAttendees, { going: 2, attendees: [{ red_profile: "P1", full_name: "Brian Kamau" }] });
		open("/935");
		expect(screen.getByText("1 confirmed registration")).toBeTruthy();
		expect(screen.getByText("Amina Otieno")).toBeTruthy();
		expect(screen.getByText("2 attending")).toBeTruthy();
		expect(screen.getByText("Brian Kamau")).toBeTruthy();
	});
});
