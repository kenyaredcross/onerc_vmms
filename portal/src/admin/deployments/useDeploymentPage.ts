import { useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";

import { API } from "../../lib/api";
import type { DeploymentSummary } from "../../portal/types";

type Filter = { status?: string; statuses?: string[]; search?: string };

/**
 * One page of the deployments matching a filter, asked of the server a page at a
 * time so every one can be reached. A changed filter starts again at page one.
 */
export function useDeploymentPage(filter: Filter, pageSize = 25) {
	const key = JSON.stringify(filter);
	const [at, setAt] = useState({ key, page: 0 });
	const page = at.key === key ? at.page : 0;

	const { data, error } = useFrappeGetCall<{
		message: { total: number; deployments: DeploymentSummary[] };
	}>(
		API.branchDeployments,
		{ ...filter, limit: pageSize, offset: page * pageSize },
		`admin:deployments:${key}:${pageSize}:${page}`,
		// The list stays put while the next page loads.
		{ keepPreviousData: true },
	);

	const total = data?.message?.total ?? 0;
	const pageCount = Math.max(1, Math.ceil(total / pageSize));
	// A list that got shorter can leave the reader past its end.
	if (data && page >= pageCount) setAt({ key, page: pageCount - 1 });

	return {
		rows: data?.message?.deployments ?? [],
		total,
		loaded: Boolean(data?.message),
		error,
		paging: { page, pageCount, pageSize, total, onPage: (next: number) => setAt({ key, page: next }) },
	};
}
