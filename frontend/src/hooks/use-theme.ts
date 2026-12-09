import { useCallback, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";

const STORAGE_KEY = "uitsocial-theme";
const THEME_EVENT = "uitsocial-theme-change";

const getStoredTheme = (): ThemeMode => {
  const value = localStorage.getItem(STORAGE_KEY);
  return value === "light" || value === "dark" || value === "system"
    ? value
    : "system";
};

const applyThemeToDom = (mode: ThemeMode) => {
  const isDark =
    mode === "dark" ||
    (mode === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", isDark);
};

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(getStoredTheme);

  const setTheme = useCallback((next: ThemeMode) => {
    localStorage.setItem(STORAGE_KEY, next);
    applyThemeToDom(next);
    setThemeState(next);
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: next }));
  }, []);

  useEffect(() => {
    applyThemeToDom(theme);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      if (getStoredTheme() === "system") applyThemeToDom("system");
    };
    const onSync = (e: Event) => {
      setThemeState((e as CustomEvent<ThemeMode>).detail);
    };

    media.addEventListener("change", onMediaChange);
    window.addEventListener(THEME_EVENT, onSync);
    return () => {
      media.removeEventListener("change", onMediaChange);
      window.removeEventListener(THEME_EVENT, onSync);
    };
  }, [theme]);

  const resolvedTheme: "light" | "dark" =
    theme === "system"
      ? typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;

  return { theme, resolvedTheme, setTheme };
}
