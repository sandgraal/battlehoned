"use client";

import { useId, useState } from "react";

import { CopyCommand } from "@/components/addons/CopyCommand";
import { ShellSwitch } from "@/components/shell/ShellSwitch";
import { cliForms, fieldsOf, type CliCommand, type Field, type Values } from "@/lib/cliform";

import styles from "./commands.module.css";
import { Help } from "./Help";

function Input({
  field,
  value,
  onChange,
}: {
  field: Field;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const id = useId();
  const text = typeof value === "string" ? value : "";
  // No `name` on any control and no <form>: a value never goes into a URL.
  const shared = { id, "data-field": field.key, "aria-describedby": `${id}-help` };
  const code = <code>{field.label}</code>;
  const note = [
    field.required ? "Required." : null,
    field.fallback ? `Default: ${field.fallback}.` : null,
    field.kind === "lines" ? "One per line." : null,
    field.path ? "Type the full path: ~ is not expanded." : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={styles.field}>
      {field.kind === "flag" ? (
        <label className={styles.flag} htmlFor={id}>
          <input {...shared} type="checkbox" checked={value === true} onChange={(e) => { onChange(e.target.checked); }} />
          {code}
        </label>
      ) : (
        <>
          <label htmlFor={id}>{code}</label>
          {field.kind === "choice" ? (
            <select {...shared} value={text} onChange={(e) => { onChange(e.target.value); }}>
              <option value="">{field.required ? "Choose one" : "Not given"}</option>
              {field.choices.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : field.kind === "lines" ? (
            <textarea {...shared} rows={3} value={text} spellCheck={false} onChange={(e) => { onChange(e.target.value); }} />
          ) : (
            <input
              {...shared}
              type="text"
              inputMode={field.kind === "integer" ? "numeric" : field.kind === "number" ? "decimal" : "text"}
              value={text}
              required={field.required}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => { onChange(e.target.value); }}
            />
          )}
        </>
      )}
      <p id={`${id}-help`} className="small muted">
        <Help text={field.help} /> {note}
      </p>
    </div>
  );
}

/** A form for one command: fill it in, copy the line, run it on your computer. */
export function CommandForm({ command }: { command: CliCommand }) {
  const [values, setValues] = useState<Values>({});
  const { args, options } = fieldsOf(command);
  const needed = [...args, ...options.filter((f) => f.required)];
  const optional = options.filter((f) => !f.required);
  const forms = cliForms(command, values);
  const inputs = (fields: Field[]) =>
    fields.map((f) => (
      <Input
        key={f.key}
        field={f}
        value={values[f.key]}
        onChange={(value) => {
          setValues((old) => ({ ...old, [f.key]: value }));
        }}
      />
    ));
  return (
    <div className={styles.form} data-testid="command-form">
      {inputs(needed)}
      {optional.length > 0 ? (
        <details className={styles.options}>
          <summary>Options ({optional.length})</summary>
          {inputs(optional)}
        </details>
      ) : null}
      <noscript>
        <p className="small">The line below does not follow the fields without JavaScript.</p>
      </noscript>
      <div className="local-command" data-testid="command-line">
        <ShellSwitch />
        <CopyCommand
          label={`battlehoned ${command.command}`}
          command={forms.posix.refused ? forms.posix.shown : forms.posix.text}
          refused={forms.posix.refused}
          powershell={forms.powershell.refused ? forms.powershell.shown : forms.powershell.text}
          powershellRefused={forms.powershell.refused}
        />
      </div>
    </div>
  );
}
