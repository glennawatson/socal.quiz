import { useCallback, useEffect, useState } from "react";

/** The colour schemes the editor offers. */
export type Theme = "light" | "dark";

const StorageKey = "quiz-editor-theme";

/**
 * Reads the saved theme, falling back to the operating system's preference.
 *
 * @returns The theme to start with.
 */
function initialTheme(): Theme {
  const saved = localStorage.getItem(StorageKey);
  if (saved === "light" || saved === "dark") {
    return saved;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Tracks the light or dark theme, applies it to the page, and remembers the choice.
 *
 * @returns The current theme and a function that switches it.
 */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem(StorageKey, theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }, []);

  return { theme, toggleTheme };
}
