import { useId, useState } from "react";
import { useFrappeFileUpload } from "frappe-react-sdk";

import { errorMessage } from "../lib/api";
import { Icon } from "./icons";
import { cx } from "./primitives";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const LIMIT = 10 * 1024 * 1024;

/**
 * A picture chosen from the device, or dropped, and shown at the shape it will have.
 *
 * Uploaded public, because these are pictures signed-out visitors see. Large
 * photographs are made smaller by the server on the way in.
 */
export function ImageUpload({
	label,
	hint,
	value,
	onChange,
	onBusy,
	shape = "aspect-[16/9]",
}: {
	label: string;
	hint?: string;
	value: string;
	onChange: (url: string) => void;
	/** Told while a picture is on its way, so the form can wait for it. */
	onBusy?: (busy: boolean) => void;
	/** The Tailwind aspect ratio the picture is cropped to where it is used. */
	shape?: string;
}) {
	const id = useId();
	const { upload, loading, progress } = useFrappeFileUpload();
	const [failure, setFailure] = useState<string | null>(null);
	const [over, setOver] = useState(false);

	const pick = async (file: File | undefined) => {
		if (!file || loading) return;
		if (!TYPES.includes(file.type)) return setFailure("Choose a JPG, PNG or WebP picture.");
		if (file.size > LIMIT) return setFailure("Choose a picture smaller than 10 MB.");

		setFailure(null);
		onBusy?.(true);
		try {
			const uploaded = await upload(file, {
				isPrivate: false,
				otherData: { optimize: "1", max_width: "1920", max_height: "1920" },
			});
			onChange(uploaded.file_url);
		} catch (problem) {
			setFailure(errorMessage(problem, "The picture could not be uploaded. Try again."));
		} finally {
			onBusy?.(false);
		}
	};

	return (
		<div>
			<span className="block text-[12px] font-semibold text-ink">{label}</span>
			<div
				onDragOver={(event) => { event.preventDefault(); setOver(true); }}
				onDragLeave={() => setOver(false)}
				onDrop={(event) => { event.preventDefault(); setOver(false); void pick(event.dataTransfer.files[0]); }}
				className={cx(
					"relative mt-1 overflow-hidden rounded-xl border bg-surface transition focus-within:border-blue",
					shape,
					value ? "border-card-line" : "border-dashed border-hairline-strong hover:border-blue",
					over && "border-blue",
				)}
			>
				{value && <img src={value} alt="" className="h-full w-full object-cover" />}
				<label
					htmlFor={id}
					className={cx(
						"absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-1 px-4 text-center",
						value && !loading && "opacity-0",
						loading && "bg-white/85",
					)}
				>
					<Icon.upload size={20} className="text-muted" />
					<span className="text-[12.5px] font-semibold text-ink">
						{loading ? "Uploading…" : value ? "Change picture" : "Choose a picture"}
					</span>
					{!loading && <span className="text-[11px] text-muted">JPG, PNG or WebP, up to 10 MB</span>}
					{loading && <progress max={100} value={progress} className="h-1.5 w-32" />}
				</label>
				<input
					id={id}
					type="file"
					accept={TYPES.join(",")}
					aria-label={label}
					className="sr-only"
					disabled={loading}
					onChange={(event) => {
						void pick(event.target.files?.[0]);
						// So the same file can be chosen again after a failure.
						event.target.value = "";
					}}
				/>
			</div>
			<div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
				{value && !loading && (
					<>
						<label htmlFor={id} className="cursor-pointer font-semibold text-blue hover:underline">Change picture</label>
						<button type="button" onClick={() => { setFailure(null); onChange(""); }} className="font-semibold text-blue hover:underline">Remove picture</button>
					</>
				)}
				{hint && <span className="text-muted">{hint}</span>}
			</div>
			{failure && <p role="alert" className="mt-1 text-[12px] text-danger">{failure}</p>}
		</div>
	);
}
