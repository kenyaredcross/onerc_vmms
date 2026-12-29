/**
 * Every assignment status, grouped by what a coordinator does about it. A status
 * missing from here is a person missing from the page. The keys are the server's
 * `assignment.REPLIES`.
 */
export const ROSTER_GROUPS = [
	{
		key: "going",
		title: "Going",
		statuses: ["Assigned", "Accepted"],
		lead: "On the deployment. These fill the places and these are whose time can be logged against it.",
	},
	{
		key: "attended",
		title: "Attended",
		statuses: ["Participated", "Partial Attendance"],
		lead: "Attendance recorded.",
	},
	{
		key: "asked",
		title: "Asked, waiting",
		statuses: ["Pending"],
		lead: "Asked. Waiting for a reply.",
	},
	{
		key: "expired",
		title: "No reply",
		statuses: ["Expired"],
		lead: "Asked, but did not reply in time.",
	},
	{
		key: "absent",
		title: "Did not attend",
		statuses: ["No Show"],
		lead: "Expected, but did not come.",
	},
	{
		key: "settled",
		title: "Not going",
		statuses: ["Declined", "Withdrawn", "Replaced"],
		lead: "Kept, never deleted — so the same person is not asked again next week having been forgotten.",
	},
] as const;
