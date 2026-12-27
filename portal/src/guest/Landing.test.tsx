import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mount } from "../test/harness";

/**
 * Where the front door's controls actually lead.
 *
 * **The join buttons used to lead to a page whose only job was to send people
 * somewhere else.** A guest pressing "Become a volunteer" landed on `/join`,
 * which — having no session — could draw nothing but a "Sign in to continue"
 * card offering the same two links again. These lock the bridge out: a guest
 * goes straight to the auth page, on the sign-up panel, carrying where they
 * were going; somebody already signed in keeps the direct route into the
 * wizard, because they have the session the wizard was waiting for.
 */
let currentUser: string | null = null;

const reads: Record<string, unknown> = {
	"vmmsx.api.member.public_membership_types": {
		types: [{
			known: true, membership_type: "ordinary-member", membership_type_name: "Ordinary Member", description: null,
			amount: 100, currency: "KES", free: false, is_lifetime: false, duration_days: 365, requires_approver: true,
			benefits: [{ key: "a", label: "Take part in your branch", description: null }],
		}],
	},
	"vmmsx.api.events.teaser": {
		available: true,
		events: [
			{ event: "1", title: "First aid day", summary: "Learn the basics.", start_date: "2099-01-14", end_date: "2099-01-14", start_time: "9:00:00", venue: "Nairobi Hall", image: "/files/day.jpg", href: "/b/register/first-aid", free: true, category: "Training" },
			{ event: "2", title: "Not open yet", start_date: "2099-01-20", end_date: "2099-01-20", start_time: "", venue: "", image: "", href: null, free: false, category: "" },
		],
	},
};

vi.mock("frappe-react-sdk", async (importOriginal) => {
	// The SDK ships CommonJS: the real exports hang off `default`, and spreading
	// the namespace would hand back a module with no named exports at all.
	const actual = (await importOriginal()) as { default: Record<string, unknown> };
	const { createContext } = await import("react");

	const stable = {
		data: undefined,
		error: null,
		isLoading: false,
		isValidating: false,
		mutate: () => Promise.resolve(undefined),
	};

	return {
		...actual.default,
		default: actual.default,
		FrappeContext: createContext({ call: { get: () => Promise.resolve({ message: null }) } }),
		FrappeProvider: ({ children }: { children: React.ReactNode }) => children,
		useFrappeGetCall: (path: string) => (reads[path] ? { ...stable, data: { message: reads[path] } } : stable),
		useFrappeAuth: () => ({
			currentUser,
			isLoading: false,
			logout: () => Promise.resolve(undefined),
		}),
		useFrappeFileUpload: () => ({ upload: () => Promise.resolve({ file_url: "" }), loading: false }),
	};
});

const Landing = (await import("./Landing")).default;

/** Every control on the page that offers to start somebody's journey. */
const JOIN_CONTROLS = ["Join us", "Become a volunteer", "Join: Ordinary Member", "Create an account"];

const hrefFor = (name: string) =>
	screen.getAllByRole("link", { name: new RegExp(`^${name}`) })[0].getAttribute("href");

describe("a guest is sent to sign up, not to a page that sends them to sign up", () => {
	beforeEach(() => {
		currentUser = null;
	});

	it("points every join control at the same auth page the header signs in with", () => {
		mount(<Landing />);

		for (const name of JOIN_CONTROLS) {
			const href = hrefFor(name);

			expect(href, name).toMatch(/^\/login\?redirect-to=/);
			// The sign-up panel, not the password form: these people have no
			// account yet.
			expect(href, name).toMatch(/#signup$/);
		}
	});

	it("carries which path was pressed through the round trip", () => {
		mount(<Landing />);

		// `redirect-to` is what Frappe stashes against the new account and the
		// verification link honours. Without it somebody who chose "Become a
		// volunteer" comes back to the front page having lost the choice.
		expect(decodeURIComponent(hrefFor("Become a volunteer") ?? "")).toContain(
			"/join?path=volunteer",
		);
		expect(decodeURIComponent(hrefFor("Join: Ordinary Member") ?? "")).toContain(
			"/join?path=member&type=ordinary-member",
		);
	});
});

describe("somebody already signed in keeps the direct route", () => {
	beforeEach(() => {
		currentUser = "amina@example.com";
	});

	it("opens the wizard rather than an auth page they do not need", () => {
		mount(<Landing />);

		// The header swaps to "Go to dashboard" once signed in, so only the
		// in-page calls to action remain.
		expect(hrefFor("Become a volunteer")).toBe("/join?path=volunteer");
		expect(hrefFor("Join: Ordinary Member")).toBe("/join?path=member&type=ordinary-member");
		expect(hrefFor("Create an account")).toBe("/join");
	});
});

describe("what somebody sees before they have an account", () => {
	beforeEach(() => {
		currentUser = null;
	});

	it("shows each event with its picture, day, place and way in", () => {
		const { container } = mount(<Landing />);

		expect(container.querySelector('img[src="/files/day.jpg"]')).toBeTruthy();
		expect(screen.getByText("Nairobi Hall")).toBeTruthy();
		expect(screen.getByText(/09:00/)).toBeTruthy();
		expect(hrefFor("View event: First aid day")).toBe("/events/1");
	});

	it("shows each membership with its fee and benefits", () => {
		const { container } = mount(<Landing />);

		expect(screen.getByRole("heading", { name: "Ordinary Member" })).toBeTruthy();
		expect(screen.getByText("Take part in your branch")).toBeTruthy();
		expect(screen.getByText(/100/)).toBeTruthy();
		expect(hrefFor("See memberships")).toBe("#membership");
		expect(container.querySelector("#membership")).toBeTruthy();
	});
});

describe("how many volunteers there are", () => {
	const surface = (blocks: Record<string, string>) => ({
		surface: "chrome,landing",
		can_edit: false,
		blocks: Object.fromEntries(
			Object.entries(blocks).map(([key, text]) => [key, { key, label: key, text, href: null, image: null }]),
		),
	});

	beforeEach(() => {
		currentUser = null;
		reads["vmmsx.api.society.figures"] = { volunteers: "3,100+" };
	});

	afterEach(() => {
		delete reads["vmmsx.api.society.figures"];
		delete reads["vmmsx.api.content.surface"];
	});

	it("leads with the society's total and puts the register under it", () => {
		reads["vmmsx.api.content.surface"] = surface({
			"landing.stat1.total": "314,000+",
			"landing.stat1.label": "volunteers",
			"landing.stat1.registered": "registered here",
		});
		mount(<Landing />);

		const total = screen.getByText("314,000+");
		const registered = screen.getByText("3,100+");
		expect(total.compareDocumentPosition(registered) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(screen.getByText("registered here")).toBeTruthy();
	});

	it("leads with the register when no total is stated", () => {
		reads["vmmsx.api.content.surface"] = surface({
			"landing.stat1.label": "volunteers",
			"landing.stat1.registered": "registered here",
		});
		mount(<Landing />);

		expect(screen.getByText("3,100+")).toBeTruthy();
		expect(screen.queryByText("registered here")).toBeNull();
	});
});
