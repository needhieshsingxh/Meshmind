"use client";
import { createContext,useCallback,useContext,useEffect,useState,type ReactNode } from "react";
import { Sun,Moon,Languages } from "lucide-react";
type Lang="en"|"hi";
type Theme="dark"|"light";
const Context=createContext({lang:"en" as Lang,theme:"dark" as Theme,t:(en:string,hi:string)=>{void hi;return en},setLang:(_value:Lang)=>{void _value},setTheme:(_value:Theme)=>{void _value}});
export function PreferencesProvider({children}:{children:ReactNode}){
  const [lang,setLangState]=useState<Lang>("en"),[theme,setThemeState]=useState<Theme>("dark");
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      try {
        const saved=localStorage.getItem("meshmind.preferences.v1");
        if(saved){const value=JSON.parse(saved);setLangState(value.lang==="hi"?"hi":"en");setThemeState(value.theme==="light"?"light":"dark");}
      }catch{ /* unavailable storage is non-fatal */ }
    });return()=>cancelAnimationFrame(frame);
  },[]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;document.documentElement.lang=lang;},[theme,lang]);
  const save=useCallback((nextLang:Lang,nextTheme:Theme)=>{try{localStorage.setItem("meshmind.preferences.v1",JSON.stringify({lang:nextLang,theme:nextTheme}));}catch{/* session-only */}},[]);
  const setLang=(value:Lang)=>{setLangState(value);save(value,theme)};
  const setTheme=(value:Theme)=>{setThemeState(value);save(lang,value)};
  return <Context.Provider value={{lang,theme,t:(en,hi)=>lang==="hi"?hi:en,setLang,setTheme}}>{children}</Context.Provider>;
}
export const usePreferences=()=>useContext(Context);
export function LocalText({en,hi}:{en:string;hi:string}){const {t}=usePreferences();return <>{t(en,hi)}</>}
export function PreferenceControls(){
  const {theme,lang,setTheme,setLang,t}=usePreferences();
  return <div className="preference-controls">
    <button type="button" className="icon-button" title={t("Switch color theme","रंग थीम बदलें")} aria-label={t("Switch color theme","रंग थीम बदलें")} onClick={()=>setTheme(theme==="dark"?"light":"dark")}>{theme==="dark"?<Sun size={18}/>:<Moon size={18}/>}</button>
    <button type="button" className="language-control" aria-label={t("Switch language to Hindi","भाषा अंग्रेज़ी में बदलें")} title={t("Switch language to Hindi","भाषा अंग्रेज़ी में बदलें")} onClick={()=>setLang(lang==="en"?"hi":"en")}><Languages size={16}/><span>{lang==="en"?"EN":"हि"}</span></button>
  </div>;
}
