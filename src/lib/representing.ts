// Order of the representing groups (a pageant's "Representing" field, stored on
// each contestant's `grade`).
//
// By default the groups are sorted A to Z. When the admin wants their own order
// (the order contestants walk in, say), the event keeps that order in
// `representingOrder` as a JSON list of labels. Groups the admin did not list
// follow the listed ones alphabetically, and contestants with no representing
// go last - so a new group never disappears from the sheet, it just waits at
// the end until the admin places it.

import { compareByNumberThenName } from "@/lib/contestantSort";

// A label as it is stored: trimmed, single spaces, at most 40 characters.
export function cleanRepresentingLabel(input?: string | null): string {
  return (input ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
}

// The admin's saved order, from whatever shape it was stored in: a JSON array
// (current), a comma separated string, or nothing. Labels are cleaned and each
// one is kept once, case-insensitively, in the order given.
export function parseRepresentingOrder(input?: unknown): string[] {
  let raw: string[] = [];
  if (Array.isArray(input)) {
    raw = input.map((value) => cleanRepresentingLabel(String(value ?? "")));
  } else if (typeof input === "string" && input.trim()) {
    raw = input.split(",").map((value) => cleanRepresentingLabel(value));
  }
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const label of raw) {
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(label);
  }
  return unique;
}

// Value to save for an event's `representingOrder` column. An empty list is
// stored as null: "no order of my own, use A to Z".
export function normalizeRepresentingOrder(input?: unknown): string[] | null {
  const list = parseRepresentingOrder(input);
  return list.length > 0 ? list : null;
}

// Where a group sits under the admin's order. Listed groups keep the admin's
// numbering; anything else is Infinity, which puts it after them.
function rankOf(label: string, order: string[]): number {
  const key = label.toLowerCase();
  const index = order.findIndex((entry) => entry.toLowerCase() === key);
  return index === -1 ? Number.POSITIVE_INFINITY : index;
}

// Sorted copy of the groups present in a list of contestants' representing
// values: the admin's order first, then the rest A to Z.
export function sortRepresentingLabels(labels: string[], order?: unknown): string[] {
  const adminOrder = parseRepresentingOrder(order);
  const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  return [...labels].sort((a, b) => {
    const aRank = rankOf(a, adminOrder);
    const bRank = rankOf(b, adminOrder);
    if (aRank !== bRank) return aRank - bRank;
    return collator.compare(a, b);
  });
}

// Every representing group the contestants use, in the order the admin set.
export function representingLabelsFor(
  contestants: { grade?: string | null }[],
  order?: unknown
): string[] {
  const present: string[] = [];
  const seen = new Set<string>();
  for (const contestant of contestants) {
    const label = cleanRepresentingLabel(contestant.grade);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    present.push(label);
  }
  return sortRepresentingLabels(present, order);
}

// Compare two contestants by representing group: the admin's order first, the
// unlisted groups A to Z after, then contestants with no representing last.
// Equal groups fall back to contestant number, then name.
export function compareByRepresentingThenNumber(
  order?: unknown
): (a: { grade?: string | null; number?: number | null; name?: string | null },
     b: { grade?: string | null; number?: number | null; name?: string | null }) => number {
  const adminOrder = parseRepresentingOrder(order);
  const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

  return (a, b) => {
    const aLabel = cleanRepresentingLabel(a.grade);
    const bLabel = cleanRepresentingLabel(b.grade);

    // Someone without a representing group goes after everyone who has one.
    if (!aLabel !== !bLabel) return aLabel ? -1 : 1;

    if (aLabel && bLabel) {
      const aRank = rankOf(aLabel, adminOrder);
      const bRank = rankOf(bLabel, adminOrder);
      if (aRank !== bRank) return aRank - bRank;
      const byName = collator.compare(aLabel, bLabel);
      if (byName !== 0) return byName;
    }

    return compareByNumberThenName(a, b);
  };
}
