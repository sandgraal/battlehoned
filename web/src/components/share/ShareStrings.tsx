"use client";

import { useState } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { FlavorSelect } from "@/components/requests/FlavorSelect";
import { flavorChoice } from "@/lib/flavorchoice";
import { OptInNote, RequestState } from "@/components/requests/RequestState";
import { useReadRequest } from "@/components/requests/useReadRequest";
import type { Plan, PlanSetup } from "@/lib/plans";
import { shareProblem, shareRequestProblem, type ReadRequest } from "@/lib/requests";

/**
 * Paste a share string and your PC decodes it (`share show`), compare it
 * with another string or with your settings (`share diff`), or keep a copy
 * (a `share_save` plan). The site never decodes a string: it checks the
 * length and the characters, and sends it on unread. A string that is too long or not
 * printable is refused here, before anything is queued.
 */
export function ShareStrings({ setup, flavors = [] }: { setup: PlanSetup; flavors?: readonly string[] }) {
  const { progress, ask, retry } = useReadRequest();
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [flavor, setFlavor] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const busy = progress.phase === "sending" || progress.phase === "waiting";
  const on = setup.kind === "on";

  function go(build: () => ReadRequest | null, needs: 1 | 2) {
    const request = build();
    const bad = shareRequestProblem(needs === 2 ? [first, second] : [first], request);
    if (bad) {
      setProblem(bad);
      return;
    }
    if (!on) { setProblem("Sign in to have your computer decode it. Nothing was sent."); return; }
    setProblem(null);
    if (request) void ask(request);
  }

  const keep: Plan | null =
    on && shareProblem(first) === null ? { kind: "share_save", body: { text: first } } : null;

  return (
    <div data-testid="share-strings">
      <label htmlFor="share-first">Share string</label>
      <textarea
        id="share-first"
        data-testid="share-first"
        rows={5}
        value={first}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => { setFirst(e.target.value); }}
      />
      <label htmlFor="share-second">Another string, to compare with (optional)</label>
      <textarea
        id="share-second"
        data-testid="share-second"
        rows={3}
        value={second}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => { setSecond(e.target.value); }}
      />
      <p>
        <button
          type="button"
          className="button"
          data-testid="share-show"
          disabled={busy}
          onClick={() => { go(() => ({ command: "share show", args: { text: first } }), 1); }}
        >
          Show what it holds
        </button>{" "}
        <button
          type="button"
          className="button button-ghost"
          data-testid="share-diff-string"
          disabled={busy}
          onClick={() => { go(() => ({ command: "share diff", args: { flavor: null, texts: [first, second], config: false } }), 2); }}
        >
          Compare with the other string
        </button>{" "}
        <button
          type="button"
          className="button button-ghost"
          data-testid="share-diff-config"
          disabled={busy}
          onClick={() => { go(() => ({ command: "share diff", args: { flavor: flavorChoice(flavors, flavor), texts: [first], config: true } }), 1); }}
        >
          Compare with my settings
        </button>{" "}
        <FlavorSelect flavors={flavors} value={flavor} onChange={setFlavor} id="share-flavor" />{" "}
        <ApplyOnMyPc setup={setup} plan={keep} label="Keep a copy" testId="share-keep" />
      </p>
      {problem ? (
        <p role="alert" data-testid="share-problem">
          {problem}
        </p>
      ) : null}
      <OptInNote />
      <RequestState progress={progress} retry={retry} />
    </div>
  );
}
