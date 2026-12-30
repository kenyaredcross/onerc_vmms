import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";

import { CountUp } from "./CountUp";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("a figure that counts up", () => {
	it("shows the number straight away where nothing can animate", () => {
		const { container } = render(<CountUp value={1505} />);

		expect(container.textContent).toBe((1505).toLocaleString());
	});

	it("waits at zero until it is seen, lands on the exact number, and moves on when it changes", () => {
		vi.useFakeTimers();
		let see = () => {};
		vi.stubGlobal(
			"IntersectionObserver",
			class {
				constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
					see = () => callback([{ isIntersecting: true }]);
				}
				observe() {}
				disconnect() {}
			},
		);
		const { container, rerender } = render(<CountUp value={77} />);
		expect(container.textContent).toBe("0");

		act(() => see());
		act(() => void vi.advanceTimersByTime(300));
		expect(Number(container.textContent)).toBeGreaterThan(0);
		expect(Number(container.textContent)).toBeLessThan(77);
		act(() => void vi.advanceTimersByTime(1600));
		expect(container.textContent).toBe("77");

		rerender(<CountUp value={12} />);
		expect(container.textContent).toBe("77");
		act(() => void vi.advanceTimersByTime(1600));
		expect(container.textContent).toBe("12");
	});
});
