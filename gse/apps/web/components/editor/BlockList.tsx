"use client";

import { useId } from "react";

import type { GseBlock, ValidationReport } from "@gse/core";
import { SECURE_BUTTON_TYPES } from "@gse/core/schema";

import {
  BLOCK_TYPES,
  type BlockType,
  changeBlockType,
  childPath,
  coerceIdField,
  ifBranch,
  loopChildren,
  newBlock,
  setBlockField,
  withIfBranch,
  withLoopChildren,
} from "@/lib/editor/sequence-model";
import {
  blockLengthsForVersion,
  findingsForBlock,
  overBlockLimit,
} from "@/lib/editor/editor-report";
import { GSE_BLOCK_CHAR_LIMIT } from "@/lib/editor/limits";

import { FindingList } from "./FindingList";
import { SpellField } from "./SpellField";
import { StepFunctionSelect } from "./StepFunctionSelect";

/** The payload field each secure-button `type` writes (`docs/GSE_FORMAT.md` §2.3). */
const PAYLOAD_KEY: Record<string, string> = {
  macro: "macro",
  spell: "spell",
  item: "item",
  pet: "action",
  toy: "toy",
};

/** `type` values whose payload is a numeric id we coerce (vs. free macro text). */
const ID_PAYLOAD_TYPES = new Set(["spell", "item", "toy", "pet"]);

function asString(value: unknown): string {
  if (value === undefined || value === null) return "";
  return String(value);
}

interface BlockListProps {
  blocks: GseBlock[];
  /** Parent dotted path, or `undefined` at the top level of a version. */
  parentPath?: string;
  versionKey: number;
  report: ValidationReport | undefined;
  onChange(blocks: GseBlock[]): void;
  /** Test id for the container `<ul>`. */
  testId?: string;
}

/**
 * An ordered list of blocks with add / remove / reorder, recursing into Loop
 * children and If branches. Reordering and re-keying never turn an integer key
 * into a string: `withLoopChildren` re-keys children as integers and If branches
 * stay at `[1]` / `[2]` (AGENTS.md, "Integer keys stay integers").
 */
export function BlockList({
  blocks,
  parentPath,
  versionKey,
  report,
  onChange,
  testId,
}: BlockListProps) {
  function addBlock(type: BlockType) {
    onChange([...blocks, newBlock(type)]);
  }

  function updateAt(index: number, next: GseBlock) {
    onChange(blocks.map((block, i) => (i === index ? next : block)));
  }

  function removeAt(index: number) {
    onChange(blocks.filter((_, i) => i !== index));
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const moved = blocks[index];
    const displaced = blocks[target];
    if (moved === undefined || displaced === undefined) return;
    const next = [...blocks];
    next[index] = displaced;
    next[target] = moved;
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-2">
      {blocks.length === 0 ? (
        <p className="rounded-md border border-dashed border-line px-3 py-2 text-xs text-fg-muted">
          No blocks yet. Add one below.
        </p>
      ) : (
        <ul data-testid={testId} className="flex flex-col gap-2">
          {blocks.map((block, index) => (
            <BlockCard
              key={index}
              block={block}
              blockPath={childPath(parentPath, index)}
              versionKey={versionKey}
              report={report}
              index={index}
              count={blocks.length}
              onChange={(next) => updateAt(index, next)}
              onRemove={() => removeAt(index)}
              onMove={(delta) => move(index, delta)}
            />
          ))}
        </ul>
      )}
      <AddBlockControl onAdd={addBlock} />
    </div>
  );
}

function AddBlockControl({ onAdd }: { onAdd(type: BlockType): void }) {
  const selectId = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={selectId} className="sr-only">
        Block type to add
      </label>
      <select
        id={selectId}
        data-testid="add-block-type"
        defaultValue="Action"
        className="rounded-md border border-line bg-background px-2 py-1 text-xs text-fg"
      >
        {BLOCK_TYPES.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>
      <button
        type="button"
        data-testid="add-block"
        onClick={(event) => {
          const select = event.currentTarget.previousElementSibling as HTMLSelectElement | null;
          onAdd((select?.value ?? "Action") as BlockType);
        }}
        className="rounded-md border border-line px-2 py-1 text-xs font-semibold text-fg hover:border-accent"
      >
        Add block
      </button>
    </div>
  );
}

interface BlockCardProps {
  block: GseBlock;
  blockPath: string;
  versionKey: number;
  report: ValidationReport | undefined;
  index: number;
  count: number;
  onChange(next: GseBlock): void;
  onRemove(): void;
  onMove(delta: number): void;
}

/** One block: a `Type` picker, its type-specific fields, its findings and length. */
function BlockCard({
  block,
  blockPath,
  versionKey,
  report,
  index,
  count,
  onChange,
  onRemove,
  onMove,
}: BlockCardProps) {
  const typeId = useId();
  const findings = findingsForBlock(report, versionKey, blockPath);
  const length = blockLengthsForVersion(report, versionKey)[blockPath];

  return (
    <li
      data-testid="block-card"
      data-block-type={block.Type}
      data-block-path={blockPath}
      className="rounded-md border border-line bg-surface p-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-muted">{blockPath}</span>
          <label htmlFor={typeId} className="sr-only">
            Block type
          </label>
          <select
            id={typeId}
            data-testid="block-type"
            value={(BLOCK_TYPES as readonly string[]).includes(block.Type) ? block.Type : ""}
            onChange={(event) => onChange(changeBlockType(block, event.target.value as BlockType))}
            className="rounded-md border border-line bg-background px-2 py-1 text-sm font-semibold text-fg"
          >
            {BLOCK_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
            {!(BLOCK_TYPES as readonly string[]).includes(block.Type) ? (
              <option value="">{block.Type} (unknown)</option>
            ) : null}
          </select>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Move block up"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            className="rounded border border-line px-2 py-1 text-xs text-fg-muted disabled:opacity-40"
          >
            ↑
          </button>
          <button
            type="button"
            aria-label="Move block down"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
            className="rounded border border-line px-2 py-1 text-xs text-fg-muted disabled:opacity-40"
          >
            ↓
          </button>
          <button
            type="button"
            data-testid="remove-block"
            aria-label="Remove block"
            onClick={onRemove}
            className="rounded border border-line px-2 py-1 text-xs text-fg-muted hover:text-danger"
          >
            Remove
          </button>
        </div>
      </div>

      <BlockFields
        block={block}
        blockPath={blockPath}
        versionKey={versionKey}
        report={report}
        onChange={onChange}
      />

      {length !== undefined ? (
        <p
          data-testid="block-length"
          className={`mt-2 text-xs ${overBlockLimit(length) ? "text-danger" : "text-fg-muted"}`}
        >
          Compiled macro length: {length} / {GSE_BLOCK_CHAR_LIMIT} characters
        </p>
      ) : null}

      {findings.length > 0 ? (
        <div className="mt-2">
          <FindingList findings={findings} testId="block-findings" />
        </div>
      ) : null}
    </li>
  );
}

interface BlockFieldsProps {
  block: GseBlock;
  blockPath: string;
  versionKey: number;
  report: ValidationReport | undefined;
  onChange(next: GseBlock): void;
}

/** The type-specific fields for a block. Dispatch on `Type` (never on `type`). */
function BlockFields({ block, blockPath, versionKey, report, onChange }: BlockFieldsProps) {
  const fieldId = useId();
  switch (block.Type) {
    case "Action":
    case "Repeat":
      return (
        <ActionFields
          block={block}
          fieldId={fieldId}
          withInterval={block.Type === "Repeat"}
          onChange={onChange}
        />
      );
    case "Pause":
      return <PauseFields block={block} fieldId={fieldId} onChange={onChange} />;
    case "Loop":
      return (
        <ContainerFields
          block={block}
          fieldId={fieldId}
          blockPath={blockPath}
          versionKey={versionKey}
          report={report}
          kind="Loop"
          onChange={onChange}
        />
      );
    case "If":
      return (
        <ContainerFields
          block={block}
          fieldId={fieldId}
          blockPath={blockPath}
          versionKey={versionKey}
          report={report}
          kind="If"
          onChange={onChange}
        />
      );
    case "Embed":
      return <EmbedFields block={block} fieldId={fieldId} onChange={onChange} />;
    default:
      return (
        <p className="text-xs text-fg-muted">
          This block type ({block.Type}) is not one GSE-Architect models yet. Its contents are
          preserved as-is so they re-export unchanged.
        </p>
      );
  }
}

function labelClass() {
  return "text-xs font-medium text-fg-muted";
}
function inputClass() {
  return "rounded-md border border-line bg-background px-2 py-1 text-sm text-fg";
}

function ActionFields({
  block,
  fieldId,
  withInterval,
  onChange,
}: {
  block: GseBlock;
  fieldId: string;
  withInterval: boolean;
  onChange(next: GseBlock): void;
}) {
  const record = block as Record<string, unknown>;
  const secureType = asString(record["type"]) || "spell";
  const payloadKey = PAYLOAD_KEY[secureType] ?? "macro";
  const payloadValue = asString(record[payloadKey]);
  const isMacroText = payloadKey === "macro" || payloadKey === "macrotext";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${fieldId}-type`} className={labelClass()}>
          Secure button type
        </label>
        <select
          id={`${fieldId}-type`}
          data-testid="secure-type"
          value={(SECURE_BUTTON_TYPES as readonly string[]).includes(secureType) ? secureType : ""}
          onChange={(event) => onChange(setBlockField(block, "type", event.target.value))}
          className={inputClass()}
        >
          {SECURE_BUTTON_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
          {!(SECURE_BUTTON_TYPES as readonly string[]).includes(secureType) ? (
            <option value={secureType}>{secureType} (unknown)</option>
          ) : null}
        </select>
      </div>

      {payloadKey === "spell" ? (
        <SpellField
          fieldId={fieldId}
          value={payloadValue}
          onIdChange={(next) => onChange(setBlockField(block, "spell", coerceIdField(next)))}
        />
      ) : (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${fieldId}-payload`} className={labelClass()}>
            {isMacroText
              ? "Macro text"
              : payloadKey === "item"
                ? "Item id"
                : payloadKey === "toy"
                  ? "Toy id"
                  : "Action"}
          </label>
          {isMacroText ? (
            <textarea
              id={`${fieldId}-payload`}
              data-testid="action-payload"
              value={payloadValue}
              rows={2}
              onChange={(event) => onChange(setBlockField(block, payloadKey, event.target.value))}
              className={`${inputClass()} font-mono`}
            />
          ) : (
            <input
              id={`${fieldId}-payload`}
              data-testid="action-payload"
              value={payloadValue}
              inputMode={ID_PAYLOAD_TYPES.has(secureType) ? "numeric" : "text"}
              onChange={(event) =>
                onChange(setBlockField(block, payloadKey, coerceIdField(event.target.value)))
              }
              className={inputClass()}
            />
          )}
        </div>
      )}

      {withInterval ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${fieldId}-interval`} className={labelClass()}>
            Interval (re-injected every Interval + 1 compiled steps)
          </label>
          <input
            id={`${fieldId}-interval`}
            data-testid="repeat-interval"
            value={asString(record["Interval"])}
            inputMode="numeric"
            onChange={(event) =>
              onChange(setBlockField(block, "Interval", coerceIdField(event.target.value)))
            }
            className={inputClass()}
          />
        </div>
      ) : null}

      <label className="flex items-center gap-2 text-xs text-fg">
        <input
          type="checkbox"
          data-testid="block-disabled"
          checked={record["Disabled"] === true}
          onChange={(event) =>
            onChange(setBlockField(block, "Disabled", event.target.checked ? true : undefined))
          }
        />
        Disabled (kept in the sequence, skipped at compile)
      </label>
    </div>
  );
}

function PauseFields({
  block,
  fieldId,
  onChange,
}: {
  block: GseBlock;
  fieldId: string;
  onChange(next: GseBlock): void;
}) {
  const record = block as Record<string, unknown>;
  const clicks = asString(record["Clicks"]);
  const importedMs = record["MS"];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${fieldId}-clicks`} className={labelClass()}>
          Clicks (blank click steps)
        </label>
        <input
          id={`${fieldId}-clicks`}
          data-testid="pause-clicks"
          value={clicks}
          inputMode="numeric"
          onChange={(event) => {
            const raw = event.target.value.trim();
            const value = raw === "" ? undefined : Number(raw);
            onChange(
              setBlockField(
                block,
                "Clicks",
                value === undefined || Number.isNaN(value) ? undefined : value,
              ),
            );
          }}
          className={inputClass()}
        />
      </div>
      <p className="text-xs text-fg-muted">
        GSE expands a Pause into this many blank clicks; it is not a timer. We store Clicks directly
        because an upstream bug makes a non-GCD millisecond value behave as 1000&nbsp;ms.
      </p>
      {importedMs !== undefined ? (
        <p className="text-xs text-fg-muted">Imported MS ({asString(importedMs)}) is preserved.</p>
      ) : null}
    </div>
  );
}

function EmbedFields({
  block,
  fieldId,
  onChange,
}: {
  block: GseBlock;
  fieldId: string;
  onChange(next: GseBlock): void;
}) {
  const record = block as Record<string, unknown>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${fieldId}-sequence`} className={labelClass()}>
          Embedded sequence name
        </label>
        <input
          id={`${fieldId}-sequence`}
          data-testid="embed-sequence"
          value={asString(record["Sequence"])}
          onChange={(event) => onChange(setBlockField(block, "Sequence", event.target.value))}
          className={inputClass()}
        />
      </div>
      <p className="text-xs text-fg-muted">
        Embeds inline another sequence&apos;s active version in the game. This editor works on one
        sequence at a time, so an embed&apos;s steps are not counted here.
      </p>
    </div>
  );
}

function ContainerFields({
  block,
  fieldId,
  blockPath,
  versionKey,
  report,
  kind,
  onChange,
}: {
  block: GseBlock;
  fieldId: string;
  blockPath: string;
  versionKey: number;
  report: ValidationReport | undefined;
  kind: "Loop" | "If";
  onChange(next: GseBlock): void;
}) {
  const record = block as Record<string, unknown>;
  // GSE reads `StepFunction` only on a Loop (the implicit outer loop and any
  // nested Loop). `processIf` compiles each If branch's array in document order
  // and never consults a step function, and docs/GSE_FORMAT.md §2.3 lists only
  // Variable/[1]/[2] for If — so the editor never offers, nor writes, a step
  // function on an If block. Surfacing one would advertise a silently-inert
  // mechanic (AGENTS.md, "No combat-state claims"; domain review, PR #70).
  if (kind === "Loop") {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${fieldId}-repeat`} className={labelClass()}>
            Repeat (times the loop runs; less than 1 is treated as 1)
          </label>
          <input
            id={`${fieldId}-repeat`}
            data-testid="loop-repeat"
            value={asString(record["Repeat"])}
            inputMode="numeric"
            onChange={(event) =>
              onChange(setBlockField(block, "Repeat", coerceIdField(event.target.value)))
            }
            className={inputClass()}
          />
        </div>

        <StepFunctionSelect
          id={`${fieldId}-stepfn`}
          label="Step function"
          value={asString(record["StepFunction"]) || undefined}
          onChange={(value) => onChange(setBlockField(block, "StepFunction", value))}
        />

        <fieldset className="rounded-md border border-line p-2">
          <legend className="px-1 text-xs font-semibold text-fg-muted">Loop children</legend>
          <BlockList
            blocks={loopChildren(block)}
            parentPath={blockPath}
            versionKey={versionKey}
            report={report}
            onChange={(children) => onChange(withLoopChildren(block, children))}
            testId="loop-children"
          />
        </fieldset>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${fieldId}-variable`} className={labelClass()}>
          Variable (evaluated out of combat at compile time)
        </label>
        <input
          id={`${fieldId}-variable`}
          data-testid="if-variable"
          value={asString(record["Variable"])}
          onChange={(event) => onChange(setBlockField(block, "Variable", event.target.value))}
          className={`${inputClass()} font-mono`}
        />
      </div>

      <IfBranches
        block={block}
        blockPath={blockPath}
        versionKey={versionKey}
        report={report}
        onChange={onChange}
      />
    </div>
  );
}

function IfBranches({
  block,
  blockPath,
  versionKey,
  report,
  onChange,
}: {
  block: GseBlock;
  blockPath: string;
  versionKey: number;
  report: ValidationReport | undefined;
  onChange(next: GseBlock): void;
}) {
  const trueBranch = ifBranch(block, 1);
  const falseBranch = ifBranch(block, 2);
  const hasFalse = Object.hasOwn(block, "2");
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="rounded-md border border-line p-2">
        <legend className="px-1 text-xs font-semibold text-fg-muted">When true (branch 1)</legend>
        <BlockList
          blocks={trueBranch}
          parentPath={ifBranchPathPrefix(blockPath, 1)}
          versionKey={versionKey}
          report={report}
          onChange={(children) => onChange(withIfBranch(block, 1, children))}
          testId="if-true-branch"
        />
      </fieldset>

      {hasFalse ? (
        <fieldset className="rounded-md border border-line p-2">
          <legend className="flex items-center gap-2 px-1 text-xs font-semibold text-fg-muted">
            When false (branch 2)
            <button
              type="button"
              data-testid="remove-false-branch"
              onClick={() => onChange(withIfBranch(block, 2, []))}
              className="rounded border border-line px-1 text-xs text-fg-muted hover:text-danger"
            >
              Remove branch
            </button>
          </legend>
          <BlockList
            blocks={falseBranch}
            parentPath={ifBranchPathPrefix(blockPath, 2)}
            versionKey={versionKey}
            report={report}
            onChange={(children) => onChange(withIfBranch(block, 2, children))}
            testId="if-false-branch"
          />
        </fieldset>
      ) : (
        <button
          type="button"
          data-testid="add-false-branch"
          onClick={() => onChange(withIfBranch(block, 2, []))}
          className="self-start rounded-md border border-line px-2 py-1 text-xs font-semibold text-fg hover:border-accent"
        >
          Add false branch
        </button>
      )}
    </div>
  );
}

/**
 * The parent path a branch's children hang off — `<block>.1` / `<block>.2` — so
 * `childPath` builds `<block>.<branch>.<n>`, exactly the dotted path the
 * compiler and validator attach to an If branch child (`docs/GSE_FORMAT.md`
 * §2.3).
 */
function ifBranchPathPrefix(blockPath: string, branch: 1 | 2): string {
  return `${blockPath}.${branch}`;
}
