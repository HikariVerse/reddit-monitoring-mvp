import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // 动效基线：仅过渡颜色/背景/边框/阴影/变换，不使用 transition: all。
  // 按压使用极轻微缩放 + 1px 下沉，抬起即时恢复，可被连续快速点击平滑打断。
  "group/button inline-flex shrink-0 items-center justify-center rounded-[var(--ds-radius-control)] border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,filter,transform] duration-[var(--motion-fast)] ease-[var(--ds-ease-standard)] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 active:not-aria-[haspopup]:scale-[0.985] active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/88",
        brand:
          "bg-brand-accent text-on-brand-accent font-semibold hover:brightness-95 focus-visible:ring-ring/45",
        outline:
          "border-border bg-card text-foreground hover:bg-muted/70 hover:border-control-border aria-expanded:bg-muted",
        secondary:
          "border-border bg-card text-foreground hover:bg-secondary aria-expanded:bg-secondary",
        ghost:
          "text-foreground hover:bg-muted/70 aria-expanded:bg-muted",
        destructive:
          "bg-danger-surface text-danger border-danger/20 hover:bg-danger/15 focus-visible:border-danger/40 focus-visible:ring-danger/20",
        link: "text-signal underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default:
          "h-9 gap-1.5 px-3.5 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-7 gap-1 rounded-[var(--ds-radius-chip)] px-2 text-xs in-data-[slot=button-group]:rounded-[var(--ds-radius-control)] [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-[var(--ds-radius-control)] px-2.5 text-[13px] in-data-[slot=button-group]:rounded-[var(--ds-radius-control)] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 rounded-[var(--ds-radius-control)] px-4 text-sm",
        icon: "size-9",
        "icon-xs": "size-7 rounded-[var(--ds-radius-chip)] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 rounded-[var(--ds-radius-control)]",
        "icon-lg": "size-10 rounded-[var(--ds-radius-control)]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  loading = false,
  disabled,
  children,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants> & { loading?: boolean }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {loading && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
      {children}
    </ButtonPrimitive>
  )
}

export { Button }
