// Turns a stored logo path into the address the browser should load.
//
// Stored values look like "/uploads/event-4-logo-<stamp>.png". Those files
// live in the public folder, which production builds do not serve for
// uploads made after the build - the browser then shows a broken-image
// placeholder. The /api/event-logo route reads the same file from disk on
// every request, so it works in dev and production alike.
export function logoDisplaySrc(logoUrl?: string | null): string {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const fallback = `${basePath}/favicon.ico`;
  if (!logoUrl) return fallback;
  if (/^https?:\/\//i.test(logoUrl) || logoUrl.startsWith("data:")) {
    return logoUrl;
  }
  if (logoUrl.startsWith("/uploads/")) {
    const fileName = logoUrl.split("?")[0].split("/").filter(Boolean).pop();
    if (!fileName) return fallback;
    return `${basePath}/api/event-logo/${encodeURIComponent(fileName)}`;
  }
  return `${basePath}${logoUrl.startsWith("/") ? logoUrl : `/${logoUrl}`}`;
}
