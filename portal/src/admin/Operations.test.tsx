import { Route, Routes } from "react-router-dom";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { API } from "../lib/api";
import { mount } from "../test/harness";
import type { DeploymentDetail, DeploymentSite, DeploymentSummary, TermsOfReference } from "../portal/types";

/**
 * The Operations workspace.
 *
 * **The rules these hold.** Every headline figure is a scoped server aggregate,
 * never a page's length. The status bands name the doctype's own six — Suspended
 * and Closed Out included, which they were not before, and a filter that
 * silently returned nothing for a real value is worse than no filter. The map
 * plots individual deployments from their own coordinates and says how many it
 * could not. And a deployment request is `VMMS Deployment Request`, decided in
 * the review queue and nowhere else.
 */

const calls: Array<{ path: string; params: Record<string, unknown> | undefined }> = [];
const reads = new Map<string, unknown>();

/** A read is one answer, or a function of what was asked. */
function answerTo(path: string, params?: Record<string, unknown>) {
	const answer = reads.get(path);
	return typeof answer === "function" ? answer(params) : answer;
}

vi.mock("frappe-react-sdk", async (importOriginal) => {
	const actual = (await importOriginal()) as { default: Record<string, unknown> };

	return {
		...actual.default,
		default: actual.default,
		useFrappeGetCall: (
			path: string,
			params?: Record<string, unknown>,
			swrKey?: string | null,
		) => {
			if (swrKey === null) {
				return {
					data: undefined,
					error: null,
					isLoading: false,
					isValidating: false,
					mutate: () => Promise.resolve(undefined),
				};
			}

			calls.push({ path, params });

			return {
				data: { message: answerTo(path, params) },
				error: null,
				isLoading: false,
				isValidating: false,
				mutate: () => Promise.resolve(undefined),
			};
		},
	};
});

// Leaflet touches layout APIs jsdom does not implement, and what these tests are
// about is the data and the accessible list rather than the canvas. The real
// component is exercised in the browser captures.
vi.mock("./OperationsMap", () => ({
	OperationsMap: ({ deployments }: { deployments: DeploymentSite[] }) => (
		<div data-testid="map">{deployments.length} plotted</div>
	),
	MapLegend: ({ statuses }: { statuses: string[] }) => <ul>{statuses.map((s) => <li key={s}>{s}</li>)}</ul>,
}));

const {
	DeploymentCreate,
	DeploymentList,
	DeploymentsHub,
	DeploymentsOngoing,
	OperationsDocuments,
	PastDeployments,
	Roster,
} = await import("./Deployments");
const { RequestList, RequestPeople } = await import("./deployments/Requests");
const { TermsList } = await import("./Projects");

function deployment(over: Partial<DeploymentSummary> = {}): DeploymentSummary {
	return {
		name: "DEP-0001",
		terms_of_reference: "Tana River Flood Response",
		geo_node: "GEO-1",
		geo_path: "Geita — Tanzania Red Cross Society",
		status: "Active",
		is_open: true,
		is_settled: false,
		is_closed_out: false,
		coordinator: "coordinator@example.com",
		start_date: "2026-09-14",
		end_date: "2026-09-25",
		planned_start: "2026-09-14 08:00:00",
		planned_end: "2026-09-25 17:00:00",
		briefing_on: "2026-09-13 16:00:00",
		check_in_deadline: "2026-09-14 07:00:00",
		expected_return: "2026-09-25 20:00:00",
		actual_start: null,
		actual_end: null,
		volunteers_required: 30,
		email_template: null,
		participant_count: 21,
		assignment_counts: {
			Assigned: 10,
			Pending: 9,
			Accepted: 11,
			Declined: 0,
			Withdrawn: 0,
			on_deployment: 21,
			open: 30,
			total: 30,
		},
		places_left: 9,
		...over,
	} as DeploymentSummary;
}

function site(over: Partial<DeploymentSite> = {}): DeploymentSite {
	return {
		...deployment(),
		where: {
			site: {
				name: "Hola Sub-County Hospital",
				address: "Hola Town",
				latitude: -1.4997,
				longitude: 40.0301,
				has_point: true,
				located_on: null,
				map: "https://www.openstreetmap.org/?mlat=-1.4997&mlon=40.0301",
				directions: "https://www.openstreetmap.org/directions?route=;-1.4997,40.0301",
			},
			meeting_point: {
				name: "Tana River Branch Office",
				address: "Hola",
				latitude: -1.4971,
				longitude: 40.0264,
				has_point: true,
				located_on: null,
				map: null,
				directions: null,
			},
			travel_notes: "Ferry crossing closes at dusk.",
			local_contact: { name: "Jane Njeri", phone: "+255 700 000 001" },
		},
		coordinator_contact: {
			user: "coordinator@example.com",
			full_name: "Peter Kariuki",
			email: "coordinator@example.com",
			phone: "",
		},
		readiness: { briefed: 12, safety: 18, checked_in: 0, leaders: 3 },
		...over,
	} as DeploymentSite;
}

const SUMMARY = {
	as_of: "2026-09-02",
	ongoing: 7,
	by_status: { Planned: 2, Active: 3, Suspended: 1, Completed: 1 },
	people: 82,
	starting_soon: 2,
	starting_soon_days: 14,
	unfilled_soon: 21,
	pending: 9,
	closing_out: 1,
	requests: 12,
	requests_open: 3,
	terms: 18,
	terms_awaiting: 2,
	capped: false,
};

function show(element: React.ReactNode, route: string) {
	return mount(
		<Routes>
			<Route path="*" element={element} />
		</Routes>,
		{ route },
	);
}

function argsFor(path: string) {
	return calls.filter((call) => call.path === path).at(-1)?.params;
}

beforeEach(() => {
	calls.length = 0;
	reads.clear();
});

/* ------------------------------------------------------ operations overview */

describe("the operations overview", () => {
	beforeEach(() => {
		reads.set(API.operationsSummary, SUMMARY);
		reads.set(API.deploymentSites, {
			deployments: [site(), site({ name: "DEP-0002", status: "Planned" })],
			count: 3,
			plotted: 2,
			unplotted: 1,
			capped: false,
		});
		reads.set(API.branchDeployments, {
			count: 1,
			total: 7,
			deployments: [deployment()],
			open_count: 1,
		});
	});

	it("takes every metric from the scoped aggregate, not from a page of rows", () => {
		show(<DeploymentsHub />, "/admin/deployments");

		expect(calls.some((call) => call.path === API.operationsSummary)).toBe(true);
		// 7 ongoing across the whole scope, from a page holding one row.
		expect(screen.getByText("7")).toBeTruthy();
		expect(screen.getByText("82 people currently assigned")).toBeTruthy();
		expect(screen.getByText("21 roles still unfilled")).toBeTruthy();
	});

	it("asks the live list for the ongoing band as a set of statuses", () => {
		show(<DeploymentsHub />, "/admin/deployments");

		// A band is not one status. Asking for the set is the difference between
		// a register and whichever members of it landed on the first page.
		expect(argsFor(API.branchDeployments)).toEqual({
			statuses: ["Planned", "Active", "Suspended", "Completed"],
			mine: 0,
		});
	});

	it("says how many deployments it could not plot rather than drawing fewer pins", () => {
		show(<DeploymentsHub />, "/admin/deployments");

		// Once in the mocked canvas's own text, once in the line beside the
		// legend. What matters is that the count of the ones it could not draw is
		// said out loud rather than silently dropped.
		expect(screen.getAllByText(/2 plotted/).length).toBeGreaterThan(0);
		expect(screen.getByText(/1 without coordinates/)).toBeTruthy();
	});

	it("says why the map is empty rather than leaving a gap where one should be", () => {
		reads.set(API.deploymentSites, {
			deployments: [
				site({
					where: {
						...site().where,
						site: { ...site().where.site, has_point: false, latitude: null, longitude: null },
					},
				}),
			],
			count: 1,
			plotted: 0,
			unplotted: 1,
			capped: false,
		});

		show(<DeploymentsHub />, "/admin/deployments");

		// An empty box where a map should be reads as a map that failed to load.
		expect(screen.getByText("Nothing here can be put on a map yet")).toBeTruthy();
		expect(screen.queryByTestId("map")).toBeNull();
		// And everything is still listed underneath.
		expect(screen.getAllByText(/Tana River Flood Response/).length).toBeGreaterThan(0);
	});

	it("keeps an unlocated deployment in the accessible list, marked as such", () => {
		reads.set(API.deploymentSites, {
			deployments: [
				site(),
				site({
					name: "DEP-0003",
					terms_of_reference: "Coast Cholera Preparedness",
					where: {
						...site().where,
						site: { ...site().where.site, has_point: false, latitude: null, longitude: null },
					},
				}),
			],
			count: 2,
			plotted: 1,
			unplotted: 1,
			capped: false,
		});

		show(<DeploymentsHub />, "/admin/deployments");

		// A map that dropped it would hide the gap in the data it exists to show.
		expect(screen.getByText(/no coordinates yet/)).toBeTruthy();
	});

	it("offers every one of the doctype's six statuses as a map filter", () => {
		show(<DeploymentsHub />, "/admin/deployments");

		for (const status of ["Planned", "Active", "Suspended", "Completed", "Closed Out", "Cancelled"]) {
			expect(screen.getByRole("button", { name: status })).toBeTruthy();
		}
	});

	it("narrows the map read when a status is chosen, and never widens it", async () => {
		show(<DeploymentsHub />, "/admin/deployments");

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Suspended" }));
		});

		expect(argsFor(API.deploymentSites)).toEqual({ status: "Suspended" });
	});

	it("shows the selected deployment's mission picture from the server's own DTO", () => {
		show(<DeploymentsHub />, "/admin/deployments");

		// Terms, coordinator, both places, the local contact, readiness and the
		// control times — every one off the DTO, none derived here.
		expect(screen.getAllByText("Tana River Flood Response").length).toBeGreaterThan(0);
		expect(screen.getByText("Peter Kariuki")).toBeTruthy();
		expect(screen.getByText("Hola Sub-County Hospital")).toBeTruthy();
		expect(screen.getByText("Tana River Branch Office")).toBeTruthy();
		expect(screen.getByText("Jane Njeri")).toBeTruthy();
		expect(screen.getByText("Ferry crossing closes at dusk.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Directions" })).toBeTruthy();
	});

	it("selects a deployment from the keyboard-operable list, not only from the canvas", async () => {
		show(<DeploymentsHub />, "/admin/deployments");

		const rows = screen.getAllByRole("button", { name: /Tana River Flood Response/ });
		await act(async () => {
			fireEvent.click(rows[rows.length - 1]);
		});

		expect(rows[rows.length - 1].getAttribute("aria-current")).toBe("true");
	});
});

/* ----------------------------------------------------- ongoing deployments */

/** Answers `branch_deployments` as the server does: the status asked for, and one page of it. */
function register(all: DeploymentSummary[]) {
	return ({ status, statuses, limit, offset }: Record<string, any>) => {
		const wanted = statuses ?? (status ? [status] : null);
		const matching = all.filter((row) => !wanted || wanted.includes(row.status));
		return { total: matching.length, deployments: matching.slice(offset, offset + limit) };
	};
}

const many = (count: number, over: Partial<DeploymentSummary> = {}) =>
	Array.from({ length: count }, (_, index) =>
		deployment({ name: `DEP-${index + 1}`, title: `Response ${index + 1}`, ...over }),
	);

describe("ongoing deployments", () => {
	const column = (name: string) => screen.getByRole("heading", { name }).closest("section")!;

	it("asks for the four ongoing statuses and excludes the two that are over", () => {
		reads.set(API.branchDeployments, register([]));

		show(<DeploymentsOngoing />, "/admin/deployments/ongoing");

		const asked = calls.filter((call) => call.path === API.branchDeployments).map((call) => call.params?.status);
		expect([...new Set(asked)]).toEqual(["Planned", "Active", "Suspended", "Completed"]);
		expect(screen.getByText("Nothing is running")).toBeTruthy();
	});

	it("puts each deployment in the column of its real status", () => {
		reads.set(API.branchDeployments, register([
			deployment({ name: "DEP-1", title: "One", status: "Planned" }),
			deployment({ name: "DEP-2", title: "Two", status: "Active" }),
			deployment({ name: "DEP-3", title: "Three", status: "Suspended" }),
			deployment({ name: "DEP-4", title: "Four", status: "Completed" }),
			deployment({ name: "DEP-5", title: "Five", status: "Closed Out" }),
		]));

		show(<DeploymentsOngoing />, "/admin/deployments/ongoing");

		expect(within(column("Mobilising")).getByText("One")).toBeTruthy();
		expect(within(column("Running")).getByText("Two")).toBeTruthy();
		expect(within(column("Suspended")).getByText("Three")).toBeTruthy();
		expect(within(column("Close-out")).getByText("Four")).toBeTruthy();
		// The paperwork is filed. Its place is Past deployments.
		expect(screen.queryByText("Five")).toBeNull();
	});

	it("counts the whole column and reaches the last deployment in it", () => {
		reads.set(API.branchDeployments, register([...many(179, { status: "Planned" }), deployment({ title: "Out now" })]));

		show(<DeploymentsOngoing />, "/admin/deployments/ongoing");

		expect(screen.getByText("180 ongoing")).toBeTruthy();
		const mobilising = within(column("Mobilising"));
		expect(mobilising.getByText("179")).toBeTruthy();
		for (let press = 0; press < 17; press += 1) fireEvent.click(mobilising.getByRole("button", { name: "Next page" }));
		expect(mobilising.getByText("Response 179")).toBeTruthy();
		// The other columns stay where they were.
		expect(within(column("Running")).getByText("Out now")).toBeTruthy();
	});
});

/* --------------------------------------------------------- all deployments */

describe("all deployments", () => {
	it("lists every status, a page at a time to the end", () => {
		reads.set(API.branchDeployments, register(many(130, { status: "Closed Out" })));

		show(<DeploymentList />, "/admin/deployments/list");

		expect(screen.getByText("Page 1 of 6 · 130 deployments")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "6" }));
		expect(screen.getByText("Response 130")).toBeTruthy();
	});

	it("sends the search and status to the server and starts again at page one", () => {
		reads.set(API.branchDeployments, register(many(130)));

		show(<DeploymentList />, "/admin/deployments/list");

		fireEvent.click(screen.getByRole("button", { name: "3" }));
		fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Nairobi" } });
		expect(argsFor(API.branchDeployments)).toEqual({ search: "Nairobi", limit: 25, offset: 0 });
		fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "Suspended" } });
		expect(argsFor(API.branchDeployments)).toEqual({
			status: "Suspended", search: "Nairobi", limit: 25, offset: 0,
		});
	});

	it("goes back to the last page when the list gets shorter", () => {
		reads.set(API.branchDeployments, register(many(30)));
		show(<DeploymentList />, "/admin/deployments/list");

		reads.set(API.branchDeployments, register(many(20)));
		fireEvent.click(screen.getByRole("button", { name: "2" }));

		expect(screen.getByText("Response 20")).toBeTruthy();
	});
});

/* -------------------------------------------------------- past deployments */

describe("past deployments", () => {
	it("asks for the three settled statuses, Closed Out among them", () => {
		reads.set(API.branchDeployments, { count: 0, total: 0, deployments: [], open_count: 0 });

		show(<PastDeployments />, "/admin/deployments/past");

		const args = argsFor(API.branchDeployments) as { statuses: string[] };

		// Closed Out was in neither band before, so a closed-out deployment
		// appeared in no register at all — the worst way for a filter to fail,
		// because the list still looks complete.
		expect(args.statuses).toEqual(["Completed", "Closed Out", "Cancelled"]);
	});

	it("reaches every mission file, not only the first hundred", () => {
		reads.set(API.branchDeployments, register(many(150, { status: "Closed Out" })));

		show(<PastDeployments />, "/admin/deployments/past");

		expect(screen.getByText("150 mission files")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "7" }));
		expect(screen.getByText("DEP-150")).toBeTruthy();
	});

	it("files each mission as a folder under the year it was closed", () => {
		reads.set(API.branchDeployments, {
			count: 1,
			total: 1,
			deployments: [
				deployment({
					name: "DEP-0019",
					terms_of_reference: "Kibera Fire Response",
					status: "Closed Out",
					is_open: false,
					is_settled: true,
					is_closed_out: true,
					// The date the file was filed, which is not the date the work
					// ended: a mission closed in December stays a December file.
					end_date: "2026-08-27",
					closed_out_on: "2026-12-04",
				}),
			],
			open_count: 0,
		});

		show(<PastDeployments />, "/admin/deployments/past");

		expect(screen.getByText("2026 mission file")).toBeTruthy();
		expect(screen.getByText("DEP-0019")).toBeTruthy();
		expect(screen.getByText("Kibera Fire Response")).toBeTruthy();
		// Once on the folder's own foot, once in the status filter above it.
		expect(screen.getAllByText("Closed Out").length).toBe(2);
		// The whole folder is the link, not a corner of it.
		expect(
			screen.getByRole("link", { name: /Kibera Fire Response/ }).getAttribute("href"),
		).toBe("/admin/deployments/DEP-0019");
	});

	it("falls back to the end date for a mission whose file is not yet closed", () => {
		reads.set(API.branchDeployments, {
			count: 1,
			total: 1,
			deployments: [
				deployment({
					name: "DEP-0020",
					status: "Completed",
					is_settled: true,
					is_closed_out: false,
					end_date: "2025-11-11",
					closed_out_on: null,
				}),
			],
			open_count: 0,
		});

		show(<PastDeployments />, "/admin/deployments/past");

		expect(screen.getByText("2025 mission file")).toBeTruthy();
	});

	it("says nothing was deleted when the shelf is empty", () => {
		reads.set(API.branchDeployments, { count: 0, total: 0, deployments: [], open_count: 0 });

		show(<PastDeployments />, "/admin/deployments/past");

		expect(screen.getByText("No mission files here")).toBeTruthy();
		expect(screen.getByText(/Nothing is ever deleted/)).toBeTruthy();
	});
});

/* ------------------------------------------------------ deployment requests */

describe("deployment requests", () => {
	const sent = (over: Record<string, unknown> = {}) => ({
		...deployment(),
		title: "Tana River floods",
		sent_on: "2026-10-14 09:00:00",
		assignment_counts: {
			Pending: 141, Expired: 7, Declined: 2, Withdrawn: 1, Replaced: 0, "No Show": 3,
			on_deployment: 58, total: 212,
		},
		...over,
	});

	const lastCall = (path: string) => calls.filter((call) => call.path === path).at(-1)?.params;

	it("is one row per request, which opens its own page of people", () => {
		reads.set(API.sentRequests, { total: 1, requests: [sent()] });

		show(<RequestList />, "/admin/deployments/requests");

		expect(screen.getByText("Tana River floods")).toBeTruthy();
		expect(screen.getByText("212")).toBeTruthy();
		expect(screen.getByText("141")).toBeTruthy();
		// Declined, withdrawn and no-shows together.
		expect(screen.getByText("6")).toBeTruthy();
		expect(screen.getByLabelText("Open Tana River floods")).toBeTruthy();
	});

	const people = {
		deployment: sent(),
		counts: { asked: 141, going: 58, attended: 0, expired: 7, absent: 3, settled: 3 },
		total: 212,
		people: [
			{
				name: "DPA-1", volunteer: "VOL-26-000001", full_name: "Njeri Test", photo: null,
				status: "Expired", invited_on: "2026-10-14 09:00:00", responded_on: null,
				response_note: null, decline_reason: null,
			},
		],
	};

	it("asks the server for the people a page at a time", () => {
		reads.set(API.requestPeople, people);

		show(<RequestPeople />, "/admin/deployments/requests/DEP-0001");
		expect(lastCall(API.requestPeople)).toMatchObject({ limit: 25, offset: 0 });
		expect(screen.getByText("Njeri Test")).toBeTruthy();
		expect(screen.getByText("Page 1 of 9 · 212 people")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Next page" }));
		expect(lastCall(API.requestPeople)).toMatchObject({ offset: 25 });

		// Filtering goes back to the first page.
		fireEvent.change(screen.getByRole("combobox", { name: "Reply" }), { target: { value: "asked" } });
		expect(lastCall(API.requestPeople)).toMatchObject({ reply: "asked", offset: 0 });
	});
});

/* ---------------------------------------------------- operations documents */

describe("operations documents", () => {
	const answer = (over: Record<string, unknown> = {}) => ({
		count: 1,
		files: [
			{
				name: "FILE-1",
				file_name: "Tana River TOR v1.4.pdf",
				file_url: "/private/files/tor.pdf",
				file_size: 1_887_436,
				is_private: 1,
				attached_to_doctype: "VMMS Terms of Reference",
				attached_to_name: "TOR-2026-041",
				owner: "jane@example.com",
				creation: "2026-08-30",
				modified: "2026-08-30",
			},
		],
		targets: [{ doctype: "VMMS Deployment", name: "DEP-0001" }],
		record_types: ["Project", "VMMS Terms of Reference", "VMMS Deployment"],
		...over,
	});

	it("lists a file with its record, type, owner and privacy", () => {
		reads.set(API.operationsDocuments, answer());

		show(<OperationsDocuments />, "/admin/deployments/documents");

		expect(screen.getByText("Tana River TOR v1.4.pdf")).toBeTruthy();
		expect(screen.getByText("TOR-2026-041")).toBeTruthy();
		expect(screen.getAllByText("Terms of Reference").length).toBeGreaterThan(0);
		expect(screen.getAllByText(/Private/).length).toBeGreaterThan(0);
		expect(screen.getByRole("link", { name: "Open Tana River TOR v1.4.pdf" }).getAttribute("href")).toBe(
			"/private/files/tor.pdf",
		);
	});

	it("opens a file in a new tab from anywhere on its row", () => {
		reads.set(API.operationsDocuments, answer());
		show(<OperationsDocuments />, "/admin/deployments/documents");

  const link=screen.getByRole("link",{name:"Open Tana River TOR v1.4.pdf"});
  expect(link.getAttribute("href")).toBe("/private/files/tor.pdf");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noreferrer");
	});

	it("narrows by record type through the server, not in the browser", async () => {
		reads.set(API.operationsDocuments, answer());

		show(<OperationsDocuments />, "/admin/deployments/documents");

		await act(async () => {
			fireEvent.click(screen.getByRole("button", {name: /Deployment.*file/}));
		});

		expect(argsFor(API.operationsDocuments)).toEqual({
			search: "",
			doctype: "VMMS Deployment",
		});
	});

	it("offers only the write targets the server handed back", () => {
		reads.set(API.operationsDocuments, answer());

		show(<OperationsDocuments />, "/admin/deployments/documents");

		const options = Array.from(
			(screen.getByLabelText(/Attach to record/) as HTMLSelectElement).options,
		).map((option) => option.value);

		// One writable target and the empty prompt. A record the caller may read
		// but not write is not offered, because the server would refuse it.
		expect(options).toEqual(["", "VMMS Deployment\nDEP-0001"]);
	});

	/**
	 * A `fetch` stub that answers everything and keeps only the uploads.
	 *
	 * These tests used to count every `fetch` in the tree and call the total the
	 * number of uploads. That stopped being the same number when the shell began
	 * mounting a translation catalogue read on every page: a bare spy counts that
	 * read as an upload, and — returning `undefined` rather than a promise —
	 * hands the provider nothing to call `.then` on. This answers every request
	 * and keeps the calls these tests are actually about.
	 */
	function uploads(): [string, RequestInit][] {
		const posted: [string, RequestInit][] = [];

		vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
			if (url === "/api/method/upload_file") posted.push([url, init]);

			return Promise.resolve({ ok: true, json: async () => ({ message: {} }) } as Response);
		});

		return posted;
	}

	it("refuses an upload with no target chosen, and keeps the context", async () => {
		reads.set(API.operationsDocuments, answer());
		const posted = uploads();

		show(<OperationsDocuments />, "/admin/deployments/documents");

		const picker = document.querySelector('input[type="file"]') as HTMLInputElement;
		await act(async () => {
			fireEvent.change(picker, {
				target: { files: [new File(["x"], "plan.pdf", { type: "application/pdf" })] },
			});
		});

		expect(posted).toHaveLength(0);
		expect(screen.getByText("Choose the operational record this file belongs to.")).toBeTruthy();
		// The register is still on screen; an error must not cost the reader
		// their place.
		expect(screen.getByText("Tana River TOR v1.4.pdf")).toBeTruthy();

		vi.unstubAllGlobals();
	});

	it("uploads privately, with the CSRF token, against a server-supplied target", async () => {
		reads.set(API.operationsDocuments, answer());
		const posted = uploads();
		(window as unknown as { csrf_token: string }).csrf_token = "tok-1";

		show(<OperationsDocuments />, "/admin/deployments/documents");

		await act(async () => {
			fireEvent.change(screen.getByLabelText(/Attach to record/), {
				target: { value: "VMMS Deployment\nDEP-0001" },
			});
		});

		const picker = document.querySelector('input[type="file"]') as HTMLInputElement;
		await act(async () => {
			fireEvent.change(picker, {
				target: { files: [new File(["x"], "plan.pdf", { type: "application/pdf" })] },
			});
		});

		expect(posted).toHaveLength(1);
		const [url, init] = posted[0];

		expect(url).toBe("/api/method/upload_file");
		expect((init.headers as Record<string, string>)["X-Frappe-CSRF-Token"]).toBe("tok-1");

		const body = init.body as FormData;
		// Private, always: an operational document is a plan, an assessment or
		// evidence, and none of those is public because somebody missed a box.
		expect(body.get("is_private")).toBe("1");
		expect(body.get("doctype")).toBe("VMMS Deployment");
		expect(body.get("docname")).toBe("DEP-0001");

		vi.unstubAllGlobals();
	});
});

/* ------------------------------------------------------- terms of reference */

describe("the terms of reference gallery", () => {
	const terms = (over: Partial<TermsOfReference> = {}): TermsOfReference =>
		({
			name: "TOR-2026-041",
			tor_key: "TOR-2026-041",
			tor_name: "Tana River Flood Response — Wave 3",
			is_active: true,
			docstatus: 1,
			is_draft: false,
			is_submitted: true,
			is_cancelled: false,
			is_offered: true,
			is_governed: true,
			approval_state: "Approved",
			amended_from: null,
			supersedes: null,
			missing: [],
			has_no_resources: false,
			expected_start_date: "2026-09-14",
			expected_end_date: "2026-09-25",
			section_counts: {
				stakeholders: 0,
				objectives: 4,
				expected_outputs: 0,
				approach_methods: 0,
				itinerary: 6,
				resources: 2,
			},
			purpose: "Support flood-affected households with health, relief and protection services.",
			responsibilities: null,
			geo_scope: "GEO-1",
			geo_scope_path: "Tana River — Tanzania Red Cross Society",
			default_duration_days: 12,
			approval_mode: "routed",
			requires_approver: true,
			required_certifications: [],
			desirable_certifications: [],
			project: "PROJ-1",
			project_name: "Flood Preparedness and Response",
			...over,
		}) as TermsOfReference;

	it("splits a new terms document into visible sections and reports completion", async () => {
		reads.set(API.branchTerms, { count: 0, terms: [], states: [] });
		reads.set(API.branchProjects, { projects: [] });
		reads.set(API.torMethodologies, {
			methodologies: [],
			certification_types: [],
			currencies: [],
			units: [],
			funding_statuses: [],
		});

		show(<TermsList />, "/admin/deployments/terms?new=1");

		const progress = screen.getByRole("progressbar", { name: "Form completion" });
		expect(progress.getAttribute("aria-valuenow")).toBe("0");
		expect(screen.getAllByRole("tab")).toHaveLength(5);
		expect(screen.getByRole("tab", { name: /Overview & scope/ }).getAttribute("aria-selected")).toBe("true");
		expect(screen.getByRole("tab", { name: /Review & create/ })).toBeTruthy();

		fireEvent.change(screen.getByLabelText(/What your society calls this piece of work/), {
			target: { value: "Flood response" },
		});
		fireEvent.change(screen.getByLabelText(/What a deployment under these terms is for/), {
			target: { value: "Reach isolated households" },
		});
		fireEvent.change(screen.getByLabelText(/What happened, what is needed/), {
			target: { value: "Seasonal flooding has isolated three communities." },
		});

		expect(progress.getAttribute("aria-valuenow")).toBe("1");
		await act(async () => {
			fireEvent.click(screen.getByRole("tab", { name: /Roles & outcomes/ }));
		});
		expect(screen.getByRole("tab", { name: /Roles & outcomes/ }).getAttribute("aria-selected")).toBe("true");
		expect(screen.getByText("Responsibilities")).toBeTruthy();
	});

	it("draws each terms of reference as a document, with the approved facts on it", () => {
		reads.set(API.branchTerms, { count: 1, terms: [terms()], states: [] });

		show(<TermsList />, "/admin/deployments/terms");

		expect(screen.getByText("TOR-2026-041")).toBeTruthy();
		expect(screen.getByText("Tana River Flood Response — Wave 3")).toBeTruthy();
		expect(screen.getByText("Flood Preparedness and Response")).toBeTruthy();
		expect(screen.getByText(/Support flood-affected households/)).toBeTruthy();
		// The geo scope, rendered through `format.geoPath`: the place itself,
		// without the society above it.
		expect(screen.getByText("Tana River")).toBeTruthy();
		// And it opens the document rather than an editor.
		expect(
			screen.getByRole("link", { name: /Tana River Flood Response/ }).getAttribute("href"),
		).toBe("/admin/deployments/terms/TOR-2026-041");
	});

	it("shows an attached document's first page, and never asks anybody to write it", () => {
		reads.set(API.branchTerms, {
			count: 1,
			terms: [
				terms({
					name: "legacy_file_8edbe9b6caa7e6b65a370ad4",
					tor_key: "legacy_file_8edbe9b6caa7e6b65a370ad4",
					project_name: "N/A",
					docstatus: 0,
					is_draft: true,
					is_submitted: false,
					approval_state: null,
					expected_start_date: "2026-10-16",
					expected_end_date: "2026-10-16",
					attachment: { file_name: "TOR.pdf", has_page: true, text: "" },
				}),
			],
			states: [],
		});

		const { container } = show(<TermsList />, "/admin/deployments/terms");

		expect(container.querySelector('img[src*="terms_first_page"]')).toBeTruthy();
		expect(screen.getByText("Open document")).toBeTruthy();
		// A key the import made up is not a reference, and one day is one date.
		expect(screen.queryByText(/legacy_file/)).toBeNull();
		expect(screen.queryByText("N/A")).toBeNull();
		expect(screen.queryByText(/–.*2026/)).toBeNull();
	});

	it("stamps each state from the exact approval state, never from a stage label", () => {
		reads.set(API.branchTerms, {
			count: 4,
			terms: [
				terms({ name: "T1", tor_name: "Approved one", approval_state: "Approved" }),
				terms({ name: "T2", tor_name: "Reviewing one", approval_state: "In Review" }),
				terms({
					name: "T3",
					tor_name: "Draft one",
					docstatus: 0,
					is_draft: true,
					is_submitted: false,
					approval_state: null,
				}),
				terms({ name: "T4", tor_name: "Rejected one", approval_state: "Rejected" }),
			],
			states: ["Draft", "Submitted", "In Review", "Approved", "Rejected", "Withdrawn", "Expired"],
			governed: true,
		});

		show(<TermsList />, "/admin/deployments/terms");

		// One stamp per card, plus the same word in the filter's option list.
		expect(screen.getAllByText("Approved").length).toBeGreaterThan(0);
		expect(screen.getByText("In review")).toBeTruthy();
		expect(screen.getAllByText("Draft").length).toBeGreaterThan(0);
		expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
		// A draft is the one you continue writing; the rest you open or review.
		expect(screen.getByText("Continue writing")).toBeTruthy();
		expect(screen.getByText("Review document")).toBeTruthy();
	});

	it("offers only the seven exact states as a filter, from the server's own list", async () => {
		const states = ["Draft", "Submitted", "In Review", "Approved", "Rejected", "Withdrawn", "Expired"];
		reads.set(API.branchTerms, { count: 0, terms: [], states, governed: true });

		show(<TermsList />, "/admin/deployments/terms");

		const options = Array.from(
			(screen.getByLabelText("Approval state") as HTMLSelectElement).options,
		).map((option) => option.value);

		expect(options).toEqual(["", ...states]);

		await act(async () => {
			fireEvent.change(screen.getByLabelText("Approval state"), {
				target: { value: "In Review" },
			});
		});

		expect(argsFor(API.branchTerms)).toMatchObject({ state: "In Review" });
	});

	it("says a society that routes nothing has submitted terms rather than draft ones", () => {
		reads.set(API.branchTerms, {
			count: 1,
			// Frozen wording, and no approval workflow governs terms here.
			terms: [terms({ is_governed: false, approval_state: null })],
			states: [],
			governed: false,
		});

		show(<TermsList />, "/admin/deployments/terms");

		// Green: on a society that does not route terms, submitted is final.
		expect(screen.getByText("Submitted").className).toContain("text-success");
	});

	it("offers no approval filter where terms are not routed for approval", () => {
		reads.set(API.branchTerms, {
			count: 1,
			terms: [terms({ is_governed: false, approval_state: null })],
			states: ["Draft", "Submitted", "In Review", "Approved", "Rejected", "Withdrawn", "Expired"],
			governed: false,
		});

		show(<TermsList />, "/admin/deployments/terms");

		expect(screen.queryByLabelText("Approval state")).toBeNull();
		expect(screen.queryByText("Approved")).toBeNull();
	});
});

/* ------------------------------------------------------- create deployment */

describe("creating a deployment", () => {
	const offered = (name: string, start: string | null, end: string | null) =>
		({
			name,
			tor_name: name,
			project_name: null,
			is_offered: true,
			expected_start_date: start,
			expected_end_date: end,
		}) as TermsOfReference;

	beforeEach(() => {
		reads.set(API.branchTerms, {
			count: 3,
			terms: [
				offered("Floods", "2026-09-14", "2026-09-25"),
				offered("Cholera", "2026-10-01", "2026-10-20"),
				offered("Undated", null, null),
			],
			states: [],
		});
		reads.set(API.deploymentOptions, { email_templates: [] });
		reads.set(API.deploymentSetup, {
			level: "County",
			counties: [{ name: "GEO-1", place_name: "Geita", point: null, branch_office: null }],
			professions: [],
		});
	});

	const pick = (container: HTMLElement, name: string) =>
		fireEvent.change(container.querySelector("#new-deployment-terms")!, { target: { value: name } });
	const dates = (container: HTMLElement) =>
		Array.from(container.querySelectorAll<HTMLInputElement>('input[type="date"]')).map((input) => input.value);

	it("moves the dates when a different terms of reference is chosen", () => {
		const { container } = show(<DeploymentCreate />, "/admin/deployments/new");

		pick(container, "Floods");
		expect(dates(container)).toEqual(["2026-09-14", "2026-09-25"]);

		pick(container, "Cholera");
		expect(dates(container)).toEqual(["2026-10-01", "2026-10-20"]);
	});

	it("clears the old terms' dates when the new one sets none", () => {
		const { container } = show(<DeploymentCreate />, "/admin/deployments/new");

		pick(container, "Floods");
		pick(container, "Undated");

		expect(dates(container)).toEqual(["", ""]);
	});

	it("keeps a date the coordinator typed", () => {
		const { container } = show(<DeploymentCreate />, "/admin/deployments/new");

		pick(container, "Floods");
		fireEvent.change(container.querySelectorAll('input[type="date"]')[0], { target: { value: "2026-09-16" } });
		pick(container, "Cholera");

		expect(dates(container)).toEqual(["2026-09-16", "2026-10-20"]);
	});
});

/* -------------------------------------------------------- a deployment's roster */

describe("a deployment's roster", () => {
	// Every status in `assignment.STATUSES`, on the server.
	const STATUSES = [
		"Assigned", "Pending", "Accepted", "Declined", "Withdrawn",
		"Expired", "Participated", "Partial Attendance", "No Show", "Replaced",
	];

	const roster = (statuses: string[]) => {
		const participants = statuses.map((status) => ({
			name: `DPA-${status}`,
			full_name: `Person ${status}`,
			status,
			invited_on: "2026-10-14 09:00:00",
			joined_on: null,
		}));

		show(
			<Roster
				deployment={{ ...deployment(), can_write: true, participants } as unknown as DeploymentDetail}
				busy={null}
				onAct={() => Promise.resolve()}
				onFind={() => {}}
				finding={false}
			/>,
			"/admin/deployments/list/DEP-0001",
		);
	};

	it("shows everybody who was asked, whatever came of it", () => {
		roster(STATUSES);

		for (const status of STATUSES) expect(screen.getByText(`Person ${status}`)).toBeTruthy();
	});

	it("says who never replied, and when they were asked", () => {
		roster(["Expired"]);

		expect(screen.getByText("No reply (1)")).toBeTruthy();
		expect(screen.getByText(/^asked .*2026/)).toBeTruthy();
	});
});
