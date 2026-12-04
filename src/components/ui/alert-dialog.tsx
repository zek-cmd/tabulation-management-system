"use client"

import * as React from "react"
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

function AlertDialog({
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function AlertDialogTrigger({
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return (
    <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
  )
}

function AlertDialogPortal({
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  return (
    <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />
  )
}

function AlertDialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  )
}

// Which band of the dialog a child belongs to: title on top, buttons at the
// bottom, and the message in between (the only scrolling part).
function alertSlotOf(node: React.ReactNode): "top" | "bottom" | "body" {
  if (!React.isValidElement(node)) return "body";
  const props = node.props as { "data-slot"?: string } | undefined;
  const slot = props?.["data-slot"];
  if (slot === "alert-dialog-header" || slot === "alert-dialog-title") return "top";
  if (slot === "alert-dialog-footer") return "bottom";
  if (node.type === AlertDialogHeader || node.type === AlertDialogTitle) return "top";
  if (node.type === AlertDialogFooter) return "bottom";
  return "body";
}

function AlertDialogContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content>) {
  const items = React.Children.toArray(children);
  const topBand = items.filter((node) => alertSlotOf(node) === "top");
  const bottomBand = items.filter((node) => alertSlotOf(node) === "bottom");
  const body = items.filter((node) => alertSlotOf(node) === "body");

  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      {/* Scroll wrapper: keeps tall confirms usable on short screens. */}
      <div
        className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain px-3 py-3 sm:items-center sm:px-6 sm:py-6"
        style={{
          paddingTop: "max(0.75rem, env(safe-area-inset-top))",
          paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        }}
      >
        <AlertDialogPrimitive.Content
          data-slot="alert-dialog-content"
          className={cn(
            "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 relative my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[calc(100vw-1.5rem)] shrink-0 flex-col overflow-hidden rounded-lg border shadow-lg duration-200 sm:max-h-[calc(100dvh-3rem)] sm:max-w-lg",
            className
          )}
          {...props}
        >
          {topBand.length > 0 && (
            <div
              data-slot="alert-dialog-top"
              className="flex shrink-0 flex-col gap-2 px-4 pt-4 pb-2 pr-12 sm:px-6 sm:pt-6 sm:pb-3"
            >
              {topBand}
            </div>
          )}
          <div
            data-slot="alert-dialog-body"
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
          >
            {body}
          </div>
          {bottomBand.length > 0 && (
            <div
              data-slot="alert-dialog-bottom"
              className="flex shrink-0 flex-col gap-2 px-4 pt-2 pb-4 sm:px-6 sm:pb-6"
            >
              {bottomBand}
            </div>
          )}
        </AlertDialogPrimitive.Content>
      </div>
    </AlertDialogPortal>
  )
}

function AlertDialogHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn("flex shrink-0 flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function AlertDialogFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        "flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn("text-lg font-semibold", className)}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

function AlertDialogAction({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Action>) {
  return (
    <AlertDialogPrimitive.Action
      className={cn(buttonVariants(), className)}
      {...props}
    />
  )
}

function AlertDialogCancel({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  return (
    <AlertDialogPrimitive.Cancel
      className={cn(buttonVariants({ variant: "outline" }), className)}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
}
