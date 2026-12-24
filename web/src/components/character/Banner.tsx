import Link from "next/link";

import type { Banner as BannerData, SiteButton } from "@/lib/character";
import { formatDate } from "@/lib/format";
import { classBackdrop } from "@/lib/scenery";

const CLASS_HEX: Record<string, string> = {
  WARRIOR: "#c69b6d",
  PALADIN: "#f48cba",
  HUNTER: "#aad372",
  ROGUE: "#fff468",
  PRIEST: "#ffffff",
  SHAMAN: "#2f8fff",
  MAGE: "#3fc7eb",
  WARLOCK: "#a58bf5",
  DRUID: "#ff7c0a",
  DEATHKNIGHT: "#c41e3a",
  MONK: "#00ff98",
  DEMONHUNTER: "#a330c9",
  EVOKER: "#33937f",
};

/** The class colour as a CSS custom property, or the site's gold. */
export function classStyle(token: string | null): React.CSSProperties {
  return { ["--cls" as string]: (token && CLASS_HEX[token]) ?? "#f4c15d" };
}

export function SiteButtons({ buttons }: { buttons: SiteButton[] }) {
  if (buttons.length === 0) return null;
  const groups: [string, SiteButton[]][] = [
    ["Profiles", buttons.filter((b) => b.group === "profiles")],
    ["Tools", buttons.filter((b) => b.group === "tools")],
  ];
  return (
    <nav className="site-row" aria-label="Links" data-testid="char-links">
      {groups
        .filter(([, list]) => list.length > 0)
        .map(([title, list]) => (
          <div className="site-group" role="group" aria-label={title} key={title}>
            <span className="site-group-title">{title}</span>
            {list.map((b) => (
              <a
                key={b.key}
                className="site-btn"
                data-site={b.site}
                href={b.url}
                target="_blank"
                rel="noopener noreferrer"
                title={`${b.siteName}: ${b.label}, in a new tab`}
              >
                <span className="site-label">{b.label}</span>
                {b.key === "tools:planner" ? <span aria-hidden="true">↗</span> : null}
              </a>
            ))}
          </div>
        ))}
    </nav>
  );
}

export function CharacterBanner({
  banner,
  buttons,
  synced,
  art = null,
  href,
}: {
  banner: BannerData;
  buttons: SiteButton[];
  synced: string | null;
  /** The player's own pinned `background` picture (a signed URL); the class colour when null. */
  art?: string | null;
  /** Where the name goes, on a page that is not the character's own. */
  href?: string;
}) {
  // The player's own picture wins; else the class's, and a class with none keeps the colour.
  const backdrop = art ?? classBackdrop(banner.classToken);
  return (
    <section
      className={backdrop ? "char-hero char-hero-pictured" : "char-hero"}
      style={classStyle(banner.classToken)}
      aria-label="The character"
      data-testid="char-banner"
    >
      {backdrop ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL, or the site's own file */}
          <img
            className="char-hero-photo"
            src={backdrop}
            alt=""
            width={art ? undefined : 1600}
            height={art ? undefined : 686}
            data-testid={art ? "art-banner" : "class-backdrop"}
          />
          <div className="char-hero-shade" aria-hidden="true" />
        </>
      ) : null}
      <div className="char-hero-art" aria-hidden="true">
        <span className="char-hero-sigil">{banner.className?.[0] ?? "?"}</span>
      </div>
      <div className="char-hero-body">
        <div className="char-level" aria-label={banner.level !== null ? `Level ${banner.level}` : "Level not recorded"}>
          <span>{banner.level ?? "?"}</span>
        </div>
        <div className="char-who">
          <h1 className="char-name" data-testid="char-name">
            {href ? <Link href={href}>{banner.name}</Link> : banner.name}
          </h1>
          <p className="char-line">
            <span className="char-class">{banner.line}</span>
            {banner.region ? <span className="char-region">{banner.region}</span> : null}
          </p>
          {banner.guild ? (
            <p className="char-guild">
              <span className="muted">Guild</span>{" "}
              {banner.guildUrl ? (
                <a href={banner.guildUrl} target="_blank" rel="noopener noreferrer">
                  &lt;{banner.guild}&gt;
                </a>
              ) : (
                <span>&lt;{banner.guild}&gt;</span>
              )}
            </p>
          ) : null}
        </div>
        <dl className="char-figures">
          <div>
            <dt>Item level</dt>
            <dd data-testid="char-ilvl">{banner.itemLevel}</dd>
          </div>
          <div>
            <dt>Last saved</dt>
            <dd>{banner.savedAt ? <time dateTime={banner.savedAt}>{formatDate(banner.savedAt).replace(/, .*$/, "")}</time> : "—"}</dd>
          </div>
          {banner.gearKeptAt ? (
            <div data-testid="char-gear-kept">
              <dt>Gear from</dt>
              <dd>
                <time dateTime={banner.gearKeptAt}>{formatDate(banner.gearKeptAt).replace(/, .*$/, "")}</time>
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
      {buttons.length > 0 || synced ? (
        <div className="char-hero-foot">
          <SiteButtons buttons={buttons} />
          {synced ? (
            <p className="synced synced-hero" data-testid="synced-banner">
              <span className="synced-dot" aria-hidden="true" />
              Gear synced <time dateTime={synced}>{formatDate(synced)}</time>
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
