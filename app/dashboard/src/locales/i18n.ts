import { joinPaths } from "@remix-run/router";
import dayjs from "dayjs";
import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import HttpApi from "i18next-http-backend";
import { initReactI18next } from "react-i18next";

declare module "i18next" {
  interface CustomTypeOptions {
    returnNull: false;
  }
}

const storedLng = (() => {
  try {
    const val = localStorage.getItem("i18nextLng") || "";
    if (val.toLowerCase().startsWith("en")) return "en";
    if (val.toLowerCase().startsWith("id")) return "id";
  } catch {
    // ignore storage errors
  }
  return "id";
})();

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .use(HttpApi)
  .init(
    {
      debug: import.meta.env.NODE_ENV === "development",
      lng: storedLng,
      supportedLngs: ["id", "en"],
      fallbackLng: "id",
      returnNull: false,
      interpolation: {
        escapeValue: false,
      },
      react: {
        useSuspense: false,
      },
      load: "languageOnly",
      detection: {
        order: ["localStorage"],
        caches: ["localStorage"],
      },
      backend: {
        loadPath: joinPaths([
          import.meta.env.BASE_URL,
          `statics/locales/{{lng}}.json`,
        ]),
      },
    },
    () => {
      dayjs.locale(i18n.language);
    }
  );

i18n.on("languageChanged", (lng) => {
  const normalized = lng?.toLowerCase().startsWith("en") ? "en" : "id";
  dayjs.locale(normalized);
  try {
    localStorage.setItem("i18nextLng", normalized);
  } catch {
    // ignore
  }
});

export default i18n;
