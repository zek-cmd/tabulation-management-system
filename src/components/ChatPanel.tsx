"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { getApiUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MessageSquare,
  Send,
  X,
  ArrowLeft,
  Circle,
  Trash2,
  Check,
  CheckCheck,
} from "lucide-react";

type ChatMessage = {
  id: number;
  authorRole: string;
  authorName: string;
  body: string;
  createdAt: string;
  deliveredAt?: string | null;
  seenAt?: string | null;
};

type ThreadRow = {
  judgeId: number;
  judgeName: string;
  judgeNumber: number;
  eventId: number | null;
  eventName: string | null;
  unread: number;
  lastMessage: { body: string; authorRole: string; createdAt: string; deliveredAt?: string | null; seenAt?: string | null } | null;
};

/** Messenger-style receipt under my own bubbles: one tick while only sent,
 * two grey ticks once delivered, two blue ticks once seen. */
function MessageStatus({ message }: { message: ChatMessage }) {
  if (message.seenAt) {
    return (
      <span className="ml-1 inline-flex items-center gap-0.5 font-semibold text-sky-300 dark:text-sky-700" title="Seen">
        <CheckCheck className="h-3 w-3" /> Seen
      </span>
    );
  }
  if (message.deliveredAt) {
    return (
      <span className="ml-1 inline-flex items-center gap-0.5 opacity-80" title="Delivered">
        <CheckCheck className="h-3 w-3" /> Delivered
      </span>
    );
  }
  return (
    <span className="ml-1 inline-flex items-center gap-0.5 opacity-70" title="Sent">
      <Check className="h-3 w-3" /> Sent
    </span>
  );
}

/** "10:42 AM", or the date once the message is a day or more old. */
function bubbleTime(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** The unseen messages on the badge. */
function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="animate-heartbeat absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white shadow">
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * Closes a chat window when the admin taps or clicks anywhere outside it, the
 * way Messenger's bubble does. Clicks on the round button are ignored, so the
 * button still toggles the window itself instead of closing it twice.
 *
 * A touch fires mousedown as well, so touch events end the listener - otherwise
 * one tap would be counted as an outside click and the window would flip shut
 * and open again.
 */
function useCloseOnOutsideClick(open: boolean, panelRef: React.RefObject<HTMLElement | null>, buttonRef: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;

    const handle = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      const insidePanel = panelRef.current?.contains(target);
      const onButton = buttonRef.current?.contains(target);
      // The confirm window for clearing a log sits above the panel, so a click
      // in it must not close the conversation.
      const inDialog = document.querySelector("[data-chat-confirm]")?.contains(target);
      if (insidePanel || onButton || inDialog) return;
      close();
    };

    document.addEventListener("mousedown", handle);
    document.addEventListener("touchstart", handle, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handle);
      document.removeEventListener("touchstart", handle);
    };
  }, [open, panelRef, buttonRef, close]);
}

/** A small in-panel confirmation, so nothing is ever cleared by one wrong tap. */
function ConfirmBar({
  text,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
}: {
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-[11px]">
      <span className="min-w-0 flex-1 text-foreground/80">{text}</span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="rounded-md bg-destructive px-2 py-1 font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Clearing..." : confirmLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-md border px-2 py-1"
        >
          No
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Judge side

type JudgeChatProps = {
  judgeId: number | string;
  judgeName?: string;
  eventId?: number | string | null;
};

export function JudgeChatFab({ judgeId, judgeName, eventId }: JudgeChatProps) {
  const id = Number(judgeId);
  const [open, setOpen] = useState(false);
  // Phones/tablets can tuck the round button away so it never covers the
  // scoring table; laptops always keep it (see the lg: classes below).
  const [fabHidden, setFabHidden] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  // A pointing hint above the button, shown once each time this sheet is loaded.
  // It is kept in memory only, so a page refresh always brings it back instead of
  // silently staying away because of something remembered long ago.
  const [showHint, setShowHint] = useState(false);
  const [hintDone, setHintDone] = useState(false);

  const dismissHint = useCallback(() => {
    setShowHint(false);
    setHintDone(true);
  }, []);

  useEffect(() => {
    if (!Number.isFinite(id)) return;
    setShowHint(false);
    setHintDone(false);
    const timer = window.setTimeout(() => setShowHint(true), 900);
    return () => window.clearTimeout(timer);
  }, [id]);

  // It gets out of the way by itself, so it never sits over the scoring table.
  useEffect(() => {
    if (!showHint) return;
    const timer = window.setTimeout(dismissHint, 9000);
    return () => window.clearTimeout(timer);
  }, [showHint, dismissHint]);

  // Opening the chat once means the hint has done its job for this visit.
  useEffect(() => {
    if (open && !hintDone) dismissHint();
  }, [open, hintDone, dismissHint]);

  const close = useCallback(() => setOpen(false), []);
  useCloseOnOutsideClick(open, panelRef, buttonRef, close);

  const load = useCallback(
    async (markRead: boolean) => {
      if (!Number.isFinite(id)) return;
      try {
        const res = await fetch(getApiUrl(`/api/chat?judgeId=${id}&role=JUDGE${markRead ? "&markRead=1" : ""}`));
        if (!res.ok) return;
        const data = await res.json();
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setUnread(markRead ? 0 : Number(data.judgeUnread) || 0);
      } catch {
        // A missed refresh just means the next one fills it in.
      }
    },
    [id]
  );

  // The badge has to be right even before the window is ever opened.
  useEffect(() => {
    load(false);
  }, [load]);

  // Live ping: a new message from the admin, so the badge and the open
  // conversation both fill in without a reload. A cleared log arrives as
  // "chat-cleared", which empties the window too.
  useEffect(() => {
    const socket: Socket = io({
      path: "/tabulation/ws",
      transports: ["polling"],
      secure: window.location.protocol === "https:",
      upgrade: false,
      reconnection: true,
    });

    const handle = (data: { judgeId: number; role: string }) => {
      if (!data || Number(data.judgeId) !== id) return;
      if (data.role === "ADMIN" && !open) {
        // Arrived on this device, but not read yet: fetching without markRead
        // stamps it delivered (so the admin sees two grey ticks) while the
        // badge still counts it, and opening the window later marks it seen.
        load(false);
        return;
      }
      load(open);
    };
    const handleCleared = (data: { judgeId: number }) => {
      if (!data || Number(data.judgeId) !== id) return;
      setMessages([]);
      setUnread(0);
    };
    // The admin delivered or saw my messages: refresh so the ticks change.
    // This never touches the unread badge.
    const handleStatus = (data: { judgeId: number }) => {
      if (!data || Number(data.judgeId) !== id) return;
      load(open);
    };

    socket.on("chat-message", handle);
    socket.on("chat-cleared", handleCleared);
    socket.on("chat-status", handleStatus);
    return () => {
      socket.off("chat-message", handle);
      socket.off("chat-cleared", handleCleared);
      socket.off("chat-status", handleStatus);
      socket.disconnect();
    };
  }, [id, open, load]);

  useEffect(() => {
    if (!open) return;
    load(true);
  }, [open, load]);

  // Newest message at the bottom, like every chat app.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setText("");
    try {
      const res = await fetch(getApiUrl("/api/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ judgeId: id, body, role: "JUDGE", eventId, authorName: judgeName }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setText(body);
        alert(data?.error || "The message was not sent.");
        return;
      }
      await load(true);
    } catch {
      setText(body);
      alert("The message was not sent. Check the connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {showHint && !open && !fabHidden && (
        <div className="fixed bottom-[9rem] right-5 z-[60] flex flex-col items-end lg:bottom-[5.5rem]">
          <button
            type="button"
            onClick={() => {
              dismissHint();
              setOpen(true);
            }}
            className="max-w-[13rem] rounded-2xl border bg-card px-3 py-2 text-left text-xs font-medium leading-snug text-foreground shadow-lg transition hover:bg-muted"
          >
            Any questions? Inquire here.
          </button>
          <div className="mr-6 h-2 w-2 -translate-y-1 rotate-45 border-b border-r bg-card" />
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          dismissHint();
          setOpen((v) => !v);
        }}
        className={`${fabHidden ? "hidden lg:flex" : "flex"} fixed bottom-5 right-5 z-[60] h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition hover:scale-105 active:scale-95`}
        aria-label="Chat with the admin"
      >
        <Badge count={unread} />
        {open ? <X className="h-6 w-6" /> : <MessageSquare className="h-6 w-6" />}
      </button>

      {/* Phones/tablets only: tuck the round button away, then bring it back
          with the slim pill. On laptops this control never shows. */}
      <button
        type="button"
        onClick={() => {
          if (fabHidden) {
            setFabHidden(false);
          } else {
            setOpen(false);
            dismissHint();
            setFabHidden(true);
          }
        }}
        className={
          fabHidden
            ? "fixed bottom-5 right-5 z-[60] flex h-10 items-center gap-1.5 rounded-full border bg-card px-3.5 text-xs font-semibold shadow-lg lg:hidden"
            : "fixed bottom-[5.5rem] right-5 z-[60] flex h-9 items-center rounded-full border bg-card/90 px-3 text-[11px] font-medium text-muted-foreground shadow lg:hidden"
        }
        aria-label={fabHidden ? "Show chat button" : "Hide chat button"}
      >
        {fabHidden ? <Badge count={unread} /> : null}
        {fabHidden ? "Show Chat" : "Hide Chat"}
      </button>

      {open && (
        <div
          ref={panelRef}
          className="fixed bottom-36 right-4 z-[60] flex h-[62vh] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl lg:bottom-24 lg:h-[70vh]"
        >
          <div className="flex items-center gap-3 border-b bg-muted/50 px-4 py-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
              A
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">Admin</div>
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Circle className="h-2 w-2 fill-green-500 text-green-500" /> Usually replies here
              </div>
            </div>
          </div>

          <div ref={listRef} className="flex-1 space-y-1 overflow-y-auto bg-background/60 p-3">
            {messages.length === 0 && (
              <div className="mt-10 text-center text-xs text-muted-foreground">
                No messages yet. Ask the admin anything about this event.
              </div>
            )}
            {messages.map((message) => {
              const mine = message.authorRole === "JUDGE";
              return (
                <div key={message.id} className={mine ? "flex justify-end" : "flex justify-start"}>
                  <div
                    className={[
                      "max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm",
                      mine
                        ? "rounded-br-sm bg-primary text-primary-foreground"
                        : "rounded-bl-sm bg-muted text-foreground",
                    ].join(" ")}
                  >
                    {!mine && <div className="mb-0.5 text-[11px] font-semibold opacity-70">{message.authorName}</div>}
                    <div className="whitespace-pre-wrap break-words">{message.body}</div>
                    <div className={["mt-1 text-[10px]", mine ? "text-primary-foreground/70" : "text-muted-foreground"].join(" ")}>
                      {bubbleTime(message.createdAt)}
                      {mine && <MessageStatus message={message} />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2 border-t p-2">
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Write a message..."
              className="h-9"
            />
            <Button size="icon" className="h-9 w-9 shrink-0" onClick={send} disabled={!text.trim() || sending}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Admin side

/**
 * eventId pins the window to one event: only that event's judges are listed,
 * and the log can be cleared for that event alone. Without it the admin sees
 * every judge in the event that is ACTIVE right now.
 */
type AdminChatProps = {
  eventId?: number | string | null;
};

export function AdminChatFab({ eventId }: AdminChatProps) {
  const pin = Number(eventId);
  const pinned = Number.isFinite(pin) && pin > 0 ? pin : null;

  const [open, setOpen] = useState(false);
  // Phones/tablets can tuck the round button away; laptops always keep it.
  const [fabHidden, setFabHidden] = useState(false);
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [selected, setSelected] = useState<ThreadRow | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [confirmClear, setConfirmClear] = useState<"thread" | "event" | null>(null);
  const [clearing, setClearing] = useState(false);
  // Judge ids currently connected, also ones who never wrote: the server
  // broadcasts this list, so a grey dot really means "gone".
  const [onlineJudges, setOnlineJudges] = useState<number[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => setOpen(false), []);
  useCloseOnOutsideClick(open, panelRef, buttonRef, close);

  const loadThreads = useCallback(async () => {
    try {
      const query = pinned ? `?eventId=${pinned}` : "";
      const res = await fetch(getApiUrl(`/api/admin/chat${query}`));
      if (!res.ok) return;
      const data = await res.json();
      setThreads(Array.isArray(data.threads) ? data.threads : []);
      setUnreadTotal(Number(data.unreadTotal) || 0);
    } catch {
      // The next refresh fills it in.
    }
  }, [pinned]);

  const loadConversation = useCallback(async (judgeId: number, markRead: boolean) => {
    try {
      const res = await fetch(getApiUrl(`/api/chat?judgeId=${judgeId}&role=ADMIN${markRead ? "&markRead=1" : ""}`));
      if (!res.ok) return;
      const data = await res.json();
      setMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch {
      // Leave the old list; the next ping refreshes it.
    }
  }, []);

  // The badge stays right even with the window closed, so a judge's question
  // is never missed while the admin is on another tab.
  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    const socket: Socket = io({
      path: "/tabulation/ws",
      transports: ["polling"],
      secure: window.location.protocol === "https:",
      upgrade: false,
      reconnection: true,
    });

    const handle = (data: { judgeId: number; role: string }) => {
      if (!data) return;
      loadThreads();
      if (open && selected && Number(data.judgeId) === selected.judgeId) {
        loadConversation(selected.judgeId, data.role === "JUDGE");
      }
      if (data.role === "JUDGE" && (!open || !selected || Number(data.judgeId) !== selected.judgeId)) {
        setUnreadTotal((n) => n + 1);
      }
    };

    // A log cleared somewhere else (another admin tab) empties this window too.
    const handleCleared = () => {
      loadThreads();
      if (selected) setMessages([]);
    };

    socket.on("chat-message", handle);
    socket.on("chat-cleared", handleCleared);

    // The judge delivered or saw my messages: refresh the open conversation
    // so the ticks change. This never grows the unread badge.
    const handleChatStatus = (data: { judgeId: number }) => {
      if (!data) return;
      // Refresh the list too, so the ticks beside a judge's last message
      // stay right even when that conversation is not open.
      loadThreads();
      if (open && selected && Number(data.judgeId) === selected.judgeId) {
        loadConversation(selected.judgeId, true);
      }
    };
    socket.on("chat-status", handleChatStatus);

    // Who is connected right now, sent on connect and on every change.
    const handleStatus = (judgeIds: number[]) => {
      setOnlineJudges(Array.isArray(judgeIds) ? judgeIds.map((value) => Number(value)) : []);
    };
    socket.on("judges-status", handleStatus);

    return () => {
      socket.off("chat-message", handle);
      socket.off("chat-cleared", handleCleared);
      socket.off("chat-status", handleChatStatus);
      socket.off("judges-status", handleStatus);
      socket.disconnect();
    };
  }, [open, selected, loadThreads, loadConversation]);

  useEffect(() => {
    if (!open) {
      setSelected(null);
      setConfirmClear(null);
      return;
    }
    loadThreads();
  }, [open, loadThreads]);

  useEffect(() => {
    setConfirmClear(null);
    if (!selected) return;
    loadConversation(selected.judgeId, true);
    loadThreads();
  }, [selected, loadConversation, loadThreads]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, selected]);

  const send = async () => {
    const body = text.trim();
    if (!body || !selected || sending) return;
    setSending(true);
    setText("");
    try {
      const res = await fetch(getApiUrl("/api/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          judgeId: selected.judgeId,
          body,
          role: "ADMIN",
          eventId: selected.eventId ?? pinned,
          authorName: "Admin",
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setText(body);
        alert(data?.error || "The message was not sent.");
        return;
      }
      await loadConversation(selected.judgeId, true);
      await loadThreads();
    } catch {
      setText(body);
      alert("The message was not sent. Check the connection and try again.");
    } finally {
      setSending(false);
    }
  };

  // Clearing a log is a delete, so it always asks first.
  const clearLog = async (scope: "thread" | "event") => {
    if (clearing) return;
    setClearing(true);
    try {
      const body: Record<string, unknown> =
        scope === "event"
          ? pinned
            ? { scope: "event", eventId: pinned }
            : { scope: "active" }
          : { scope: "thread", judgeId: selected?.judgeId };
      const res = await fetch(getApiUrl("/api/chat"), {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        alert(data?.error || "The chat log was not cleared.");
        return;
      }
      setMessages([]);
      setConfirmClear(null);
      await loadThreads();
    } catch {
      alert("The chat log was not cleared. Check the connection and try again.");
    } finally {
      setClearing(false);
    }
  };

  const sortedThreads = useMemo(() => {
    return [...threads].sort((a, b) => {
      if (a.unread !== b.unread) return b.unread - a.unread;
      const aTime = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const bTime = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
      return bTime - aTime;
    });
  }, [threads]);

  // What the clear-all row should call itself, so the admin knows which scope it
  // covers before pressing anything.
  const clearAllLabel = pinned ? "this event's log" : "every active event's log";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`${fabHidden ? "hidden lg:flex" : "flex"} fixed bottom-5 right-5 z-[70] h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition hover:scale-105 active:scale-95`}
        aria-label="Judge messages"
      >
        <Badge count={unreadTotal} />
        {open ? <X className="h-6 w-6" /> : <MessageSquare className="h-6 w-6" />}
      </button>

      {/* Phones/tablets only: tuck the round button away, then bring it back
          with the slim pill. On laptops this control never shows. */}
      <button
        type="button"
        onClick={() => {
          if (fabHidden) {
            setFabHidden(false);
          } else {
            setOpen(false);
            setFabHidden(true);
          }
        }}
        className={
          fabHidden
            ? "fixed bottom-5 right-5 z-[70] flex h-10 items-center gap-1.5 rounded-full border bg-card px-3.5 text-xs font-semibold shadow-lg lg:hidden"
            : "fixed bottom-[5.5rem] right-5 z-[70] flex h-9 items-center rounded-full border bg-card/90 px-3 text-[11px] font-medium text-muted-foreground shadow lg:hidden"
        }
        aria-label={fabHidden ? "Show chat button" : "Hide chat button"}
      >
        {fabHidden ? <Badge count={unreadTotal} /> : null}
        {fabHidden ? "Show Chat" : "Hide Chat"}
      </button>

      {open && (
        <div
          ref={panelRef}
          className="fixed bottom-36 right-4 z-[70] flex h-[62vh] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl lg:bottom-24 lg:h-[70vh]"
        >
          {!selected ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Messages</div>
                  <div className="text-[11px] text-muted-foreground">
                    {unreadTotal > 0 ? `${unreadTotal} new message${unreadTotal === 1 ? "" : "s"}` : "No new messages"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmClear(confirmClear === "event" ? null : "event")}
                  className="flex shrink-0 items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] text-muted-foreground transition hover:text-destructive"
                  title={`Clear ${clearAllLabel}`}
                >
                  <Trash2 className="h-3 w-3" />
                  Clear all
                </button>
              </div>

              {confirmClear === "event" && (
                <div data-chat-confirm className="border-b p-2">
                  <ConfirmBar
                    text={`Delete ${clearAllLabel}? Messages cannot be brought back.`}
                    confirmLabel="Clear"
                    busy={clearing}
                    onConfirm={() => clearLog("event")}
                    onCancel={() => setConfirmClear(null)}
                  />
                </div>
              )}

              <div className="flex-1 overflow-y-auto">
                {sortedThreads.length === 0 && (
                  <div className="mt-10 px-6 text-center text-xs text-muted-foreground">
                    No judges on an active event right now.
                  </div>
                )}
                {sortedThreads.map((thread) => (
                  <button
                    key={thread.judgeId}
                    type="button"
                    onClick={() => setSelected(thread)}
                    className="flex w-full items-start gap-3 border-b px-4 py-3 text-left transition hover:bg-muted/50"
                  >
                    <div className="relative shrink-0">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-bold">
                        {thread.judgeNumber || "J"}
                      </div>
                      <span
                        className={[
                          "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-background",
                          onlineJudges.includes(Number(thread.judgeId))
                            ? "bg-green-500"
                            : "bg-muted-foreground/40",
                        ].join(" ")}
                        title={onlineJudges.includes(Number(thread.judgeId)) ? "Online" : "Offline"}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={["truncate text-sm", thread.unread ? "font-bold" : "font-medium"].join(" ")}>
                          {thread.judgeName}
                        </span>
                        {thread.lastMessage && (
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {bubbleTime(thread.lastMessage.createdAt)}
                          </span>
                        )}
                      </div>
                      <div className={["truncate text-xs", thread.unread ? "font-semibold text-foreground" : "text-muted-foreground"].join(" ")}>
                        {thread.lastMessage
                          ? `${thread.lastMessage.authorRole === "ADMIN" ? "You: " : ""}${thread.lastMessage.body}`
                          : "No messages yet"}
                      </div>
                      {thread.lastMessage?.authorRole === "ADMIN" && (
                        <div className="mt-0.5 flex items-center gap-1 text-[10px]">
                          {thread.lastMessage.seenAt ? (
                            <span className="inline-flex items-center gap-0.5 font-semibold text-sky-600 dark:text-sky-300" title="Seen by the judge">
                              <CheckCheck className="h-3 w-3" /> Seen
                            </span>
                          ) : thread.lastMessage.deliveredAt ? (
                            <span className="inline-flex items-center gap-0.5 text-muted-foreground" title="Delivered to the judge">
                              <CheckCheck className="h-3 w-3" /> Delivered
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-muted-foreground/80" title="Sent">
                              <Check className="h-3 w-3" /> Sent
                            </span>
                          )}
                        </div>
                      )}
                      {thread.eventName && (
                        <div className="mt-0.5 truncate text-[10px] uppercase tracking-wide text-muted-foreground/80">
                          {thread.eventName}
                        </div>
                      )}
                    </div>
                    {thread.unread > 0 && (
                      <span className="animate-heartbeat mt-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">
                        {thread.unread}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b bg-muted/50 px-3 py-2">
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setSelected(null)}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-bold">
                  {selected.judgeNumber || "J"}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{selected.judgeName}</div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {selected.eventName ? `${selected.eventName} · ` : ""}Judge {selected.judgeNumber}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-medium">
                    <span
                      className={[
                        "h-2 w-2 rounded-full",
                        onlineJudges.includes(Number(selected.judgeId)) ? "bg-green-500" : "bg-muted-foreground/40",
                      ].join(" ")}
                    />
                    <span className={onlineJudges.includes(Number(selected.judgeId)) ? "text-green-600" : "text-muted-foreground"}>
                      {onlineJudges.includes(Number(selected.judgeId)) ? "Online" : "Offline"}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmClear(confirmClear === "thread" ? null : "thread")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-muted-foreground transition hover:text-destructive"
                  title="Clear this conversation"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {confirmClear === "thread" && (
                <div data-chat-confirm className="border-b p-2">
                  <ConfirmBar
                    text={`Delete ${selected.judgeName}'s conversation? Messages cannot be brought back.`}
                    confirmLabel="Clear"
                    busy={clearing}
                    onConfirm={() => clearLog("thread")}
                    onCancel={() => setConfirmClear(null)}
                  />
                </div>
              )}

              <div ref={listRef} className="flex-1 space-y-1 overflow-y-auto bg-background/60 p-3">
                {messages.length === 0 && (
                  <div className="mt-10 text-center text-xs text-muted-foreground">
                    No messages yet. Write first so this judge knows you are here.
                  </div>
                )}
                {messages.map((message) => {
                  const mine = message.authorRole === "ADMIN";
                  return (
                    <div key={message.id} className={mine ? "flex justify-end" : "flex justify-start"}>
                      <div
                        className={[
                          "max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm",
                          mine
                            ? "rounded-br-sm bg-primary text-primary-foreground"
                            : "rounded-bl-sm bg-muted text-foreground",
                        ].join(" ")}
                      >
                        {!mine && <div className="mb-0.5 text-[11px] font-semibold opacity-70">{message.authorName}</div>}
                        <div className="whitespace-pre-wrap break-words">{message.body}</div>
                        <div className={["mt-1 text-[10px]", mine ? "text-primary-foreground/70" : "text-muted-foreground"].join(" ")}>
                          {bubbleTime(message.createdAt)}
                          {mine && <MessageStatus message={message} />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 border-t p-2">
                <Input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder="Reply..."
                  className="h-9"
                />
                <Button size="icon" className="h-9 w-9 shrink-0" onClick={send} disabled={!text.trim() || sending}>
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
