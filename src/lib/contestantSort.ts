// One rule for ordering contestants everywhere they are listed.
// Contestant number comes first; when two contestants share the same number
// (or one has no number yet) their names decide the order, A to Z.

type SortableContestant = {
  number?: number | null;
  name?: string | null;
};

const collator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

// Alphabetical order that ignores upper/lower case and reads "2" before "10".
export function compareContestantNames(
  a: SortableContestant,
  b: SortableContestant
): number {
  return collator.compare((a.name ?? "").trim(), (b.name ?? "").trim());
}

// Contestant number ascending, then name A-Z for equal numbers.
// A contestant without a number is placed after the numbered ones.
export function compareByNumberThenName(
  a: SortableContestant,
  b: SortableContestant
): number {
  const aNumber = typeof a.number === "number" && !isNaN(a.number) ? a.number : null;
  const bNumber = typeof b.number === "number" && !isNaN(b.number) ? b.number : null;

  if (aNumber !== null && bNumber !== null && aNumber !== bNumber) {
    return aNumber - bNumber;
  }

  if (aNumber === null && bNumber !== null) return 1;
  if (aNumber !== null && bNumber === null) return -1;

  return compareContestantNames(a, b);
}

// Sorted copy, so the original array is never changed by a caller that needs
// the unsorted list for something else.
export function sortByNumberThenName<T extends SortableContestant>(list: T[]): T[] {
  return [...list].sort(compareByNumberThenName);
}
