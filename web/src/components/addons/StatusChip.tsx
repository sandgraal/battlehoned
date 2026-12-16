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

export function StatusChip({ chip }: { chip: Chip }) {
  return (
    <span className={`${styles.chip} ${CHIP_CLASS[chip.kind] ?? ""}`} title={chip.title} data-chip={chip.kind}>
      {chip.text}
    </span>
  );
}
