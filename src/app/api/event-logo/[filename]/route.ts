import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

// Serves an uploaded institution logo from public/uploads at request time.
//
// Uploaded logos cannot be served straight from the public folder in
// production: Next only knows about public files that existed when the
// production build was made, so a logo uploaded afterwards answered 404
// and browsers showed the broken-image placeholder. Reading the file
// here, on every request, works in dev and production alike.

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".gif": "image/gif",
};

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const { filename } = await params;
  // Only a plain file name is ever served - no folders, no traversal.
  const safeName = path.basename(decodeURIComponent(filename || ""));
  const ext = path.extname(safeName).toLowerCase();
  const contentType = MIME_BY_EXT[ext];
  if (!safeName || !contentType) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  try {
    const buffer = await fs.readFile(path.join(uploadsDir, safeName));
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": contentType,
        // Upload file names are unique per upload, so they never change.
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    // The stored logo file is gone: fall back to the default logo rather
    // than leaving a broken-image placeholder on the page or printout.
    try {
      const fallback = await fs.readFile(
        path.join(process.cwd(), "public", "favicon.ico")
      );
      return new NextResponse(new Uint8Array(fallback), {
        headers: { "Content-Type": "image/x-icon" },
      });
    } catch {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
}
