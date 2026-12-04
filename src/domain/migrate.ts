import { legacySchema } from "./legacy";
import { stateSchema, type Week } from "./model";
import { initial, tick } from "./engine";
export function migrate(data: unknown, now: string) {
  const old = legacySchema.parse(data);
  const unfinished = old.votings.filter(
    (v) => v.status === "open" || v.status === "scheduled",
  );
  if (unfinished.length > 1)
    throw new Error(
      "Несколько незавершённых старых недель: нужен ручной разбор",
    );
  if (unfinished.length && unfinished[0].id !== old.currentVotingId)
    throw new Error("Несогласованная текущая неделя");
  const s = initial();
  s.revision = old.revision + 1;
  s.weeks = old.votings.map((v) => {
    const w: Week = {
      id: v.id,
      format: "legacy",
      status: v.status === "open" ? "skipped" : v.status,
      createdAt: v.createdAt,
      notBeforeSaturday: v.scheduledDate,
      activityIds: [...v.activityIds],
      winnerActivityId: v.winnerActivityId,
      scheduledDate: v.scheduledDate,
      completedAt: v.completedAt,
      skippedAt: v.skippedAt,
      legacy: v,
    };
    if (v.status === "completed" || v.status === "skipped")
      w.closedSaturday = v.scheduledDate;
    if (v.status === "open") {
      w.skipReason = "migration";
      w.skippedAt = now;
      w.closedSaturday = v.scheduledDate;
    }
    return w;
  });
  s.currentWeekId =
    unfinished[0]?.id ||
    [...s.weeks]
      .sort((a, b) =>
        (a.closedSaturday || "").localeCompare(b.closedSaturday || ""),
      )
      .at(-1)?.id;
  tick(s, now);
  return stateSchema.parse(s);
}
