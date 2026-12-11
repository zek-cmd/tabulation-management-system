import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// What the admin's chat window shows: every judge who has written, with the last
// message, how many are still unread, and every judge who has no thread yet so
// the admin can start the conversation.
//
// Only judges on an ACTIVE event are listed - a finished event's judges have no
// reason to pop up on the desk. Passing ?eventId= narrows it to the event being
// worked on, which is what the event page's own button uses.

export async function GET(req: NextRequest) {
  const eventParam = new URL(req.url).searchParams.get("eventId");
  const eventId = Number(eventParam);

  const eventFilter = Number.isFinite(eventId) && eventId > 0
    ? { eventId: Number(eventId) }
    : { event: { status: "ACTIVE" as const } };

  const [threads, judges] = await Promise.all([
    prisma.chatThread.findMany({
      where: { judge: eventFilter },
      orderBy: { lastMessageAt: "desc" },
      include: {
        judge: {
          select: {
            id: true,
            name: true,
            number: true,
            eventId: true,
            event: { select: { name: true } },
          },
        },
        messages: { orderBy: { id: "desc" }, take: 1 },
      },
    }),
    prisma.judge.findMany({
      where: eventFilter,
      select: {
        id: true,
        name: true,
        number: true,
        eventId: true,
        event: { select: { name: true } },
      },
    }),
  ]);

  const rows = threads.map((thread) => {
    const last = thread.messages[0];
    return {
      judgeId: thread.judgeId,
      judgeName: thread.judge?.name ?? last?.authorName ?? "",
      judgeNumber: thread.judge?.number ?? 0,
      eventId: thread.judge?.eventId ?? thread.eventId ?? null,
      eventName: thread.judge?.event?.name ?? null,
      unread: thread.adminUnread,
      lastMessage: last
        ? {
            body: last.body,
            authorRole: last.authorRole,
            createdAt: last.createdAt.toISOString(),
            deliveredAt: last.deliveredAt ? last.deliveredAt.toISOString() : null,
            seenAt: last.seenAt ? last.seenAt.toISOString() : null,
          }
        : null,
    };
  });

  // Judges with no conversation yet, so the admin can reach them first.
  const started = new Set(threads.map((t) => t.judgeId));
  const quiet = judges
    .filter((judge) => !started.has(judge.id))
    .map((judge) => ({
      judgeId: judge.id,
      judgeName: judge.name,
      judgeNumber: judge.number,
      eventId: judge.eventId,
      eventName: judge.event?.name ?? null,
      unread: 0,
      lastMessage: null,
    }));

  return NextResponse.json({
    threads: [...rows, ...quiet],
    unreadTotal: threads.reduce((sum, thread) => sum + thread.adminUnread, 0),
  });
}
