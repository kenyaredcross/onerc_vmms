import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FileLink } from "./FilePreview";

describe("a link to a file", () => {
	it("keeps the name a person gave it", () => {
		render(<FileLink url="/files/a" name="Good conduct 2026.pdf" />);
		expect(screen.getByRole("link", { name: "Good conduct 2026.pdf" })).toBeTruthy();
	});

	it("says what opens when the system made the name up", () => {
		const hash = "20f13d7036a821e7b15ef4860333e770814cf0c4e62dc0ddea57b0c6720f6c0b";
		render(
			<>
				<FileLink url="/files/a" name={`vmms-${hash}.pdf`} />
				<FileLink url="/files/b" name={`vmms-${hash}.jpg`} />
			</>,
		);
		expect(screen.getByRole("link", { name: "View PDF" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "View image" })).toBeTruthy();
	});
});
