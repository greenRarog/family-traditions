import { z } from "zod";
import { activities } from "./catalog";
import { legacySchema } from "./legacy";
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T12:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Некорректная календарная дата");
const stamp = z.string().datetime();
const parent = z.enum(["father", "mother"]);
const activityId = z
  .string()
  .refine((id) => activities.some((a) => a.id === id), "Неизвестная карточка");
export const weekSchema = z
  .object({
    id: z.string().min(1),
    format: z.enum(["selection", "legacy"]),
    status: z.enum([
      "preparation",
      "selection",
      "scheduled",
      "completed",
      "skipped",
    ]),
    createdAt: stamp,
    notBeforeSaturday: day,
    activityIds: z.array(activityId),
    organizerId: parent.optional(),
    proposedAt: stamp.optional(),
    winnerActivityId: activityId.optional(),
    selectedAt: stamp.optional(),
    scheduledDate: day.optional(),
    completedAt: stamp.optional(),
    completedBy: parent.optional(),
    skippedAt: stamp.optional(),
    skippedBy: parent.optional(),
    closedSaturday: day.optional(),
    skipReason: z.literal("migration").optional(),
    legacy: legacySchema.shape.votings.element.optional(),
  })
  .strict()
  .superRefine((w, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (new Date(w.notBeforeSaturday + "T12:00:00Z").getUTCDay() !== 6)
      fail("Нижняя граница должна быть субботой");
    if (new Set(w.activityIds).size !== w.activityIds.length)
      fail("Повторные карточки");
    if (w.format === "legacy") {
      if (!w.legacy || ["preparation", "selection"].includes(w.status))
        fail("Некорректная старая запись");
    } else {
      if (w.legacy || w.skipReason) fail("Старые поля в новой записи");
      const proposed = !!w.proposedAt;
      if (proposed !== !!w.organizerId) fail("Нет автора или времени подборки");
      if (
        proposed
          ? w.activityIds.length < 2 || w.activityIds.length > 4
          : w.activityIds.length !== 0
      )
        fail("Некорректная подборка");
      if (w.status === "preparation" && proposed)
        fail("Подготовка уже опубликована");
      if (
        ["selection", "scheduled", "completed"].includes(w.status) &&
        !proposed
      )
        fail("Нет подборки");
      if (
        !!w.selectedAt !== !!w.winnerActivityId ||
        !!w.selectedAt !== !!w.scheduledDate
      )
        fail("Неполный выбор");
      if (["preparation", "selection"].includes(w.status) && w.selectedAt)
        fail("Ранний выбор");
      if (w.winnerActivityId && !w.activityIds.includes(w.winnerActivityId))
        fail("Выбор вне подборки");
      if (w.scheduledDate && w.scheduledDate < w.notBeforeSaturday)
        fail("Дата раньше нижней границы");
      if (w.status === "completed" && !w.completedBy)
        fail("Нет автора проведения");
      if (w.status === "skipped" && !w.skippedBy) fail("Нет автора пропуска");
    }
    if (
      ["scheduled", "completed"].includes(w.status) &&
      (!w.winnerActivityId || !w.scheduledDate)
    )
      fail("Нет назначенного события");
    if (
      w.scheduledDate &&
      new Date(w.scheduledDate + "T12:00:00Z").getUTCDay() !== 6
    )
      fail("Мероприятие должно быть в субботу");
    if (["completed", "skipped"].includes(w.status) !== !!w.closedSaturday)
      fail("Некорректная закрытая дата");
    if (w.status === "completed" && !w.completedAt)
      fail("Нет времени проведения");
    if (w.status === "skipped" && !w.skippedAt) fail("Нет времени пропуска");
    if (w.completedAt && w.status !== "completed")
      fail("Время проведения в незавершённой записи");
    if (w.skippedAt && w.status !== "skipped")
      fail("Время пропуска в непропущенной записи");
    if (
      w.closedSaturday &&
      (new Date(w.closedSaturday + "T12:00:00Z").getUTCDay() !== 6 ||
        (w.scheduledDate && w.closedSaturday !== w.scheduledDate))
    )
      fail("Некорректная дата закрытия");
  });
export const stateSchema = z
  .object({
    schemaVersion: z.literal(2),
    revision: z.number().int().nonnegative(),
    currentWeekId: z.string().optional(),
    weeks: z.array(weekSchema),
  })
  .strict()
  .superRefine((s, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (new Set(s.weeks.map((w) => w.id)).size !== s.weeks.length)
      fail("Повторные ID недель");
    const active = s.weeks.filter((w) =>
      ["preparation", "selection", "scheduled"].includes(w.status),
    );
    if (active.length > 1) fail("Несколько незавершённых недель");
    if (s.weeks.length && !s.currentWeekId) fail("Не указана текущая неделя");
    if (s.currentWeekId && !s.weeks.some((w) => w.id === s.currentWeekId))
      fail("Неизвестная текущая неделя");
    if (active.length === 1 && active[0].id !== s.currentWeekId)
      fail("Текущая неделя не совпадает с незавершённой");
    const closed = s.weeks
      .filter((w) => w.closedSaturday && !w.skipReason)
      .map((w) => w.closedSaturday);
    if (new Set(closed).size !== closed.length)
      fail("Повторно закрытая суббота");
  });
export type Week = z.infer<typeof weekSchema>;
export type State = z.infer<typeof stateSchema>;
