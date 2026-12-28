import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Combo, MultiCombo } from "./form";

const HINT = /type above to search the full list/i;
const SKILLS = ["Counselling", "Driving", "First Aid", "IT", "Logistics", "Welding"].map((label) => ({
	key: label,
	label,
	description: label === "IT" ? "Computers, data entry and digital tools." : null,
}));

const multi = (options = SKILLS) =>
	render(<MultiCombo label="Skills" options={options} selected={[]} onToggle={vi.fn()} />);

describe("searchable pickers", () => {
	it("says the list can be searched, until somebody is searching it", () => {
		multi();
		const input = screen.getByRole("combobox");
		expect(screen.queryByText(HINT)).toBeNull();

		fireEvent.focus(input);
		expect(input.getAttribute("aria-describedby")).toBe(screen.getByText(HINT).id);

		fireEvent.change(input, { target: { value: "weld" } });
		expect(screen.queryByText(HINT)).toBeNull();
		expect(screen.getAllByRole("option")).toHaveLength(1);
	});

	it("says nothing over a list short enough to read", () => {
		multi(SKILLS.slice(0, 3));
		fireEvent.focus(screen.getByRole("combobox"));
		expect(screen.queryByText(HINT)).toBeNull();
	});

	it("finds an option by its description", () => {
		multi();
		fireEvent.change(screen.getByRole("combobox"), { target: { value: "computers" } });
		expect(screen.getAllByRole("option")).toHaveLength(1);
		expect(screen.getByText("IT")).toBeTruthy();
	});

	it("lists every option of a long single select", () => {
		const options = Array.from({ length: 200 }, (_, index) => `Country ${index}`);
		render(<Combo value="" onChange={vi.fn()} options={options} />);
		fireEvent.focus(screen.getByRole("combobox"));
		expect(screen.getByText(HINT)).toBeTruthy();
		expect(screen.getAllByRole("option")).toHaveLength(200);
	});
});
