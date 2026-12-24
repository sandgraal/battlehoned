import Link from "next/link";

import { LINES, SPEAKER, STORY_PATH, type Line } from "@/lib/sandgraal";

import styles from "./his-line.module.css";

/**
 * One of Sandgraal's lines, set apart from the page's own words and signed
 * with his name. `story` makes the name the way to his story. Used only where
 * docs/SANDGRAAL.md lets him speak; tests/unit/sandgraal.test.tsx lists where.
 */
export function HisLine({ line, story = false }: { line: Line; story?: boolean }) {
  return (
    <figure className={styles.said} data-testid="his-line" data-line={line}>
      <blockquote>
        <p>{LINES[line]}</p>
      </blockquote>
      <figcaption>
        {story ? (
          <Link href={STORY_PATH} prefetch={false}>
            {SPEAKER}
          </Link>
        ) : (
          SPEAKER
        )}
      </figcaption>
    </figure>
  );
}
