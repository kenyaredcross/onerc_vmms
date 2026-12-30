import { useId, useState } from "react";

import { cx } from "./primitives";

/** An on/off switch with its words beside it. */
export function Switch({
	label,
	on,
	onChange,
}: {
	label: string;
	on: boolean;
	onChange: (on: boolean) => void;
}) {
	const id = useId();

	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			aria-labelledby={id}
			onClick={() => onChange(!on)}
			className="inline-flex items-center gap-2 text-[12px] font-semibold text-muted"
		>
			<span id={id}>{label}</span>
			<span
				aria-hidden="true"
				className={cx(
					"relative inline-block h-5 w-9 flex-none rounded-full transition",
					on ? "bg-navy" : "bg-rail-line",
				)}
			>
				<span
					className={cx(
						"absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all",
						on ? "left-[18px]" : "left-0.5",
					)}
				/>
			</span>
		</button>
	);
}

/**
 * A yes or no this reader chose, remembered in their browser. Off until they
 * ask; a browser that will not store it simply starts off each time.
 */
export function useRemembered(key: string): [boolean, (on: boolean) => void] {
	const [on, setOn] = useState(() => {
		try {
			return window.localStorage.getItem(key) === "on";
		} catch {
			return false;
		}
	});

	return [
		on,
		(next) => {
			setOn(next);
			try {
				window.localStorage.setItem(key, next ? "on" : "off");
			} catch {
				// Not stored: the switch still works on this page.
			}
		},
	];
}
