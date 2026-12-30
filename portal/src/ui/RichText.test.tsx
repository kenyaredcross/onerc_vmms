import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RichText, pasted } from "./RichText";

afterEach(cleanup);

describe("RichText", () => {
	it("shows stored HTML as writing, and gives nothing back until it is edited", () => {
		const onChange = vi.fn();
		render(<RichText label="About" value="<p>Join us.</p><p>Bring <strong>water</strong>.</p>" onChange={onChange} />);
		const box = screen.getByRole("textbox", { name: "About" });

		expect(box.textContent).toBe("Join us.Bring water.");
		expect(box.querySelectorAll("p")).toHaveLength(2);
		expect(onChange).not.toHaveBeenCalled();

		box.innerHTML = "<p>Changed</p>";
		fireEvent.input(box);
		expect(onChange).toHaveBeenLastCalledWith("<p>Changed</p>");

		box.innerHTML = "<p><br></p>";
		fireEvent.input(box);
		expect(onChange).toHaveBeenLastCalledWith("");
	});

	it("never runs what was stored", () => {
		render(<RichText label="About" value={'<p onclick="x()">Hi</p><script>x()</script><a href="javascript:x()">a</a>'} onChange={() => {}} />);
		expect(screen.getByRole("textbox").innerHTML).toBe("<p>Hi</p><a>a</a>");
	});

	it("shows plain text with its paragraphs", () => {
		render(<RichText label="About" value={"One & two\n\nThree"} onChange={() => {}} />);
		expect(screen.getByRole("textbox").innerHTML).toBe("<p>One &amp; two</p><p>Three</p>");
	});

	it("keeps the structure of a paste and drops its styling", () => {
		expect(
			pasted('<style>p{}</style><h1 style="color:red">Day</h1><div><span style="font-size:20px">Bring <b>ID</b></span></div><ul><li>One</li></ul><a href="javascript:x()">bad</a>'),
		).toBe("<h2>Day</h2><p>Bring <strong>ID</strong></p><ul><li>One</li></ul>bad");
	});

	it("refuses a link that is not an address", () => {
		render(<RichText label="About" value="" onChange={() => {}} />);
		fireEvent.click(screen.getByRole("button", { name: "Add link" }));
		const input = screen.getByLabelText("Link address");
		fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
		fireEvent.keyDown(input, { key: "Enter" });
		expect(screen.getByRole("alert")).toBeTruthy();
	});
});
