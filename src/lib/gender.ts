// Gender labels used across the tabulation system.
//
// Genders are no longer a fixed list: each event carries its own list of
// labels (the admin can add their own, e.g. "Non-binary"), stored on the
// event in `genders`, and the order those groups appear on sheets is stored
// in `genderOrder` as the same labels joined with commas. A contestant's
// `sex` holds one of those labels exactly as written.
//
// Old data used the values MALE / FEMALE / MIX; `canonicalGender` maps those
// back to Male / Female / Mix so older rows and backups keep working.

export const DEFAULT_GENDERS = ["Male", "Female", "Mix"] as const;

export type GenderValue = string;
export type GenderKey = string;

export const OTHER_GENDER = "OTHER";

// Kept for existing imports: the default three, with their display labels.
export const GENDERS: readonly string[] = DEFAULT_GENDERS;

export const GENDER_OPTIONS: { value: string; label: string }[] =
  DEFAULT_GENDERS.map((label) => ({ value: label, label }));

export const GENDER_ORDER: GenderKey[] = [...DEFAULT_GENDERS, OTHER_GENDER];

export const GENDER_GROUP_LABELS: Record<string, string> = {
  Male: "Male Contestants",
  Female: "Female Contestants",
  Mix: "Mix Contestants",
  [OTHER_GENDER]: "Other Contestants",
};

const LEGACY_LABELS: Record<string, string> = {
  MALE: "Male",
  FEMALE: "Female",
  MIX: "Mix",
};

// Clean one label the admin typed: no commas (the order list is comma
// separated), trimmed, at most 40 characters.
export function cleanGenderLabel(input?: string | null): string {
  return (input ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

// The list of gender labels for an event, from whatever shape it was stored
// in: a JSON array (current), a comma separated string (older rows), or
// nothing (falls back to Male / Female / Mix).
export function parseGenderList(input?: unknown): string[] {
  let raw: string[] = [];
  if (Array.isArray(input)) {
    raw = input.map((value) => cleanGenderLabel(String(value ?? "")));
  } else if (typeof input === "string" && input.trim()) {
    raw = input.split(",").map((value) => cleanGenderLabel(value));
  }
  const unique = raw.filter(
    (value, index) =>
      value !== "" &&
      raw.findIndex((v) => v.toLowerCase() === value.toLowerCase()) === index
  );
  return unique.length > 0 ? unique : [...DEFAULT_GENDERS];
}

// Clean value to save for an event's `genders` column.
export function normalizeGenders(input?: unknown): string[] {
  return parseGenderList(input);
}

// One contestant's gender as a group key: the label itself (legacy values
// mapped to their labels), or OTHER when the contestant has none.
export function canonicalGender(sex?: string | null): string {
  const cleaned = cleanGenderLabel(sex);
  if (!cleaned) return OTHER_GENDER;
  return LEGACY_LABELS[cleaned.toUpperCase()] ?? cleaned;
}

export function genderKey(sex?: string | null): GenderKey {
  return canonicalGender(sex);
}

export function genderGroupLabel(key: string): string {
  return GENDER_GROUP_LABELS[key] ?? `${key} Contestants`;
}

// Match a picked gender against the event's own list, so "male" typed by
// hand saves as the event's "Male". Unknown values are kept as typed.
export function matchGenderLabel(sex?: string | null, genders?: unknown): string | null {
  const cleaned = cleanGenderLabel(sex);
  if (!cleaned) return null;
  const legacy = LEGACY_LABELS[cleaned.toUpperCase()];
  if (legacy) return legacy;
  const found = parseGenderList(genders).find(
    (label) => label.toLowerCase() === cleaned.toLowerCase()
  );
  return found ?? cleaned;
}

// The ordered group keys for an event: the admin's order first, then any
// gender in the event's list that the order missed, then OTHER last.
// `order` is the comma separated `genderOrder`; `genders` is the event's
// list (array or comma string) and defaults to Male / Female / Mix.
export function genderOrderList(order?: string | null, genders?: unknown): GenderKey[] {
  const allowed = parseGenderList(genders);
  const byLower = new Map(allowed.map((label) => [label.toLowerCase(), label]));
  const picked: string[] = [];
  for (const part of (order ?? "").split(",")) {
    const cleaned = cleanGenderLabel(part);
    if (!cleaned) continue;
    const label =
      LEGACY_LABELS[cleaned.toUpperCase()] ??
      byLower.get(cleaned.toLowerCase()) ??
      cleaned;
    if (!picked.includes(label)) picked.push(label);
  }
  const complete = [...picked, ...allowed.filter((label) => !picked.includes(label))];
  return [...complete, OTHER_GENDER];
}

// Groups actually present among the given sex values, in display order.
// Sheets use this so a custom gender gets its own section without anyone
// having to pass the event's list down.
export function genderGroupsFor(
  sexes: (string | null | undefined)[],
  order?: string | null,
  genders?: unknown
): GenderKey[] {
  const present = new Set(sexes.map((sex) => canonicalGender(sex)));
  const ordered = genderOrderList(order, genders);
  // Labels used by contestants but missing from the order and the event's
  // list (an older custom gender, say) still get their own group, just
  // before the ungrouped contestants.
  const extras = [...present]
    .filter((key) => key !== OTHER_GENDER && !ordered.includes(key))
    .sort((a, b) => a.localeCompare(b));
  return [...ordered.filter((key) => present.has(key)), ...extras.filter((key) => present.has(key)), ...(present.has(OTHER_GENDER) && !ordered.includes(OTHER_GENDER) ? [OTHER_GENDER] : [])];
}

// Numeric order for sorting (Male, Female, Mix, then the rest)
export function sexSortOrder(sex?: string | null, order?: string | null, genders?: unknown): number {
  return genderOrderList(order, genders).indexOf(genderKey(sex));
}

// Order of a contestant under the event's own gender order
export function sexSortOrderWith(
  sex: string | null | undefined,
  order?: string | null,
  genders?: unknown
): number {
  return sexSortOrder(sex, order, genders);
}

// Short tag used in front of a contestant number, e.g. "M-1", "F-2", "X-3"
export function sexTag(sex?: string | null): string {
  const label = canonicalGender(sex);
  if (label === OTHER_GENDER) return "";
  if (label === "Mix") return "X";
  return label.charAt(0).toUpperCase();
}

const CUSTOM_ROW_CLASSES = [
  "bg-amber-50 dark:bg-amber-950/20",
  "bg-teal-50 dark:bg-teal-950/20",
  "bg-emerald-50 dark:bg-emerald-950/20",
  "bg-orange-50 dark:bg-orange-950/20",
];

// Row tint used in score sheets so judges can tell the groups apart
export function sexRowClass(sex?: string | null): string {
  const label = canonicalGender(sex);
  if (label === "Male") return "bg-blue-50 dark:bg-blue-950/20";
  if (label === "Female") return "bg-pink-50 dark:bg-pink-950/20";
  if (label === "Mix") return "bg-violet-50 dark:bg-violet-950/20";
  if (label === OTHER_GENDER) return "";
  let hash = 0;
  for (const ch of label) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return CUSTOM_ROW_CLASSES[hash % CUSTOM_ROW_CLASSES.length];
}

// Clean value to save for an event's `genderOrder`: the admin's picked order
// restricted to the event's own genders, each once. Anything unusable falls
// back to the event's list order.
export function normalizeGenderOrder(input?: string | null, genders?: unknown): string {
  const allowed = parseGenderList(genders);
  const list = genderOrderList(input, allowed).filter((key) => key !== OTHER_GENDER && allowed.includes(key));
  return list.join(",") || allowed.join(",");
}
