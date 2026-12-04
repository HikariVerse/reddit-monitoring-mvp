import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "@/lib/utils"

function Input({
  className,
  type,
  controlSize = "default",
  ...props
}: React.ComponentProps<"input"> & { controlSize?: "sm" | "default" }) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        controlSize === "sm" ? "h-8 text-[13px]" : "h-9 text-sm",
        "w-full min-w-0 rounded-[var(--ds-radius-control)] border border-control-border bg-card px-3 py-1 text-foreground transition-[color,border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ds-ease-standard)] outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-text-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-3 aria-invalid:ring-danger/20",
        className
      )}
      {...props}
    />
  )
}

export { Input }
