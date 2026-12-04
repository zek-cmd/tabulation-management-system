"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  )
}

// Which band of a dialog a child belongs to: the title bar at the top, the
// buttons at the bottom, or the body in between (the only scrolling part).
function dialogSlotOf(node: React.ReactNode): "top" | "bottom" | "body" {
  if (!React.isValidElement(node)) return "body";
  const props = node.props as { "data-slot"?: string } | undefined;
  const slot = props?.["data-slot"];
  if (slot === "dialog-header" || slot === "dialog-title") return "top";
  if (slot === "dialog-footer") return "bottom";
  if (node.type === DialogHeader || node.type === DialogTitle) return "top";
  if (node.type === DialogFooter) return "bottom";
  return "body";
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  // The title bar stays put and only the body scrolls, so on a short screen
  // the heading and the close button are always in reach.
  const items = React.Children.toArray(children);
  const topBand = items.filter((node) => dialogSlotOf(node) === "top");
  const bottomBand = items.filter((node) => dialogSlotOf(node) === "bottom");
  const body = items.filter((node) => dialogSlotOf(node) === "body");

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      {/* Scroll wrapper: on short screens (small laptops) the dialog never
          grows past the screen. Padding keeps clear of phone notches. */}
      <div
        className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain px-3 py-3 sm:items-center sm:px-6 sm:py-6"
        style={{
          paddingTop: "max(0.75rem, env(safe-area-inset-top))",
          paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        }}
      >
        <DialogPrimitive.Content
          data-slot="dialog-content"
          className={cn(
            // dvh (dynamic viewport height) follows the phone's moving browser
            // bars, so the box never ends up taller than the visible screen.
            "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 relative my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[calc(100vw-1.5rem)] shrink-0 flex-col overflow-hidden rounded-lg border shadow-lg duration-200 sm:max-h-[calc(100dvh-3rem)] sm:max-w-lg",
            className
          )}
          {...props}
        >
          {topBand.length > 0 && (
            <div
              data-slot="dialog-top"
              className="flex shrink-0 flex-col gap-2 px-4 pt-4 pb-2 pr-12 sm:px-6 sm:pt-6 sm:pr-14 sm:pb-3"
            >
              {topBand}
            </div>
          )}
          <div
            data-slot="dialog-body"
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
          >
            {body}
          </div>
          {bottomBand.length > 0 && (
            <div
              data-slot="dialog-bottom"
              className="flex shrink-0 flex-col gap-2 px-4 pt-2 pb-4 sm:px-6 sm:pb-6"
            >
              {bottomBand}
            </div>
          )}
          {showCloseButton && (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </div>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex shrink-0 flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
