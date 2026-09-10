import { cn } from "../../lib/utils";
import { useAuth } from "../../store/use-auth";
import type { PresenceStatus } from "../../store/auth-types";
import { getInitials, presenceMeta } from "./presence";
import { useAuthenticatedImage } from "./use-authenticated-image";

const AVATAR_PALETTE = [
  "bg-primary text-white",
  "bg-primary-dark text-white",
  "bg-teal-500 text-white",
  "bg-info text-white",
  "bg-gray-700 text-white",
] as const;

function hashName(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

export function UserAvatar({
  name,
  userId,
  hasAvatar,
  size = "sm",
  className,
  src,
  presence,
  showPresence = false,
}: {
  name: string;
  userId?: number | null;
  hasAvatar?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
  src?: string | null;
  presence?: PresenceStatus | null;
  showPresence?: boolean;
}) {
  const { user, avatarVersion } = useAuth();
  const version = userId && user?.id === userId ? avatarVersion : 0;
  const fetched = useAuthenticatedImage(
    !src && Boolean(userId) && hasAvatar !== false,
    userId ? `/users/${userId}/avatar` : "",
    version,
  );
  const imageSrc = src || fetched;
  const color = AVATAR_PALETTE[hashName(name) % AVATAR_PALETTE.length];
  const sizeClass =
    size === "lg" ? "h-16 w-16 text-lg" : size === "md" ? "h-8 w-8 text-xs" : "h-7 w-7 text-[11px]";
  const presenceSize =
    size === "lg" ? "h-3.5 w-3.5 ring-2" : size === "md" ? "h-2.5 w-2.5 ring-2" : "h-2 w-2 ring-1";
  const meta = presenceMeta(presence);

  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          className={cn("rounded-full object-cover", sizeClass)}
          aria-hidden
        />
      ) : (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full font-semibold leading-none",
            sizeClass,
            color,
          )}
          aria-hidden
        >
          {getInitials(name)}
        </span>
      )}
      {showPresence ? (
        <span
          className={cn(
            "absolute bottom-0 right-0 rounded-full ring-white",
            presenceSize,
            meta.dotClass,
          )}
          title={meta.label}
          aria-hidden
        />
      ) : null}
    </span>
  );
}
