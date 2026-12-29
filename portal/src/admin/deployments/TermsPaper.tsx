import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { termsFirstPageUrl } from "../../lib/api";
import { formatDate, geoPath } from "../../lib/format";
import type { TermsOfReference } from "../../portal/types";
import { CrossMark, type Branding } from "../../ui/brand";
import { Icon } from "../../ui/icons";
import { cx } from "../../ui/primitives";

/**
 * One terms of reference as a page on a shelf, on the society's letterhead.
 *
 * The page carries its own document: the opening of terms written here, or a
 * picture of the first page of terms attached as a file.
 */
export function TermsPaper({ row, branding }: { row: TermsOfReference; branding: Branding | null }) {
	const stamp = stampFor(row);
	const attachment = row.attachment;

	return (
		<Link
			to={`/admin/deployments/terms/${encodeURIComponent(row.name)}`}
			aria-label={`${row.tor_name}, ${stamp.label}`}
			className="group relative flex aspect-[148/210] w-full min-w-0 flex-col overflow-hidden rounded-[5px] border border-card-line bg-white px-5 pb-4 pt-5 text-ink shadow-[0_1px_2px_theme(colors.navy.DEFAULT/0.06),0_10px_24px_-8px_theme(colors.navy.DEFAULT/0.14)] transition duration-200 hover:-translate-y-1 hover:shadow-[0_2px_4px_theme(colors.navy.DEFAULT/0.08),0_22px_40px_-12px_theme(colors.navy.DEFAULT/0.26)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue motion-reduce:transition-none motion-reduce:hover:translate-y-0"
		>
			{/* The turned corner: the canvas showing through, then the back of the page. */}
			<span
				aria-hidden="true"
				className="absolute -right-px -top-px h-8 w-8 bg-canvas [clip-path:polygon(0_0,100%_0,100%_100%)]"
			/>
			<span
				aria-hidden="true"
				className="absolute -right-px -top-px h-8 w-8 rounded-bl-[4px] border-b border-l border-card-line bg-gradient-to-tr from-surface to-white shadow-[-2px_2px_4px_theme(colors.navy.DEFAULT/0.10)] [clip-path:polygon(0_0,100%_100%,0_100%)]"
			/>

			<header className="flex flex-none items-center gap-2.5 pr-8">
				{branding?.logo ? (
					<img src={branding.logo} alt="" className="-my-2 h-12 max-w-[96px] flex-none object-contain" />
				) : (
					<span className="flex-none text-signal">
						<CrossMark size={22} />
					</span>
				)}
				<div className="min-w-0">
					<strong className="block truncate text-[11.5px] font-semibold leading-tight">
						{branding?.name ?? "National Society"}
					</strong>
					<span className="block text-[9.5px] text-muted">Operations Directorate</span>
				</div>
			</header>

			<div aria-hidden="true" className="mt-3 flex h-0.5 flex-none bg-rail">
				<span className={cx("w-1/3", row.is_draft ? "bg-slate-faint" : "bg-signal")} />
			</div>

			<div className="mt-3 flex flex-none items-start justify-between gap-3">
				<div className="min-w-0">
					<p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-signal">Terms of Reference</p>
					<p className="mt-0.5 truncate text-[9.5px] text-muted">{referenceOf(row)}</p>
				</div>
				<em
					className={cx(
						"flex-none -rotate-[5deg] rounded-[3px] border-2 px-2 py-0.5 text-[9px] font-bold uppercase not-italic tracking-[0.08em]",
						stamp.tone,
					)}
				>
					{stamp.label}
				</em>
			</div>

			<h3 className="mt-2.5 line-clamp-3 flex-none text-[16px] font-bold leading-snug tracking-[-0.01em] group-hover:text-blue-press">
				{row.tor_name}
			</h3>
			{row.project_name && !/^n\/?a$/i.test(row.project_name.trim()) && !sameWords(row.project_name, row.tor_name) && (
				<p className="mt-1 line-clamp-1 flex-none text-[11px] text-muted">{row.project_name}</p>
			)}

			<dl className="mt-3 grid flex-none grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-y border-card-line py-2.5 text-[11px]">
				<Fact label="Location">{row.geo_scope_path ? geoPath(row.geo_scope_path) : "All areas"}</Fact>
				<Fact label="Period">{periodOf(row)}</Fact>
			</dl>

			{attachment ? (
				<AttachedPage name={row.name} attachment={attachment} />
			) : (
				<Opening row={row} />
			)}

			<footer className="mt-3 flex flex-none items-center justify-between gap-3 border-t border-card-line pt-2.5 text-[10.5px]">
				<span className="flex min-w-0 items-center gap-1.5 text-muted">
					<Icon.file size={13} className="flex-none" />
					<span className="truncate">{attachment ? "Uploaded document" : "Written here"}</span>
				</span>
				<strong className="flex flex-none items-center gap-1.5 font-semibold group-hover:text-blue-press">
					{stamp.action}
					<Icon.arrow size={13} />
				</strong>
			</footer>
		</Link>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<>
			<dt className="pt-px text-[9px] font-bold uppercase tracking-[0.08em] text-muted">{label}</dt>
			<dd className="truncate">{children}</dd>
		</>
	);
}

/** The document's own first words, running off the bottom of the page. */
function Opening({ row }: { row: TermsOfReference }) {
	const objectives = row.opening?.objectives ?? [];
	const background = row.opening?.background;

	return (
		<div className="min-h-0 flex-1 overflow-hidden pt-3 text-[11px] leading-relaxed text-slate-strong [mask-image:linear-gradient(to_bottom,black_72%,transparent)]">
			{row.purpose && <Passage title="Purpose">{row.purpose}</Passage>}
			{objectives.length > 0 && (
				<Passage title="Objectives">
					<ol className="list-decimal space-y-1 pl-4 marker:font-semibold marker:text-muted">
						{objectives.map((objective, index) => (
							<li key={index}>{objective}</li>
						))}
					</ol>
				</Passage>
			)}
			{background && <Passage title="Background">{background}</Passage>}
			{!row.purpose && objectives.length === 0 && !background && (
				<p className="text-muted">Nothing written yet.</p>
			)}
		</div>
	);
}

function Passage({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div className="mb-3">
			<h4 className="mb-1 text-[9px] font-bold uppercase tracking-[0.08em] text-muted">{title}</h4>
			<div className="whitespace-pre-line">{children}</div>
		</div>
	);
}

/** The attached file's first page, or its name where it has none to draw. */
function AttachedPage({
	name,
	attachment,
}: {
	name: string;
	attachment: NonNullable<TermsOfReference["attachment"]>;
}) {
	const [failed, setFailed] = useState(false);

	return (
		<div className="mt-3 min-h-0 flex-1 overflow-hidden rounded-[3px] bg-surface px-4 pt-3">
			{attachment.has_page && !failed ? (
				<img
					src={termsFirstPageUrl(name)}
					alt=""
					loading="lazy"
					onError={() => setFailed(true)}
					className="h-full w-full rounded-t-[2px] bg-white object-cover object-top shadow-[0_2px_10px_theme(colors.navy.DEFAULT/0.18)]"
				/>
			) : attachment.text ? (
				<div className="h-full overflow-hidden rounded-t-[2px] bg-white px-5 pt-5 text-[9.5px] leading-relaxed text-slate-strong shadow-[0_2px_10px_theme(colors.navy.DEFAULT/0.18)]">
					{attachment.text.split("\n").map((line, index) => (
						<p key={index} className="mb-1.5">{line}</p>
					))}
				</div>
			) : (
				<div className="flex h-full flex-col items-center justify-center gap-2 rounded-t-[2px] bg-white px-4 text-center shadow-[0_2px_10px_theme(colors.navy.DEFAULT/0.18)]">
					<Icon.file size={30} className="text-slate-faint" />
					<span className="line-clamp-2 break-words text-[11px] font-semibold">{attachment.file_name}</span>
				</div>
			)}
		</div>
	);
}

/** The reference staff use. One the old system's import made up tells nobody anything. */
function referenceOf(row: TermsOfReference): string {
	const reference = row.tor_key || row.name;
	return /^legacy_(file_)?[0-9a-f]{12,}$/i.test(reference) ? "From the previous system" : reference;
}

function periodOf(row: TermsOfReference): string {
	const { expected_start_date: start, expected_end_date: end, default_duration_days: days } = row;

	if (start) {
		const [from, until] = [formatDate(start), end ? formatDate(end) : ""];
		return until && until !== from ? `${from} – ${until}` : from;
	}
	if (days) return `${days} ${days === 1 ? "day" : "days"}`;
	return "Not scheduled";
}

function sameWords(one: string, other: string): boolean {
	return one.trim().toLowerCase() === other.trim().toLowerCase();
}

/**
 * What the stamp on a terms of reference says, and what opening it will do.
 *
 * Two facts decide it and neither is a stage label: `docstatus`, which is
 * whether the wording is still editable, and `approval_state`, which is one of
 * the seven in `states.py`. A society with no approval workflow configured for
 * terms has no `approval_state` at all, and "Submitted" is then the honest word
 * — the wording is frozen and nobody was asked, which is what that society
 * configured.
 */
export function stampFor(row: TermsOfReference): { label: string; tone: string; action: string } {
	if (row.is_draft) {
		return {
			label: "Draft",
			tone: "border-slate-faint bg-white text-slate-strong",
			// Attached terms have nothing here to write.
			action: row.attachment ? "Open document" : "Continue writing",
		};
	}

	if (row.is_cancelled) {
		return { label: "Cancelled", tone: "border-card-line bg-surface text-muted", action: "Open document" };
	}

	switch (row.approval_state) {
		case "Approved":
			return {
				label: "Approved",
				tone: "border-success-line bg-success-soft text-success",
				action: "Open document",
			};
		case "Submitted":
		case "In Review":
			return {
				label: "In review",
				tone: "border-warning-line bg-warning-soft text-warning",
				action: "Review document",
			};
		case "Rejected":
			return {
				label: "Rejected",
				tone: "border-danger-line bg-danger-soft text-danger",
				action: "Open document",
			};
		case "Withdrawn":
		case "Expired":
			return {
				label: row.approval_state,
				tone: "border-card-line bg-surface text-muted",
				action: "Open document",
			};
		default:
			// Frozen wording with no approval workflow governing it. Not "draft"
			// and not "approved": nobody was asked, because this society did not
			// ask for anybody to be. Green all the same, because on such a society
			// submitting is the final word and the document is ready to deploy
			// under — the same thing Approved means where approval is asked for.
			return row.is_active
				? {
						label: "Submitted",
						tone: "border-success-line bg-success-soft text-success",
						action: "Open document",
					}
				: { label: "Retired", tone: "border-card-line bg-surface text-slate-strong", action: "Open document" };
	}
}
