import { createContext, useContext } from "react";

export const FieldContext = createContext<{ id?: string; invalid?: boolean }>({});

export function useField() {
  return useContext(FieldContext);
}
