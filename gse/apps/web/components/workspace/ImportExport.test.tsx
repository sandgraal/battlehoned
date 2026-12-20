// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import {
  collectionString,
  LEGACY_GSE3_STRING,
  macroString,
  sequenceString,
  variableString,
} from "@/lib/io/gse-strings";
import { createWorkspaceDatabase } from "@/lib/store";

import { WorkspaceView } from "./WorkspaceView";

afterEach(cleanup);

let dbCounter = 0;
function renderWorkspace() {
  dbCounter += 1;
  const name = `ws-io-test-${Date.now()}-${dbCounter}`;
  return render(<WorkspaceView makeDb={() => createWorkspaceDatabase(name)} />);
}

async function paste(user: ReturnType<typeof userEvent.setup>, str: string) {
  const input = screen.getByTestId("import-input");
  await user.clear(input);
  // `paste` avoids `type` re-parsing the long !GSE3! body key by key.
  input.focus();
  await user.paste(str);
  await user.click(screen.getByTestId("import-submit"));
}

describe("import box → workspace", () => {
  const cases: [string, string, string][] = [
    ["sequence", sequenceString(), "sequence"],
    ["collection", collectionString(), "collection"],
    ["variable", variableString(), "variable"],
    ["macro", macroString(), "macro"],
    ["legacy string", LEGACY_GSE3_STRING, "sequence"],
  ];

  for (const [label, str, kind] of cases) {
    it(`imports a ${label} to a ${kind} creation`, async () => {
      const user = userEvent.setup();
      renderWorkspace();
      await screen.findByTestId("tree-empty");

      await paste(user, str);

      await screen.findByTestId("import-success");
      const tree = await screen.findByTestId("collections-tree");
      const group = within(tree)
        .getAllByTestId("tree-group")
        .find((g) => g.getAttribute("data-kind") === kind);
      expect(group).toBeDefined();
      expect(within(group!).getAllByTestId("creation-row").length).toBeGreaterThan(0);
    });
  }

  it("surfaces an unrecognised prefix without creating anything", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await paste(user, "!GSE9!nope");

    const err = await screen.findByTestId("import-error");
    expect(err).toHaveTextContent("!GSE9!");
    expect(screen.getByTestId("tree-empty")).toBeInTheDocument();
  });
});

describe("import → export round trip in the UI", () => {
  it("imports a sequence, then exports a copyable !GSE3! string", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await screen.findByTestId("tree-empty");

    await paste(user, sequenceString());
    await screen.findByTestId("import-success");

    const tree = await screen.findByTestId("collections-tree");
    const exportButton = within(tree).getByRole("button", { name: /^Export / });
    await user.click(exportButton);

    const textarea = (await screen.findByTestId("export-string")) as HTMLTextAreaElement;
    expect(textarea.value.startsWith("!GSE3!")).toBe(true);
    await waitFor(() => expect(screen.getByTestId("export-copy")).toBeEnabled());
    expect(screen.getByTestId("export-activation")).toBeInTheDocument();
  });
});
