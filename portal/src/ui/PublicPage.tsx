import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { ContentProvider } from "../content/ContentProvider";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher";
import { BrandLockup } from "./brand";

/** The frame around every page a visitor reads without signing in: the society's mark, the language, the page. */
export function PublicPage({ surface, children }: { surface: string; children: ReactNode }) {
	return (
		<ContentProvider surface={surface}>
			<div className="min-h-screen bg-canvas">
				<header className="sticky top-0 z-30 border-b border-card-line bg-white/95 backdrop-blur">
					<div className="mx-auto flex max-w-shell items-center justify-between gap-4 px-5 py-3">
						<Link to="/">
							<BrandLockup />
						</Link>
						<LanguageSwitcher />
					</div>
				</header>

				<main className="mx-auto max-w-shell px-5 py-8">{children}</main>
			</div>
		</ContentProvider>
	);
}
