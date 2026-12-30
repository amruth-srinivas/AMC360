import { useEffect, useState } from "react";

import { api } from "../../lib/api";

export function useAuthenticatedImage(
  enabled: boolean,
  path: string,
  version = 0,
): string | null {
  const [image, setImage] = useState<{ path: string; url: string } | null>(null);

  useEffect(() => {
    if (!enabled) {
      setImage(null);
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const blob = await api.getBlob(path);
        if (cancelled) return;
        setImage({ path, url: URL.createObjectURL(blob) });
      } catch {
        if (!cancelled) setImage(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, path, version]);

  // Release a URL only after it has been replaced or unmounted, so the
  // rendered image never points at a revoked one while a refresh loads.
  useEffect(() => {
    if (!image) return;
    return () => URL.revokeObjectURL(image.url);
  }, [image]);

  return enabled && image?.path === path ? image.url : null;
}
