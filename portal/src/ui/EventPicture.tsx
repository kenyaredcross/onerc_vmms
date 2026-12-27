import { dateTile } from "../lib/format";
import type { EventCard } from "../portal/types";
import { cx } from "./primitives";

/**
 * The top of an event card: its picture, its date, its category, and whether it
 * is free. Shared by the public page and the portal's events, so an event looks
 * the same before and after somebody signs in.
 *
 * A picture is optional in Buzz. `fallback` is one the society has already
 * chosen for its own page; without it the band is a plain panel in its colours.
 */
export function EventPicture({ row, className, fallback }: { row: EventCard; className?: string; fallback?: string }) {
	const { month, day } = dateTile(row.start_date);
	const image = row.image || fallback;

	return (
		<div className={cx("relative flex-none overflow-hidden", className)}>
			{image ? (
				<img
					src={image}
					alt=""
					loading="lazy"
					className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
				/>
			) : (
				<div aria-hidden="true" className="h-full w-full bg-gradient-to-br from-rail via-rail to-blue/70" />
			)}

			<div className="absolute left-3 top-3 rounded-lg border border-card-line bg-white/95 px-2.5 py-1.5 text-center backdrop-blur">
				<div className="text-[13px] font-semibold leading-none text-ink">{day}</div>
				<div className="text-[8px] font-bold uppercase tracking-wider text-blue">{month}</div>
			</div>

			{row.category && (
				<span className="absolute right-2.5 top-2.5 max-w-[60%] truncate rounded-full bg-rail/80 px-2 py-0.5 text-[9.5px] font-bold text-white backdrop-blur">
					{row.category}
				</span>
			)}

			{/* Only "Free", never a price: what an event costs is a ticket type, and
			    those are shown where the ticket is chosen. */}
			{row.free && (
				<span className="absolute bottom-2.5 right-2.5 rounded-full bg-success-soft px-2 py-0.5 text-[9.5px] font-bold text-success">
					Free
				</span>
			)}
		</div>
	);
}
