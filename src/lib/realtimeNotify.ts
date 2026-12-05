// Tells the judges' scoring screens that the admin changed data for an event.
// A failed notification must never break the admin's save, so the error is
// swallowed - but the call is awaited so it is not dropped mid-flight.
//
// The origin comes from the admin's own request, so the call lands on the port
// and address this server is really listening on, even when PORT is not set.

import type { NextRequest } from "next/server";

export type AdminChangeType =
  | "contestants"
  | "judges"
  | "criteria"
  | "scores"
  | "event";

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

// A whole event or judge was added, renamed or removed. This changes the list a
// judge sees on the very first screen (event cards, then judge cards), which is
// not tied to one event room - so it is broadcast to every connected screen.
export type ListChangeType = "events" | "judges";

export async function notifyListChanged(
  req: NextRequest | undefined,
  dataType: ListChangeType,
  eventId?: number | string | null,
  removedId?: number | string | null
) {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const params = new URLSearchParams();
  if (eventId) params.set("eventId", String(eventId));
  if (removedId) params.set("removedId", String(removedId));
  const query = params.toString() ? `?${params.toString()}` : "";
  const url = `${resolveOrigin(req)}${basePath}/api/emit-list-changed/${dataType}${query}`;

  try {
    await fetch(url);
  } catch (error) {
    console.error("Failed to notify screens about the changed list:", error);
  }
}

export async function notifyJudgeViews(
  req: NextRequest | undefined,
  eventId: number | string | null | undefined,
  dataType: AdminChangeType
) {
  if (!eventId) return;

  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const url = `${resolveOrigin(req)}${basePath}/api/emit-data-change/${eventId}/${dataType}`;

  try {
    await fetch(url);
  } catch (error) {
    console.error("Failed to notify judge views:", error);
  }
}
