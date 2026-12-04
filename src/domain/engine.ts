import { randomUUID } from "node:crypto";
import { activities, settings, type ParticipantId } from "./catalog";
import type { State, Week } from "./model";
export type { State, Week } from "./model";
export class DomainError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export const initial = (): State => ({
  schemaVersion: 2,
  revision: 0,
  weeks: [],
});
export const date = (now: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: settings.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
export function addDays(day: string, days: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function nextSaturday(now: string) {
  const today = date(now);
  return addDays(
    today,
    (6 - new Date(today + "T12:00:00Z").getUTCDay() + 7) % 7,
  );
}
export const current = (s: State) =>
  s.weeks.find((w) => w.id === s.currentWeekId);
export const expectedDate = (w: Week, now: string) =>
  w.scheduledDate || [w.notBeforeSaturday, nextSaturday(now)].sort().at(-1)!;
export const isOpen = (w: Week) =>
  ["preparation", "selection", "scheduled"].includes(w.status);
export function tick(s: State, now: string) {
  if (s.weeks.some(isOpen)) return;
  const closed = s.weeks
    .filter((w) => w.closedSaturday && !w.skipReason)
    .map((w) => w.closedSaturday!)
    .sort()
    .at(-1);
  if (closed && closed > date(now)) return;
  const notBeforeSaturday = [
    nextSaturday(now),
    ...(closed ? [addDays(closed, 7)] : []),
  ]
    .sort()
    .at(-1)!;
  const w: Week = {
    id: randomUUID(),
    format: "selection",
    status: "preparation",
    createdAt: now,
    notBeforeSaturday,
    activityIds: [],
  };
  s.weeks.push(w);
  s.currentWeekId = w.id;
}
function parent(p: ParticipantId): asserts p is "father" | "mother" {
  if (p === "daughter")
    throw new DomainError("Это действие доступно только родителям", 403);
}
function active(s: State, id: string) {
  const w = current(s);
  if (!w || w.id !== id)
    throw new DomainError("Неделя уже изменилась. Обновите страницу.");
  return w;
}
export function propose(
  s: State,
  p: ParticipantId,
  id: string,
  ids: string[],
  now: string,
) {
  parent(p);
  const w = active(s, id);
  if (w.status !== "preparation")
    throw new DomainError("Варианты уже подготовлены или неделя закрыта");
  if (
    ids.length < 2 ||
    ids.length > 4 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !activities.some((a) => a.id === id && a.active))
  )
    throw new DomainError("Выберите от 2 до 4 разных активных карточек", 400);
  w.activityIds = [...ids];
  w.organizerId = p;
  w.proposedAt = now;
  w.status = "selection";
}
export function choose(
  s: State,
  p: ParticipantId,
  id: string,
  activityId: string,
  now: string,
) {
  if (p !== "daughter")
    throw new DomainError("Окончательный выбор делает дочь", 403);
  const w = active(s, id);
  if (w.status !== "selection")
    throw new DomainError("Выбор уже подтверждён или неделя закрыта");
  if (!w.activityIds.includes(activityId))
    throw new DomainError("Этой карточки нет в подборке", 400);
  w.scheduledDate = expectedDate(w, now);
  w.winnerActivityId = activityId;
  w.selectedAt = now;
  w.status = "scheduled";
}
export function complete(s: State, p: ParticipantId, id: string, now: string) {
  parent(p);
  const w = s.weeks.find((w) => w.id === id);
  if (w?.status === "completed") return;
  if (
    !w ||
    w.id !== s.currentWeekId ||
    w.status !== "scheduled" ||
    !w.scheduledDate ||
    w.scheduledDate > date(now)
  )
    throw new DomainError(
      "Подтверждение доступно с даты назначенного мероприятия",
    );
  w.status = "completed";
  w.completedAt = now;
  w.completedBy = p;
  w.closedSaturday = w.scheduledDate;
}
export function skip(s: State, p: ParticipantId, id: string, now: string) {
  parent(p);
  const existing = s.weeks.find((w) => w.id === id);
  if (existing?.status === "skipped") return;
  const w = active(s, id);
  if (!isOpen(w)) throw new DomainError("Мероприятие уже состоялось");
  w.closedSaturday = expectedDate(w, now);
  w.skippedAt = now;
  w.skippedBy = p;
  w.status = "skipped";
}
export function publicWeek(w: Week, p: ParticipantId, now: string) {
  const { legacy, ...safe } = w;
  return {
    ...safe,
    expectedDate: expectedDate(w, now),
    legacy: legacy
      ? {
          votes:
            legacy.publishedAt || legacy.scheduledDate <= date(now)
              ? legacy.votes
              : legacy.votes[p]
                ? { [p]: legacy.votes[p] }
                : {},
          published: !!legacy.publishedAt || legacy.scheduledDate <= date(now),
          resolutionType: legacy.resolutionType,
        }
      : undefined,
  };
}
export const publicState = (s: State, p: ParticipantId, now: string) => ({
  ...s,
  weeks: s.weeks.map((w) => publicWeek(w, p, now)),
});
export type PublicWeek = ReturnType<typeof publicWeek>;
export type PublicState = ReturnType<typeof publicState>;
export function visibleActivities(s: State, p: ParticipantId, now: string) {
  if (p !== "daughter") return activities;
  const ids = new Set(
    publicState(s, p, now).weeks.flatMap((w) => [
      ...w.activityIds,
      ...(w.winnerActivityId ? [w.winnerActivityId] : []),
      ...Object.values(w.legacy?.votes || {}),
    ]),
  );
  return activities.filter((a) => ids.has(a.id));
}
