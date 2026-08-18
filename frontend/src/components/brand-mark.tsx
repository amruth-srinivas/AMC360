import { cn } from "../lib/utils";

/** Crest-only logo (transparent) — login / marketing surfaces */
export const BRAND_LOGO_SRC = "/Neon-C_Pixel_Crest__1_-removebg-preview.png";

const LOGO_HEIGHT = {
  sm: "h-10",
  md: "h-14",
  lg: "h-20",
  xl: "h-24",
} as const;

type BrandLogoProps = {
  size?: keyof typeof LOGO_HEIGHT;
  className?: string;
};

export function BrandLogo({ size = "md", className }: BrandLogoProps) {
  return (
    <img
      src={BRAND_LOGO_SRC}
      alt=""
      aria-hidden
      className={cn("w-auto shrink-0 object-contain object-left", LOGO_HEIGHT[size], className)}
    />
  );
}

type BrandTextProps = {
  variant?: "light" | "dark";
  size?: "sm" | "md" | "lg";
  className?: string;
};

export function BrandText({ variant = "dark", size = "md", className }: BrandTextProps) {
  const light = variant === "light";

  return (
    <span
      className={cn(
        "font-sans font-semibold uppercase tracking-[0.2em]",
        size === "sm" && "text-sm",
        size === "md" && "text-base",
        size === "lg" && "text-2xl sm:text-3xl",
        light ? "text-white" : "text-gray-900",
        className,
      )}
    >
      Chronos
    </span>
  );
}

/** Login / pre-auth — crest + CHRONOS in Inter */
type BrandMarkProps = {
  variant?: "light" | "dark";
  showTagline?: boolean;
  className?: string;
  logoSize?: keyof typeof LOGO_HEIGHT;
};

export function BrandMark({
  variant = "dark",
  showTagline = true,
  className,
  logoSize = "xl",
}: BrandMarkProps) {
  const light = variant === "light";

  return (
    <div className={cn("flex items-center gap-4", className)}>
      <BrandLogo size={logoSize} />
      <div className="min-w-0">
        <BrandText variant={variant} size="lg" />
        {showTagline ? (
          <p
            className={cn(
              "mt-1 font-mono text-[11px] font-medium tracking-wide",
              light ? "text-white/45" : "text-gray-500",
            )}
          >
            operations console
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Post-login header — text only */
export function BrandWordmark({
  variant = "dark",
  className,
  size = "md",
}: {
  variant?: "light" | "dark";
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  return <BrandText variant={variant} size={size} className={className} />;
}
