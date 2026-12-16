// Event backup: dump one event - and everything that hangs off it - to a plain
// SQL file, and read that file back in as a brand new event.
//
// Why SQL text instead of a JSON blob: the admin asked for a file that looks and
// reads like a backup, so every row is written as a normal INSERT statement.
// The file is valid SQL and can be opened, diffed and read by a person.
//
// Import never overwrites anything. It always creates a NEW event and points
// every contestant, judge, criterion, score, award and penalty at the new ids,
// so restoring an old backup can never damage the event that is running now.

import { Prisma, PrismaClient } from "@prisma/client";
import { promises as fs } from "fs";
import path from "path";

// The tables an event owns, in the order they must be inserted: a row is always
// written after the rows it points at. `criteria` is inserted in rounds because
// a sub-criteria points at its parent in the same table.
export const EVENT_TABLES = [
  "event",
  "contestant",
  "judge",
  "criteria",
  "score",
  "score_submission",
  "special_award",
  "special_award_winner",
  "penalty",
  "contestant_penalty",
  "manual_finalist_selection",
  "chat_thread",
  "chat_message",
] as const;

type TableName = (typeof EVENT_TABLES)[number];

// Which column points at which parent row, so import can rewire ids.
const FOREIGN_KEYS: Record<string, { table: TableName; parent: TableName }> = {
  eventId: { table: "event", parent: "event" },
  contestantId: { table: "contestant", parent: "contestant" },
  judgeId: { table: "judge", parent: "judge" },
  criteriaId: { table: "criteria", parent: "criteria" },
  subCriteriaId: { table: "criteria", parent: "criteria" },
  parentId: { table: "criteria", parent: "criteria" },
  awardId: { table: "special_award", parent: "special_award" },
  penaltyId: { table: "penalty", parent: "penalty" },
  threadId: { table: "chat_thread", parent: "chat_thread" },
};

// ---------------------------------------------------------------- SQL writing

// A single value as a MySQL literal. Strings are escaped so that a contestant
// named "O'Brien" - or a venue with a backslash - round-trips unchanged.
function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (value instanceof Date) return `'${formatDate(value)}'`;
  if (typeof value === "object") return sqlLiteral(JSON.stringify(value));
  return `'${escapeString(String(value))}'`;
}

function escapeString(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\0/g, "\\0")
    // 0x1a ends a statement for the mysql client, so it is escaped too.
    .replace(/\x1a/g, "\\Z");
}

// Prisma reads MySQL DATETIME as UTC, so the dump is written in UTC as well and
// a restore puts the same instant back.
function formatDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

function insertStatement(table: string, row: Record<string, unknown>): string {
  const columns = Object.keys(row);
  const values = columns.map((column) => sqlLiteral(row[column]));
  return (
    `INSERT INTO \`${table}\` (${columns.map((c) => `\`${c}\``).join(", ")}) ` +
    `VALUES (${values.join(", ")});`
  );
}

// ----------------------------------------------------------------- SQL reading

type ParsedStatement = { table: string; row: Record<string, unknown> };

// Splits the values of one INSERT statement on the commas that sit between
// values - a comma inside a quoted name stays part of that name.
function splitValues(input: string): string[] {
  const out: string[] = [];
  let current = "";
  let inString = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (inString) {
      if (char === "\\" && i + 1 < input.length) {
        // Keep the escaped character pair together; unescape happens later.
        current += char + input[i + 1];
        i += 1;
        continue;
      }
      if (char === "'") {
        // '' is an escaped quote inside a string, not the end of it.
        if (input[i + 1] === "'") {
          current += "''";
          i += 1;
          continue;
        }
        inString = false;
        current += char;
        continue;
      }
      current += char;
      continue;
    }
    if (char === "'") {
      inString = true;
      current += char;
      continue;
    }
    if (char === ",") {
      out.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim().length > 0) out.push(current.trim());
  return out;
}

function parseValue(raw: string): unknown {
  const value = raw.trim();
  if (/^NULL$/i.test(value)) return null;
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    const inner = value.slice(1, -1);
    // Undo escapeString in the same order it was applied.
    return inner.replace(/\\(.)/g, (_match, char: string) => {
      switch (char) {
        case "n":
          return "\n";
        case "r":
          return "\r";
        case "0":
          return "\0";
        case "Z":
          return "\x1a";
        case "t":
          return "\t";
        default:
          return char;
      }
    }).replace(/''/g, "'");
  }
  const asNumber = Number(value);
  return Number.isFinite(asNumber) ? asNumber : value;
}

const INSERT_PATTERN =
  /^\s*INSERT\s+INTO\s+`?([A-Za-z0-9_]+)`?\s*\(([^)]*)\)\s*VALUES\s*\((.*)\)\s*;?\s*$/i;

// Reads the statements this module writes. Anything else in the file (comments,
// blank lines, our own LOGO note) is skipped, so an exported file can be
// hand-edited and still import.
function parseSql(sql: string): ParsedStatement[] {
  const statements: ParsedStatement[] = [];
  for (const line of sql.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("--")) continue;
    const match = INSERT_PATTERN.exec(line);
    if (!match) continue;
    const [, table, columnList, valueList] = match;
    const columns = columnList
      .split(",")
      .map((column) => column.trim().replace(/^`|`$/g, ""))
      .filter(Boolean);
    const values = splitValues(valueList);
    if (columns.length !== values.length) {
      throw new Error(
        `The file is broken near a ${table} row: ${columns.length} columns but ${values.length} values`
      );
    }
    const row: Record<string, unknown> = {};
    columns.forEach((column, index) => {
      row[column] = parseValue(values[index]);
    });
    statements.push({ table, row });
  }
  return statements;
}

// -------------------------------------------------------------------- Export

// The raw query calls the importer needs. A transaction client and the plain
// client both provide them, so either can be passed in.
type RawClient = {
  $executeRaw: (query: Prisma.Sql) => Promise<number>;
  $queryRaw: (query: Prisma.Sql) => Promise<unknown>;
};

const LOGO_PREFIX = "-- LOGO:";

export type EventBackup = {
  fileName: string;
  sql: string;
  counts: Record<string, number>;
};

export async function exportEventToSql(
  prisma: PrismaClient,
  eventId: number
): Promise<EventBackup> {
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) throw new Error("Event not found");

  const contestants = await prisma.contestant.findMany({
    where: { eventId },
    orderBy: { id: "asc" },
  });
  const judges = await prisma.judge.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  const criteria = await prisma.criteria.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  const scores = await prisma.score.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  const submissions = await prisma.scoreSubmission.findMany({
    where: { eventId },
    orderBy: { id: "asc" },
  });
  const awards = await prisma.specialAward.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  const awardWinners = await prisma.specialAwardWinner.findMany({
    where: { eventId },
    orderBy: { id: "asc" },
  });
  const penalties = await prisma.penalty.findMany({ where: { eventId }, orderBy: { id: "asc" } });
  const contestantPenalties = await prisma.contestantPenalty.findMany({
    where: { penalty: { eventId } },
    orderBy: { id: "asc" },
  });
  const manualSelections = await prisma.manualFinalistSelection.findMany({
    where: { eventId },
    orderBy: { id: "asc" },
  });
  // The judge/admin conversations belong to this event's judges, so a restore
  // brings back the questions that were asked during the event.
  const chatThreads = await prisma.chatThread.findMany({
    where: { judge: { eventId } },
    orderBy: { id: "asc" },
  });
  const chatMessages =
    chatThreads.length === 0
      ? []
      : await prisma.chatMessage.findMany({
          where: { threadId: { in: chatThreads.map((thread: { id: number }) => thread.id) } },
          orderBy: { id: "asc" },
        });

  // The logo file itself travels inside the backup as base64, so restoring on
  // another machine keeps the institution logo.
  let logoLine: string | null = null;
  if (event.logoUrl && event.logoUrl.startsWith("/uploads/")) {
    try {
      const logoPath = path.join(process.cwd(), "public", "uploads", path.basename(event.logoUrl));
      const buffer = await fs.readFile(logoPath);
      const ext = path.extname(logoPath) || ".png";
      logoLine = `${LOGO_PREFIX}${ext}:${buffer.toString("base64")}`;
    } catch {
      // A missing logo file must not stop the backup of the data.
      logoLine = null;
    }
  }

  const groups: Array<[TableName, Record<string, unknown>[]]> = [
    ["event", [event]],
    ["contestant", contestants],
    ["judge", judges],
    ["criteria", criteria],
    ["score", scores],
    ["score_submission", submissions],
    ["special_award", awards],
    ["special_award_winner", awardWinners],
    ["penalty", penalties],
    ["contestant_penalty", contestantPenalties],
    ["manual_finalist_selection", manualSelections],
    ["chat_thread", chatThreads],
    ["chat_message", chatMessages],
  ];

  const stamp = formatDate(new Date()).replace(/[-:]/g, "").replace(" ", "-");
  const safeName = String(event.name).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");

  const lines: string[] = [
    "-- Tabulation Management System - event backup",
    `-- Event: ${event.name}`,
    `-- Event id: ${event.id}`,
    `-- Created: ${formatDate(new Date())} (UTC)`,
    "--",
    "-- Read it in with Events -> Import Backup on the admin dashboard.",
    "-- Importing creates a NEW event; nothing that exists now is changed.",
    "-- Tables in this file: " + groups.map(([table]) => table).join(", "),
    "",
  ];

  if (logoLine) {
    lines.push(logoLine, "");
  }

  const counts: Record<string, number> = {};
  for (const [table, rows] of groups) {
    counts[table] = rows.length;
    if (rows.length === 0) continue;
    lines.push(`-- ${table}: ${rows.length} row${rows.length === 1 ? "" : "s"}`);
    for (const row of rows) {
      lines.push(insertStatement(table, row as Record<string, unknown>));
    }
    lines.push("");
  }

  return {
    fileName: `${safeName || "event"}-backup-${stamp}.sql`,
    sql: lines.join("\n"),
    counts,
  };
}

// -------------------------------------------------------------------- Import

export type ImportResult = {
  eventId: number;
  name: string;
  counts: Record<string, number>;
};

// Inserts every row inside one transaction: a file that fails halfway leaves
// the database exactly as it was, so a bad backup can never half-create events.
export async function importEventFromSql(
  prisma: PrismaClient,
  sql: string
): Promise<ImportResult> {
  const statements = parseSql(sql);
  if (statements.length === 0) {
    throw new Error("No rows found in that file. Is it an event backup?");
  }

  const eventRow = statements.find((statement) => statement.table === "event");
  if (!eventRow) {
    throw new Error("That file has no event row, so there is nothing to restore.");
  }

  // Old id -> new id, per table, so child rows follow their parents.
  const idMap: Record<string, Map<number, number>> = {};
  const counts: Record<string, number> = {};

  const logoLine = sql
    .split(/\r?\n/)
    .find((line) => line.trim().startsWith(LOGO_PREFIX));
  let logoInfo: { ext: string; data: Buffer } | null = null;
  if (logoLine) {
    const payload = logoLine.trim().slice(LOGO_PREFIX.length);
    const separator = payload.indexOf(":");
    if (separator > 0) {
      logoInfo = {
        ext: payload.slice(0, separator) || ".png",
        data: Buffer.from(payload.slice(separator + 1), "base64"),
      };
    }
  }

  return prisma.$transaction(async (tx) => {
    // Two events with the same name are confusing, so a restore says so.
    const existingSameName = await tx.event.count({
      where: { name: String(eventRow.row.name) },
    });

    const insertedEventId = await insertRow(tx, "event", eventRow.row, idMap, {
      // Fields that must not be copied blindly from an old file.
      name:
        existingSameName > 0 ? `${eventRow.row.name} (restored)` : String(eventRow.row.name),
      logoUrl: logoInfo ? null : (eventRow.row.logoUrl ?? null),
    });
    counts.event = 1;

    // The logo file is written after the row exists, so it can use the new id.
    if (logoInfo) {
      const fileName = `event-${insertedEventId}-logo${logoInfo.ext}`;
      const uploadDir = path.join(process.cwd(), "public", "uploads");
      const filePath = path.join(uploadDir, fileName);
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(filePath, logoInfo.data);
      await tx.event.update({
        where: { id: insertedEventId },
        data: { logoUrl: `/uploads/${fileName}` },
      });
    }

    const byTable = (table: TableName) =>
      statements.filter((statement) => statement.table === table);

    // Order matters: a row is only written once everything it points at exists.
    // The rows with nothing to look up go first, then the criteria (which may
    // point at a parent criteria), and only after those the rows that point at
    // contestants, judges, criteria and awards.
    //
    // A score points at a criteria, so it must come after the criteria block
    // below - writing it earlier would leave criteriaId with no parent to map
    // to and the insert would fail.
    const parentOrder: TableName[] = ["contestant", "judge", "penalty"];

    for (const table of parentOrder) {
      for (const statement of byTable(table)) {
        await insertRow(tx, table, statement.row, idMap, {});
        counts[table] = (counts[table] ?? 0) + 1;
      }
    }

    // Criteria: parents first, then children, repeating until none are left -
    // a criteria that points at a parent row later in the file still lands.
    const criteriaRows = byTable("criteria");
    let pending = criteriaRows.slice();
    while (pending.length > 0) {
      const next: ParsedStatement[] = [];
      let progressed = false;
      for (const statement of pending) {
        const parentOld = statement.row.parentId;
        const needsParent = parentOld !== null && parentOld !== undefined;
        const parentReady = !needsParent || idMap.criteria?.has(Number(parentOld));
        if (!parentReady) {
          next.push(statement);
          continue;
        }
        await insertRow(tx, "criteria", statement.row, idMap, {});
        counts.criteria = (counts.criteria ?? 0) + 1;
        progressed = true;
      }
      if (!progressed) {
        // A parent id that never appears in the file: attach the rest as main
        // criteria rather than lose them.
        for (const statement of next) {
          if (statement.row.parentId !== null && statement.row.parentId !== undefined) {
            statement.row.parentId = null;
          }
          await insertRow(tx, "criteria", statement.row, idMap, {});
          counts.criteria = (counts.criteria ?? 0) + 1;
        }
        break;
      }
      pending = next;
    }

    // An award may name a criteria it is judged on (criteriaId), so it can only
    // be written once every criteria row above has a new id to map to. It used
    // to sit in the block above, which is why a backup holding an award built on
    // a criteria failed with "points at a criteria row that is not in this file".
    for (const statement of byTable("special_award")) {
      await insertRow(tx, "special_award", statement.row, idMap, {
        // The ticked boxes live in one JSON column, so they are rewired here:
        // "12" follows criteria 12 and "12:5" both its criteria and its
        // sub-criteria. A tick whose row is missing from the file is dropped,
        // which only shortens the list this award is judged on.
        criteriaTicks: remapTicks(statement.row.criteriaTicks, idMap.criteria),
      });
      counts.special_award = (counts.special_award ?? 0) + 1;
    }

    // Everything that points at a contestant, judge, criteria, award or penalty.
    // Only now is every parent of every row in this file already written.
    const childOrder: TableName[] = [
      "score_submission",
      "special_award_winner",
      "contestant_penalty",
      "manual_finalist_selection",
      "score",
      "chat_thread",
      "chat_message",
    ];

    for (const table of childOrder) {
      for (const statement of byTable(table)) {
        await insertRow(tx, table, statement.row, idMap, {});
        counts[table] = (counts[table] ?? 0) + 1;
      }
    }

    return {
      eventId: insertedEventId,
      name: String(eventRow.row.name),
      counts,
    };
  });
}

// Rewires the ticked boxes of an award onto the new criteria ids. Ticks are
// stored as ["12", "12:5"], so each part is looked up in the map and a missing
// parent is skipped instead of copied, which would point at another event.
function remapTicks(raw: unknown, criteriaIds: Map<number, number> | undefined): string | null {
  if (raw === null || raw === undefined || !criteriaIds) return null;
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;

  const remapped: string[] = [];
  for (const tick of parsed) {
    const parts = String(tick).split(":");
    const main = criteriaIds.get(Number(parts[0]));
    if (main === undefined) continue;
    if (parts.length > 1 && parts[1]) {
      const sub = criteriaIds.get(Number(parts[1]));
      if (sub === undefined) continue;
      remapped.push(`${main}:${sub}`);
      continue;
    }
    remapped.push(String(main));
  }
  return JSON.stringify(remapped);
}

// Writes one row and remembers its new id under its old one. The stored id is
// never reused: the database picks the new one, so an import cannot collide
// with rows that already exist.
//
// The insert is built from parameter placeholders rather than by typing the
// values into the statement, so text coming out of a backup file can never be
// run as SQL.
async function insertRow(
  tx: RawClient,
  table: string,
  row: Record<string, unknown>,
  idMap: Record<string, Map<number, number>>,
  overrides: Record<string, unknown>
): Promise<number> {
  const oldId = row.id === null || row.id === undefined ? null : Number(row.id);
  const data: Record<string, unknown> = {};

  for (const [column, value] of Object.entries(row)) {
    if (column === "id") continue;
    if (column in overrides) {
      data[column] = overrides[column];
      continue;
    }
    const key = FOREIGN_KEYS[column];
    if (key && value !== null && value !== undefined) {
      const mapped = idMap[key.table]?.get(Number(value));
      if (mapped === undefined) {
        // The parent this row points at was never written. Skipping the column
        // used to fail much later with a confusing "doesn't have a default
        // value" message from MySQL, so it is named here instead.
        throw new Error(
          `The ${table} row points at a ${key.parent} row that is not in this file ` +
            `(${column} = ${String(value)}). Nothing was imported.`
        );
      }
      data[column] = mapped;
      continue;
    }
    data[column] = value;
  }

  const columns = Object.keys(data);
  const values = columns.map((column) => data[column]);

  // A raw INSERT keeps full control of the statement, while Prisma.join still
  // escapes every value.
  const statement = Prisma.sql`INSERT INTO ${Prisma.raw(`\`${table}\``)} (${Prisma.raw(
    columns.map((column) => `\`${column}\``).join(", ")
  )}) VALUES (${Prisma.join(values)})`;

  await tx.$executeRaw(statement);

  // LAST_INSERT_ID() belongs to the connection this transaction holds, so it is
  // the id of the row just written.
  const result = await tx.$queryRaw(Prisma.raw("SELECT LAST_INSERT_ID() AS id"));
  const newId = Number((result as Array<{ id: bigint | number }>)[0]?.id ?? 0);

  if (oldId !== null) {
    if (!idMap[table]) idMap[table] = new Map();
    idMap[table].set(oldId, newId);
  }
  return newId;
}
