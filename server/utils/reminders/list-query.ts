import { createError } from "h3";
import type { ReminderListTab } from "../../../shared/types/reminder";

export function parseReminderListQuery(query: Record<string, unknown>) {
  const integer = (name: string, fallback: number, max: number) => {
    const raw = query[name];
    if (raw === undefined) return fallback;
    if (
      typeof raw !== "string" ||
      !/^[1-9]\d*$/.test(raw) ||
      !Number.isSafeInteger(Number(raw)) ||
      Number(raw) > max
    ) {
      throw createError({
        statusCode: 400,
        message: `Paramètre ${name} invalide.`,
      });
    }
    return Number(raw);
  };
  const tab = query.tab ?? "upcoming";
  if (tab !== "upcoming" && tab !== "past" && tab !== "all") {
    throw createError({
      statusCode: 400,
      message: "Filtre de rappels invalide.",
    });
  }
  const search = query.search ?? "";
  if (typeof search !== "string" || search.length > 200) {
    throw createError({
      statusCode: 400,
      message: "Recherche invalide (200 caractères maximum).",
    });
  }
  return {
    page: integer("page", 1, 1000000),
    pageSize: integer("pageSize", 20, 100),
    tab: tab as ReminderListTab,
    search: search.trim(),
  };
}
