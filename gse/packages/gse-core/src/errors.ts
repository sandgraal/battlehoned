/**
 * Typed errors for `@gse/core`.
 *
 * `NotImplementedError` is scaffolding: the public API is fixed from M0-02 so
 * every consumer can import against it, and each entry point names the ticket
 * that fills it in. It is deleted, function by function, during M1.
 */
export class NotImplementedError extends Error {
  /** The backlog ticket that implements this entry point, e.g. `"M1-03"`. */
  readonly ticket: string;

  constructor(ticket: string, what?: string) {
    super(
      what
        ? `${what} is not implemented yet — see ticket ${ticket} in docs/BACKLOG.md`
        : `Not implemented yet — see ticket ${ticket} in docs/BACKLOG.md`,
    );
    this.name = "NotImplementedError";
    this.ticket = ticket;
  }
}
