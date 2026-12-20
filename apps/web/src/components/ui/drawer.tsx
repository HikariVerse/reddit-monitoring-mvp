"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import "../../styles/workbench-ui.css"

export type DrawerSide = "right" | "left" | "bottom"

/**
 * Drawer — 侧向/底部抽屉，用于原文阅读、证据回查与详情下钻。
 *
 * 动效：方向明确的滑入滑出（--motion-slow）+ 遮罩透明度过渡（--motion-normal）。
 * 可访问性：焦点约束在面板内、Escape 关闭最上层、关闭后焦点归还触发元素、
 * 打开期间锁定背景滚动。窄屏自动使用全屏详情。
 *
 * 打开/关闭由 Base UI Dialog 管理 data-open / data-closed 状态，
 * 因此进入与退出动画都能完整播放（退出动画结束后才卸载）。
 */
function Drawer({
  ...props
}: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="drawer" {...props} />
}

function DrawerTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="drawer-overlay"
      className={cn(
        "fixed inset-0 isolate z-[var(--z-drawer)] bg-black/40 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

const SIDE_CLASSES: Record<DrawerSide, string> = {
  right:
    "inset-y-0 right-0 h-dvh w-full max-w-full border-l sm:max-w-2xl data-open:drawer-in-right data-closed:drawer-out-right",
  left:
    "inset-y-0 left-0 h-dvh w-full max-w-full border-r sm:max-w-2xl data-open:drawer-in-left data-closed:drawer-out-left",
  bottom:
    "inset-x-0 bottom-0 max-h-[88dvh] w-full border-t data-open:drawer-in-bottom data-closed:drawer-out-bottom",
}

function DrawerContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  closeLabel = "关闭",
  ...props
}: DialogPrimitive.Popup.Props & {
  side?: DrawerSide
  showCloseButton?: boolean
  closeLabel?: string
}) {
  return (
    <DialogPrimitive.Portal>
      <DrawerOverlay />
      <DialogPrimitive.Popup
        data-slot="drawer-content"
        data-side={side}
        className={cn(
          "fixed z-[calc(var(--z-drawer)+1)] flex flex-col gap-0 bg-background p-0 text-sm text-foreground shadow-xl outline-none",
          SIDE_CLASSES[side],
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="drawer-close"
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-3 right-3"
              />
            }
          >
            <X aria-hidden="true" />
            <span className="sr-only">{closeLabel}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"header">) {
  return (
    <header
      data-slot="drawer-header"
      className={cn(
        "flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-3.5 pr-12",
        className
      )}
      {...props}
    />
  )
}

function DrawerBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-body"
      className={cn("flex-1 space-y-3 overflow-y-auto p-4", className)}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"footer">) {
  return (
    <footer
      data-slot="drawer-footer"
      className={cn(
        "flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-3",
        className
      )}
      {...props}
    />
  )
}

function DrawerTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="drawer-title"
      className={cn(
        "text-[length:var(--ds-text-section-title)] font-[650] leading-[1.45] text-foreground",
        className
      )}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="drawer-description"
      className={cn(
        "text-[length:var(--ds-text-small)] leading-[1.5] text-text-secondary",
        className
      )}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerTrigger,
  DrawerClose,
  DrawerOverlay,
  DrawerContent,
  DrawerHeader,
  DrawerBody,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
