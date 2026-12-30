import { useEffect, useId, useRef, useState, type ClipboardEvent, type ReactNode } from "react";

import { Button, cx } from "./primitives";

/**
 * Formatted writing for a field stored as HTML, so nobody has to read or type tags.
 *
 * Takes and gives HTML. Nothing is given back until somebody edits, so opening
 * and saving a record leaves markup written elsewhere exactly as it was. The
 * server still sanitises what it stores.
 */
export function RichText({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (html: string) => void;
}) {
	const id = useId();
	const page = useRef<HTMLDivElement>(null);
	const range = useRef<Range | null>(null);
	const given = useRef<string | null>(null);
	const [active, setActive] = useState<Record<string, boolean>>({});
	const [linking, setLinking] = useState(false);
	const [address, setAddress] = useState("");
	const [badAddress, setBadAddress] = useState(false);

	// Written only when the value changed somewhere else: rewriting it as
	// somebody types would send the cursor back to the start.
	useEffect(() => {
		if (page.current && value !== given.current) {
			page.current.innerHTML = shown(value);
			given.current = value;
		}
	}, [value]);

	useEffect(() => {
		const look = () => {
			const selection = document.getSelection();
			if (!selection?.rangeCount || !page.current?.contains(selection.anchorNode)) return;

			range.current = selection.getRangeAt(0).cloneRange();
			const at = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode?.parentElement;
			setActive({
				bold: Boolean(document.queryCommandState?.("bold")),
				italic: Boolean(document.queryCommandState?.("italic")),
				heading: Boolean(at?.closest("h1,h2,h3,h4")),
				bullets: Boolean(at?.closest("ul")),
				numbers: Boolean(at?.closest("ol")),
				link: Boolean(at?.closest("a")),
			});
		};

		document.addEventListener("selectionchange", look);
		return () => document.removeEventListener("selectionchange", look);
	}, []);

	const give = () => {
		const box = page.current;
		if (!box) return;

		const empty = !box.textContent?.trim() && !box.querySelector("img,iframe,video,table,hr");
		given.current = empty ? "" : box.innerHTML;
		onChange(given.current);
	};

	/** Browsers build a list inside the paragraph it came from, which is not valid HTML. */
	const freeLists = () => {
		const selection = document.getSelection();

		page.current?.querySelectorAll("p > ul, p > ol").forEach((list) => {
			const wrapper = list.parentElement;
			if (!wrapper || !selection) return;

			const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
			wrapper.replaceWith(...wrapper.childNodes);
			if (anchorNode?.isConnected && focusNode?.isConnected) {
				selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
			}
		});
	};

	const run = (command: string, argument?: string) => {
		const selection = document.getSelection();
		// Put back only when it was lost, to the link box for one. The remembered
		// range drifts as the page changes; the live one does not.
		if (!page.current?.contains(selection?.anchorNode ?? null) || document.activeElement !== page.current) {
			const kept = range.current;
			page.current?.focus();
			if (kept) {
				selection?.removeAllRanges();
				selection?.addRange(kept);
			}
		}
		document.execCommand?.("styleWithCSS", false, "false");

		// Making a list rewrites the words, and the cursor would be left at their start.
		const typedTo = /List$/.test(command) && page.current ? charactersBefore(page.current) : null;
		document.execCommand?.(command, false, argument);
		freeLists();
		if (typedTo && page.current) placeCursor(page.current, typedTo);
		give();
	};

	const paste = (event: ClipboardEvent) => {
		event.preventDefault();
		const html = event.clipboardData.getData("text/html");
		const text = event.clipboardData.getData("text/plain");
		document.execCommand?.("insertHTML", false, html ? pasted(html) : paragraphs(text));
		give();
	};

	const addLink = () => {
		const url = linkTo(address);
		if (!url) return setBadAddress(true);

		if (range.current?.collapsed && !active.link) run("insertHTML", `<a href="${escaped(url)}">${escaped(address.trim())}</a>`);
		else run("createLink", url);
		setLinking(false);
	};

	const tool = (name: string, title: string, face: ReactNode, act: () => void) => (
		<button
			type="button"
			aria-label={title}
			title={title}
			aria-pressed={Boolean(active[name])}
			// Keeps the words selected while the button is pressed.
			onMouseDown={(event) => event.preventDefault()}
			onClick={act}
			className={cx(
				"grid h-8 min-w-8 place-items-center rounded-lg px-2 text-[13px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue",
				active[name] ? "bg-rail text-white" : "text-ink hover:bg-surface",
			)}
		>
			{face}
		</button>
	);

	return (
		<div>
			<span id={id} className="block text-[12px] font-semibold text-ink">{label}</span>
			<div className="mt-1 overflow-hidden rounded-xl border border-card-line bg-white focus-within:border-blue">
				<div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-1 border-b border-card-line px-2 py-1.5">
					{tool("bold", "Bold", <strong data-no-translate>B</strong>, () => run("bold"))}
					{tool("italic", "Italic", <em data-no-translate className="font-serif">I</em>, () => run("italic"))}
					{tool("heading", "Heading", <span className="font-semibold">Heading</span>, () => run("formatBlock", active.heading ? "p" : "h2"))}
					{tool("bullets", "Bulleted list", <ListGlyph />, () => run("insertUnorderedList"))}
					{tool("numbers", "Numbered list", <ListGlyph numbered />, () => run("insertOrderedList"))}
					{tool("link", active.link ? "Remove link" : "Add link", <span className="font-semibold">{active.link ? "Remove link" : "Link"}</span>, () => {
						if (active.link) {
							const at = range.current?.startContainer;
							const link = (at instanceof Element ? at : at?.parentElement)?.closest("a");
							if (link) {
								link.replaceWith(...link.childNodes);
								setActive((old) => ({ ...old, link: false }));
								give();
							}
							return;
						}
						setAddress("");
						setBadAddress(false);
						setLinking((open) => !open);
					})}
				</div>
				{linking && (
					<div className="flex flex-wrap items-center gap-2 border-b border-card-line bg-surface px-3 py-2">
						<input
							autoFocus
							aria-label="Link address"
							placeholder="www.redcross.or.ke"
							className="min-w-0 flex-1 rounded-lg border border-card-line bg-white px-3 py-1.5 text-[13px] text-ink focus:border-blue focus:outline-none"
							value={address}
							onChange={(event) => { setAddress(event.target.value); setBadAddress(false); }}
							onKeyDown={(event) => {
								if (event.key === "Enter") { event.preventDefault(); addLink(); }
								if (event.key === "Escape") setLinking(false);
							}}
						/>
						<Button type="button" className="px-3 py-1.5 text-[12px]" onClick={addLink}>Add link</Button>
						{badAddress && <p role="alert" className="w-full text-[12px] text-danger">Enter a web or email address.</p>}
					</div>
				)}
				<div
					ref={page}
					role="textbox"
					aria-multiline="true"
					aria-labelledby={id}
					contentEditable
					suppressContentEditableWarning
					data-no-translate
					onFocus={() => document.execCommand?.("defaultParagraphSeparator", false, "p")}
					onInput={give}
					onPaste={paste}
					onDrop={(event) => event.preventDefault()}
					className="article-body max-h-[420px] min-h-[140px] overflow-y-auto px-4 py-3 text-[13.5px] font-normal leading-relaxed text-ink focus:outline-none [&>:first-child]:mt-0"
				/>
			</div>
		</div>
	);
}

/** How much text comes before a cursor resting inside some words, else null. */
function charactersBefore(box: HTMLElement): number | null {
	const selection = document.getSelection();
	if (!selection?.isCollapsed || !selection.anchorOffset || selection.anchorNode?.nodeType !== Node.TEXT_NODE) return null;

	const before = document.createRange();
	before.setStart(box, 0);
	before.setEnd(selection.anchorNode, selection.anchorOffset);
	return before.toString().length;
}

function placeCursor(box: HTMLElement, characters: number) {
	const words = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
	let left = characters;

	while (words.nextNode()) {
		const length = words.currentNode.textContent?.length ?? 0;
		if (left <= length) {
			document.getSelection()?.collapse(words.currentNode, left);
			return;
		}
		left -= length;
	}
}

function ListGlyph({ numbered = false }: { numbered?: boolean }) {
	return (
		<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
			<path d="M10 6h10M10 12h10M10 18h10" />
			<path d={numbered ? "M4 5l1.5-1v5M3.5 15.5c0-2 3-2 3 0 0 1.5-3 2-3 3.5h3" : "M4.5 6h.01M4.5 12h.01M4.5 18h.01"} strokeWidth={numbered ? 1.5 : 3} />
		</svg>
	);
}

/** Stored text as it goes into the page: plain text gets paragraphs, scripts never run. */
function shown(value: string): string {
	if (!/<[a-z]/i.test(value)) return value.trim() ? paragraphs(value) : "";

	const body = new DOMParser().parseFromString(value, "text/html").body;
	body.querySelectorAll("script,style").forEach((node) => node.remove());
	body.querySelectorAll("*").forEach((node) => {
		for (const { name, value: held } of [...node.attributes]) {
			if (/^on/i.test(name) || /^\s*javascript:/i.test(held)) node.removeAttribute(name);
		}
	});
	return body.innerHTML;
}

const KEPT: Record<string, string> = {
	P: "p", BR: "br", STRONG: "strong", B: "strong", EM: "em", I: "em", U: "u",
	UL: "ul", OL: "ol", LI: "li", H1: "h2", H2: "h2", H3: "h3", H4: "h3", BLOCKQUOTE: "blockquote",
};

/** Pasted writing with its structure and none of its fonts, colours or sizes. */
export function pasted(html: string): string {
	const walk = (node: Node): string => {
		if (node.nodeType === Node.TEXT_NODE) return escaped((node.textContent ?? "").replace(/\s+/g, " "));
		if (!(node instanceof Element) || /^(SCRIPT|STYLE|TITLE|META|LINK)$/.test(node.tagName)) return "";

		const inside = [...node.childNodes].map(walk).join("");
		if (node.tagName === "A") {
			const url = linkTo(node.getAttribute("href") ?? "");
			return url ? `<a href="${escaped(url)}">${inside}</a>` : inside;
		}
		// Google Docs wraps the whole paste in a bold tag that is not bold.
		if (node.tagName === "B" && /font-weight:\s*(normal|400)/.test(node.getAttribute("style") ?? "")) return inside;

		const tag = KEPT[node.tagName];
		if (tag === "br") return "<br>";
		if (tag) return inside.trim() ? `<${tag}>${inside}</${tag}>` : "";
		// A block of its own, unless it only wraps other blocks.
		if (node.tagName === "DIV" && inside.trim() && !/<(p|ul|ol|h2|h3|blockquote)>/.test(inside)) return `<p>${inside}</p>`;
		return inside;
	};

	return [...new DOMParser().parseFromString(html, "text/html").body.childNodes].map(walk).join("").trim();
}

function paragraphs(text: string): string {
	const blocks = text.replace(/\r/g, "").trim().split(/\n{2,}/).map((block) => escaped(block).replace(/\n/g, "<br>"));
	return blocks.length > 1 ? blocks.map((block) => `<p>${block}</p>`).join("") : blocks[0];
}

/** A safe address, with https:// or mailto: added where it was left off. */
function linkTo(typed: string): string | null {
	const text = typed.trim();
	if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(text)) return text;
	if (/^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(text)) return `mailto:${text}`;
	return /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(text) ? `https://${text}` : null;
}

function escaped(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
