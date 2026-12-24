import Link from "next/link";

import { STORY_PATH } from "@/lib/sandgraal";

export function SiteFooter() {
  return (
    <footer className="site-footer" data-testid="site-footer">
      <div className="wrap footer-row">
        <p>
          Game data from Blizzard Entertainment. World of Warcraft and Blizzard Entertainment are
          trademarks or registered trademarks of Blizzard Entertainment, Inc. This site is not
          made, endorsed or supported by Blizzard.
        </p>
        <p>
          <Link href="/privacy">Privacy</Link> ·{" "}
          <Link href={STORY_PATH} prefetch={false}>
            The story
          </Link>
        </p>
      </div>
    </footer>
  );
}
