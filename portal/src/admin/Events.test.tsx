import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { API } from "../lib/api";
import { mount } from "../test/harness";

const reads = new Map<string, unknown>();
const posted: Array<{ path: string; body: Record<string, unknown> }> = [];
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

const AdminEvents = (await import("./Events")).default;

beforeEach(() => {
	reads.clear();
	place.chosen = null;
	posted.length = 0;
	reads.set(API.eventsUpcoming, { available: true, events: [] });
	reads.set(API.eventFilters, { available: true, categories: [] });
	reads.set(API.managedEvents, { events: [] });
});

const managed = (name: string, more = {}) => ({
	name, title: "First aid training", start_date: "2099-10-01", end_date: "2099-10-01", place: "Nairobi", is_published: true, route: "", ...more,
});
const COUNTY = { available: true, can_create: true, manages_all: false, categories: ["Training"], hosts: ["Society"], venues: [] };
const card = (event: string, title: string) => ({
	event, title, start_date: "2099-10-01", end_date: "2099-10-01", href: `/b/register/${event}`, going: 0,
});

describe("a coordinator's own county", () => {
	it("offers editing and registrations on their own events and not on another county's", () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.eventsUpcoming, { available: true, events: [card("1", "Ours"), card("2", "Theirs")] });
		reads.set(API.managedEvents, { events: [managed("1")] });
		mount(<AdminEvents />);
		expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
		expect(screen.getAllByRole("button", { name: /confirmed registrations/i })).toHaveLength(1);
		// Desk would refuse them, so nothing sends them there.
		expect(screen.queryByRole("link", { name: /desk/i })).toBeNull();
	});

	it("asks for the county before creating", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		mount(<AdminEvents />);
		fireEvent.click(screen.getByRole("button", { name: "New event" }));
		const form = screen.getByRole("button", { name: "Create event" }).closest("form")!;
		fireEvent.submit(form);
		expect(await screen.findByText("Choose the county this event is in.")).toBeTruthy();
		expect(posted).toHaveLength(0);

		place.chosen = { name: "GEO-1" };
		fireEvent.submit(form);
		await waitFor(() => expect(posted[0]?.path).toBe(API.createEvent));
		expect(posted[0].body).toMatchObject({ geo_node: "GEO-1", host: "Society" });
	});

	it("saves an edit over the event it opened", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.managedEvents, { events: [managed("7", { is_published: false })] });
		reads.set(API.managedEvent, {
			name: "7", place: "Nairobi", title: "Old title", category: "Training", host: "Society", venue: "", medium: "In Person",
			start_date: "2099-10-01", end_date: "", start_time: "09:00", end_time: "12:00", time_zone: "", short_description: "", about: "",
			banner_image: "", card_image: "", registrations_close_at: "", registration_url: "",
			external_registration_page: false, free_event: true, is_published: false,
		});
		mount(<AdminEvents />);
		fireEvent.click(screen.getByRole("button", { name: "Edit" }));
		fireEvent.change(screen.getByLabelText(/title/i), { target: { value: "New title" } });
		fireEvent.click(screen.getByRole("button", { name: "Save event" }));
		await waitFor(() => expect(posted[0]?.path).toBe(API.updateEvent));
		expect(posted[0].body).toMatchObject({ event: "7", title: "New title" });
	});

	it("checks somebody in", async () => {
		reads.set(API.eventManagementOptions, COUNTY);
		reads.set(API.eventsUpcoming, { available: true, events: [card("1", "Ours")] });
		reads.set(API.managedEvents, { events: [managed("1")] });
		reads.set(API.eventRegistrations, {
			total: 2,
			registrations: [
				{ ticket: "T1", name: "Amina", email: "", checked_in: false },
				{ ticket: "T2", name: "Brian", email: "", checked_in: true },
			],
		});
		mount(<AdminEvents />);
		fireEvent.click(screen.getByRole("button", { name: /confirmed registrations/i }));
		expect(screen.getByText("Checked in")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Check in" }));
		await waitFor(() => expect(posted[0]).toMatchObject({ path: API.checkInToEvent, body: { event: "1", ticket: "T1" } }));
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
		mount(<AdminEvents />);
		fireEvent.click(screen.getByRole("button", { name: "New event" }));

		for (const label of [/title/i, /category/i, /host/i, /start date/i, /start time/i, /end time/i]) {
			expect(screen.getByLabelText(label)).toBeTruthy();
		}
		expect(screen.getByRole("button", { name: "Create event" })).toBeTruthy();
		expect((screen.getByLabelText("Free event") as HTMLInputElement).checked).toBe(true);
		fireEvent.click(screen.getByLabelText("Free event"));
		expect((screen.getByLabelText("Publish now") as HTMLInputElement).disabled).toBe(true);
	});

	it("does not offer creation to someone without Buzz create permission", () => {
		reads.set(API.eventManagementOptions, {
			available: true,
			can_create: false,
			categories: [], hosts: [], venues: [],
		});
		mount(<AdminEvents />);
		expect(screen.queryByRole("button", { name: "New event" })).toBeNull();
	});

	it("opens the Desk record for management even when registration uses another site", () => {
		reads.set(API.eventManagementOptions, { available: true, can_create: true, manages_all: true, categories: [], hosts: [], venues: [] });
		reads.set(API.eventsUpcoming, {
			available: true,
			events: [{ event: "42", title: "First aid training", start_date: "2026-10-01", end_date: "2026-10-01", href: "https://registration.example.org/event/42", going: 0 }],
		});
		mount(<AdminEvents />);
		expect(screen.getByRole("link", { name: "Manage in Desk" }).getAttribute("href")).toBe("/app/buzz-event/42");
		expect(screen.getByRole("link", { name: /view registration page/i }).getAttribute("href")).toBe("https://registration.example.org/event/42");
	});

	it("shows confirmed Buzz registrations separately from attendance intentions", () => {
		reads.set(API.eventManagementOptions, { available: true, can_create: true, manages_all: false, categories: [], hosts: [], venues: [] });
		reads.set(API.managedEvents, { events: [managed("935")] });
		reads.set(API.eventsUpcoming, {
			available: true,
			events: [{ event: "935", title: "First aid training", start_date: "2026-10-01", end_date: "2026-10-01", href: "/b/register/first-aid-training", going: 2 }],
		});
		reads.set(API.eventRegistrations, {
			total: 1,
			registrations: [{ ticket: "TICKET-1", name: "Amina Otieno", email: "amina@example.org", checked_in: false }],
		});
		mount(<AdminEvents />);
		fireEvent.click(screen.getByRole("button", { name: /confirmed registrations/i }));
		expect(screen.getByText("1 confirmed registration")).toBeTruthy();
		expect(screen.getByText("Amina Otieno")).toBeTruthy();
		expect(screen.getByText(/2 attending/i)).toBeTruthy();
	});
});
