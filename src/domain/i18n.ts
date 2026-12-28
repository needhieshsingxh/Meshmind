export type Locale = "en" | "hi";

export type DictionaryKey =
  | "nav.product"
  | "nav.howItWorks"
  | "nav.agents"
  | "nav.security"
  | "nav.signIn"
  | "nav.getStarted"
  | "nav.tryDemo"
  | "ws.missionControl"
  | "ws.agentNetwork"
  | "ws.dataKnowledge"
  | "ws.integrations"
  | "ws.decisionInbox"
  | "ws.missionHistory"
  | "ws.savedMissions"
  | "ws.privacySecurity"
  | "ws.settings"
  | "ws.attackLab"
  | "ws.composerHeading"
  | "ws.composerPlaceholder"
  | "ws.assignMission"
  | "ws.pause"
  | "ws.resume"
  | "ws.cancel"
  | "ws.speakResult"
  | "ws.stopSpeaking";

export const dictionaries: Record<Locale, Record<DictionaryKey, string>> = {
  en: {
    "nav.product": "Product",
    "nav.howItWorks": "How it works",
    "nav.agents": "Agents",
    "nav.security": "Security",
    "nav.signIn": "Sign in",
    "nav.getStarted": "Get started",
    "nav.tryDemo": "Try demo",
    "ws.missionControl": "Mission Control",
    "ws.agentNetwork": "Agent Network",
    "ws.dataKnowledge": "Data & Knowledge",
    "ws.integrations": "Integrations",
    "ws.decisionInbox": "Decision Inbox",
    "ws.missionHistory": "Mission History",
    "ws.savedMissions": "Saved Missions",
    "ws.privacySecurity": "Privacy & Security",
    "ws.settings": "Settings",
    "ws.attackLab": "Attack Lab",
    "ws.composerHeading": "What would you like your agents to accomplish?",
    "ws.composerPlaceholder": "Describe an objective: summarize a spec, compare proposals, audit a CSV, extract action items, or analyze connected data…",
    "ws.assignMission": "Assign mission",
    "ws.pause": "Pause",
    "ws.resume": "Resume",
    "ws.cancel": "Cancel mission",
    "ws.speakResult": "Read aloud",
    "ws.stopSpeaking": "Stop reading",
  },
  hi: {
    "nav.product": "उत्पाद",
    "nav.howItWorks": "कैसे काम करता है",
    "nav.agents": "एजेंट",
    "nav.security": "सुरक्षा",
    "nav.signIn": "साइन इन",
    "nav.getStarted": "शुरू करें",
    "nav.tryDemo": "डेमो आज़माएँ",
    "ws.missionControl": "मिशन नियंत्रण",
    "ws.agentNetwork": "एजेंट नेटवर्क",
    "ws.dataKnowledge": "डेटा और ज्ञान",
    "ws.integrations": "एकीकरण",
    "ws.decisionInbox": "निर्णय इनबॉक्स",
    "ws.missionHistory": "मिशन इतिहास",
    "ws.savedMissions": "सहेजे गए मिशन",
    "ws.privacySecurity": "गोपनीयता और सुरक्षा",
    "ws.settings": "सेटिंग्स",
    "ws.attackLab": "सुरक्षा प्रयोगशाला",
    "ws.composerHeading": "आप अपने एजेंटों से क्या पूरा करवाना चाहते हैं?",
    "ws.composerPlaceholder": "उद्देश्य लिखें: दस्तावेज़ का सारांश, प्रस्तावों की तुलना, CSV ऑडिट, मुख्य कार्य निकालें या जुड़े डेटा का विश्लेषण करें…",
    "ws.assignMission": "मिशन सौंपें",
    "ws.pause": "रोकें",
    "ws.resume": "जारी रखें",
    "ws.cancel": "मिशन रद्द करें",
    "ws.speakResult": "सुनें",
    "ws.stopSpeaking": "पढ़ना बंद करें",
  },
};
