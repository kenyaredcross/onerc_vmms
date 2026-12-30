import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const DURATION = 1500;

/** Movement is for a browser that can say what is on screen, and a reader who has not asked for less. */
export function canAnimate(): boolean {
	return (
		typeof IntersectionObserver !== "undefined" &&
		!window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/** True once the element has been scrolled into view, and at once where nothing animates. */
export function useSeen<T extends Element>(): [RefObject<T | null>, boolean] {
	const ref = useRef<T>(null);
	const [seen, setSeen] = useState(() => !canAnimate());

	useEffect(() => {
		if (seen || !ref.current) return;

		const observer = new IntersectionObserver((entries) => {
			if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
		});
		observer.observe(ref.current);

		return () => observer.disconnect();
	}, [seen]);

	return [ref, seen];
}

/**
 * A figure that counts up to its value the first time it is seen, and moves on
 * from where it was when the value changes.
 *
 * React always renders the real value; the steps are written over it before the
 * browser paints. So a page that cannot animate simply shows the number.
 */
export function CountUp({
	value,
	format = (figure) => Math.round(figure).toLocaleString(),
}: {
	value: number;
	format?: (figure: number) => string;
}) {
	const [ref, seen] = useSeen<HTMLSpanElement>();
	const shown = useRef(0);
	const formatter = useRef(format);
	formatter.current = format;

	useLayoutEffect(() => {
		const text = ref.current?.firstChild;
		if (!text || !canAnimate()) return;

		const from = shown.current;
		const write = (figure: number) => {
			shown.current = figure;
			text.nodeValue = formatter.current(figure);
		};
		write(from);
		if (!seen || from === value) return;

		let frame = 0;
		let start: number | null = null;
		const step = (now: number) => {
			start ??= now;
			const progress = Math.min(1, (now - start) / DURATION);
			write(progress === 1 ? value : from + (value - from) * (1 - (1 - progress) ** 3));
			if (progress < 1) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);

		return () => cancelAnimationFrame(frame);
	}, [ref, seen, value]);

	return <span ref={ref} data-no-translate>{format(value)}</span>;
}
