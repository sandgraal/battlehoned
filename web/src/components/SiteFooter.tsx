import Link from "next/link";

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
          <Link href="/privacy">Privacy</Link>
        </p>
      </div>
    </footer>
  );
}
