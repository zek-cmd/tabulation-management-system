import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exportEventToSql } from "@/lib/eventBackup";

// GET /api/admin/events/[id]/backup
// Downloads one event and everything under it as a readable .sql file.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eventId = Number(id);
  if (!Number.isInteger(eventId)) {
    return NextResponse.json({ error: "Invalid event id" }, { status: 400 });
  }

  try {
    const backup = await exportEventToSql(prisma, eventId);
    return new NextResponse(backup.sql, {
      status: 200,
      headers: {
        "Content-Type": "application/sql; charset=utf-8",
        "Content-Disposition": `attachment; filename="${backup.fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Export failed";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
