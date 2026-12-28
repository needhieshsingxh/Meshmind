"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Sun, Moon, Monitor, Languages } from "lucide-react";

type Lang = "en" | "hi";
type Theme = "dark" | "light" | "system";

const Context = createContext({
  lang: "en" as Lang,
  theme: "dark" as Theme,
  resolvedTheme: "dark" as "dark" | "light",
  t: (en: string, hi: string) => { void hi; return en; },
  setLang: (_value: Lang) => { void _value; },
  setTheme: (_value: Theme) => { void _value; },
});

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [theme, setThemeState] = useState<Theme>("dark");
  const [systemDark, setSystemDark] = useState(true);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem("meshmind.preferences.v1");
        if (saved) {
          const value = JSON.parse(saved);
          setLangState(value.lang === "hi" ? "hi" : "en");
          setThemeState(value.theme === "light" || value.theme === "system" ? value.theme : "dark");
        }
      } catch { /* unavailable storage is non-fatal */ }
    });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      mq.removeEventListener("change", update);
    };
  }, []);

  const resolvedTheme: "dark" | "light" = theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.themePreference = theme;
    document.documentElement.lang = lang;
  }, [resolvedTheme, theme, lang]);

  const save = useCallback((nextLang: Lang, nextTheme: Theme) => {
    try {
      localStorage.setItem("meshmind.preferences.v1", JSON.stringify({ lang: nextLang, theme: nextTheme }));
    } catch { /* session-only */ }
  }, []);

  const setLang = (value: Lang) => { setLangState(value); save(value, theme); };
  const setTheme = (value: Theme) => { setThemeState(value); save(lang, value); };

  return (
    <Context.Provider value={{ lang, theme, resolvedTheme, t: (en, hi) => lang === "hi" ? hi : en, setLang, setTheme }}>
      {children}
    </Context.Provider>
  );
}

export const usePreferences = () => useContext(Context);

export function LocalText({ en, hi }: { en: string; hi: string }) {
  const { t } = usePreferences();
  return <>{t(en, hi)}</>;
}

export function PreferenceControls() {
  const { theme, lang, setTheme, setLang, t } = usePreferences();
  const nextTheme: Theme = theme === "dark" ? "light" : theme === "light" ? "system" : "dark";
  const themeTitle = theme === "dark"
    ? t("Theme: Dark (switch to Light)", "थीम: डार्क (लाइट पर बदलें)")
    : theme === "light"
      ? t("Theme: Light (switch to System)", "थीम: लाइट (सिस्टम पर बदलें)")
      : t("Theme: System (switch to Dark)", "थीम: सिस्टम (डार्क पर बदलें)");

  return (
    <div className="preference-controls">
      <button type="button" className="icon-button" title={themeTitle} aria-label={themeTitle} onClick={() => setTheme(nextTheme)}>
        {theme === "dark" ? <Moon size={16} /> : theme === "light" ? <Sun size={16} /> : <Monitor size={16} />}
      </button>
      <button
        type="button"
        className="language-control"
        aria-label={t("Switch language to Hindi", "भाषा अंग्रेज़ी में बदलें")}
        title={t("Switch language to Hindi", "भाषा अंग्रेज़ी में बदलें")}
        onClick={() => setLang(lang === "en" ? "hi" : "en")}
      >
        <Languages size={15} />
        <span>{lang === "en" ? "EN" : "हि"}</span>
      </button>
    </div>
  );
}
