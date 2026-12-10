import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { importEventFromSql } from "@/lib/eventBackup";
import { notifyListChanged } from "@/lib/realtimeNotify";

// A backup of a full event is small, but a runaway file must still be refused
// before it is held in memory.
const MAX_BYTES = 20 * 1024 * 1024; // 20 MB

// POST /api/admin/events/import  (multipart form: file)
// Reads an exported .sql backup and creates a brand new event from it.
// Nothing that already exists is changed, so a restore can never overwrite the
// event that is running now.
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a backup file first" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That backup is too large (20 MB limit)" }, { status: 400 });
  }

  const sql = await file.text();
  if (!sql.trim()) {
    return NextResponse.json({ error: "That file is empty" }, { status: 400 });
  }

  try {
    const result = await importEventFromSql(prisma, sql);

    // A new event must appear on the judges' event list without a reload.
    await notifyListChanged(req, "events", result.eventId);

    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Import failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
