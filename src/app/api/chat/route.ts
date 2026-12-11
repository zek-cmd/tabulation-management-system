import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyChatMessage, notifyChatCleared, notifyChatStatus } from "@/lib/chatNotify";

// One judge's conversation with the admin.
//
// GET  ?judgeId=&markRead=1   -> the messages, oldest first (the judge's window)
// POST { judgeId, body, eventId, authorName } -> the judge sends a message
// PATCH { judgeId, role }     -> that side opened the conversation, so its badge clears
// DELETE { scope:"thread", judgeId } -> clear one judge's conversation
// DELETE { scope:"event", eventId }  -> clear every conversation on that event
// DELETE { scope:"active" }          -> clear every conversation on the active events

function readJudgeId(value: unknown): number {
  const id = Number(value);
  return Number.isFinite(id) && id > 0 ? id : NaN;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const judgeId = readJudgeId(searchParams.get("judgeId"));
  if (!Number.isFinite(judgeId)) {
    return NextResponse.json({ error: "A valid judgeId is required" }, { status: 400 });
  }

  const thread = await prisma.chatThread.findUnique({
    where: { judgeId },
    include: { messages: { orderBy: { id: "asc" } } },
  });

  if (!thread) {
    return NextResponse.json({ messages: [], adminUnread: 0, judgeUnread: 0 });
  }

  // Opening the window counts as reading it, for whichever side asked.
  // Fetching the conversation at all counts as delivery for the other side's
  // messages, and opening it (markRead=1) counts as seen. Both updates stamp
  // only rows that lack the stamp, so a reload never rewrites history, and a
  // changed count pings the sender so their ticks update live.
  const role = searchParams.get("role") === "ADMIN" ? "ADMIN" : "JUDGE";
  const otherRole = role === "ADMIN" ? "JUDGE" : "ADMIN";
  const now = new Date();
  const delivered = await prisma.chatMessage.updateMany({
    where: { threadId: thread.id, authorRole: otherRole, deliveredAt: null },
    data: { deliveredAt: now },
  });
  let seenCount = 0;
  if (searchParams.get("markRead") === "1") {
    seenCount = (await prisma.chatMessage.updateMany({
      where: { threadId: thread.id, authorRole: otherRole, seenAt: null },
      data: { seenAt: now },
    })).count;
    await prisma.chatThread.update({
      where: { id: thread.id },
      data: role === "ADMIN" ? { adminUnread: 0 } : { judgeUnread: 0 },
    });
  }
  if (delivered.count > 0 || seenCount > 0) {
    await notifyChatStatus(req, judgeId);
  }

  // Re-read after stamping, so this very response already carries the ticks.
  const freshMessages =
    delivered.count > 0 || seenCount > 0
      ? await prisma.chatMessage.findMany({ where: { threadId: thread.id }, orderBy: { id: "asc" } })
      : thread.messages;

  return NextResponse.json({
    messages: freshMessages.map((m) => ({
      id: m.id,
      authorRole: m.authorRole,
      authorName: m.authorName,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
      deliveredAt: m.deliveredAt ? m.deliveredAt.toISOString() : null,
      seenAt: m.seenAt ? m.seenAt.toISOString() : null,
    })),
    adminUnread: thread.adminUnread,
    judgeUnread: thread.judgeUnread,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const judgeId = readJudgeId(body?.judgeId);
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  const role = body?.role === "ADMIN" ? "ADMIN" : "JUDGE";

  if (!Number.isFinite(judgeId)) {
    return NextResponse.json({ error: "A valid judgeId is required" }, { status: 400 });
  }
  if (!text) {
    return NextResponse.json({ error: "Type a message first" }, { status: 400 });
  }
  if (text.length > 2000) {
    return NextResponse.json({ error: "That message is too long" }, { status: 400 });
  }

  const judge = await prisma.judge.findUnique({
    where: { id: judgeId },
    select: { id: true, name: true, number: true, eventId: true },
  });
  if (!judge) {
    return NextResponse.json({ error: "Judge not found" }, { status: 404 });
  }

  const eventId = Number(body?.eventId);

  // The thread is created the first time this judge writes.
  const thread = await prisma.chatThread.upsert({
    where: { judgeId },
    create: {
      judgeId,
      eventId: Number.isFinite(eventId) && eventId > 0 ? eventId : judge.eventId,
      lastMessageAt: new Date(),
    },
    update: { lastMessageAt: new Date() },
  });

  const authorName =
    typeof body?.authorName === "string" && body.authorName.trim()
      ? body.authorName.trim()
      : role === "ADMIN"
        ? "Admin"
        : judge.name;

  const message = await prisma.chatMessage.create({
    data: { threadId: thread.id, authorRole: role, authorName, body: text },
  });

  // The other side's badge grows by one; the writer's own badge stays cleared.
  await prisma.chatThread.update({
    where: { id: thread.id },
    data:
      role === "JUDGE"
        ? { adminUnread: { increment: 1 }, judgeUnread: 0 }
        : { judgeUnread: { increment: 1 }, adminUnread: 0 },
  });

  await notifyChatMessage(req, judgeId, role);

  return NextResponse.json({
    id: message.id,
    authorRole: message.authorRole,
    authorName: message.authorName,
    body: message.body,
    createdAt: message.createdAt.toISOString(),
    deliveredAt: message.deliveredAt ? message.deliveredAt.toISOString() : null,
    seenAt: message.seenAt ? message.seenAt.toISOString() : null,
  });
}

export async function DELETE(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const judgeId = readJudgeId(body?.judgeId);
  const eventId = Number(body?.eventId);
  const hasEvent = Number.isFinite(eventId) && eventId > 0;
  const rawScope = typeof body?.scope === "string" ? body.scope : null;

  // What the request means, worked out from the scope it names (falling back to
  // which id it carries, so older callers keep working):
  //   thread -> one judge's conversation
  //   event  -> every judge of one event
  //   active -> every judge of the events that are running right now
  let scope: "thread" | "event" | "active";
  if (rawScope === "thread" || (rawScope !== "event" && rawScope !== "active" && Number.isFinite(judgeId))) {
    scope = "thread";
  } else if (rawScope === "active") {
    scope = "active";
  } else if (hasEvent) {
    scope = "event";
  } else {
    scope = "active";
  }

  if (scope === "thread" && !Number.isFinite(judgeId)) {
    return NextResponse.json({ error: "A valid judgeId is required to clear that conversation" }, { status: 400 });
  }

  const threadWhere =
    scope === "thread"
      ? { judgeId }
      : scope === "event"
        ? { judge: { eventId } }
        : { judge: { event: { status: "ACTIVE" as const } } };

  // The judges whose windows must empty, so the ping can reach each of them.
  const judges =
    scope === "thread"
      ? [{ id: judgeId }]
      : await prisma.judge.findMany({ where: threadWhere.judge, select: { id: true } });

  // Deleting the whole thread takes its messages with it (onDelete: Cascade),
  // so an empty conversation does not linger in the list.
  const removed = (await prisma.chatThread.deleteMany({ where: threadWhere })).count;

  for (const judge of judges) {
    await notifyChatCleared(req, judge.id);
  }

  return NextResponse.json({ success: true, cleared: removed, scope });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const judgeId = readJudgeId(body?.judgeId);
  if (!Number.isFinite(judgeId)) {
    return NextResponse.json({ error: "A valid judgeId is required" }, { status: 400 });
  }

  const role = body?.role === "ADMIN" ? "ADMIN" : "JUDGE";
  const existing = await prisma.chatThread.findUnique({ where: { judgeId }, select: { id: true } });
  if (!existing) return NextResponse.json({ success: true });

  const now = new Date();
  const otherRole = role === "ADMIN" ? "JUDGE" : "ADMIN";
  const delivered = await prisma.chatMessage.updateMany({
    where: { threadId: existing.id, authorRole: otherRole, deliveredAt: null },
    data: { deliveredAt: now },
  });
  const seen = await prisma.chatMessage.updateMany({
    where: { threadId: existing.id, authorRole: otherRole, seenAt: null },
    data: { seenAt: now },
  });

  await prisma.chatThread.update({
    where: { id: existing.id },
    data: role === "ADMIN" ? { adminUnread: 0 } : { judgeUnread: 0 },
  });

  if (delivered.count > 0 || seen.count > 0) {
    await notifyChatStatus(req, judgeId);
  }

  return NextResponse.json({ success: true });
}
