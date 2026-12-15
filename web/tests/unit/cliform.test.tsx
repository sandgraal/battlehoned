// The Commands page (M27-22): every command of cli.json that is not
// command-line only renders its form, and the line a form makes is quoted by
// shellquote.ts. Values here are constructed hostile input (L8).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import CommandPage from "@/app/commands/[...command]/page";
import { CommandForm } from "@/components/commands/CommandForm";
import { buildCommand, cliForms, COMMANDS, fieldsOf, findCommand, type CliCommand, type Values } from "@/lib/cliform";
import { commandForms, REFUSED_CONTROL, REFUSED_POWERSHELL } from "@/lib/shellquote";

const FORMS = COMMANDS.filter((c) => c.command_line_only === null);

function command(name: string): CliCommand {
  const found = findCommand(name.split(" "));
  if (!found) throw new Error(`no command ${name}`);
  return found;
}

/** A valid value in every field. */
function filled(c: CliCommand, text: string): Values {
  const { args, options } = fieldsOf(c);
  return Object.fromEntries(
    [...args, ...options].map((f): [string, string | boolean] => {
      if (f.kind === "flag") return [f.key, true];
      if (f.kind === "choice") return [f.key, f.choices[0] ?? ""];
      if (f.kind === "integer" || f.kind === "number") return [f.key, String(f.min ?? 1)];
      return [f.key, text];
    }),
  );
}

describe("every command", () => {
  it("has a page of its own", () => {
    for (const c of COMMANDS) expect(findCommand(c.command.split(" "))).toBe(c);
    expect(findCommand(["no", "such"])).toBeNull();
  });

  it.each(FORMS.map((c) => [c.command, c] as const))("%s renders a field for each parameter", (_, c) => {
    const html = renderToStaticMarkup(<CommandForm command={c} />);
    expect(html).toContain('data-testid="command-line"');
    expect(html.match(/data-field=/g) ?? []).toHaveLength(c.arguments.length + c.options.length);
  });

  it.each(FORMS.map((c) => [c.command, c] as const))("%s filled in is quoted by shellquote", (_, c) => {
    const values = filled(c, "it's $(id)");
    const { words, problems } = buildCommand(c, values);
    expect(problems).toEqual([]);
    const head = 3 + c.command.split(" ").length;
    expect(words.slice(0, head)).toEqual(["uv", "run", "wowlab", ...c.command.split(" ")]);
    expect(cliForms(c, values)).toEqual(commandForms(words));
    const marker = words.indexOf("--");
    expect(marker === -1 ? 0 : words.length - marker - 1).toBe(c.arguments.length);
    const before = words.slice(head, marker === -1 ? undefined : marker);
    expect(before.every((w) => w.startsWith("--"))).toBe(true);
    expect(before).toHaveLength(c.options.length);
  });

  it("shows a command-line only one's reason and no form", async () => {
    for (const c of COMMANDS.filter((x) => x.command_line_only !== null)) {
      const page = await CommandPage({ params: Promise.resolve({ command: c.command.split(" ") }) });
      const html = renderToStaticMarkup(page);
      expect(html).toContain('data-testid="command-line-only"');
      expect(html).not.toContain('data-testid="command-form"');
      expect(html.replace(/&#x27;/g, "'")).toContain(c.command_line_only);
    }
  });
});

describe("the line", () => {
  it("is refused, and names what is missing, until the required values are given", () => {
    const c = command("crew rate");
    const forms = cliForms(c, {});
    expect(forms.posix.refused).toBe("NAME-REALM is required. RATING is required.");
    expect(forms.powershell.refused).toBe(forms.posix.refused);
    // A second value alone would move into the first one's place.
    expect(cliForms(c, { RATING: "good" }).posix.refused).toBe("NAME-REALM is required.");
    expect(cliForms(command("addons enable"), { addon: "Details" }).posix.refused).toBe("--character is required.");
  });

  it("puts option values after = and positionals after --", () => {
    const c = command("crew note");
    const forms = cliForms(c, { "NAME-REALM": "-Bob", TEXT: "a b", "--yes": true, "--account": "x;y" });
    expect(forms.posix.text).toBe("uv run wowlab crew note '--account=x;y' --yes -- -Bob 'a b'");
    expect(forms.powershell.text).toBe("uv run wowlab crew note '--account=x;y' --yes '--' -Bob 'a b'");
  });

  it("repeats a repeatable value, one per line", () => {
    const words = buildCommand(command("addons scan"), { "folders...": "Questie\n\nMy Addon\n" }).words;
    expect(words.slice(-3)).toEqual(["--", "Questie", "My Addon"]);
  });

  it("checks a number's range", () => {
    const c = command("market history");
    expect(cliForms(c, { "--days": "0" }).posix.refused).toBe("--days takes a whole number from 1 to 3650.");
    expect(cliForms(c, { "--days": "1e2" }).posix.refused).toBeDefined();
    expect(cliForms(c, { "--days": " 7 " }).posix.text).toBe("uv run wowlab market history --days=7");
  });

  it("keeps shellquote's refusals", () => {
    const c = command("explain");
    expect(cliForms(c, { path: "a\u202eb" }).posix.refused).toBe(REFUSED_CONTROL);
    const quoted = cliForms(c, { path: 'a"b' });
    expect(quoted.posix.refused).toBeUndefined();
    expect(quoted.powershell.refused).toBe(REFUSED_POWERSHELL);
  });

  it.runIf(existsSync("/bin/bash"))("reaches a program as the values typed", () => {
    for (const value of ["it's", "$(id)", "`id`", "a;b & c", "=ls", "~", 'say "hi"', "back\\", "-rf"]) {
      const c = command("crew note");
      const { posix } = cliForms(c, { "NAME-REALM": value, TEXT: value, "--account": value });
      const args = posix.text.slice("uv run wowlab ".length);
      const out = execFileSync("/bin/bash", ["-c", `printf '%s\\0' ${args}`], { encoding: "utf8" });
      expect(out.split("\0").slice(0, -1)).toEqual(["crew", "note", `--account=${value}`, "--", value, value]);
    }
  });
});
