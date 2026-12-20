import { CLASSES, SPECS, type WowClass, type WowSpec } from "@gse/wow-data";

/** One class and its specs, ready to render. */
export interface ClassGroup {
  wowClass: WowClass;
  specs: WowSpec[];
}

/**
 * Group the spec list by class, in class-id order, with each class's specs in
 * spec-id order. Classes with no specs are dropped rather than rendered empty.
 *
 * Pure and dependency-free on purpose: it is the unit the landing page test
 * exercises without booting React.
 */
export function groupSpecsByClass(
  specs: readonly WowSpec[] = SPECS,
  classes: readonly WowClass[] = CLASSES,
): ClassGroup[] {
  const bySpecClass = new Map<number, WowSpec[]>();
  for (const spec of specs) {
    const bucket = bySpecClass.get(spec.classId);
    if (bucket) bucket.push(spec);
    else bySpecClass.set(spec.classId, [spec]);
  }

  return classes
    .slice()
    .sort((a, b) => a.classId - b.classId)
    .flatMap((wowClass) => {
      const group = bySpecClass.get(wowClass.classId);
      if (!group || group.length === 0) return [];
      return [{ wowClass, specs: group.slice().sort((a, b) => a.specId - b.specId) }];
    });
}

/** Total specs across every group — the number the landing page claims. */
export function countSpecs(groups: readonly ClassGroup[]): number {
  return groups.reduce((total, group) => total + group.specs.length, 0);
}
