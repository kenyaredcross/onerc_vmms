import { useState, type ReactNode } from "react";

import type {
	DeclaredCertificationRow,
	DrivingLicenceRow,
	EducationRow,
	IdentityOptions,
	LicenceRow,
	ReferenceRow,
	TrainingRow,
	VocabularyRow,
	WorkExperienceRow,
} from "../portal/types";
import { Button, cx } from "./primitives";
import { Field, FieldSet, MultiCombo, PrivateUpload, RowHeading, TextArea, TextInput, VocabularySelect } from "./form";

/**
 * What somebody has already done: person facts, one component.
 *
 * Extracted from the registration wizard because two screens ask for exactly
 * the same thing at two different moments — a volunteer fills this in when they
 * register, and corrects it on their own profile page afterwards. Those are the
 * same fields against the same `update_my_profile` endpoint, and a second
 * copy of repeating-row editors would have been multiple places to fix the first
 * time one of them was wrong.
 *
 * **It knows nothing about registration.** No step, no wizard, no completion
 * rule: it draws the fields, reports changes, and leaves saving to whoever owns
 * the screen. That is what let the profile page reuse it without inheriting the
 * wizard's idea of what "continue" means.
 *
 * Everything here writes to core's `Red Profile` — see
 * `patches/install_background_fields.py` for why these are person facts rather
 * than application facts, and why every one of them is optional.
 */

/** Person-owned background details, kept in one value by the editing screens. */
export interface BackgroundValues {
	/** Up to `MAX_PROFESSIONS`, in the order they were chosen. */
	professions: string[];
	other_profession: string;
	education: EducationRow[];
	training: TrainingRow[];
	certifications: DeclaredCertificationRow[];
	work_experience: WorkExperienceRow[];
	licences: LicenceRow[];
	driving_licences: DrivingLicenceRow[];
	references: ReferenceRow[];
}

/** Nothing said yet, which is how every one of these starts. */
export const emptyBackground = (): BackgroundValues => ({
	professions: [],
	other_profession: "",
	education: [],
	training: [],
	certifications: [],
	work_experience: [],
	licences: [],
	driving_licences: [],
	references: [],
});

/**
 * What a profile holds, as this component's value.
 *
 * Tolerant of every key being absent, because it is fed straight from
 * `my_profile` and a browser can be a deploy ahead of the server that answers
 * it — in which case the honest answer is "nothing recorded", not a crash on
 * somebody's profile page.
 */
type HeldBackground = Partial<Omit<BackgroundValues, "professions" | "other_profession">> & {
	professions?: string[] | null;
	/** What a server from before the list answered with: one profession. */
	profession?: string | null;
	other_profession?: string | null;
};

export const backgroundFrom = (held: HeldBackground | null | undefined): BackgroundValues => ({
	...emptyBackground(),
	professions: held?.professions ?? (held?.profession ? [held.profession] : []),
	other_profession: held?.other_profession ?? "",
	education: held?.education ?? [],
	training: held?.training ?? [],
	certifications: held?.certifications ?? [],
	work_experience: held?.work_experience ?? [],
	licences: held?.licences ?? [],
	driving_licences: held?.driving_licences ?? [],
	references: held?.references ?? [],
});

/**
 * The seven tables, filtered to the rows somebody actually filled in.
 *
 * The shape `update_my_profile` takes: all seven keys always present, because a
 * key that is absent means "leave that table alone" on the server and a table
 * that vanished from the payload when it was emptied could never be emptied.
 */
export const backgroundPayload = (values: BackgroundValues) => ({
	education: values.education.filter(rowIsUsable),
	training: values.training.filter(rowIsUsable),
	certifications: values.certifications.filter(rowIsUsable),
	work_experience: values.work_experience.filter(rowIsUsable),
	licences: values.licences.filter(rowIsUsable),
	driving_licences: values.driving_licences.filter(rowIsUsable),
	references: values.references.filter(rowIsUsable),
});

/** Whether any of it has been filled in, which is what decides if a panel is drawn. */
export const hasBackground = (values: BackgroundValues): boolean =>
	Boolean(values.professions.length || values.other_profession) || backgroundLines(undefined, values).length > 0;

/** The register value that opens the applicant's own profession description. */
export const OTHER_PROFESSION = "Other";

/** How many professions one person may hold. The server refuses more. */
export const MAX_PROFESSIONS = 5;

/** A selected “Other” is only meaningful once the applicant says what it is. */
export const backgroundIsCoherent = (values: BackgroundValues): boolean =>
	!values.professions.includes(OTHER_PROFESSION) || Boolean(values.other_profession.trim());

/** The professions as a person reads them: “Other” replaced by what they wrote. */
export const professionLabels = (values: Pick<BackgroundValues, "professions" | "other_profession">): string[] =>
	values.professions.map((name) =>
		name === OTHER_PROFESSION && values.other_profession.trim() ? values.other_profession.trim() : name,
	);

/* ------------------------------------------------- what they have already done */

/**
 * A repeating block of rows, with the two controls every one of them needs.
 *
 * Six tables on one step, each with its own fields, and the alternative to this
 * was six copies of the same map-with-an-index-and-a-remove-button. What differs
 * between them is the fields inside a row; what does not is the numbering, the
 * separator, the remove control and the refusal to stack blank rows — so those
 * live here once and the caller passes a renderer for the inside.
 *
 * **An empty table is drawn as an invitation, not as a blank row.** Every one of
 * these is optional, and a step that opened with six pre-drawn empty forms would
 * say the opposite: it would look like six things somebody has to fill in. One
 * button per table says "add this if you have it", which is what is actually
 * being asked.
 *
 * **"Add another" is disabled while the last row is empty.** Otherwise a
 * mis-click stacks blanks that the server then silently drops, and somebody
 * scrolls back through four empty forms wondering which one did not save.
 */
/**
 * A blank row for each background table.
 *
 * Every field starts as an empty string rather than undefined, because these
 * are all controlled inputs and React logs a warning the first time one of them
 * flips from uncontrolled to controlled — which is what happens when a value is
 * only defined once somebody types into it.
 */
export const blankEducation = (): EducationRow => ({
	institution: "",
	level: "",
	qualification: "",
	class_per: "",
	maj_opt_subj: "",
	started_in: null,
	finished_in: null,
	is_ongoing: false,
	attachment: null,
});

export const blankTraining = (): TrainingRow => ({
	course_name: "",
	institution: "",
	started_on: "",
	completed_on: "",
	remarks: "",
	attachment: null,
});

export const blankCertification = (): DeclaredCertificationRow => ({
	certification_name: "",
	organization: "",
	description: "",
	expire: false,
	issue_date: "",
	expiration_date: "",
});

export const blankExperience = (): WorkExperienceRow => ({
	organization: "",
	location: "",
	role: "",
	started_on: "",
	ended_on: "",
	is_current: false,
	summary: "",
});

export const blankLicence = (): LicenceRow => ({
	qualification: "",
	description: "",
	license_type: "",
	license_name: "",
	institution: "",
	registration_no: "",
	valid_from: "",
	valid_to: "",
	does_not_expire: false,
	attachment: null,
});

export const blankDrivingLicence = (): DrivingLicenceRow => ({
	licence_class: "",
	licence_number: "",
	valid_to: "",
	attachment: null,
});

export const blankReference = (): ReferenceRow => ({
	reference_name: "",
	position: "",
	organization: "",
	email: "",
	phone: "",
	relationship: "",
	notes: "",
});

/**
 * Whether a row says anything at all.
 *
 * The one rule the whole background block enforces, and it is not a validation:
 * a form that opens with an empty row in every table would otherwise send six
 * rows of nothing on the first save. Tickboxes do not count, for the reason
 * `registration.py::_has_content` gives — a checkbox always carries a value, so
 * counting it would make every untouched row look answered.
 *
 * The server drops empty rows too. Doing it here as well is not belt and braces:
 * it is what lets "Add another" refuse to stack blanks, which is a thing
 * somebody can see.
 */
export const rowIsUsable = (row: object): boolean =>
	Object.values(row).some(
		(value) => typeof value !== "boolean" && String(value ?? "").trim().length > 0,
	);

/**
 * The background step as lines a confirmation panel can print.
 *
 * Six tables of six different shapes, each reduced to a label and a sentence,
 * because a review screen is for reading back rather than for re-editing: the
 * Edit control goes to the step, which is where every field already is.
 *
 * Keys are resolved to labels here. `education_levels` and
 * `driving_licence_classes` are registers, so the row holds "diploma" and the
 * reader wants "Diploma" — a confirmation screen showing the key would be
 * showing somebody the database.
 */
export function backgroundLines(
	options: IdentityOptions | undefined,
	values: BackgroundValues,
): Array<{ label: string; value: string }> {
	const {
		education,
		training,
		certifications,
		work_experience: experience,
		licences,
		driving_licences: drivingLicences,
		references,
	} = values;

	const labelOf = (vocabulary: VocabularyRow[] | undefined, key: string) =>
		vocabulary?.find((row) => row.key === key)?.label ?? key;

	// Joined with a middle dot rather than a comma, so a qualification that
	// contains a comma still reads as one field.
	const parts = (...values: Array<string | null>) => values.filter(Boolean).join(" · ");

	return [
		...education.filter(rowIsUsable).map((row) => ({
			label: "Education",
			value: parts(
				row.institution,
				row.qualification,
				row.class_per ?? null,
				row.maj_opt_subj ?? null,
				row.level ? labelOf(options?.education_levels, row.level) : null,
			),
		})),
		...training.filter(rowIsUsable).map((row) => ({
			label: "Training",
			value: parts(row.course_name, row.institution),
		})),
		...certifications.filter(rowIsUsable).map((row) => ({
			label: "Certification",
			value: parts(row.certification_name, row.organization, row.description, row.issue_date, row.expire ? row.expiration_date : null),
		})),
		...experience.filter(rowIsUsable).map((row) => ({
			label: "Work experience",
			value: parts(row.role, row.organization, row.location ?? null),
		})),
		...licences.filter(rowIsUsable).map((row) => ({
			label: "Licence",
			value: parts(row.license_name, row.institution, row.registration_no, row.qualification ?? null, row.description ?? null),
		})),
		...drivingLicences.filter(rowIsUsable).map((row) => ({
			label: "Driving licence",
			value: parts(
				row.licence_class ? labelOf(options?.driving_licence_classes, row.licence_class) : null,
				row.licence_number,
			),
		})),
		...references.filter(rowIsUsable).map((row) => ({
			label: "Reference",
			value: parts(row.reference_name, row.relationship || row.position),
		})),
	];
}

export function RowList<T extends object>({
	title,
	noun,
	description,
	rows,
	onRows,
	blank,
	add,
	renderRow,
}: {
	title: string;
	/** One entry's name, for its heading and remove button: "Education 2", "Remove education 2". */
	noun: string;
	description?: string;
	rows: T[];
	onRows: (rows: T[]) => void;
	blank: () => T;
	/** What the button says — named for the thing, so six on one step differ. */
	add: string;
	renderRow: (
		row: T,
		index: number,
		set: <K extends keyof T>(key: K, value: T[K]) => void,
		/**
		 * Two fields at once, and it is not a convenience.
		 *
		 * `set` closes over `rows` as it was when the row was rendered, so two
		 * calls to it in one handler both start from that snapshot and the second
		 * silently discards the first. Every place this step resolves a
		 * contradiction — "still studying" clearing a finish year, "still there"
		 * clearing an end date — is exactly two fields in one handler, so it has
		 * to be one write.
		 */
		patch: (values: Partial<T>) => void,
	) => ReactNode;
}) {
	const patchAt = (index: number) => (values: Partial<T>) =>
		onRows(rows.map((row, at) => (at === index ? { ...row, ...values } : row)));

	return (
		<FieldSet title={title} description={description}>
			<div className="space-y-6">
				{rows.map((row, index) => (
					<div
						key={index}
						className={cx("grid gap-5 sm:grid-cols-2", index > 0 && "border-t border-card-line pt-6")}
					>
						{/* Every entry is numbered and carries its own remove button at
						    the top right, named for the entry, so two blocks of
						    identically labelled fields are never ambiguous to read or
						    to a screen reader. */}
						<RowHeading
							className="sm:col-span-2"
							label={`${noun} ${index + 1}`}
							removeLabel={`Remove ${noun.toLowerCase()} ${index + 1}`}
							onRemove={() => onRows(rows.filter((_row, at) => at !== index))}
						/>

						{renderRow(
							row,
							index,
							(key, value) => patchAt(index)({ [key]: value } as unknown as Partial<T>),
							patchAt(index),
						)}
					</div>
				))}

				<Button
					variant="navy"
					onClick={() => onRows([...rows, blank()])}
					disabled={rows.length > 0 && !rowIsUsable(rows[rows.length - 1])}
				>
					{add}
				</Button>
			</div>
		</FieldSet>
	);
}

/**
 * A tickbox with its label, drawn as one clickable card.
 *
 * The same shape the emergency-contact permission box uses, extracted because
 * the background step needs three of them. It is here rather than in `ui/form`
 * for the reason that one is inline: the card treatment belongs to this wizard's
 * language, and a shared component would be a shared decision nobody asked for.
 */
export function Check({
	id,
	checked,
	onChange,
	label,
}: {
	id: string;
	checked: boolean;
	onChange: (on: boolean) => void;
	label: string;
}) {
	return (
		<label
			htmlFor={id}
			className="flex cursor-pointer items-start gap-3 rounded-xl border border-card-line bg-canvas-soft p-4"
		>
			<input
				id={id}
				type="checkbox"
				className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
				checked={checked}
				onChange={(event) => onChange(event.target.checked)}
			/>
			<span className="text-[13px] leading-relaxed text-ink">{label}</span>
		</label>
	);
}

/**
 * A year, as a number the profile can store or nothing at all.
 *
 * `Int` on the doctype and a number input here, but an empty box has to reach
 * the server as `null` rather than as `0`: a year of zero would be a person who
 * started school before the calendar did, and it would print. Anything that is
 * not a number is dropped for the same reason.
 */
export const asYear = (value: string): number | null => {
	const trimmed = value.trim();

	if (!trimmed) return null;

	const year = Number(trimmed);

	return Number.isFinite(year) ? year : null;
};

/**
 * The background details as an editable block: study, training, work, licences, referees.
 *
 * **Nothing here is required and the block says so on its own face.** The lead
 * line says every part is optional and each table opens empty, because the
 * failure mode this could easily have had is somebody reading six tables as six
 * obligations and closing the tab.
 *
 * **It owns no saving.** One `value` in, one `onChange` out with the keys that
 * changed — the wizard autosaves a draft on leaving a step and the profile page
 * saves on a button, and neither of those belongs to a component that draws
 * fields. That separation is what let the second screen reuse the first
 * screen's work without inheriting its idea of what "continue" means.
 *
 * **The whole block writes to the Red Profile, not to any registration.** So it
 * is prefilled for anybody who has registered before, and correcting a
 * qualification corrects it everywhere — which is the argument
 * `install_background_fields.py` makes at length.
 */
export function BackgroundFields({
	options,
	lead = "All fields in this section are optional.",
	value,
	onChange,
	openEducationByDefault = false,
	requireEducation = false,
	requireProfession = false,
	profiles,
	onProfiles,
}: {
	/**
	 * The LinkedIn and GitHub addresses, which live with the personal details
	 * rather than the background. Given, they sit with profession under
	 * Professional profiles.
	 */
	profiles?: ProfileLinks;
	onProfiles?: (patch: Partial<ProfileLinks>) => void;
	options?: IdentityOptions;
	/** The line under the first heading. Two screens, two ways of saying it. */
	lead?: string;
	value: BackgroundValues;
	/** The keys that changed, so a caller holds one piece of state for this block. */
	onChange: (values: Partial<BackgroundValues>) => void;
	/** Registration opens one education row; the profile editor keeps its compact empty state. */
	openEducationByDefault?: boolean;
	/** Registration asks for one education entry, with its level (`educationGaps`). */
	requireEducation?: boolean;
	/** At least one profession must be chosen. */
	requireProfession?: boolean;
}) {
	const {
		professions: chosenProfessions,
		other_profession: otherProfession,
		education,
		training,
		certifications,
		work_experience: experience,
		licences,
		driving_licences: drivingLicences,
		references,
	} = value;

	const atProfessionLimit = chosenProfessions.length >= MAX_PROFESSIONS;
	const onProfession = (key: string) => {
		const held = chosenProfessions.includes(key);
		// A sixth pick does nothing; the line under the control says why.
		if (!held && atProfessionLimit) return;
		const next = held ? chosenProfessions.filter((entry) => entry !== key) : [...chosenProfessions, key];
		onChange({
			professions: next,
			...(next.includes(OTHER_PROFESSION) ? {} : { other_profession: "" }),
		});
	};
	const onEducation = (rows: EducationRow[]) => onChange({ education: rows });
	const onTraining = (rows: TrainingRow[]) => onChange({ training: rows });
	const onCertifications = (rows: DeclaredCertificationRow[]) => onChange({ certifications: rows });
	const onExperience = (rows: WorkExperienceRow[]) => onChange({ work_experience: rows });
	const onLicences = (rows: LicenceRow[]) => onChange({ licences: rows });
	const onDrivingLicences = (rows: DrivingLicenceRow[]) => onChange({ driving_licences: rows });
	const onReferences = (rows: ReferenceRow[]) => onChange({ references: rows });

	// The two name-only registers come back as bare strings, because the doctype
	// behind each of them has no fields at all and the docname is the value. The
	// pickers take `{key, label}`, so they are shaped here rather than in six
	// places below.
	//
	// Optional the whole way down, and not out of habit. The options call is
	// still in flight on first paint, and the bundle and the server are deployed
	// separately — so a session that loaded this against a server predating these
	// vocabularies gets an object without them. An empty picker is something
	// somebody can still walk past; a crash is a form they cannot finish.
	const professions = Array.from(new Set([...(options?.professions ?? []), OTHER_PROFESSION])).map(
		(name) => ({ key: name, label: name }),
	);
	const licenceTypes = (options?.licence_types ?? []).map((name) => ({ key: name, label: name }));
	const educationLevels = options?.education_levels ?? [];
	const drivingClasses = options?.driving_licence_classes ?? [];

	return (
		<div className="space-y-9">
			<FieldSet title={profiles ? "Professional profiles" : "Profession"} description={lead}>
				<div className="grid gap-5 sm:grid-cols-2">
					{profiles && onProfiles && (
						<>
							<Field label="LinkedIn profile" htmlFor="bg-linkedin">
								<ProfileLinkInput
									site="linkedin"
									value={profiles.linkedin}
									onChange={(next) => onProfiles({ linkedin: next })}
								/>
							</Field>
							<Field label="GitHub profile" htmlFor="bg-github">
								<ProfileLinkInput
									site="github"
									value={profiles.github}
									onChange={(next) => onProfiles({ github: next })}
								/>
							</Field>
						</>
					)}

					<div className="sm:col-span-2">
						<MultiCombo
							id="bg-profession"
							label="Professions"
							required={requireProfession}
							options={professions}
							selected={chosenProfessions}
							onToggle={onProfession}
							placeholder="Type to search professions"
						/>
						<p className="mt-2 text-[12px] leading-relaxed text-muted">
							{atProfessionLimit
								? `You have chosen ${MAX_PROFESSIONS}. Remove one to choose another.`
								: `Choose up to ${MAX_PROFESSIONS}.`}
						</p>
					</div>

					{chosenProfessions.includes(OTHER_PROFESSION) && (
						<Field label="Other profession" required htmlFor="bg-other-profession">
							<TextInput
								id="bg-other-profession"
								value={otherProfession}
								onChange={(next) => onChange({ other_profession: next })}
								placeholder="Enter your profession"
							/>
						</Field>
					)}
				</div>
			</FieldSet>

			<RowList
				title="Education"
				noun="Education"
				description="Add schools, colleges, or universities attended."
				rows={education.length || !openEducationByDefault ? education : [blankEducation()]}
				onRows={onEducation}
				blank={blankEducation}
				add="Add another education record"
				renderRow={(row, index, set, patch) => (
					<>
						<Field label="Institution" required htmlFor={`ed-place-${index}`}>
							<TextInput
								id={`ed-place-${index}`}
								value={row.institution}
								onChange={(value) => set("institution", value)}
							/>
						</Field>

						<Field label="Level" required={requireEducation} htmlFor={`ed-level-${index}`}>
							<VocabularySelect
								id={`ed-level-${index}`}
								value={row.level}
								onChange={(value) => set("level", value)}
								options={educationLevels}
								placeholder="Choose a level"
							/>
						</Field>

						<Field
							label="Qualification or certification"
							htmlFor={`ed-qual-${index}`}
							hint="As it is written on the certificate."
						>
							<TextInput
								id={`ed-qual-${index}`}
								value={row.qualification}
								onChange={(value) => set("qualification", value)}
							/>
						</Field>

						<Field label="Grade or percentage" htmlFor={`ed-grade-${index}`}>
							<TextInput id={`ed-grade-${index}`} value={row.class_per ?? ""} onChange={(value) => set("class_per", value)} />
						</Field>
						<Field label="Major or subjects" htmlFor={`ed-major-${index}`}>
							<TextInput id={`ed-major-${index}`} value={row.maj_opt_subj ?? ""} onChange={(value) => set("maj_opt_subj", value)} />
						</Field>

						{/* Years, not dates. Nobody remembers the day they started
						    secondary school, and a date picker that insisted would be
						    the control people abandon the form on. */}
						<div className="grid grid-cols-2 gap-5">
							<Field label="Start year" htmlFor={`ed-from-${index}`}>
								<TextInput
									id={`ed-from-${index}`}
									type="number"
									inputMode="numeric"
									value={row.started_in === null ? "" : String(row.started_in)}
									onChange={(value) => set("started_in", asYear(value))}
									placeholder="Year"
								/>
							</Field>

							<Field label="End year" htmlFor={`ed-to-${index}`}>
								<TextInput
									id={`ed-to-${index}`}
									type="number"
									inputMode="numeric"
									value={row.finished_in === null ? "" : String(row.finished_in)}
									onChange={(value) => set("finished_in", asYear(value))}
									placeholder="Year"
									min={row.started_in ?? undefined}
									invalid={!row.is_ongoing && yearEndsBefore(row.started_in, row.finished_in)}
									disabled={row.is_ongoing}
								/>
								<EndBeforeStart
									when={!row.is_ongoing && yearEndsBefore(row.started_in, row.finished_in)}
									text="The end year cannot be before the start year."
								/>
							</Field>
						</div>

						<div className="sm:col-span-2">
							<Check
								id={`ed-ongoing-${index}`}
								checked={row.is_ongoing}
								// Still studying and a finish year are contradictory, and
								// the one somebody just pressed is the one they mean.
								// Clearing it here is why the field above is disabled
								// rather than merely ignored — and it is one `patch`
								// rather than two `set`s for the reason `patch` exists.
								onChange={(on) => patch(on ? { is_ongoing: true, finished_in: null } : { is_ongoing: false })}
								label="I am still studying here"
							/>
						</div>

						<Field label="Certificate copy" htmlFor={`ed-file-${index}`}>
							<PrivateUpload
								id={`ed-file-${index}`}
								value={row.attachment ?? ""}
								onChange={(value) => set("attachment", value)}
								choose="Attach a certificate"
							/>
						</Field>
					</>
				)}
			/>

			<RowList
				title="Training and courses"
				noun="Course"
				description="Add relevant training and completed courses."
				rows={training}
				onRows={onTraining}
				blank={blankTraining}
				add="Add a course"
				renderRow={(row, index, set) => (
					<>
						<Field label="Course" required htmlFor={`tr-name-${index}`}>
							<TextInput
								id={`tr-name-${index}`}
								value={row.course_name}
								onChange={(value) => set("course_name", value)}
							/>
						</Field>

						<Field label="Training provider" htmlFor={`tr-by-${index}`}>
							<TextInput
								id={`tr-by-${index}`}
								value={row.institution}
								onChange={(value) => set("institution", value)}
							/>
						</Field>

						<Field label="Started" htmlFor={`tr-from-${index}`}>
							<TextInput
								id={`tr-from-${index}`}
								type="date"
								value={row.started_on}
								onChange={(value) => set("started_on", value)}
							/>
						</Field>

						<Field label="Completed" htmlFor={`tr-to-${index}`}>
							<TextInput
								id={`tr-to-${index}`}
								type="date"
								min={row.started_on || undefined}
								invalid={endsBefore(row.started_on, row.completed_on)}
								value={row.completed_on}
								onChange={(value) => set("completed_on", value)}
							/>
							<EndBeforeStart when={endsBefore(row.started_on, row.completed_on)} />
						</Field>

						<Field label="Notes" htmlFor={`tr-notes-${index}`}>
							<TextArea
								id={`tr-notes-${index}`}
								value={row.remarks}
								onChange={(value) => set("remarks", value)}
								rows={2}
							/>
						</Field>

						<Field label="Certificate copy" htmlFor={`tr-file-${index}`}>
							<PrivateUpload
								id={`tr-file-${index}`}
								value={row.attachment ?? ""}
								onChange={(value) => set("attachment", value)}
								choose="Attach a certificate"
							/>
						</Field>
					</>
				)}
			/>

			<RowList
				title="Certifications"
				noun="Certification"
				description="Add qualifications that have their own issuer and expiry details."
				rows={certifications}
				onRows={onCertifications}
				blank={blankCertification}
				add="Add a certification"
				renderRow={(row, index, set, patch) => (
					<>
						<Field label="Certification name" required htmlFor={`cert-name-${index}`}>
							<TextInput id={`cert-name-${index}`} value={row.certification_name} onChange={(value) => set("certification_name", value)} />
						</Field>
						<Field label="Certification issuer" htmlFor={`cert-issuer-${index}`}>
							<TextInput id={`cert-issuer-${index}`} value={row.organization} onChange={(value) => set("organization", value)} />
						</Field>
						<Field label="Certification description" htmlFor={`cert-description-${index}`}>
							<TextArea id={`cert-description-${index}`} value={row.description} onChange={(value) => set("description", value)} rows={2} />
						</Field>
						<Field label="Certification issued on" htmlFor={`cert-issued-${index}`}>
							<TextInput id={`cert-issued-${index}`} type="date" value={row.issue_date} onChange={(value) => set("issue_date", value)} />
						</Field>
						<div className="sm:col-span-2">
							<Check id={`cert-expires-${index}`} checked={row.expire} label="This certification expires" onChange={(on) => patch(on ? { expire: true } : { expire: false, expiration_date: "" })} />
						</div>
						<Field label="Certification expires on" htmlFor={`cert-until-${index}`}>
							<TextInput id={`cert-until-${index}`} type="date" min={row.issue_date || undefined} invalid={row.expire && endsBefore(row.issue_date, row.expiration_date)} value={row.expiration_date} onChange={(value) => set("expiration_date", value)} disabled={!row.expire} />
							<EndBeforeStart when={row.expire && endsBefore(row.issue_date, row.expiration_date)} />
						</Field>
					</>
				)}
			/>

			<RowList
				title="Work experience"
				noun="Work experience"
				description="Add paid, unpaid, or volunteer work experience."
				rows={experience}
				onRows={onExperience}
				blank={blankExperience}
				add="Add work experience"
				renderRow={(row, index, set, patch) => (
					<>
						<Field label="Organization" required htmlFor={`we-org-${index}`}>
							<TextInput
								id={`we-org-${index}`}
								value={row.organization}
								onChange={(value) => set("organization", value)}
							/>
						</Field>

						<Field label="Role or job title" htmlFor={`we-role-${index}`}>
							<TextInput
								id={`we-role-${index}`}
								value={row.role}
								onChange={(value) => set("role", value)}
								placeholder="Role or job title"
							/>
						</Field>

						<Field label="Work location" htmlFor={`we-location-${index}`}>
							<TextInput id={`we-location-${index}`} value={row.location ?? ""} onChange={(value) => set("location", value)} />
						</Field>

						<Field label="From" htmlFor={`we-from-${index}`}>
							<TextInput
								id={`we-from-${index}`}
								type="date"
								value={row.started_on}
								onChange={(value) => set("started_on", value)}
							/>
						</Field>

						<Field label="To" htmlFor={`we-to-${index}`}>
							<TextInput
								id={`we-to-${index}`}
								type="date"
								min={row.started_on || undefined}
								invalid={!row.is_current && endsBefore(row.started_on, row.ended_on)}
								value={row.ended_on}
								onChange={(value) => set("ended_on", value)}
								disabled={row.is_current}
							/>
							<EndBeforeStart when={!row.is_current && endsBefore(row.started_on, row.ended_on)} />
						</Field>

						<div className="sm:col-span-2">
							<Check
								id={`we-current-${index}`}
								checked={row.is_current}
								onChange={(on) => patch(on ? { is_current: true, ended_on: "" } : { is_current: false })}
								label="I currently work here"
							/>
						</div>

						<Field label="Responsibilities" htmlFor={`we-what-${index}`}>
							<TextArea
								id={`we-what-${index}`}
								value={row.summary}
								onChange={(value) => set("summary", value)}
								rows={2}
							/>
						</Field>
					</>
				)}
			/>

			{/* Every licence names its type, so with no types set up there is no
			    licence anybody could finish adding. */}
			{(licenceTypes.length > 0 || licences.length > 0) && (
				<RowList
					title="Licences and registrations"
					noun="Licence"
					description="Add professional licences, registrations, or certifications."
					rows={licences}
					onRows={onLicences}
					blank={blankLicence}
					add="Add a licence"
					renderRow={(row, index, set, patch) => (
						<>
							<Field label="Licence type" required htmlFor={`lc-type-${index}`}>
								<VocabularySelect
									id={`lc-type-${index}`}
									value={row.license_type}
									onChange={(value) => set("license_type", value)}
									options={licenceTypes}
									placeholder="Select a type"
								/>
							</Field>

							<Field label="Licence or registration name" required={row.license_type === OTHER_LICENCE} htmlFor={`lc-name-${index}`}>
								<TextInput
									id={`lc-name-${index}`}
									value={row.license_name}
									onChange={(value) => set("license_name", value)}
								/>
							</Field>

							<Field label="Issuing authority" required htmlFor={`lc-issuer-${index}`}>
								<TextInput
									id={`lc-issuer-${index}`}
									value={row.institution}
									onChange={(value) => set("institution", value)}
								/>
							</Field>

							<Field label="Licence qualification" required htmlFor={`lc-qual-${index}`}>
								<TextInput id={`lc-qual-${index}`} value={row.qualification ?? ""} onChange={(value) => set("qualification", value)} />
							</Field>
							<Field label="Licence description" htmlFor={`lc-description-${index}`}>
								<TextArea id={`lc-description-${index}`} value={row.description ?? ""} onChange={(value) => set("description", value)} rows={2} />
							</Field>

							<Field label="Registration number" htmlFor={`lc-no-${index}`}>
								<TextInput
									id={`lc-no-${index}`}
									value={row.registration_no}
									onChange={(value) => set("registration_no", value)}
								/>
							</Field>

							<Field label="Valid from" required htmlFor={`lc-from-${index}`}>
								<TextInput
									id={`lc-from-${index}`}
									type="date"
									value={row.valid_from}
									onChange={(value) => set("valid_from", value)}
								/>
							</Field>

							<Field label="Valid until" required={!row.does_not_expire} htmlFor={`lc-to-${index}`}>
								<TextInput
									id={`lc-to-${index}`}
									type="date"
									min={row.valid_from || undefined}
									invalid={!row.does_not_expire && endsBefore(row.valid_from, row.valid_to)}
									value={row.valid_to}
									onChange={(value) => set("valid_to", value)}
									disabled={row.does_not_expire}
								/>
								<EndBeforeStart when={!row.does_not_expire && endsBefore(row.valid_from, row.valid_to)} />
							</Field>

							<div className="sm:col-span-2">
								<Check
									id={`lc-forever-${index}`}
									checked={row.does_not_expire}
									onChange={(on) =>
										patch(on ? { does_not_expire: true, valid_to: "" } : { does_not_expire: false })
									}
									label="Does not expire"
								/>
							</div>

							<Field label="Licence copy" htmlFor={`lc-file-${index}`}>
								<PrivateUpload
									id={`lc-file-${index}`}
									value={row.attachment ?? ""}
									onChange={(value) => set("attachment", value)}
									choose="Attach a copy"
								/>
							</Field>
						</>
					)}
				/>
			)}

			<RowList
				title="Driving licences"
				noun="Driving licence"
				description="Add each driving licence class separately."
				rows={drivingLicences}
				onRows={onDrivingLicences}
				blank={blankDrivingLicence}
				add="Add a class"
				renderRow={(row, index, set) => (
					<>
						<Field label="Class" required htmlFor={`dl-class-${index}`}>
							<VocabularySelect
								id={`dl-class-${index}`}
								value={row.licence_class}
								onChange={(value) => set("licence_class", value)}
								options={drivingClasses}
								placeholder="Choose a class"
							/>
						</Field>

						<Field label="Licence number" htmlFor={`dl-no-${index}`}>
							<TextInput
								id={`dl-no-${index}`}
								value={row.licence_number}
								onChange={(value) => set("licence_number", value)}
							/>
						</Field>

						<Field label="Valid until" htmlFor={`dl-to-${index}`}>
							<TextInput
								id={`dl-to-${index}`}
								type="date"
								value={row.valid_to}
								onChange={(value) => set("valid_to", value)}
							/>
						</Field>

						<Field label="Licence copy" htmlFor={`dl-file-${index}`}>
							<PrivateUpload
								id={`dl-file-${index}`}
								value={row.attachment ?? ""}
								onChange={(value) => set("attachment", value)}
								choose="Attach a copy"
							/>
						</Field>
					</>
				)}
			/>

			<RowList
				title="References"
				noun="Reference"
				description="Add professional references. Do not list emergency contacts here."
				rows={references}
				onRows={onReferences}
				blank={blankReference}
				add="Add a referee"
				renderRow={(row, index, set) => (
					<>
						<Field label="Name" required htmlFor={`rf-name-${index}`}>
							<TextInput
								id={`rf-name-${index}`}
								value={row.reference_name}
								onChange={(value) => set("reference_name", value)}
							/>
						</Field>

						<Field label="Relationship" htmlFor={`rf-rel-${index}`}>
							<TextInput
								id={`rf-rel-${index}`}
								value={row.relationship}
								onChange={(value) => set("relationship", value)}
								placeholder="Former manager, teacher, colleague"
							/>
						</Field>

						<Field label="Job title" htmlFor={`rf-pos-${index}`}>
							<TextInput
								id={`rf-pos-${index}`}
								value={row.position}
								onChange={(value) => set("position", value)}
							/>
						</Field>

						<Field label="Organization" htmlFor={`rf-org-${index}`}>
							<TextInput
								id={`rf-org-${index}`}
								value={row.organization}
								onChange={(value) => set("organization", value)}
							/>
						</Field>

						<Field label="Email" htmlFor={`rf-email-${index}`}>
							<TextInput
								id={`rf-email-${index}`}
								type="email"
								value={row.email}
								onChange={(value) => set("email", value)}
							/>
						</Field>

						<Field label="Phone" htmlFor={`rf-phone-${index}`}>
							<TextInput
								id={`rf-phone-${index}`}
								type="tel"
								value={row.phone}
								onChange={(value) => set("phone", value)}
							/>
						</Field>

						<Field label="Notes" htmlFor={`rf-notes-${index}`}>
							<TextArea
								id={`rf-notes-${index}`}
								value={row.notes}
								onChange={(value) => set("notes", value)}
								rows={2}
							/>
						</Field>
					</>
				)}
			/>
		</div>
	);
}

/* ------------------------------------------------------------- date order */

/** True when both dates are given and the end is earlier than the start. */
export function endsBefore(start?: string | null, end?: string | null): boolean {
	return Boolean(start && end && end < start);
}

function yearEndsBefore(start?: number | null, end?: number | null): boolean {
	return start != null && end != null && end < start;
}

/**
 * What a volunteer application needs from the education table: one entry with
 * an institution and a level. The server refuses the same thing
 * (`application._assert_education_given`); this points at the field to fill.
 */
export function educationGaps(value: BackgroundValues): Array<{ anchor: string; note: string }> {
	const rows = value.education;
	if (rows.some((row) => row.institution.trim() && row.level)) return [];

	const started = rows.findIndex((row) => row.institution.trim() || row.level);
	if (started < 0) return [{ anchor: "ed-place-0", note: "Add your education" }];

	const row = rows[started];
	return row.institution.trim()
		? [{ anchor: `ed-level-${started}`, note: `Education ${started + 1}: choose the level` }]
		: [{ anchor: `ed-place-${started}`, note: `Education ${started + 1}: enter the institution` }];
}

/** The line under an end date that is earlier than its start. */
function EndBeforeStart({ when, text = "This date cannot be before the start date." }: { when: boolean; text?: string }) {
	if (!when) return null;
	return (
		<p role="alert" className="mt-1.5 text-[11.5px] leading-relaxed text-danger">
			{text}
		</p>
	);
}

/** The licence type that has to be named, because the type itself does not say. */
const OTHER_LICENCE = "Other";

/**
 * Every started row that is missing something its record insists on.
 *
 * A row nobody has touched is dropped on save and asks for nothing. One with
 * anything in it is saved, and the server refuses the whole save if a required
 * part is blank, so the same parts carry the asterisk and are reported here by
 * the box they belong to.
 */
export function backgroundRowGaps(value: BackgroundValues): Array<{ anchor: string; note: string }> {
	const gaps: Array<{ anchor: string; note: string }> = [];
	function check<Row extends object>(
		rows: Row[],
		noun: string,
		needs: (row: Row) => Array<[met: boolean, id: string, what: string]>,
	) {
		rows.forEach((row, index) => {
			if (!rowIsUsable(row)) return;
			for (const [met, id, what] of needs(row))
				if (!met) gaps.push({ anchor: `${id}-${index}`, note: `${noun} ${index + 1}: ${what}` });
		});
	}
	const given = (text?: string | null) => Boolean(text?.trim());

	check(value.education, "Education", (row) => [[given(row.institution), "ed-place", "enter the institution"]]);
	check(value.training, "Course", (row) => [[given(row.course_name), "tr-name", "enter the course"]]);
	check(value.certifications ?? [], "Certification", (row) => [
		[given(row.certification_name), "cert-name", "enter the certification name"],
	]);
	check(value.work_experience, "Experience", (row) => [
		[given(row.organization), "we-org", "enter the organization"],
	]);
	check(value.licences, "Licence", (row) => [
		[given(row.license_type), "lc-type", "choose the licence type"],
		[row.license_type !== OTHER_LICENCE || given(row.license_name), "lc-name", "enter the licence name"],
		[given(row.institution), "lc-issuer", "enter the issuing authority"],
		[given(row.qualification), "lc-qual", "enter the qualification"],
		[given(row.valid_from), "lc-from", "enter the date it is valid from"],
		[row.does_not_expire || given(row.valid_to), "lc-to", "enter the date it is valid until"],
	]);
	check(value.driving_licences, "Driving licence", (row) => [
		[given(row.licence_class), "dl-class", "choose the class"],
	]);
	check(value.references, "Reference", (row) => [[given(row.reference_name), "rf-name", "enter the name"]]);
	return gaps;
}

/**
 * Every row whose end date is before its start, as the gaps a step reports.
 * The server refuses the same rows (`registration/services/dates.py`); this
 * says so before the applicant presses Continue or Save.
 */
export function backgroundDateGaps(value: BackgroundValues): Array<{ anchor: string; note: string }> {
	const gaps: Array<{ anchor: string; note: string }> = [];
	value.education.forEach((row, index) => {
		if (!row.is_ongoing && yearEndsBefore(row.started_in, row.finished_in))
			gaps.push({ anchor: `ed-to-${index}`, note: `Education ${index + 1}: the end year is before the start year` });
	});
	value.training.forEach((row, index) => {
		if (endsBefore(row.started_on, row.completed_on))
			gaps.push({ anchor: `tr-to-${index}`, note: `Course ${index + 1}: completed before it started` });
	});
	(value.certifications ?? []).forEach((row, index) => {
		if (row.expire && endsBefore(row.issue_date, row.expiration_date))
			gaps.push({ anchor: `cert-until-${index}`, note: `Certification ${index + 1}: expires before it was issued` });
	});
	value.work_experience.forEach((row, index) => {
		if (!row.is_current && endsBefore(row.started_on, row.ended_on))
			gaps.push({ anchor: `we-to-${index}`, note: `Experience ${index + 1}: ends before it started` });
	});
	value.licences.forEach((row, index) => {
		if (!row.does_not_expire && endsBefore(row.valid_from, row.valid_to))
			gaps.push({ anchor: `lc-to-${index}`, note: `Licence ${index + 1}: valid until is before valid from` });
	});
	return gaps;
}

/* -------------------------------------------------------- profile links */

export interface ProfileLinks {
	linkedin: string;
	github: string;
}

/**
 * What each address has to look like. The server holds the same two patterns
 * (`registration/services/parity.py`), so change them together.
 *
 * LinkedIn serves people under country hosts (`ke.linkedin.com`) and an older
 * `/pub/` path. A GitHub profile is the username alone, so a repository is not one.
 */
const PROFILE_LINKS: Record<keyof ProfileLinks, { pattern: RegExp; example: string; problem: string }> = {
	linkedin: {
		pattern: /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/(mwlite\/)?(in|pub)\/[^\s/?#]+([/?#]\S*)?$/i,
		example: "https://linkedin.com/in/your-profile",
		problem: "Enter a LinkedIn profile link, like https://linkedin.com/in/your-profile",
	},
	github: {
		pattern: /^https?:\/\/(www\.)?github\.com\/[a-z0-9][a-z0-9-]{0,38}\/?([?#]\S*)?$/i,
		example: "https://github.com/username",
		problem: "Enter a GitHub profile link, like https://github.com/username",
	},
};

/** Empty, or a profile on the site the field asks for. */
export function isProfileLink(site: keyof ProfileLinks, value: string): boolean {
	return !value.trim() || PROFILE_LINKS[site].pattern.test(value.trim());
}

/** One address. The problem waits until they leave the box, not while they type. */
function ProfileLinkInput({
	site,
	value,
	onChange,
}: {
	site: keyof ProfileLinks;
	value: string;
	onChange: (value: string) => void;
}) {
	const [left, setLeft] = useState(Boolean(value));
	const { example, problem } = PROFILE_LINKS[site];
	const wrong = left && !isProfileLink(site, value);
	const id = `bg-${site}`;

	return (
		<div onBlur={() => setLeft(true)}>
			<TextInput
				id={id}
				value={value}
				onChange={onChange}
				placeholder={example}
				invalid={wrong}
				describedBy={wrong ? `${id}-problem` : undefined}
			/>
			{wrong && (
				<p id={`${id}-problem`} role="alert" className="mt-1.5 text-[11.5px] leading-relaxed text-danger">
					{problem}
				</p>
			)}
		</div>
	);
}

/** The profile links that would be refused, as the gaps a step reports. */
export function profileLinkGaps(links: ProfileLinks): Array<{ anchor: string; note: string }> {
	const gaps: Array<{ anchor: string; note: string }> = [];
	if (!isProfileLink("linkedin", links.linkedin)) gaps.push({ anchor: "bg-linkedin", note: "Enter a valid LinkedIn profile link" });
	if (!isProfileLink("github", links.github)) gaps.push({ anchor: "bg-github", note: "Enter a valid GitHub profile link" });
	return gaps;
}
