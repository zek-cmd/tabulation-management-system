"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeData } from "@/lib/useRealtimeData";

/**
 * Keeps a printed page up to date while it is open.
 *
 * Print pages that are drawn on the server cannot listen for changes
 * themselves, so this small helper listens for the admin's edits and asks the
 * server for the page again. Renaming the institution, changing the venue or
 * uploading a new logo therefore shows up without a refresh.
 */
export function PrintAutoRefresh({ eventId }: { eventId?: number | string | null }) {
  const router = useRouter();
  const realtimeVersion = useRealtimeData(eventId);

  useEffect(() => {
    // Skip the first run: that is the page as it was just loaded.
    if (realtimeVersion === 0) return;
    router.refresh();
  }, [realtimeVersion, router]);

  return null;
}
