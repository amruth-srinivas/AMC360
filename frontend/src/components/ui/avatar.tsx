import { Avatar } from "primereact/avatar";
import { Dialog } from "primereact/dialog";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { useAuth } from "../../store/use-auth";
import type { PresenceStatus } from "../../store/auth-types";
import { getInitials, presenceMeta } from "./presence";
import { useAuthenticatedImage } from "./use-authenticated-image";

const AVATAR_PALETTE = [
  "!bg-[#dbe6f5] !text-[#1e3a6e]",
  "!bg-[#dcebe6] !text-[#1f5446]",
  "!bg-[#ece3d6] !text-[#6a4a1f]",
  "!bg-[#e4e2ef] !text-[#403a6b]",
  "!bg-[#e3e7ec] !text-[#334155]",
] as const;

const AVATAR_SIZE = { sm: [26, 10.5], md: [32, 12], lg: [64, 20] } as const;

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
  enlargeable = false,
}: {
  name: string;
  userId?: number | null;
  hasAvatar?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
  src?: string | null;
  presence?: PresenceStatus | null;
  showPresence?: boolean;
  /** Opens the photo in a larger view when clicked. */
  enlargeable?: boolean;
}) {
  const { user, avatarVersion } = useAuth();
  const version = userId && user?.id === userId ? avatarVersion : 0;
  const fetched = useAuthenticatedImage(
    !src && Boolean(userId) && hasAvatar !== false,
    userId ? `/users/${userId}/avatar` : "",
    version,
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const candidate = src || fetched;
  const imageSrc = candidate && candidate !== failedSrc ? candidate : null;
  const color = AVATAR_PALETTE[hashName(name) % AVATAR_PALETTE.length];
  const [box, font] = AVATAR_SIZE[size];
  const presenceSize =
    size === "lg" ? "h-3.5 w-3.5 ring-2" : size === "md" ? "h-2.5 w-2.5 ring-2" : "h-2 w-2 ring-1";
  const meta = presenceMeta(presence);

  const avatar = (
    <Avatar
      shape="circle"
      aria-hidden
      image={imageSrc || undefined}
      imageAlt=""
      // Handled here because PrimeReact never retries after one failed load.
      onImageError={() => setFailedSrc(imageSrc)}
      label={imageSrc ? undefined : getInitials(name)}
      className={cn("ui-avatar", !imageSrc && color)}
      style={{ width: box, height: box, fontSize: font }}
    />
  );

  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {enlargeable && imageSrc ? (
        <>
          <button
            type="button"
            className="ui-avatar-zoom"
            aria-label="Enlarge photo"
            title="Enlarge photo"
            onClick={() => setEnlarged(true)}
          >
            {avatar}
            <span className="ui-avatar-zoom-hint" aria-hidden>
              <i className="pi pi-search-plus" />
            </span>
          </button>
          <Dialog
            visible={enlarged}
            onHide={() => setEnlarged(false)}
            dismissableMask
            draggable={false}
            resizable={false}
            ariaCloseIconLabel="Close photo"
            className="ui-photo-viewer"
            maskClassName="ui-photo-mask"
            content={({ hide }) => (
              <div className="relative" onClick={(event) => event.stopPropagation()}>
                <img src={imageSrc} alt={`${name} profile photo`} className="ui-photo-full" />
                <button type="button" className="ui-photo-close" aria-label="Close photo" onClick={hide}>
                  <i className="pi pi-times" aria-hidden />
                </button>
              </div>
            )}
          />
        </>
      ) : (
        avatar
      )}
      {showPresence ? (
        <span
          className={cn(
            "pointer-events-none absolute bottom-0 right-0 rounded-full ring-white",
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
