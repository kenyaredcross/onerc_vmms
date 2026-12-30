import { useContext, useState } from "react";
import { FrappeContext, type FrappeConfig } from "frappe-react-sdk";

import { API, errorMessage } from "../../lib/api";
import { ErrorNote } from "../../ui/primitives";
import { ConfirmModal, useToast } from "./overlays";

/** Takes back a membership application that has not been paid for. Asks first. */
export function CancelApplication({ membership, onCancelled }: { membership: string; onCancelled?: () => void }) {
	const { call } = useContext(FrappeContext) as FrappeConfig;
	const toast = useToast();
	const [asking, setAsking] = useState(false);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	const cancel = async () => {
		setBusy(true);
		setFailure(null);
		try {
			await call.post(API.cancelMyApplication, { name: membership });
			setAsking(false);
			toast("Application cancelled.");
			onCancelled?.();
		} catch (cancelError) {
			setFailure(errorMessage(cancelError, "The application was not cancelled. Try again."));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<button
				type="button"
				onClick={() => {
					setFailure(null);
					setAsking(true);
				}}
				className="text-[12px] font-bold text-red-ink hover:underline"
			>
				Cancel application
			</button>
			<ConfirmModal
				open={asking}
				title="Cancel your membership application?"
				confirmLabel="Cancel application"
				tone="danger"
				busy={busy}
				onConfirm={() => void cancel()}
				onCancel={() => setAsking(false)}
			>
				<p>You have not paid, so nothing will be charged. You can apply again at any time.</p>
				{failure && (
					<div className="mt-4">
						<ErrorNote>{failure}</ErrorNote>
					</div>
				)}
			</ConfirmModal>
		</>
	);
}
