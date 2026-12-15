// Which criteria a judge's sheet shows when the event is set up to
// "Submit one criteria at a time".
//
// Two setups exist:
//  - Switch off: the judge sees every criteria on one sheet, submitting one
//    contestant at a time.
//  - Switch on with nothing ticked: the judge sees one criteria at a time,
//    going through all of them in order.
//  - Switch on with some ticked: the judge sees only those, one at a time.
//
// A single list holds both kinds of tick: a main criteria id brings its whole
// block in, and a sub-criteria id brings just that box in. That covers the
// stage of a pageant where two or three criteria (or a few sub-criteria) are
// scored together and the rest are not shown yet.
//
// The ticked ids are stored on the event as JSON in `submitCriteriaIds`. An
// empty list is kept as null, which means "every criteria".

export function parseCriteriaScope(input?: unknown): number[] {
  let raw: unknown[] = [];
  if (Array.isArray(input)) {
    raw = input;
  } else if (typeof input === "string" && input.trim()) {
    raw = input.split(",");
  }
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const value of raw) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

// Value to save on the event. An empty list is stored as null: "every criteria".
export function normalizeCriteriaScope(input?: unknown): number[] | null {
  const ids = parseCriteriaScope(input);
  return ids.length > 0 ? ids : null;
}

// No list at all means every criteria of the phase.
export function hasCriteriaScope(scope?: unknown): boolean {
  return parseCriteriaScope(scope).length > 0;
}

// Whether a sub-criteria is on the sheet. Ticked by itself, or brought in by
// its main criteria being ticked.
export function subCriteriaInScope(subId: number, mainId: number, scope?: unknown): boolean {
  const ids = parseCriteriaScope(scope);
  return ids.length === 0 || ids.includes(subId) || ids.includes(mainId);
}

// The sub-criteria of one main criteria that are on the sheet. Out of scope
// nothing is left: use subCriteriaInScope to test before filtering.
export function filterSubCriterias<T extends { id: number }>(subs: T[], mainId: number, scope?: unknown): T[] {
  return subs.filter(sub => subCriteriaInScope(sub.id, mainId, scope));
}

// Whether a main criteria still has anything to score on the sheet.
export function criteriaInScope(mainId: number, subIds: number[], scope?: unknown): boolean {
  const ids = parseCriteriaScope(scope);
  if (ids.length === 0) return true;
  if (ids.includes(mainId)) return true;
  return subIds.some(id => ids.includes(id));
}
