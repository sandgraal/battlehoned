import Link from "next/link";

import { ItemIcon } from "@/components/character/ItemIcon";
import { REGIONS, type LookupView } from "@/lib/blizzard";
import { formatDate } from "@/lib/format";

/** "Not returned by Blizzard": a field the API did not give, shown as missing, never guessed. */
export function Missing() {
  return (
    <span className="missing" data-testid="missing">
      Not returned by Blizzard
    </span>
  );
}

export function LookupForm({ region, name, realm }: { region?: string; name?: string; realm?: string }) {
  return (
    <form className="lookup-form" action="/lookup" method="get" data-testid="lookup-form">
      <label>
        Region
        <select name="region" defaultValue={region ?? "us"}>
          {REGIONS.map((r) => (
            <option key={r} value={r}>
              {r.toUpperCase()}
            </option>
          ))}
        </select>
      </label>
      <label>
        First name
        <input name="name" defaultValue={name ?? ""} maxLength={24} required autoComplete="off" spellCheck={false} />
      </label>
      <label>
        Second name
        <input name="realm" defaultValue={realm ?? ""} maxLength={24} required autoComplete="off" spellCheck={false} />
      </label>
      <button type="submit">Look up</button>
    </form>
  );
}

export function LookupResultView({ view, cached }: { view: LookupView; cached: boolean }) {
  return (
    <section className="panel" data-testid="lookup-result" aria-labelledby="lookup-name">
      <div className="lookup-card">
        {view.portrait ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="lookup-portrait"
            src={view.portrait}
            alt=""
            width={84}
            height={84}
            referrerPolicy="no-referrer"
            data-testid="lookup-portrait"
          />
        ) : null}
        <div>
          <h2 id="lookup-name" data-testid="lookup-name">
            {view.name} <span className="muted small">{view.region.toUpperCase()}</span>
          </h2>
          <p className="small muted" data-testid="lookup-fetched">
            Fetched from Blizzard <time dateTime={view.fetchedAt}>{formatDate(view.fetchedAt)}</time>
            {cached ? " (this site keeps an answer for a day, never more than 30)" : ""}.
          </p>
          <dl className="lookup-fields" data-testid="lookup-fields">
            {view.fields.map((f) => (
              <div key={f.key} style={{ display: "contents" }} data-testid={`field-${f.key}`}>
                <dt>{f.label}</dt>
                <dd>{f.value === null ? <Missing /> : f.key === "last_login" ? formatDate(f.value) : f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <h3>Equipped</h3>
      {view.items === null ? (
        <p>
          <Missing />
        </p>
      ) : view.items.length === 0 ? (
        <p className="muted">Blizzard lists nothing equipped.</p>
      ) : (
        <ul className="lookup-items" data-testid="lookup-items">
          {view.items.map((it, i) => (
            <li key={`${it.slot}-${i}`} data-testid={`lookup-item-${it.slot}`}>
              <span className="muted">{it.slotName}</span>
              <span>
                <span className="ready-item">
                  <ItemIcon icon={null} quality={it.quality} size={26} />
                  {it.wowhead ? (
                    <a className={`q-${it.quality}`} href={it.wowhead} target="_blank" rel="noopener noreferrer">
                      {it.name ?? "Unnamed item"}
                    </a>
                  ) : (
                    <span className={`q-${it.quality}`}>{it.name ?? "Unnamed item"}</span>
                  )}
                </span>
                <span className="small" data-testid={`lookup-ilvl-${it.slot}`}>
                  {" "}
                  Item level: {it.itemLevel !== null ? it.itemLevel : <Missing />}
                </span>
                {it.enchantments.length ? <span className="small muted"> · {it.enchantments.join(", ")}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      {view.missing.length ? (
        <p className="small muted" data-testid="lookup-missing">
          Blizzard did not return: {view.missing.join(", ")}. Nothing here is filled in from anywhere
          else.
        </p>
      ) : null}

      <h3>Bracket readiness</h3>
      <p data-testid="lookup-readiness-note">
        Readiness needs each slot&apos;s best items for the bracket, and only the wowlab app on your
        computer has those: it scores items from the game&apos;s own item tables. Blizzard&apos;s
        profile does not give them. For now, readiness comes from the twink report the companion
        syncs: install wowlab, sync this character, and open its readiness page.
      </p>
      <p className="small muted">
        Character data from Blizzard Entertainment&apos;s API. <Link href="/privacy">Privacy</Link>
      </p>
    </section>
  );
}
