// Tells the open chat windows that a new message was written, so the judge and
// the admin see it without reloading the page.
//
// The origin comes from the caller's own request, so the call lands on the port
// this server is really listening on. A failed ping must never break the save,
// so the error is swallowed - but the call is awaited so it is not dropped.

import type { NextRequest } from "next/server";

function resolveOrigin(req?: NextRequest) {
  if (req) {
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    if (host) {
      const proto =
        req.headers.get("x-forwarded-proto") ||
        (req.url.startsWith("https:") ? "https" : "http");
      return `${proto}://${host}`;
    }
  }
  const port = process.env.PORT || 3000;
  return `http://localhost:${port}`;
}

export async function notifyChatMessage(
  req: NextRequest | undefined,
  judgeId: number | string,
  role: "JUDGE" | "ADMIN"
) {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const url = `${resolveOrigin(req)}${basePath}/api/emit-chat/${judgeId}?role=${role}`;

  try {
    await fetch(url);
  } catch (error) {
    console.error("Failed to notify the chat windows:", error);
  }
}

// Tells the open windows that a conversation was deleted, so it empties on the
// judge's phone and on the admin's desk without a reload.
export async function notifyChatCleared(req: NextRequest | undefined, judgeId: number | string) {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const url = `${resolveOrigin(req)}${basePath}/api/emit-chat/${judgeId}?role=CLEARED`;

  try {
    await fetch(url);
  } catch (error) {
    console.error("Failed to announce the cleared chat:", error);
  }
}

// Tells the sender that the other side delivered or saw their messages, so the
// ticks under their own bubbles change without a reload. Sent with role=STATUS
// so it never grows the other side's unread badge.
export async function notifyChatStatus(req: NextRequest | undefined, judgeId: number | string) {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const url = `${resolveOrigin(req)}${basePath}/api/emit-chat/${judgeId}?role=STATUS`;

  try {
    await fetch(url);
  } catch (error) {
    console.error("Failed to announce the chat status:", error);
  }
}
