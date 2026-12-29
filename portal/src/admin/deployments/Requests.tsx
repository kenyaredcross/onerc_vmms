import { useState } from "react";
import { useParams } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";

import { API, errorMessage } from "../../lib/api";
import { formatDate, geoPath } from "../../lib/format";
import type { RequestPeopleAnswer, SentRequest } from "../../portal/types";
import { Avatar, ButtonLink, Card, Empty, ErrorNote, PageHeading, Pager, Pill, Spinner } from "../../ui/primitives";
import { Cell, FilterSelect, NameCell, Row, SearchBox, Table, Toolbar } from "../ui/kit";
import { ROSTER_GROUPS } from "./replies";

const PAGE = 25;
const LIST = "/admin/deployments/requests";

/**
 * The requests sent to volunteers: one row per deployment, never per person,
 * because a single request can go to hundreds. Opening a row is `RequestPeople`.
 */
export function RequestList() {
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(0);

	const { data, error, isLoading } = useFrappeGetCall<{
		message: { total: number; requests: SentRequest[] };
	}>(
		API.sentRequests,
		{ search: search || undefined, limit: PAGE, offset: page * PAGE },
		`admin:sent_requests:${page}:${search}`,
	);

	const rows = data?.message?.requests ?? [];
	const total = data?.message?.total ?? 0;

	return (
		<>
			<PageHeading
				title="Deployment requests"
				lead="Requests sent to volunteers. Open one to see who it was sent to."
				trail={[{ label: "Operations", to: "/admin/deployments" }, { label: "Deployment requests" }]}
			/>

			<Toolbar>
				<SearchBox
					value={search}
					onChange={(value) => {
						setSearch(value);
						setPage(0);
					}}
					placeholder="Search by deployment"
				/>
			</Toolbar>

			{isLoading && <Spinner label="Loading requests…" />}
			{error && <ErrorNote>{errorMessage(error)}</ErrorNote>}

			{data && rows.length === 0 && (
				<Empty title={search ? "No request matches" : "No requests yet"}>
					Requests appear here once volunteers are asked to join a deployment.
				</Empty>
			)}

			{rows.length > 0 && (
				<>
					<Card pad={false}>
						<Table head={["Deployment", "Sent", "People", "Waiting", "Going", "No reply", "Not going"]}>
							{rows.map((row) => {
								const counts = row.assignment_counts;

								return (
									<Row
										key={row.name}
										to={`${LIST}/${encodeURIComponent(row.name)}`}
										label={`Open ${row.title || row.name}`}
									>
										<NameCell title={row.title || row.name} meta={geoPath(row.geo_path)} />
										<Cell nowrap>{formatDate(row.sent_on)}</Cell>
										<Cell className="tabular font-semibold">{counts.total}</Cell>
										<Cell className="tabular">{counts.Pending}</Cell>
										<Cell className="tabular">{counts.on_deployment}</Cell>
										<Cell className="tabular">{counts.Expired}</Cell>
										<Cell className="tabular">
											{counts.Declined + counts.Withdrawn + counts.Replaced + counts["No Show"]}
										</Cell>
									</Row>
								);
							})}
						</Table>
					</Card>

					<Pager
						page={page}
						pageCount={Math.max(1, Math.ceil(total / PAGE))}
						total={total}
						noun="requests"
						onPage={setPage}
					/>
				</>
			)}
		</>
	);
}

/** Everybody one request was sent to, a page at a time, and what each replied. */
export function RequestPeople() {
	const { name = "" } = useParams<{ name: string }>();
	const [reply, setReply] = useState("");
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(0);

	const { data, error, isLoading } = useFrappeGetCall<{ message: RequestPeopleAnswer }>(
		API.requestPeople,
		{
			name,
			reply: reply || undefined,
			search: search || undefined,
			limit: PAGE,
			offset: page * PAGE,
		},
		`admin:request_people:${name}:${page}:${reply}:${search}`,
		// The filter's counts and the heading stay put while the next page loads.
		{ keepPreviousData: true },
	);

	if (isLoading && !data) return <Spinner label="Loading people…" />;
	if (error) return <ErrorNote>{errorMessage(error)}</ErrorNote>;

	const answer = data?.message;
	if (!answer) return null;

	const { deployment, counts, people, total } = answer;
	const title = deployment.title || deployment.name;
	const everybody = Object.values(counts).reduce((sum, count) => sum + count, 0);

	return (
		<>
			<PageHeading
				title={title}
				lead={geoPath(deployment.geo_path)}
				trail={[
					{ label: "Operations", to: "/admin/deployments" },
					{ label: "Deployment requests", to: LIST },
					{ label: title },
				]}
			/>

			<Toolbar>
				<SearchBox
					value={search}
					onChange={(value) => {
						setSearch(value);
						setPage(0);
					}}
					placeholder="Search by name or volunteer number"
				/>
				<FilterSelect
					label="Reply"
					value={reply}
					onChange={(value) => {
						setReply(value);
						setPage(0);
					}}
					allLabel={`Everyone (${everybody})`}
					options={ROSTER_GROUPS.map((group) => ({
						value: group.key,
						label: `${group.title} (${counts[group.key] ?? 0})`,
					}))}
				/>
				<ButtonLink variant="quiet" to={`/admin/deployments/${encodeURIComponent(deployment.name)}`}>
					Open deployment
				</ButtonLink>
			</Toolbar>

			{people.length === 0 ? (
				<Empty title="Nobody matches">Try another name or reply.</Empty>
			) : (
				<>
					<Card pad={false}>
						<Table head={["Person", "Volunteer number", "Asked", "Reply", "Replied"]}>
							{people.map((person) => (
								<Row key={person.name}>
									<NameCell
										lead={<Avatar name={person.full_name} photo={person.photo} size={32} />}
										title={person.full_name}
										meta={person.response_note || person.decline_reason}
									/>
									<Cell nowrap className="tabular text-muted">{person.volunteer}</Cell>
									<Cell nowrap>{person.invited_on ? formatDate(person.invited_on) : "—"}</Cell>
									<Cell nowrap>
										<Pill tone={toneOf(person.status)}>{labelOf(person.status)}</Pill>
									</Cell>
									<Cell nowrap>{person.responded_on ? formatDate(person.responded_on) : "—"}</Cell>
								</Row>
							))}
						</Table>
					</Card>

					<Pager
						page={page}
						pageCount={Math.max(1, Math.ceil(total / PAGE))}
						total={total}
						noun="people"
						onPage={setPage}
					/>
				</>
			)}
		</>
	);
}

/** The two statuses whose stored word is not what a coordinator would say. */
function labelOf(status: string): string {
	if (status === "Pending") return "Waiting";
	if (status === "Expired") return "No reply";
	return status;
}

function toneOf(status: string): "navy" | "signal" | "page" {
	if (status === "Accepted" || status === "Participated") return "navy";
	if (status === "Declined" || status === "Withdrawn" || status === "No Show") return "signal";
	return "page";
}
