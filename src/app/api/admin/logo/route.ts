import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

// What the browser may have picked. Some Windows picks report no type or
// "application/octet-stream", so the file extension is trusted as well.
const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".gif": "image/gif",
};

function resolveExt(fileName: string, mimeType: string): string | null {
  const ext = path.extname(fileName).toLowerCase().replace(".", "");
  if (ext === "jfif") return ".jpg";
  if (EXT_TO_MIME[`.${ext}`] && ["", "application/octet-stream"].includes(mimeType)) {
    return `.${ext}`;
  }
  if (EXT_TO_MIME[`.${ext}`] && mimeType.startsWith("image/")) {
    return `.${ext}`;
  }
  const byMime = Object.entries(EXT_TO_MIME).find(([, mime]) => mime === mimeType);
  return byMime ? byMime[0] : null;
}

async function removeStoredLogo(logoUrl?: string | null) {
  if (!logoUrl || !logoUrl.startsWith("/uploads/")) return;
  const fileName = path.basename(logoUrl.split("?")[0]);
  try {
    await fs.unlink(path.join(process.cwd(), "public", "uploads", fileName));
  } catch {
    // file already gone, nothing to clean up
  }
}

// POST: upload an institution logo for one event (multipart form: file, eventId)
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = form.get("file");
  const eventIdRaw = form.get("eventId");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }
  if (!eventIdRaw) {
    return NextResponse.json({ error: "Missing eventId" }, { status: 400 });
  }

  const eventId = Number(eventIdRaw);
  if (!Number.isInteger(eventId)) {
    return NextResponse.json({ error: "Invalid eventId" }, { status: 400 });
  }

  const ext = resolveExt(file.name, file.type || "");
  if (!ext) {
    return NextResponse.json({ error: "Use a PNG, JPG, WEBP, SVG, GIF or ICO image" }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "That file is empty" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Logo must be 5 MB or smaller" }, { status: 400 });
  }

  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true, logoUrl: true } });
  if (!event) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  // A fresh name on every upload. Reusing one name made browsers (and the
  // server's static cache) keep showing the previous logo, so a new upload
  // looked like it had not been read at all.
  const stamp = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const fileName = `event-${eventId}-logo-${stamp}${ext}`;
  const uploadDir = path.join(process.cwd(), "public", "uploads");
  const filePath = path.join(uploadDir, fileName);
  const publicUrl = `/uploads/${fileName}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(filePath, buffer);

  const updated = await prisma.event.update({
    where: { id: eventId },
    data: { logoUrl: publicUrl },
    select: { id: true, logoUrl: true },
  });

  // The previous logo file is no longer referenced; clean it up.
  if (event.logoUrl && event.logoUrl !== publicUrl) {
    await removeStoredLogo(event.logoUrl);
  }

  // Every open screen (admin, judges, print pages) redraws its header with
  // the new logo right away, no refresh needed.
  await notifyJudgeViews(req, eventId, "event");

  return NextResponse.json(updated);
}

// DELETE: remove the logo of one event and go back to the default
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const eventIdParam = searchParams.get("eventId");
  if (!eventIdParam) {
    return NextResponse.json({ error: "Missing eventId" }, { status: 400 });
  }
  const eventId = Number(eventIdParam);
  if (!Number.isInteger(eventId)) {
    return NextResponse.json({ error: "Invalid eventId" }, { status: 400 });
  }

  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true, logoUrl: true } });
  if (!event) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  await removeStoredLogo(event.logoUrl);

  const updated = await prisma.event.update({
    where: { id: eventId },
    data: { logoUrl: null },
    select: { id: true, logoUrl: true },
  });

  // Back to the default logo everywhere at once, print pages included.
  await notifyJudgeViews(req, eventId, "event");

  return NextResponse.json(updated);
}
