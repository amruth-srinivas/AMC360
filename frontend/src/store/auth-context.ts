import { createContext, type Context } from "react";

import type { CurrentUser } from "./auth-types";

export type AuthContextValue = {
  token: string | null;
  user: CurrentUser | null;
  isAuthenticated: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => void;
  setUser: (user: CurrentUser) => void;
  refreshUser: () => Promise<CurrentUser | null>;
  avatarVersion: number;
  bumpAvatarVersion: () => void;
};

const AUTH_CONTEXT_KEY = "__chronosAuthContext__";

export function getAuthContext() {
  const scope = globalThis as typeof globalThis & {
    [AUTH_CONTEXT_KEY]?: Context<AuthContextValue | undefined>;
  };
  if (!scope[AUTH_CONTEXT_KEY]) {
    scope[AUTH_CONTEXT_KEY] = createContext<AuthContextValue | undefined>(undefined);
  }
  return scope[AUTH_CONTEXT_KEY];
}

export const AuthContext = getAuthContext();
