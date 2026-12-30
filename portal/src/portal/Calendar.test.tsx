import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { API } from "../lib/api";
import { mount } from "../test/harness";
import { isoDate } from "../ui/MonthGrid";

/** What the reader chooses to have on their calendar. */

const reads = new Map<string, unknown>();

vi.mock("frappe-react-sdk", async (importOriginal) => {
	const actual = (await importOriginal()) as { default: Record<string, unknown> };

	return {
		...actual.default,
		default: actual.default,
		useFrappeGetCall: (path: string) => ({
			data: reads.has(path) ? { message: reads.get(path) } : undefined,
			error: null,
			isLoading: false,
			mutate: () => Promise.resolve(undefined),
		}),
	};
});

const Calendar = (await import("./Calendar")).default;

/** The nth of the month being shown, so every entry is on the grid. */
const day = (n: number) => {
	const now = new Date();
	return isoDate(new Date(now.getFullYear(), now.getMonth(), n));
};
const event = (name: string, title: string) => ({ event: name, title, start_date: day(10), end_date: day(10) });
const deployment = (name: string, last: number) => ({
	assignment: name,
	deployment: name,
	title: name,
	response: "Accepted",
	start_date: day(1),
	end_date: day(last),
});
const onGrid = (name: RegExp) => screen.queryAllByRole("button", { name }).length > 0;

beforeEach(() => {
	window.localStorage.clear();
	reads.clear();
	reads.set(API.eventsCalendar, {
		available: true,
		attending: ["mine"],
		registered: ["ticket"],
		events: [event("mine", "Blood drive"), event("ticket", "First aid course"), event("other", "Open day")],
	});
	reads.set(API.myInvitations, {
		volunteer: "V",
		waiting: [],
		answered: [deployment("Two weeks", 14), deployment("Fifteen days", 15)],
	});
});

describe("choosing what the calendar shows", () => {
	it("adds every other event only when asked, and remembers", () => {
		const { unmount } = mount(<Calendar />);
		expect(onGrid(/^Event · Blood drive/)).toBe(true);
		expect(onGrid(/^Event · First aid course/)).toBe(true);
		expect(onGrid(/^Event · Open day/)).toBe(false);

		fireEvent.click(screen.getByRole("switch", { name: "Show all events" }));
		expect(onGrid(/^Event · Open day/)).toBe(true);
		unmount();

		mount(<Calendar />);
		expect(onGrid(/^Event · Open day/)).toBe(true);
	});

	it("hides only a deployment of more than two weeks", () => {
		mount(<Calendar />);
		expect(onGrid(/^Deployment · Fifteen days/)).toBe(true);

		fireEvent.click(screen.getByRole("switch", { name: "Hide deployments over 2 weeks" }));
		expect(onGrid(/^Deployment · Fifteen days/)).toBe(false);
		expect(onGrid(/^Deployment · Two weeks/)).toBe(true);
	});
});
