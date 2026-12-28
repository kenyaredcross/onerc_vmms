import { act, fireEvent, screen, within } from "@testing-library/react";
import { createContext } from "react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { API } from "../lib/api";
import { mount } from "../test/harness";
import type { TicketDetail, TicketList } from "./types";

const reads = new Map<string, unknown>();
const posted: Array<{ path: string; payload: Record<string, unknown> }> = [];

vi.mock("frappe-react-sdk", async (importOriginal) => {
	const actual = (await importOriginal()) as { default: Record<string, unknown> };
	const call = {
		post: (path: string, payload: Record<string, unknown>) => {
			posted.push({ path, payload });
			return Promise.resolve({ message: { name: "42" } });
		},
	};
	return {
		...actual.default,
		default: actual.default,
		FrappeContext: createContext({ call }),
		FrappeProvider: ({ children }: { children: React.ReactNode }) => children,
		useFrappeGetCall: (path: string) => ({
			data: { message: reads.get(path) },
			error: null,
			isLoading: false,
			mutate: () => Promise.resolve(undefined),
		}),
		useFrappeFileUpload: () => ({ upload: vi.fn(), loading: false }),
	};
});

const { default: Help } = await import("./Help");
const { default: Tickets, RaiseTicket, TicketRecord } = await import("./Tickets");

const ROW = { name: "7", subject: "My card is missing", state: "answered", raised_on: "2026-12-01", updated_on: "2026-12-02" } as const;

const ticket = (over: Partial<TicketDetail> = {}): TicketDetail => ({
	name: "7",
	subject: "My card is missing",
	state: "answered",
	raised_on: "2026-12-01",
	can_reply: true,
	can_close: true,
	feedback_choices: ["Clear guidance given"],
	feedback_required: true,
	messages: [
		{ key: "a", mine: true, author: null, content: "<p>Where is it?</p>", sent_on: "2026-12-01", files: [] },
		{ key: "b", mine: false, author: "Achieng", content: "<p>On its way.</p>", sent_on: "2026-12-02", files: [{ key: "F1", name: "card.pdf" }] },
	],
	...over,
});

const list = (over: Partial<TicketList> = {}) =>
	reads.set(API.myTickets, { available: true, tickets: [ROW, { ...ROW, name: "3", subject: "Old one", state: "closed" }], ...over });

const at = (route: string) =>
	mount(
		<Routes>
			<Route path="/help" element={<Help />} />
			<Route path="/help/tickets" element={<Tickets />} />
			<Route path="/help/tickets/new" element={<RaiseTicket />} />
			<Route path="/help/tickets/:name" element={<TicketRecord />} />
		</Routes>,
		{ route },
	);

beforeEach(() => {
	reads.clear();
	posted.length = 0;
	reads.set(API.faq, { categories: [], count: 0 });
	reads.set(API.myTicket, ticket());
	list();
});

describe("My tickets, inside Help", () => {
	it("is a tab beside the answers", () => {
		at("/help");
		fireEvent.click(screen.getByRole("tab", { name: /My tickets/ }));
		expect(screen.getByRole("link", { name: /My card is missing/ }).getAttribute("href")).toBe("/help/tickets/7");
		expect(screen.getByText("Waiting for your reply")).toBeTruthy();
	});

	it("is not offered where there is no Helpdesk", () => {
		list({ available: false, tickets: [] });
		at("/help");
		expect(screen.queryByRole("tab")).toBeNull();
		expect(screen.queryByText("Raise a ticket")).toBeNull();
	});

	it("keeps closed tickets under their own filter", () => {
		at("/help/tickets");
		expect(screen.queryByText("Old one")).toBeNull();
		fireEvent.click(screen.getByRole("tab", { name: /Closed/ }));
		expect(screen.getByText("Old one")).toBeTruthy();
	});

	it("sends a new ticket only once it has a subject and a message", async () => {
		at("/help/tickets/new");
		const send = screen.getByRole("button", { name: "Send ticket" });
		fireEvent.click(send);
		expect(screen.getByText("Enter a subject")).toBeTruthy();
		fireEvent.change(screen.getByLabelText(/^Subject/), { target: { value: "Card" } });
		fireEvent.click(send);
		expect(screen.getByText("Describe the problem")).toBeTruthy();
		expect(posted).toHaveLength(0);

		fireEvent.change(screen.getByLabelText(/^What do you need/), { target: { value: "Missing" } });
		await act(async () => void fireEvent.click(send));
		expect(posted).toEqual([{ path: API.raiseTicket, payload: { subject: "Card", message: "Missing", attachments: [] } }]);
		// Lands on the ticket itself.
		expect(screen.getByRole("list", { name: "Conversation" })).toBeTruthy();
	});

	it("shows who said what, and opens files through the ticket", () => {
		at("/help/tickets/7");
		const [mine, theirs] = within(screen.getByRole("list", { name: "Conversation" })).getAllByText(/^(You|Achieng)$/);
		expect([mine.textContent, theirs.textContent]).toEqual(["You", "Achieng"]);
		expect(screen.getByRole("link", { name: /card\.pdf/ }).getAttribute("href")).toBe(
			`/api/method/${API.ticketAttachment}?name=7&file=F1`,
		);
	});

	it("sends a reply", async () => {
		at("/help/tickets/7");
		fireEvent.change(screen.getByLabelText(/^Reply/), { target: { value: "Thanks" } });
		await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send reply" })));
		expect(posted).toEqual([{ path: API.replyToTicket, payload: { name: "7", message: "Thanks", attachments: [] } }]);
	});

	it("asks for the rating Helpdesk insists on before closing", async () => {
		at("/help/tickets/7");
		fireEvent.click(screen.getByRole("button", { name: "Close ticket" }));
		const dialog = within(screen.getByRole("dialog"));
		fireEvent.click(dialog.getByRole("button", { name: "Close ticket" }));
		expect(dialog.getByText("Say how the support was")).toBeTruthy();
		expect(posted).toHaveLength(0);

		fireEvent.change(dialog.getByLabelText(/^How was the support/), { target: { value: "Clear guidance given" } });
		await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Close ticket" })));
		expect(posted).toEqual([{ path: API.closeTicket, payload: { name: "7", feedback: "Clear guidance given" } }]);
	});

	it("offers a new ticket instead of a reply once closed", () => {
		reads.set(API.myTicket, ticket({ state: "closed", can_reply: false, can_close: false }));
		at("/help/tickets/7");
		expect(screen.queryByLabelText(/^Reply/)).toBeNull();
		expect(screen.getByRole("link", { name: "Raise a ticket" })).toBeTruthy();
	});
});
