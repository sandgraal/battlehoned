// @vitest-environment jsdom
import type { GseObject } from "@gse/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sequenceBody } from "@/lib/io/gse-strings";

import { ExportPanel } from "./ExportPanel";

afterEach(cleanup);

function brokenBody(): GseObject {
  const long = "/cast " + "A".repeat(300);
  return {
    MetaData: { Name: "Broken" },
    Versions: { 1: { Actions: [{ Type: "Action", type: "macro", macro: long }] } },
  } as unknown as GseObject;
}

describe("ExportPanel", () => {
  it("shows the string, its length, a wrapper and an activation guide", async () => {
    render(
      <ExportPanel
        creationName="Ret single-target"
        load={async () => sequenceBody()}
        onClose={() => {}}
      />,
    );

    const textarea = (await screen.findByTestId("export-string")) as HTMLTextAreaElement;
    expect(textarea.value.startsWith("!GSE3!")).toBe(true);
    expect(screen.getByTestId("export-length")).toHaveTextContent(/characters/i);
    expect(screen.getByTestId("export-wrapper")).toHaveTextContent(/cannot read/i);
    expect(screen.getByTestId("export-activation")).toHaveTextContent(/gse/i);

    const stepCount = screen.getByTestId("export-step-count");
    expect(stepCount).toHaveTextContent(/255/);
    expect(stepCount).toHaveTextContent(/fails to compile/i);
    expect(stepCount).toHaveTextContent(/Lua error/i);
    expect(stepCount).not.toHaveTextContent(/stall/i);
  });

  it("enables copy and copies the !GSE3! string when the model validates clean", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn();
    render(
      <ExportPanel
        creationName="Ret single-target"
        load={async () => sequenceBody()}
        onClose={() => {}}
        onCopy={onCopy}
      />,
    );

    const copy = await screen.findByTestId("export-copy");
    expect(copy).toBeEnabled();
    await user.click(copy);
    expect(onCopy).toHaveBeenCalledOnce();
    expect(String(onCopy.mock.calls[0]?.[0]).startsWith("!GSE3!")).toBe(true);
    expect(await screen.findByTestId("export-copied")).toBeInTheDocument();
  });

  it("disables copy while the model has a validation error", async () => {
    const onCopy = vi.fn();
    render(
      <ExportPanel
        creationName="Broken"
        load={async () => brokenBody()}
        onClose={() => {}}
        onCopy={onCopy}
      />,
    );

    const copy = await screen.findByTestId("export-copy");
    expect(copy).toBeDisabled();
    expect(screen.getByTestId("export-blocked")).toBeInTheDocument();
  });

  it("downloads the !GSE3! string as a file", async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    render(
      <ExportPanel
        creationName="Ret single-target"
        load={async () => sequenceBody()}
        onClose={() => {}}
        onDownload={onDownload}
      />,
    );

    const fileButton = await screen.findByTestId("export-download-file");
    await user.click(fileButton);
    expect(onDownload).toHaveBeenCalledOnce();
    const file = onDownload.mock.calls[0]?.[0] as { name: string; blob: Blob };
    expect(file.name).toBe("Ret_single_target.gse.txt");
    expect(file.blob.type).toContain("text/plain");
    expect(file.blob.size).toBeGreaterThan(0);
  });

  it("downloads a valid addon-pack zip", async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    render(
      <ExportPanel
        creationName="Ret single-target"
        load={async () => sequenceBody()}
        onClose={() => {}}
        onDownload={onDownload}
      />,
    );

    const packButton = await screen.findByTestId("export-download-pack");
    await user.click(packButton);
    expect(onDownload).toHaveBeenCalledOnce();
    const file = onDownload.mock.calls[0]?.[0] as { name: string; blob: Blob };
    expect(file.name.endsWith(".zip")).toBe(true);
    expect(file.blob.type).toBe("application/zip");
    expect(file.blob.size).toBeGreaterThan(0);
    expect(screen.queryByTestId("export-download-error")).not.toBeInTheDocument();
  });

  it("disables both download buttons while the model has a validation error (they agree with copy)", async () => {
    const onDownload = vi.fn();
    render(
      <ExportPanel
        creationName="Broken"
        load={async () => brokenBody()}
        onClose={() => {}}
        onDownload={onDownload}
      />,
    );

    expect(await screen.findByTestId("export-copy")).toBeDisabled();
    expect(screen.getByTestId("export-download-file")).toBeDisabled();
    expect(screen.getByTestId("export-download-pack")).toBeDisabled();
  });

  it("shows an empty state when the creation has no saved revision", async () => {
    render(<ExportPanel creationName="Fresh" load={async () => null} onClose={() => {}} />);
    expect(await screen.findByTestId("export-empty")).toBeInTheDocument();
  });

  it("closes when the close button is clicked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ExportPanel creationName="Ret" load={async () => sequenceBody()} onClose={onClose} />);
    await screen.findByTestId("export-string");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});
