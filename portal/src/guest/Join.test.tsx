import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { API } from "../lib/api";
import { mount } from "../test/harness";
import type {
	ApplicationOptions,
	Declaration,
	GeoLevel,
	GeoNode,
	RedProfile,
} from "../portal/types";

/**
 * The registration wizard, as a member of the public walks it.
 *
 * **What these lock down is the shape of the road, not the styling of it.** The
 * screens somebody is asked to walk through, and what is written on them, are
 * the product here — a step that exists to be dismissed is a step that costs
 * every applicant a page — so the list is asserted rather than left to drift.
 *
 * **And that leaving a step saves, quietly.** Everything typed used to live in a
 * browser tab between one press of "Save draft" and the next, so a closed laptop
 * took six screens of answers with it. It happens on every step change now, and
 * says nothing when it does: an applicant did not ask for the save and is not
 * waiting to hear about it.
 */
const reads = new Map<string, unknown>();
const posted: Array<{ path: string; payload: Record<string, unknown> }> = [];
let currentUser: string | null = "amina@example.com";

/**
 * A stubbed read is a path *and its arguments*.
 *
 * `geo.browse` is the reason. It is one endpoint asked once per rung — the top
 * of the tree with no parent, then the children of whatever was answered — and
 * a stub keyed on the path alone answers every rung with the same single node.
 * The picker takes a rung with one option rather than drawing it, so that stub
 * makes the chain grow a rung deeper on every render, for ever.
 */
function keyFor(path: string, params?: unknown): string {
	const given = (params ?? {}) as Record<string, unknown>;

	return Object.keys(given).length ? `${path}?${JSON.stringify(given)}` : path;
}

vi.mock("frappe-react-sdk", async (importOriginal) => {
	// The SDK ships CommonJS: the real exports hang off `default`, and spreading
	// the namespace would hand back a module with no named exports at all.
	const actual = (await importOriginal()) as { default: Record<string, unknown> };
	const { createContext } = await import("react");

	// `useContext` with no provider mounted returns the context's *default*
	// value, so a context created around the fake call object is how the wizard's
	// writes are captured without a transport.
	const call = {
		post: (path: string, payload: Record<string, unknown>) => {
			posted.push({ path, payload });
			return Promise.resolve({ message: { name: "VAPP-00017" } });
		},
		get: () => Promise.resolve({ message: null }),
		put: () => Promise.resolve({ message: null }),
		delete: () => Promise.resolve({ message: null }),
	};

	const NO_REQUEST = Symbol("no request");
	const answers = new Map<unknown, unknown>();

	const answer = (message: unknown) => {
		if (!answers.has(message)) {
			answers.set(message, {
				data: message === NO_REQUEST ? undefined : { message },
				error: null,
				isLoading: false,
				isValidating: false,
				mutate: () => Promise.resolve(undefined),
			});
		}

		return answers.get(message);
	};

	return {
		...actual.default,
		default: actual.default,
		FrappeContext: createContext({ call }),
		FrappeProvider: ({ children }: { children: React.ReactNode }) => children,
		// One object per answer, not one per render. SWR hands back a stable
		// `data` reference while nothing has changed, and several effects in this
		// wizard are keyed on it — a fresh object every render re-runs them
		// forever, which is a bug in the stub rather than in the screen.
		useFrappeGetCall: (path: string, params?: unknown, swrKey?: string | null) =>
			answer(swrKey === null ? NO_REQUEST : reads.get(keyFor(path, params))),
		useFrappeAuth: () => ({
			currentUser,
			isLoading: false,
			logout: () => Promise.resolve(undefined),
		}),
		useFrappeFileUpload: () => ({ upload: () => Promise.resolve({ file_url: "" }), loading: false }),
	};
});

const Join = (await import("./Join")).default;

const BRANCH: GeoNode = {
	name: "GEO-BRANCH",
	label: "Arusha",
	level: "branch",
	level_name: "Branch",
};

const LEVELS: GeoLevel[] = [{ key: "branch", name: "Branch", order: 1, is_lowest: true }];

const OPTIONS: ApplicationOptions = {
	questions: [],
	skills: [{ key: "first-aid", label: "First aid", description: null }],
	languages: [{ key: "swahili", label: "Swahili", description: null }],
	availability: [{ key: "weekends", label: "Weekends", description: null }],
	motivations: [{ key: "community", label: "Serve my community", description: null }],
	id_types: [
		{
			key: "national-id",
			label: "National ID",
			description: null,
			is_required: false,
			requires_attachment: false,
			minimum_age: null,
		},
	],
	countries: ["Tanzania", "Kenya"],
	residency_types: ["Local", "Abroad"],
	citizenship_statuses: ["Citizen", "Non-citizen", "Refugee", "Migrant", "Other"],
	default_country_of_citizenship: "Tanzania",
	// Empty by default, so the suites about the older road walk exactly the road
	// they always walked. The consent tests below supply their own.
	declarations: [],
	minor_age: null,
	guardian_verification_methods: [],
	relationships: ["Mother", "Father", "Sibling", "Friend", "Other"].map((name) => ({
		key: name,
		label: name,
		description: null,
	})),
};

/** The four a society actually ships, trimmed to two for a readable assertion. */
const DECLARATIONS: Declaration[] = [
	{
		name: "vmms-volunteer-privacy",
		title: "How we will use your information",
		version: "1",
		source: "Text",
		body: "<p>We record what you tell us so we can consider your application.</p>",
		external_url: null,
		declaration_version: "vmms-volunteer-privacy-1",
		is_required: true,
	},
	{
		name: "vmms-volunteer-accuracy",
		title: "Your declaration",
		version: "3",
		source: "Text",
		body: "<p>Everything here is true to the best of your knowledge.</p>",
		external_url: null,
		declaration_version: "vmms-volunteer-accuracy-3",
		is_required: true,
	},
];

/** The other way a society publishes a policy: on its own website. */
const LINKED_DECLARATION: Declaration[] = [
	{
		name: "vmms-volunteer-privacy",
		title: "Our privacy notice",
		version: "4",
		source: "Link",
		body: null,
		external_url: "https://example.redcross.org/privacy",
		declaration_version: "vmms-volunteer-privacy-4",
		is_required: true,
	},
];

const PROFILE: Partial<RedProfile> = {
	email: "amina@example.com",
	first_name: "Amina",
	last_name: "Otieno",
	date_of_birth: "1998-04-02",
	profile_photo: "/files/amina-profile.jpg",
	country_of_citizenship: "Tanzania",
	citizenship_status: "Citizen",
	// Answered, so every walk below gets off the first step. The requirement
	// itself has its own suite — see "the disability question" — and this is a
	// person who has already been asked rather than a way around the rule.
	disability_status: "Prefer not to say",
};

beforeEach(() => {
	reads.clear();
	posted.length = 0;
	currentUser = "amina@example.com";

	reads.set(API.myProfile, PROFILE);
	reads.set(API.myOpenRegistrations, { volunteer: null, member: null });
	reads.set(API.membershipTypes, {
		types: [{
			known: true,
			membership_type: "annual",
			membership_type_name: "Annual",
			description: null,
			amount: 0,
			currency: "KES",
			free: true,
			is_lifetime: false,
			duration_days: 365,
			requires_approver: false,
			benefits: [],
		}],
		questions: [],
		declarations: [],
		payment_methods: [],
	});
	reads.set(API.identityOptions, {
		genders: ["Female", "Male"],
		// Core's `Disability` register, two rows deep enough to tell a filtered
		// pick from a lucky first hit. `description` is the disability's type,
		// which is what the picker shows underneath each row.
		disabilities: [
			{ key: "Deafness", label: "Deafness", description: "Hearing" },
			{ key: "Low vision", label: "Low vision", description: "Vision" },
		],
		// The four registers the background step draws. The two name-only ones
		// come back as bare strings because the doctypes behind them have no
		// fields — the docname is the value.
		professions: ["Professional", "Student"],
		licence_types: ["Nursing"],
		education_levels: [
			{ key: "secondary", label: "Secondary", description: null },
			{ key: "diploma", label: "Diploma", description: null },
		],
		driving_licence_classes: [
			{ key: "light_vehicle", label: "Light vehicle", description: "Cars and small vans." },
		],
	});
	reads.set(API.applicationOptions, OPTIONS);
	reads.set(API.volunteerGeoLevels, { levels: ["branch"], unconstrained: false });
	reads.set(API.geoLadder, { levels: LEVELS });
	// One node at the only rung: a choice between one thing is not a choice, so
	// the picker takes it and the branch is answered without anybody clicking.
	reads.set(API.geoBrowse, { nodes: [BRANCH] });
	// And nothing underneath it — this society's ladder ends at the branch.
	reads.set(keyFor(API.geoBrowse, { parent: BRANCH.name }), { nodes: [] });
});

function open() {
	return mount(<Join />, { route: "/join?path=volunteer" });
}

function openAsGuest(route: string) {
	currentUser = "Guest";
	window.history.replaceState({}, "", route);
	return mount(<Join />, { route });
}

/**
 * Wait for the first screen to be drawn.
 *
 * By its heading, because "Personal Info" is also the name of the rung in the rail
 * beside it — the same words twice on purpose, and only one of them is the page.
 */
function onTheIdentityStep() {
	return screen.findByRole("heading", { name: "Personal Info" });
}

/**
 * Answer one of the first step's two grouped questions.
 *
 * Citizenship and disability are `<fieldset>`s of radios rather than selects,
 * so the question is the group's accessible name and the answer is the radio's
 * — which is also the pair a screen reader reads out. Scoping through the group
 * is what keeps a "Yes" meant for one question off the other one.
 */
function answer(question: RegExp, option: string) {
	fireEvent.click(
		within(screen.getByRole("group", { name: question })).getByRole("radio", { name: option }),
	);
}

/** Press Continue, and let the autosave it triggers settle. */
async function goOn() {
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	});
}

/**
 * Is Continue holding this step, as far as anybody looking at it can tell?
 *
 * `aria-disabled`, not `disabled`: the button is greyed but deliberately still
 * pressable, because the press is what takes somebody to the field that is
 * missing. See the `held` prop on `Button`.
 */
function held(): boolean {
	return screen.getByRole("button", { name: "Continue" }).getAttribute("aria-disabled") === "true";
}

describe("the guest registration hand-off", () => {
	const replace = vi.fn();
	const real = window.location;

	beforeEach(() => {
		replace.mockClear();
		Object.defineProperty(window, "location", {
			configurable: true,
			value: { pathname: "/home/join", search: "", hash: "", href: real.href, origin: real.origin, replace },
		});
	});

	afterEach(() => {
		Object.defineProperty(window, "location", { configurable: true, value: real });
	});

	it("sends a declared path straight to sign-up, and remembers it", () => {
		window.location.search = "?path=member&type=annual";
		openAsGuest("/join?path=member&type=annual");

		expect(replace).toHaveBeenCalledWith(
			"/login?redirect-to=%2Fhome%2Fjoin%3Fpath%3Dmember%26type%3Dannual#signup",
		);
		expect(screen.queryByText("Sign in to continue")).toBeNull();
	});

	it("asks for a path before handing a bare entry to sign-up", async () => {
		openAsGuest("/join");

		expect(screen.getByRole("heading", { name: "How would you like to join?" })).toBeTruthy();
		expect(replace).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("radio", { name: /Volunteer/ }));

		await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
	});
});

describe("membership payment choice", () => {
	beforeEach(() => {
		reads.set(API.membershipTypes, {
			types: [{
				known: true,
				membership_type: "annual",
				membership_type_name: "Annual",
				description: null,
				amount: 1000,
				currency: "KES",
				free: false,
				is_lifetime: false,
				duration_days: 365,
				requires_approver: false,
				benefits: [],
			}],
			questions: [],
			declarations: [],
			payment_methods: [
				{ gateway: "Manual", label: "Pay at a branch office", instructions: "", in_person: true },
				{
					gateway: "Mpesa Daraja",
					label: "M-Pesa",
					instructions: "",
					in_person: false,
					by_phone: true,
					logo: "/assets/vmmsx/images/payments/mpesa.png",
				},
			],
		});
	});

	/** Details first: payment is the last thing asked before the review. */
	async function toPayment() {
		await onTheIdentityStep();
		expect(screen.queryByLabelText(/pay from/)).toBeNull();
		for (let press = 0; press < 6 && !screen.queryByRole("heading", { name: "Payment method" }); press += 1) await goOn();
		await screen.findByRole("heading", { name: "Payment method" });
	}

	it("says why a type chosen on the way in is not open to them, and offers the others", async () => {
		const offered = reads.get(API.membershipTypes) as { types: Array<Record<string, unknown>> };
		const [annual] = offered.types;
		const aged = { ...annual, requires_age_requirement: true };
		reads.set(API.membershipTypes, {
			...offered,
			types: [
				{ ...aged, membership_type_name: "Youth", lower_age_limit: 7, upper_age_limit: 17 },
				{ ...aged, membership_type: "adult", membership_type_name: "Adult", lower_age_limit: 18, upper_age_limit: 150 },
			],
		});
		mount(<Join />, { route: "/join?path=member&type=annual" });
		await onTheIdentityStep();
		await goOn();

		const popup = await screen.findByRole("dialog", { name: "Youth is not open to you" });
		fireEvent.click(within(popup).getByRole("button", { name: "Choose another type" }));
		expect(screen.getByRole("heading", { name: "Membership type" })).toBeTruthy();
		expect(held()).toBe(true);

		fireEvent.click(screen.getAllByRole("radio").find((row) => row.textContent?.includes("Adult"))!);
		expect(screen.getByRole("heading", { name: "Membership type" })).toBeTruthy();
		expect(held()).toBe(false);
	});

	it("takes a selected paid plan to an explicit payment choice, after the details", async () => {
		mount(<Join />, { route: "/join?path=member&type=annual" });

		await toPayment();
		expect(screen.getByText("KES 1,000")).toBeTruthy();
		expect(screen.getByRole("radio", { name: /M-Pesa/ }).getAttribute("aria-checked")).toBe("false");
		expect(screen.getByRole("radio", { name: /Pay at a branch office/ }).getAttribute("aria-checked")).toBe("false");
		expect(held()).toBe(true);

		fireEvent.click(screen.getByRole("radio", { name: /M-Pesa/ }));
		expect(held()).toBe(false);
		await goOn();
		expect(await screen.findByRole("heading", { name: "Review & Submit" })).toBeTruthy();
	});

	it("shows a society's only method as the way to pay, in plain words", async () => {
		reads.set(API.membershipTypes, {
			...(reads.get(API.membershipTypes) as Record<string, unknown>),
			payment_methods: [
				{
					gateway: "Mpesa Daraja",
					label: "M-Pesa",
					instructions: "",
					in_person: false,
					by_phone: true,
					logo: "/assets/vmmsx/images/payments/mpesa.png",
				},
			],
		});
		mount(<Join />, { route: "/join?path=member&type=annual" });

		await toPayment();
		expect(screen.getByText("Pay with M-Pesa")).toBeTruthy();
		expect(screen.queryByRole("radio", { name: /M-Pesa/ })).toBeNull();
		expect(screen.getByRole("img", { name: "M-Pesa" }).getAttribute("src")).toBe("/assets/vmmsx/images/payments/mpesa.png");
		expect(screen.getByText("You will get a payment request on your phone. Enter your PIN to pay.")).toBeTruthy();
		expect(screen.queryByText(/Daraja|STK Push|B2C/)).toBeNull();
		expect(screen.getByLabelText("Phone number to pay from")).toBeTruthy();
	});
});

describe("the road a volunteer walks", () => {
	it("asks where they would volunteer, not where they would serve", async () => {
		open();

		expect(await screen.findByText("Branch / County")).toBeTruthy();
		expect(screen.queryByText("Where you'd serve")).toBeNull();
	});

	/**
	 * A step is a heading and the controls under it, and nothing in between.
	 *
	 * Every screen used to carry a line of explanation beneath its title, and
	 * every one of them described the controls already on the page — "Answer each
	 * field in turn, the one below narrows to what sits inside your answer" over
	 * three selects that do exactly that.
	 */
	it("puts no line of explanation under a step's heading", async () => {
		open();

		await onTheIdentityStep();
		await goOn();

		expect(await screen.findByRole("heading", { name: "Branch / County" })).toBeTruthy();
		expect(screen.queryByText(/narrows to what sits inside your answer/)).toBeNull();
		expect(screen.queryByText(/reviewed by the people responsible/)).toBeNull();
		expect(screen.queryByText("The branch or area you want to volunteer with.")).toBeNull();
	});

	it("keeps citizenship in the personal-details step and never asks where they live", async () => {
		open();

		await onTheIdentityStep();
		expect(screen.getByRole("heading", { name: "Citizenship" })).toBeTruthy();
		expect(screen.queryByText("Where you live")).toBeNull();
		expect(screen.queryByText("Citizenship and where you live")).toBeNull();
	});

	it("asks nationality on the page about the person", async () => {
		open();

		await onTheIdentityStep();
		expect(screen.getByText(/are you a citizen of/i)).toBeTruthy();
	});

	it("starts citizenship unanswered and reveals the concept's conditional details", async () => {
		reads.set(API.myProfile, {
			...PROFILE,
			country_of_citizenship: null,
			citizenship_status: null,
		});
		open();
		await onTheIdentityStep();

		const citizen = screen.getByRole("group", { name: /^Are you a citizen of/ });
		expect(
			within(citizen)
				.getAllByRole("radio")
				.every((radio) => !(radio as HTMLInputElement).checked),
		).toBe(true);
		expect(screen.queryByLabelText(/^Country of citizenship/)).toBeNull();

		answer(/^Are you a citizen of/, "No");
		expect(screen.getByLabelText(/^Country of citizenship/)).toBeTruthy();
		expect(screen.getByLabelText(/^Citizenship status in/)).toBeTruthy();
	});

	it("does not explain to somebody what their own profile is", async () => {
		open();

		await onTheIdentityStep();
		expect(screen.queryByText(/These are the details the Society holds for you/)).toBeNull();
	});

	it("shows the signed-in email before a Red Profile exists", async () => {
		reads.set(API.myProfile, null);
		open();

		await onTheIdentityStep();
		expect(screen.getByText("amina@example.com")).toBeTruthy();
		expect(screen.queryByText("Taken from your account")).toBeNull();
	});

	it("opens with the name on the account when the society has no record yet", async () => {
		// Frappe's sign-up puts the whole typed name into one field, so this is
		// what a person who created an account five minutes ago actually has.
		reads.set(API.myProfile, null);
		reads.set(API.myAccount, {
			email: "amina@example.com",
			full_name: "Amina Hassan",
			first_name: "Amina",
			last_name: "Hassan",
		});
		open();

		await onTheIdentityStep();
		expect((screen.getByLabelText(/^First name/) as HTMLInputElement).value).toBe("Amina");
		expect((screen.getByLabelText(/^Last name/) as HTMLInputElement).value).toBe("Hassan");
	});

	it("leaves the society's own record alone, whatever the account is called", async () => {
		// A person who corrected the spelling of their name on their profile must
		// not have the sign-up form's version put back over it. Deliberately
		// different in both halves from `PROFILE`, so either one being taken from
		// the account shows up here.
		reads.set(API.myAccount, {
			email: "amina@example.com",
			full_name: "Aminata Hassan",
			first_name: "Aminata",
			last_name: "Hassan",
		});
		open();

		await onTheIdentityStep();
		expect((screen.getByLabelText(/^First name/) as HTMLInputElement).value).toBe(
			PROFILE.first_name,
		);
		expect((screen.getByLabelText(/^Last name/) as HTMLInputElement).value).toBe(
			PROFILE.last_name,
		);
	});

	it("does not put the account's name back over a correction", async () => {
		reads.set(API.myProfile, null);
		reads.set(API.myAccount, {
			email: "amina@example.com",
			full_name: "Amina Hassan",
			first_name: "Amina",
			last_name: "Hassan",
		});
		open();

		await onTheIdentityStep();
		fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: "Aminata" } });

		expect((screen.getByLabelText(/^First name/) as HTMLInputElement).value).toBe("Aminata");
	});

	it("requires a profile photograph before a volunteer can continue", async () => {
		reads.set(API.myProfile, { ...PROFILE, profile_photo: null });
		open();

		await onTheIdentityStep();
		expect(screen.getByText("Required · shown on your volunteer card")).toBeTruthy();
		await goOn();
		expect(screen.getByRole("heading", { name: "Personal Info" })).toBeTruthy();
	});
});

describe("leaving a step", () => {
	/**
	 * Walk as far as the first step that *can* be saved.
	 *
	 * A draft is a person and a branch, so nothing is written while the branch
	 * is still unanswered — leaving the identity screen saves nothing, and
	 * leaving the one after it saves everything answered so far.
	 */
	async function reachTheFirstSavableStep() {
		open();
		await onTheIdentityStep();
		await goOn();
	}

	it("writes nothing until there is enough answered to be a draft", async () => {
		await reachTheFirstSavableStep();

		expect(posted).toEqual([]);
	});

	it("saves the draft without being asked to", async () => {
		await reachTheFirstSavableStep();
		await goOn();

		await waitFor(() => expect(posted.length).toBe(1));
		expect(posted[0].path).toBe(API.saveMyVolunteerDraft);
		expect(posted[0].payload.geo_node).toBe(BRANCH.name);
	});

	it("saves the current step before exiting", async () => {
		await reachTheFirstSavableStep();
		expect(posted).toEqual([]);
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save & exit" })));
		expect(posted.at(-1)?.path).toBe(API.saveMyVolunteerDraft);
		expect(posted.at(-1)?.payload.geo_node).toBe(BRANCH.name);
	});

	it("says nothing about having done it", async () => {
		await reachTheFirstSavableStep();
		await goOn();

		await waitFor(() => expect(posted.length).toBe(1));
		expect(screen.queryByText("Draft saved")).toBeNull();
	});

	it("never shows the applicant a document reference", async () => {
		await reachTheFirstSavableStep();
		await goOn();

		await waitFor(() => expect(posted.length).toBe(1));
		expect(screen.queryByText(/VAPP-00017/)).toBeNull();
		expect(screen.queryByText(/sign out and continue later/)).toBeNull();
	});

	it("infers where they live from where they would volunteer", async () => {
		await reachTheFirstSavableStep();
		await goOn();

		await waitFor(() => expect(posted.length).toBe(1));
		expect(posted[0].payload.residency_type).toBe("Local");
		expect(posted[0].payload.home_geo_node).toBe(BRANCH.name);
	});

	it("leaves a recorded residence abroad alone rather than rewriting it", async () => {
		reads.set(API.myProfile, {
			...PROFILE,
			residency_type: "Abroad",
			country_of_residence: "Kenya",
			residence_address: "12 Kimathi Street, Nairobi",
		});

		await reachTheFirstSavableStep();
		await goOn();

		await waitFor(() => expect(posted.length).toBe(1));
		expect(posted[0].payload.residency_type).toBe("Abroad");
		expect(posted[0].payload.country_of_residence).toBe("Kenya");
		expect(posted[0].payload.residence_address).toBe("12 Kimathi Street, Nairobi");
		expect(posted[0].payload).not.toHaveProperty("home_geo_node");
	});

	it("leaves a recorded home area alone, even applying to another branch", async () => {
		reads.set(API.myProfile, {
			...PROFILE,
			residency_type: "Local",
			home_geo_node: "GEO-ELSEWHERE",
		});
		reads.set(keyFor(API.geoChain, { node: "GEO-ELSEWHERE" }), { chain: [] });

		await reachTheFirstSavableStep();
		await goOn();

		await waitFor(() => expect(posted.length).toBe(1));
		expect(posted[0].payload.home_geo_node).toBe("GEO-ELSEWHERE");
	});
});


/**
 * The two screens Phase 1 added, and the one it deliberately does not draw.
 *
 * The consent step is built from records, so what is asserted is the *shape* — a
 * box per declaration, the society's own words on the page, the version beside
 * them because that is what gets stored — and never wording this file could have
 * written down itself.
 */

/**
 * A profile carrying an identification, so the walk can get past that step.
 *
 * The suites above stop two screens in and never need one. Anything reaching the
 * later steps does, because `complete("identification")` wants a type and a
 * number and the wizard prefills both from the profile.
 */
const IDENTIFIED: Partial<RedProfile> = {
	...PROFILE,
	identifications: [
		{
			id_type: "national-id",
			id_number: "TZ-12345678",
			attachment: null,
			is_primary: true,
		},
	],
};

/** A profile whose date of birth makes them a child under any age of majority. */
const YOUNG: Partial<RedProfile> = { ...IDENTIFIED, date_of_birth: "2014-01-01" };

/** Walk forward until a named step is drawn, pressing Continue as it goes. */
async function walkTo(heading: string, onEachStep: () => void = () => undefined) {
	open();
	await onTheIdentityStep();

	for (let press = 0; press < 8; press += 1) {
		if (screen.queryByRole("heading", { name: heading })) return;
		onEachStep();

		if (screen.queryByRole("heading", { name: "Additional Info" })) {
			for (const [picker, choice] of [
				["Skills", "First aid"],
				["Languages", "Swahili"],
				["Motivation", "Serve my community"],
			]) {
				fireEvent.focus(screen.getByRole("combobox", { name: picker }));
				fireEvent.click(screen.getByRole("option", { name: choice }));
			}
		}
		// Education and the emergency contact are required to submit, so a walk
		// past either gives one.
		if (screen.queryByRole("heading", { name: "Education and experience" })) fillEducation();
		if (screen.queryByRole("heading", { name: "Emergency contact" })) fillFirstContact();
		await goOn();
	}

	await screen.findByRole("heading", { name: heading });
}

/** One education entry, institution and level, typed into the first row. */
function fillEducation() {
	const place = screen.getAllByLabelText(/^Institution/)[0] as HTMLInputElement;
	if (!place.value) fireEvent.change(place, { target: { value: "Kibera Secondary" } });
	fireEvent.change(screen.getAllByLabelText(/^Level/)[0], { target: { value: "secondary" } });
}

/** One complete emergency contact, typed into the first contact's fields. */
function fillFirstContact() {
	fireEvent.change(screen.getAllByLabelText(/^Full name/)[0], { target: { value: "Mercy Otieno" } });
	fireEvent.change(screen.getAllByLabelText(/^Relationship(?! to applicant)/)[0], {
		target: { value: "Sibling" },
	});
	fireEvent.change(screen.getAllByLabelText(/^Phone number/)[0], {
		target: { value: "+255700000001" },
	});
}

describe("what a volunteer agrees to", () => {
	beforeEach(() => {
		reads.set(API.myProfile, IDENTIFIED);
	});

	it("draws no consent step for a society that has written no declarations", async () => {
		open();
		await onTheIdentityStep();

		expect(screen.queryByText("What you agree to")).toBeNull();
	});

	it("gives each declaration its own box, its own words and its own version", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, declarations: DECLARATIONS });

		await walkTo("Declarations and consent");

		expect(screen.getByText("How we will use your information")).toBeTruthy();
		expect(screen.getByText("Your declaration")).toBeTruthy();
		expect(
			screen.getByText("We record what you tell us so we can consider your application."),
		).toBeTruthy();
		expect(screen.getByText("Version 1")).toBeTruthy();
		expect(screen.getByText("Version 3")).toBeTruthy();
		expect(screen.getAllByRole("checkbox", { name: /I have read and agree/ })).toHaveLength(
			2,
		);
	});

	it("will not go on until every required box is ticked", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, declarations: DECLARATIONS });

		await walkTo("Declarations and consent");

		const boxes = screen.getAllByRole("checkbox", { name: /I have read and agree/ });

		expect(held()).toBe(true);

		fireEvent.click(boxes[0]);
		expect(held()).toBe(true);

		fireEvent.click(boxes[1]);
		expect(held()).toBe(false);
	});

	it("links out to a policy the society publishes on its own website", async () => {
		// A national society whose legal team owns the privacy page will not keep
		// a second copy here. The form sends people to the page rather than
		// reprinting words it does not have.
		reads.set(API.applicationOptions, { ...OPTIONS, declarations: LINKED_DECLARATION });

		await walkTo("Declarations and consent");

		const link = screen.getByRole("link", { name: /Read our privacy notice/ });

		expect(link.getAttribute("href")).toBe("https://example.redcross.org/privacy");
		expect(link.getAttribute("target")).toBe("_blank");
		expect(screen.getByText("Version 4")).toBeTruthy();
		expect(
			screen.getAllByRole("checkbox", { name: /I have read and agree/ }),
		).toHaveLength(1);
	});

	it("sends the keys of what was ticked, not the text of it", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, declarations: DECLARATIONS });

		await walkTo("Declarations and consent");

		for (const box of screen.getAllByRole("checkbox", { name: /I have read and agree/ })) {
			fireEvent.click(box);
		}

		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		expect(posted[posted.length - 1].payload.declarations_accepted).toEqual([
			"vmms-volunteer-privacy",
			"vmms-volunteer-accuracy",
		]);
	});
});

describe("who to call, and who says a minor may volunteer", () => {
	beforeEach(() => {
		reads.set(API.myProfile, IDENTIFIED);
	});

	it("asks for somebody to call, and holds the step until one is given", async () => {
		await walkTo("Emergency contact");

		expect(screen.getByLabelText(/^Full name/)).toBeTruthy();
		// Required to submit, the same as `assert_ready` on the server.
		expect(held()).toBe(true);

		fillFirstContact();

		expect(held()).toBe(false);
	});

	it("offers the relationship as a choice from the society's list", async () => {
		await walkTo("Emergency contact");

		const relationship = screen.getByLabelText(/^Relationship(?! to applicant)/);
		const offered = Array.from(relationship.querySelectorAll("option")).map((option) => option.value);

		expect(relationship.tagName).toBe("SELECT");
		expect(offered).toEqual(["", "Mother", "Father", "Sibling", "Friend", "Other"]);
	});

	it("holds the step when the only contact may not be called", async () => {
		await walkTo("Emergency contact");

		fillFirstContact();
		fireEvent.click(screen.getByLabelText(/Permission to contact in an emergency/));

		expect(held()).toBe(true);
	});

	it("refuses a contact that is missing any of the three the record insists on", async () => {
		await walkTo("Emergency contact");

		fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Mercy" } });

		expect(held()).toBe(true);

		fireEvent.change(screen.getByLabelText(/^Phone number/), {
			target: { value: "+255700000001" },
		});

		// A name and a number are not a contact. `VMMS Emergency Contact` marks
		// the relationship mandatory too, and a row without it is refused by the
		// framework on the next autosave — so the step holds here rather than
		// letting somebody meet that refusal.
		expect(held()).toBe(true);

		fireEvent.change(screen.getByLabelText(/^Relationship(?! to applicant)/), { target: { value: "Sibling" } });

		expect(held()).toBe(false);
	});

	it("will not go on with the contact left blank", async () => {
		await walkTo("Emergency contact");
		await goOn();

		expect(screen.getByRole("heading", { name: "Emergency contact" })).toBeTruthy();
	});

	it("says nothing about a guardian for a society with no age of majority", async () => {
		reads.set(API.myProfile, YOUNG);

		await walkTo("Emergency contact");

		expect(screen.queryByText("Parent or guardian consent")).toBeNull();
	});

	it("asks for a guardian once the date of birth makes them a minor", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, minor_age: 18 });
		reads.set(API.myProfile, YOUNG);

		await walkTo("Emergency contact");

		expect(screen.getByText("Parent or guardian consent")).toBeTruthy();
		expect(screen.getByText(/Applicants under 18 require consent/)).toBeTruthy();
	});

	it("does not ask an adult for one", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, minor_age: 18 });

		await walkTo("Emergency contact");

		expect(screen.queryByText("Parent or guardian consent")).toBeNull();
	});

	it("copies the emergency contact across without merging the two records", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, minor_age: 18 });
		reads.set(API.myProfile, YOUNG);

		await walkTo("Emergency contact");

		fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Grace Otieno" } });
		fireEvent.change(screen.getByLabelText(/^Relationship(?! to applicant)/), { target: { value: "Mother" } });
		fireEvent.change(screen.getByLabelText(/^Phone number/), {
			target: { value: "+255700000002" },
		});

		fireEvent.click(screen.getByRole("button", { name: "Copy emergency contact details" }));

		expect(
			(screen.getByLabelText(/^Parent or guardian's name/) as HTMLInputElement).value,
		).toBe("Grace Otieno");
		expect((screen.getByLabelText(/^Relationship to applicant/) as HTMLInputElement).value).toBe(
			"Mother",
		);

		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		const payload = posted[posted.length - 1].payload as Record<string, unknown[]>;

		// Two records carrying the same person, never one record doing both jobs.
		expect(payload.emergency_contacts).toHaveLength(1);
		expect(payload.guardian_consents).toHaveLength(1);
	});

	it("never sends the reviewer's verification, whatever the form holds", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, minor_age: 18 });
		reads.set(API.myProfile, YOUNG);

		await walkTo("Emergency contact");

		fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Grace" } });
		fireEvent.change(screen.getByLabelText(/^Relationship(?! to applicant)/), { target: { value: "Mother" } });
		fireEvent.change(screen.getByLabelText(/^Phone number/), {
			target: { value: "+255700000002" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Copy emergency contact details" }));

		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		const payload = posted[posted.length - 1].payload as Record<
			string,
			Array<Record<string, unknown>>
		>;

		expect(payload.guardian_consents[0]).not.toHaveProperty("is_verified");
		expect(payload.guardian_consents[0]).not.toHaveProperty("verified_by");
	});

	it("sends no guardian at all for an adult, whatever was typed", async () => {
		reads.set(API.applicationOptions, { ...OPTIONS, minor_age: 18 });

		await walkTo("Emergency contact");
		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		expect(posted[posted.length - 1].payload.guardian_consents).toEqual([]);
	});
});

/**
 * More than one of the things a person actually has more than one of.
 *
 * `Red Profile` has always held a *table* of identifications and `VMMS
 * Emergency Contact` has always been a table, but this form asked for exactly
 * one of each — so a society that marks two document types required could not
 * be satisfied by the form that asks, and a household with two numbers worth
 * holding lost one of them at the door.
 */
describe("more than one of a thing", () => {
	beforeEach(() => {
		reads.set(API.myProfile, IDENTIFIED);
		reads.set(API.applicationOptions, {
			...OPTIONS,
			id_types: [
				...OPTIONS.id_types,
				{
					key: "passport",
					label: "Passport",
					description: null,
					is_required: false,
					requires_attachment: false,
					minimum_age: null,
				},
			],
		});
	});

	it("sends every identification, not only the first", async () => {
		await walkTo("Documents");

		fireEvent.click(screen.getByRole("button", { name: "Add another document" }));

		fireEvent.change(screen.getByLabelText("Another ID type"), {
			target: { value: "passport" },
		});
		// A regex, not the exact string: `Field` renders the required marker
		// inside the label, so the first row's accessible name carries a
		// trailing asterisk and the second's does not.
		const numbers = screen.getAllByLabelText(/^ID number/);
		fireEvent.change(numbers[1], { target: { value: "TZ-PASS-99" } });

		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		expect(posted[posted.length - 1].payload.identifications).toEqual([
			{ id_type: "national-id", id_number: "TZ-12345678" },
			{ id_type: "passport", id_number: "TZ-PASS-99" },
		]);
	});

	it("does not offer a kind of document that is already listed", async () => {
		await walkTo("Documents");

		fireEvent.click(screen.getByRole("button", { name: "Add another document" }));

		const second = screen.getByLabelText("Another ID type") as HTMLSelectElement;
		const offered = Array.from(second.options).map((option) => option.value);

		expect(offered).toContain("passport");
		expect(offered).not.toContain("national-id");
	});

	it("sends every emergency contact somebody filled in", async () => {
		await walkTo("Emergency contact");

		fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Grace" } });
		fireEvent.change(screen.getByLabelText(/^Relationship(?! to applicant)/), { target: { value: "Mother" } });
		fireEvent.change(screen.getByLabelText(/^Phone number/), {
			target: { value: "+255700000002" },
		});

		fireEvent.click(screen.getByRole("button", { name: "Add another contact" }));

		fireEvent.change(screen.getAllByLabelText(/^Full name/)[1], { target: { value: "Juma" } });
		fireEvent.change(screen.getAllByLabelText(/^Relationship(?! to applicant)/)[1], {
			target: { value: "Sibling" },
		});
		fireEvent.change(screen.getAllByLabelText(/^Phone number/)[1], {
			target: { value: "+255700000003" },
		});

		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		const contacts = posted[posted.length - 1].payload.emergency_contacts as Array<
			Record<string, unknown>
		>;

		expect(contacts.map((row) => row.contact_name)).toEqual(["Grace", "Juma"]);
	});

	it("drops a spare blank contact rather than storing a nameless one", async () => {
		await walkTo("Emergency contact");

		fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Grace" } });
		fireEvent.change(screen.getByLabelText(/^Relationship(?! to applicant)/), { target: { value: "Mother" } });
		fireEvent.change(screen.getByLabelText(/^Phone number/), {
			target: { value: "+255700000002" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Add another contact" }));

		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		expect(
			(posted[posted.length - 1].payload.emergency_contacts as unknown[]).length,
		).toBe(1);
	});
});

/**
 * The disability question, which is required to be *answered* and not to be
 * answered a particular way.
 *
 * "Prefer not to say" satisfies it. That is the whole design: a society running
 * an inclusive programme has to know what adjustments to offer, and the way to
 * ask without coercing anybody is to make answering required and disclosure
 * optional.
 */
describe("the disability question", () => {
	beforeEach(() => {
		reads.set(API.myProfile, { ...PROFILE, disability_status: null });
	});

	it("will not leave the first step until it has an answer", async () => {
		open();
		await onTheIdentityStep();

		await goOn();

		// Still here: the step did not advance.
		expect(screen.getByRole("heading", { name: "Personal Info" })).toBeTruthy();

		answer(/^Are you a person with disability\?/, "Prefer not to say");

		await goOn();

		expect(screen.queryByRole("heading", { name: "Personal Info" })).toBeNull();
	});

	it("asks the type only of somebody who said yes, and never what support would help", async () => {
		open();
		await onTheIdentityStep();

		expect(screen.queryByRole("combobox", { name: /^Disability type/ })).toBeNull();

		answer(/^Are you a person with disability\?/, "Yes");

		expect(screen.getByRole("combobox", { name: /^Disability type/ })).toBeTruthy();
		expect(screen.queryByLabelText("What support would be helpful?")).toBeNull();
	});

	it("sends the answer to the profile, not to the application", async () => {
		reads.set(API.myProfile, { ...IDENTIFIED, disability_status: null });

		open();
		await onTheIdentityStep();

		answer(/^Are you a person with disability\?/, "Yes");
		fireEvent.focus(screen.getByRole("combobox", { name: /^Disability type/ }));
		fireEvent.click(screen.getByRole("option", { name: /Deafness/ }));

		// Nothing is written until there is enough answered to be a draft, which
		// is a name *and a branch* — so this walks past the placement step rather
		// than asserting on the step that asked the question.
		await goOn();
		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		expect(posted[posted.length - 1].payload.disability_status).toBe("Yes");
		expect(posted[posted.length - 1].payload.disabilities).toEqual(["Deafness"]);
		// Not asked here, so not sent: what the profile holds is left alone.
		expect(posted[posted.length - 1].payload).not.toHaveProperty("disability_needs");
	});

	it("is not asked of a member, who is never sent anywhere", async () => {
		mount(<Join />, { route: "/join?path=member&type=annual" });
		await onTheIdentityStep();

		expect(screen.queryByRole("group", { name: /^Are you a person with disability\?/ })).toBeNull();
	});
});

describe("the required volunteer details", () => {
	it("requires skills, languages and motivation and does not ask availability", async () => {
		reads.set(API.myProfile, IDENTIFIED);
		await walkTo("Additional Info");

		expect(screen.queryByRole("combobox", { name: "Availability" })).toBeNull();
		await goOn();
		expect(screen.getByRole("heading", { name: "Additional Info" })).toBeTruthy();

		for (const [picker, choice] of [
			["Skills", "First aid"],
			["Languages", "Swahili"],
			["Motivation", "Serve my community"],
		]) {
			fireEvent.focus(screen.getByRole("combobox", { name: picker }));
			fireEvent.click(screen.getByRole("option", { name: choice }));
		}

		await goOn();
		expect(screen.queryByRole("heading", { name: "Additional Info" })).toBeNull();
	});
});

/**
 * The optional step: what somebody has already done.
 *
 * Seven person facts that used to be one free-text box. The thing every test
 * here is really guarding is that the step stayed *optional*: it sits between
 * two required steps, it has six tables on it, and the easy mistake would be for
 * one of them to start gating the wizard.
 */
describe("what you have already done", () => {
	beforeEach(() => {
		reads.set(API.myProfile, IDENTIFIED);
	});

	const onTheStep = () => walkTo("Education and experience");

	it("is drawn for a volunteer, between what they can do and who to call", async () => {
		await onTheStep();

		expect(screen.getByRole("heading", { name: "Education and experience" })).toBeTruthy();
	});

	it("is not drawn for a member, who is taking out a subscription", async () => {
		mount(<Join />, { route: "/join?path=member&type=annual" });
		await onTheIdentityStep();

		// Walked to the end rather than a fixed number of presses: the last step
		// says Submit, not Continue, and pressing past it would be a registration.
		while (screen.queryByRole("button", { name: "Continue" })) {
			expect(screen.queryByRole("heading", { name: "Education and experience" })).toBeNull();
			await goOn();
		}
	});

	it("holds the step until one education entry has its institution and level", async () => {
		await onTheStep();

		await goOn();
		expect(screen.getByRole("heading", { name: "Education and experience" })).toBeTruthy();

		fireEvent.change(screen.getByLabelText(/^Institution/), { target: { value: "Kibera Secondary" } });
		await goOn();
		expect(screen.getByRole("heading", { name: "Education and experience" })).toBeTruthy();

		fireEvent.change(screen.getByLabelText(/^Level/), { target: { value: "secondary" } });
		await goOn();

		// Gone, with the other five tables left empty: only education is required.
		expect(screen.queryByRole("heading", { name: "Education and experience" })).toBeNull();
	});

	it("opens one education row and will not stack another blank one", async () => {
		await onTheStep();

		const add = screen.getByRole("button", { name: "Add another education record" });

		// One row is already drawn, and its add-another button refuses until it says
		// something — otherwise a mis-click leaves blanks the server drops.
		expect(screen.getByLabelText(/^Institution/)).toBeTruthy();
		expect((add as HTMLButtonElement).disabled).toBe(true);

		fireEvent.change(screen.getByLabelText(/^Institution/), {
			target: { value: "Kibera Secondary" },
		});

		expect((add as HTMLButtonElement).disabled).toBe(false);
	});

	it("sends what was filled in, and nothing that was not", async () => {
		await onTheStep();

		fireEvent.change(screen.getByLabelText(/^Institution/), {
			target: { value: "Kibera Secondary" },
		});
		fireEvent.change(screen.getByLabelText(/^Qualification or certification/), {
			target: { value: "KCSE" },
		});
		fireEvent.change(screen.getByLabelText(/^Level/), { target: { value: "secondary" } });

		fireEvent.click(screen.getByRole("button", { name: "Add a referee" }));
		fireEvent.change(screen.getByLabelText(/^Name/), {
			target: { value: "Grace Wanjiru" },
		});

		await goOn();
		await waitFor(() => expect(posted.length).toBeGreaterThan(0));

		const background = posted[posted.length - 1].payload.background as Record<string, unknown[]>;

		expect(background.education).toEqual([
			expect.objectContaining({ institution: "Kibera Secondary", level: "secondary", qualification: "KCSE" }),
		]);
		expect(background.references).toEqual([
			expect.objectContaining({ reference_name: "Grace Wanjiru" }),
		]);
		// Present and empty, not absent. The server reads an absent key as "leave
		// that table alone", so a form that omitted the untouched ones could never
		// empty them.
		expect(background.training).toEqual([]);
		expect(background.licences).toEqual([]);
	});

	it("opens with what the profile already holds", async () => {
		reads.set(API.myProfile, {
			...IDENTIFIED,
			professions: ["Student"],
			education: [
				{
					institution: "Kenyatta University",
					level: "undergraduate",
					qualification: "BSc Nursing",
					started_in: 2016,
					finished_in: 2020,
					is_ongoing: false,
					attachment: null,
				},
			],
		});

		await onTheStep();

		expect((screen.getByLabelText(/^Institution/) as HTMLInputElement).value).toBe(
			"Kenyatta University",
		);
		expect(within(screen.getByLabelText("Professions chosen")).getByText("Student")).toBeTruthy();
	});

	it("collects and saves a free-text profession when Other is selected", async () => {
		await onTheStep();
		fillEducation();

		fireEvent.change(screen.getByLabelText(/^Profession/), { target: { value: "Other" } });
		fireEvent.click(screen.getByRole("option", { name: "Other" }));
		expect(screen.getByLabelText(/^Other profession/)).toBeTruthy();

		await goOn();
		expect(screen.getByRole("heading", { name: "Education and experience" })).toBeTruthy();

		fireEvent.change(screen.getByLabelText(/^Other profession/), {
			target: { value: "Community mobiliser" },
		});
		await goOn();
		await waitFor(() => expect(posted.length).toBeGreaterThan(0));
		expect(posted[posted.length - 1].payload.professions).toEqual(["Other"]);
		expect(posted[posted.length - 1].payload.other_profession).toBe("Community mobiliser");
	});

	/**
	 * The two contradictions the step resolves rather than stores. Somebody who
	 * says they are still studying cannot also have finished in 2020, and the
	 * answer they just pressed is the one they mean.
	 */
	it("clears the finish year when somebody says they are still studying", async () => {
		await onTheStep();

		fireEvent.change(screen.getByLabelText(/^Institution/), {
			target: { value: "Kenyatta University" },
		});
		fireEvent.change(screen.getByLabelText(/^End year/), { target: { value: "2020" } });
		fireEvent.click(screen.getByLabelText("I am still studying here"));

		expect((screen.getByLabelText(/^End year/) as HTMLInputElement).value).toBe("");
		expect((screen.getByLabelText(/^End year/) as HTMLInputElement).disabled).toBe(true);
	});
});

describe("which disability, from the register", () => {
	const NAMED = /^Disability type/;

	beforeEach(() => {
		reads.set(API.myProfile, { ...IDENTIFIED, disability_status: null });
	});

	/** The picker itself. By role, because the control carries both a visible
	    label and an `aria-label` and a text query matches each of them. */
	const picker = () => screen.getByRole("combobox", { name: NAMED });

	/** Open the picker and tick one row by its label. */
	const nameOne = (label: string) => {
		fireEvent.focus(picker());
		fireEvent.click(screen.getByRole("option", { name: new RegExp(label) }));
	};

	const disclose = () =>
		answer(/^Are you a person with disability\?/, "Yes");

	it("is drawn only once somebody has said there is something", async () => {
		open();
		await onTheIdentityStep();

		expect(screen.queryByRole("combobox", { name: NAMED })).toBeNull();

		disclose();

		expect(picker()).toBeTruthy();
	});

	it("holds the step until at least one disability type is selected", async () => {
		open();
		await onTheIdentityStep();

		disclose();
		await goOn();

		expect(screen.getByRole("heading", { name: "Personal Info" })).toBeTruthy();

		nameOne("Deafness");
		await goOn();
		expect(screen.queryByRole("heading", { name: "Personal Info" })).toBeNull();
	});

	it("sends the register's keys to the profile, beside the answer itself", async () => {
		open();
		await onTheIdentityStep();

		disclose();
		nameOne("Deafness");

		await goOn();
		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));

		const payload = posted[posted.length - 1].payload;
		expect(payload.disability_status).toBe("Yes");
		expect(payload.disabilities).toEqual(["Deafness"]);
	});

	/**
	 * The one that would otherwise rot on the record. Somebody names two, thinks
	 * better of the whole question and answers "No" — the picker is not drawn at
	 * that point, so there is no screen on which they could take the two back.
	 * The form has to do it for them, and it has to *send* the emptying rather
	 * than omitting the field, which the server would read as "leave it alone".
	 */
	it("takes back what was named when the answer stops being yes", async () => {
		open();
		await onTheIdentityStep();

		disclose();
		nameOne("Deafness");

		answer(/^Are you a person with disability\?/, "No");

		await goOn();
		await goOn();

		await waitFor(() => expect(posted.length).toBeGreaterThan(0));

		const payload = posted[posted.length - 1].payload;
		expect(payload.disability_status).toBe("No");
		expect(payload.disabilities).toEqual([]);
	});

	it("opens with what the profile already holds", async () => {
		reads.set(API.myProfile, {
			...IDENTIFIED,
			disability_status: "Yes",
			disabilities: ["Low vision"],
		});

		open();
		await onTheIdentityStep();

		// Drawn without anybody answering anything, and already ticked.
		fireEvent.focus(picker());
		expect(
			screen.getByRole("option", { name: /Low vision/ }).getAttribute("aria-selected"),
		).toBe("true");
	});
});
/**
 * The button that will not go on, and what it does when somebody presses it
 * anyway.
 *
 * **A disabled Continue is the commonest way this form gets reported broken.**
 * Nine fields on a step, one of them empty, and the only control anybody thinks
 * to press is dead — so the press goes nowhere, nothing appears, and the
 * conclusion is that the form does not work rather than that the form is
 * waiting. It is still greyed, because "not yet" is true; it is no longer
 * inert, because the press is the one moment the form is being asked the
 * question it can answer.
 */
describe("a Continue that will not go on, and says which field is why", () => {
	/** What the footer says after a blocked press, spoken as it is drawn. */
	const outstanding = () => screen.getByRole("alert").textContent;

	it("walks to the first unanswered field rather than swallowing the press", async () => {
		reads.set(API.myProfile, { ...PROFILE, last_name: "" });

		open();
		await onTheIdentityStep();

		expect(held()).toBe(true);
		// Silent until asked. A step that opens complaining about fields nobody
		// has reached yet is a form shouting at somebody who has done nothing.
		expect(screen.queryByRole("alert")).toBeNull();

		await goOn();

		expect(document.activeElement).toBe(screen.getByLabelText(/^Last name/));
		expect(outstanding()).toContain("Enter your last name");
		// Still held: pressing it explained the hold, it did not lift it.
		expect(held()).toBe(true);
	});

	it("follows the answers down the step, without being asked twice", async () => {
		reads.set(API.myProfile, { ...PROFILE, first_name: "", last_name: "" });

		open();
		await onTheIdentityStep();
		await goOn();

		expect(document.activeElement).toBe(screen.getByLabelText(/^First name/));
		expect(outstanding()).toContain("Enter your first name");

		fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: "Amina" } });

		// No second press. The sentence names what is outstanding now, not what
		// was outstanding when somebody last asked.
		expect(outstanding()).toContain("Enter your last name");

		fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: "Otieno" } });

		// And it goes when there is nothing left to say.
		expect(screen.queryByRole("alert")).toBeNull();
		expect(held()).toBe(false);
	});

	it("anchors a question with no field of its own on its first answer", async () => {
		reads.set(API.myProfile, { ...PROFILE, disability_status: "" });

		open();
		await onTheIdentityStep();
		await goOn();

		expect(outstanding()).toContain("Answer the disability question");
		expect(document.activeElement).toBe(
			within(screen.getByRole("group", { name: /^Are you a person with disability\?/ })).getAllByRole(
				"radio",
			)[0],
		);
	});

	/**
	 * The last step gates on every step behind it, so its gaps are on screens
	 * somebody is not looking at. Pointing at a control that is not on the page
	 * would be no answer at all, so Submit takes them back to the step that asks
	 * and *then* to the field.
	 */
	it("takes a blocked Submit back to the step the answer is missing from", async () => {
		reads.set(API.myProfile, IDENTIFIED);

		await walkTo("Review & Submit");

		// Back up the rail, take an answer away, and return to the end.
		fireEvent.click(screen.getByRole("button", { name: /Personal Info/ }));
		fireEvent.change(await screen.findByLabelText(/^Last name/), { target: { value: "" } });
		fireEvent.click(screen.getByRole("button", { name: /Review & Submit/ }));
		await screen.findByRole("heading", { name: "Review & Submit" });

		const submit = () => screen.getByRole("button", { name: "Submit registration" });

		expect(submit().getAttribute("aria-disabled")).toBe("true");
		// Said before anybody presses anything, and named — "Enter your last
		// name" over a page of answers with no such box on it would be the form
		// talking about somewhere else.
		expect(screen.getByText("Personal Info: Enter your last name")).toBeTruthy();

		await act(async () => {
			fireEvent.click(submit());
		});

		expect(screen.getByRole("heading", { name: "Personal Info" })).toBeTruthy();
		expect(document.activeElement).toBe(screen.getByLabelText(/^Last name/));
	});
});

describe("Kenya Red Cross registration age policy", () => {
	it.each(["member", "volunteer"])("accepts ages 7 through 150 inclusive for %s", async (path) => {
		reads.set(API.identityOptions, {
			...(reads.get(API.identityOptions) as Record<string, unknown>),
			member_min_age: 7,
			member_max_age: 150,
			volunteer_min_age: 7,
			volunteer_max_age: 150,
		});
		mount(<Join />, { route: `/join?path=${path}&type=annual` });
		await onTheIdentityStep();
		const today = new Date().toISOString().slice(0, 10);
		for (const [age, blocked] of [[6, true], [151, true], [7, false], [150, false]] as const) {
			fireEvent.change(document.getElementById("join-dob")!, {
				target: { value: `${Number(today.slice(0, 4)) - age}${today.slice(4)}` },
			});
			expect(held(), `age ${age}`).toBe(blocked);
			const input = document.getElementById("join-dob")!;
			if (blocked) {
				expect(input.getAttribute("aria-invalid")).toBe("true");
				expect(screen.getByRole("alert").textContent).toContain(age === 6 ? "at least 7" : "no older than 150");
			} else {
				expect(input.getAttribute("aria-invalid")).toBeNull();
				expect(screen.queryByRole("alert")).toBeNull();
			}
		}
	});
});

it("groups Other names with the name fields, and blood group, allergies and disability under Health and Wellness", async () => {
	open();
	await onTheIdentityStep();
	// Skills have a step of their own.
	expect(screen.queryByText("Additional skills")).toBeNull();
	const first = screen.getByLabelText(/^First name/);
	const other = screen.getByLabelText("Other names");
	expect(first.closest("section")?.contains(other)).toBe(true);
	const details = screen.getByRole("heading", {name: "Other Details"}).closest("section")!;
	expect(details.contains(other)).toBe(false);
	expect(details.contains(screen.getByLabelText("Blood group"))).toBe(false);

	const health = screen.getByRole("heading", {name: "Health and Wellness"}).closest("section")!;
	expect(health.querySelector("input,select")).toBe(screen.getByLabelText("Blood group"));
	expect(health.contains(screen.getByRole("button", {name: "Add allergy"}))).toBe(true);
	expect(health.contains(screen.getByRole("group", {name: /^Are you a person with disability\?/}))).toBe(true);
	expect(screen.getByRole("heading", {name: "Citizenship"})).toBeTruthy();
});

it("requires a new home selection after explicitly clearing a saved residence", async () => {
	reads.set(API.myProfile, {...PROFILE, residency_type: "Local", home_geo_node: "GEO-ELSEWHERE"});
	reads.set(keyFor(API.geoChain, {node: "GEO-ELSEWHERE"}), {chain: []});
	open();
	await onTheIdentityStep();
	await goOn();
	await screen.findByRole("heading", {name: "Branch / County"});
	const home = document.getElementById("home-rung-0")!;
	fireEvent.change(home, {target: {value: BRANCH.name}});
	fireEvent.change(home, {target: {value: ""}});
	expect(held()).toBe(true);
});

/**
 * Somebody who already belongs. A volunteer the society already has is not
 * offered a second application — approving it would move nobody — and a branch
 * somebody already holds a membership at is refused at the branch step rather
 * than at the end of the form.
 */
describe("somebody who already belongs", () => {
	/** The member road's branch step, pressing on until it is the page. */
	async function toTheMemberBranchStep() {
		reads.set(API.myProfile, IDENTIFIED);
		mount(<Join />, { route: "/join?path=member&type=annual" });
		await onTheIdentityStep();

		for (let press = 0; press < 6; press += 1) {
			if (screen.queryByRole("heading", { name: "Branch" })) return;
			await goOn();
		}

		await screen.findByRole("heading", { name: "Branch" });
	}

	it("tells an existing volunteer so, instead of drawing the form", async () => {
		reads.set(API.myStanding, {
			volunteer: { status: "Active", branch: "GEO-BUNGOMA", branch_label: "Bungoma" },
			memberships: [],
		});
		open();

		expect(await screen.findByRole("heading", { name: "You're already a volunteer." })).toBeTruthy();
		expect(screen.getByText(/You volunteer with Bungoma/)).toBeTruthy();
		expect(screen.queryByRole("heading", { name: "Personal Info" })).toBeNull();
		expect(screen.getByRole("button", { name: "Register as a member instead" })).toBeTruthy();
	});

	it("still lets an existing volunteer take out a membership", async () => {
		reads.set(API.myStanding, {
			volunteer: { status: "Active", branch: "GEO-BUNGOMA", branch_label: "Bungoma" },
			memberships: [],
		});
		mount(<Join />, { route: "/join?path=member&type=annual" });

		expect(await onTheIdentityStep()).toBeTruthy();
		expect(screen.queryByRole("heading", { name: "You're already a volunteer." })).toBeNull();
	});

	it("holds the branch step at a branch they are already a member of", async () => {
		reads.set(API.myStanding, {
			volunteer: null,
			memberships: [{ branch: BRANCH.name, branch_label: BRANCH.label, status: "Active" }],
		});
		await toTheMemberBranchStep();
		expect(held()).toBe(true);
		await goOn();
		expect(screen.getAllByText("You already have a membership with this branch").length).toBeGreaterThan(0);
	});

	it("lets the same branch through when the membership is somewhere else", async () => {
		reads.set(API.myStanding, {
			volunteer: null,
			memberships: [{ branch: "GEO-ELSEWHERE", branch_label: "Elsewhere", status: "Active" }],
		});
		await toTheMemberBranchStep();
		expect(held()).toBe(false);
	});
});

describe("membership on one page, for somebody already known", () => {
	const ORDINARY = {
		known: true,
		membership_type: "ordinary",
		membership_type_name: "Ordinary",
		description: "For adults.",
		amount: 500,
		currency: "KES",
		free: false,
		is_lifetime: false,
		duration_days: 365,
		requires_approver: true,
		benefits: [],
		requires_age_requirement: true,
		lower_age_limit: 18,
		upper_age_limit: 150,
	};
	const YOUTH = {
		...ORDINARY,
		membership_type: "youth",
		membership_type_name: "Youth in school",
		description: "For pupils and students in school.",
		amount: 100,
		lower_age_limit: 7,
		upper_age_limit: 17,
	};
	const PRIVACY = {
		name: "member-privacy",
		title: "Privacy notice",
		version: "1",
		source: "Text" as const,
		body: "<p>We keep your record safe.</p>",
		external_url: null,
		declaration_version: "member-privacy-1",
		is_required: true,
	};

	beforeEach(() => {
		reads.set(API.myQuickMembership, { available: true, phone: "0711000222", date_of_birth: "1990-01-01" });
		reads.set(API.memberGeoLevels, { levels: ["branch"], unconstrained: false });
		reads.set(API.membershipTypes, {
			types: [YOUTH, ORDINARY],
			questions: [],
			declarations: [PRIVACY],
			payment_methods: [
				{ gateway: "Mpesa Daraja", label: "M-Pesa", instructions: "", in_person: false, by_phone: true },
			],
		});
	});

	const openMember = () => mount(<Join />, { route: "/join?path=member" });

	it("asks for type, branch, phone and declarations on one page, and nothing about the person", async () => {
		openMember();

		expect(await screen.findByRole("heading", { name: "Become a member" })).toBeTruthy();
		expect(screen.getByRole("heading", { name: /Membership type/ })).toBeTruthy();
		expect(screen.getByRole("heading", { name: /Branch/ })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Send payment prompt" })).toBeTruthy();
		expect(screen.queryByRole("heading", { name: "Personal Info" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
	});

	it("will not let somebody choose a type their age rules out, and says why", async () => {
		openMember();
		await screen.findByRole("heading", { name: "Become a member" });

		fireEvent.click(screen.getAllByRole("radio").find((row) => row.textContent?.includes("Youth in school"))!);

		const popup = await screen.findByRole("dialog", { name: "Youth in school is not open to you" });
		expect(popup.textContent).toMatch(/for ages 7 to 17\. You are \d+\./);
		expect(popup.textContent).toContain("For pupils and students in school.");
		// Not chosen: the type section still offers every type.
		expect(screen.getAllByRole("radio").every((row) => row.getAttribute("aria-checked") !== "true")).toBe(true);
	});

	it("does not keep a type a link chose when their age rules it out, and says why", async () => {
		mount(<Join />, { route: "/join?path=member&type=youth" });

		const popup = await screen.findByRole("dialog", { name: "Youth in school is not open to you" });
		expect(popup.textContent).toMatch(/for ages 7 to 17\. You are \d+\./);
		fireEvent.click(within(popup).getByRole("button", { name: "Choose another type" }));

		const card = (name: string) => screen.getAllByRole("radio").find((row) => row.textContent?.includes(name))!;
		expect(card("Youth in school").getAttribute("aria-checked")).toBe("false");
		expect(card("Youth in school").textContent).toContain("Not open to you");
		expect(card("Youth in school").getAttribute("aria-disabled")).toBe("true");
		expect(card("Ordinary").textContent).toContain("Select plan");
		expect(card("Ordinary").getAttribute("aria-disabled")).toBeNull();

		// Grey, and pressing it still says why.
		fireEvent.click(card("Youth in school"));
		expect(await screen.findByRole("dialog", { name: "Youth in school is not open to you" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Choose another type" }));

		fireEvent.click(screen.getByRole("button", { name: "Send payment prompt" }));
		expect(posted).toHaveLength(0);
	});

	it("holds the button until the declarations are accepted, then sends only the membership", async () => {
		openMember();
		await screen.findByRole("heading", { name: "Become a member" });

		fireEvent.click(screen.getAllByRole("radio").find((row) => row.textContent?.includes("Ordinary"))!);
		expect((screen.getByLabelText(/M-Pesa phone number/) as HTMLInputElement).value).toBe("0711000222");

		const send = screen.getByRole("button", { name: "Send payment prompt" });
		expect(send.getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(send);
		expect(screen.getByRole("alert").textContent).toBe("Accept “Privacy notice”");
		expect(posted).toHaveLength(0);

		fireEvent.click(screen.getByRole("checkbox", { name: /I have read and agree/ }));
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Send payment prompt" }));
		});

		const draft = posted.find((row) => row.path === API.saveMyMemberDraft)!.payload;
		expect(draft).toEqual(
			expect.objectContaining({
				membership_type: "ordinary",
				geo_node: "GEO-BRANCH",
				payer_phone: "0711000222",
				payment_method: "Mpesa Daraja",
				declarations_accepted: ["member-privacy"],
			}),
		);
		for (const personal of ["first_name", "last_name", "residency_type", "identifications", "personal_details"]) {
			expect(draft).not.toHaveProperty(personal);
		}
		expect(posted.some((row) => row.path === API.submitMyRegistration)).toBe(true);
	});

	it("is the full form for somebody the society does not know yet", async () => {
		reads.set(API.myQuickMembership, { available: false });
		openMember();

		expect(await screen.findByRole("button", { name: "Continue" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Send payment prompt" })).toBeNull();
	});
});

describe("a field that holds Continue carries the asterisk", () => {
	const marked = (id: string) => {
		const label = document.querySelector(`label[for="${id}"]`);
		if (!label) throw new Error(`no label for ${id}`);
		return label.textContent?.includes("*") ?? false;
	};
	const strict = (on: boolean) =>
		reads.set(API.identityOptions, {
			...(reads.get(API.identityOptions) as Record<string, unknown>),
			collect_legacy_details: on,
		});

	it.each([true, false])("phone, gender and internet access, with the society asking for them: %s", async (on) => {
		strict(on);
		open();
		await onTheIdentityStep();

		for (const id of ["join-phone", "join-gender", "join-details-access_to_internet"])
			expect(marked(id), id).toBe(on);
		expect(held()).toBe(on);
		for (const id of ["join-first", "join-last", "join-dob"]) expect(marked(id), id).toBe(true);
	});

	it("county, sub-county and profession, once the society asks for them", async () => {
		strict(true);
		reads.set(API.myProfile, {
			...IDENTIFIED,
			phone: "+254700000001",
			gender: "Female",
			personal_details: { access_to_internet: "Yes" },
		});
		const typed: string[] = [];
		await walkTo("Education and experience", () => {
			// Typed, because this society's own hierarchy has no county to pick.
			for (const id of ["residence-county", "residence-sub_county"]) {
				const box = document.getElementById(id);
				if (!box) continue;
				expect(marked(id), id).toBe(true);
				fireEvent.change(box, { target: { value: "Nairobi" } });
				typed.push(id);
			}
		});

		expect(typed).toHaveLength(2);
		expect(marked("bg-profession")).toBe(true);
		expect(screen.getByText(/Profession and education are required/)).toBeTruthy();
	});
});
