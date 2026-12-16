import { Status, type StatusKind } from "@/components/Art";
import type { Chip } from "@/lib/addons";

import styles from "./addons.module.css";

const CHIP_CLASS: Record<Chip["kind"], string | undefined> = {
  ok: styles.chipOk,
  error: styles.chipError,
  unchecked: styles.chipUnchecked,
  needs: styles.chipNeeds,
  late: styles.chipLate,
  flagged: styles.chipFlagged,
  partial: styles.chipUnchecked,
  clean: styles.chipClean,
  update: styles.chipUpdate,
};

const CHIP_ICON: Partial<Record<Chip["kind"], StatusKind>> = {
  ok: "good",
  clean: "good",
  error: "problem",
  needs: "warning",
  late: "warning",
  flagged: "warning",
};

export function StatusChip({ chip }: { chip: Chip }) {
  const icon = CHIP_ICON[chip.kind];
  return (
    <span className={`${styles.chip} ${CHIP_CLASS[chip.kind] ?? ""}`} title={chip.title} data-chip={chip.kind}>
      {icon ? <Status kind={icon} size={14} /> : null}
      {chip.text}
    </span>
  );
}
