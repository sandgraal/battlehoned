import Link from "next/link";

import { classByToken } from "@/lib/gamenames";

import { bookSearch, queryString, SORT_WORDS, SORTS, type CrewQuery, type TablePage } from "./crew";
import styles from "./crew.module.css";

/** The table's filters and order, a plain GET form: no script needed. */
export function Filters({ query, classes }: { query: CrewQuery; classes: string[] }) {
  return (
    <form method="get" action="/crew" className={styles.filters} data-testid="crew-filters">
      {query.book ? <input type="hidden" name="book" value={query.book} /> : null}
      <label className={styles.field}>
        Name, realm or guild
        <input name="q" defaultValue={query.q} maxLength={80} data-testid="crew-q" />
      </label>
      <label className={styles.field}>
        Side
        <select name="side" defaultValue={query.side} data-testid="crew-side">
          <option value="">Everyone</option>
          <option value="enemies">Enemies</option>
          <option value="friends">Friends</option>
        </select>
      </label>
      <label className={styles.field}>
        Rating
        <select name="rating" defaultValue={query.rating} data-testid="crew-rating">
          <option value="">Any</option>
          <option value="good">Rated good</option>
          <option value="bad">Rated bad</option>
          <option value="helpful">Tagged helpful</option>
          <option value="unrated">Not rated</option>
          <option value="noted">Has a note</option>
        </select>
      </label>
      <label className={styles.field}>
        Class
        <select name="cls" defaultValue={query.cls} data-testid="crew-class">
          <option value="">Any</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {classByToken(c)?.name ?? c}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        Order
        <select name="sort" defaultValue={query.sort} data-testid="crew-sort">
          {SORTS.map((s) => (
            <option key={s} value={s}>
              {SORT_WORDS[s]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="button">
        Apply
      </button>
      <Link href={`/crew${bookSearch(query.book)}`}>Clear</Link>
    </form>
  );
}

export function Pager({ query, page }: { query: CrewQuery; page: TablePage }) {
  return (
    <nav className={styles.pager} aria-label="Pages" data-testid="crew-pager">
      {page.page > 1 ? (
        <Link href={`/crew${queryString(query, { page: page.page - 1 })}`} data-testid="crew-prev">
          Previous page
        </Link>
      ) : null}
      <span data-testid="crew-pager-page">
        Page {page.page} of {page.pages} ({page.matching} players)
      </span>
      {page.page < page.pages ? (
        <Link href={`/crew${queryString(query, { page: page.page + 1 })}`} data-testid="crew-next">
          Next page
        </Link>
      ) : null}
    </nav>
  );
}
