import { describe, it, expect } from "vitest";
import {
  initial,
  tick,
  current,
  propose,
  choose,
  complete,
  skip,
  nextSaturday,
  expectedDate,
  publicState,
  visibleActivities,
} from "../src/domain/engine";
import { activities } from "../src/domain/catalog";
import { stateSchema } from "../src/domain/model";
const friday = "2026-12-04T10:00:00Z";
const saturday = "2026-12-04T21:00:00Z";
const sunday = "2026-12-05T21:00:00Z";
function prepared() {
  const s = initial();
  tick(s, friday);
  return s;
}
function offered() {
  const s = prepared();
  propose(s, "mother", current(s)!.id, ["pizza", "cinema"], friday);
  return s;
}
function scheduled() {
  const s = offered();
  choose(s, "daughter", current(s)!.id, "pizza", friday);
  return s;
}
describe("родительская подборка", () => {
  it.each(["mother", "father"] as const)(
    "%s может предложить варианты",
    (p) => {
      const s = prepared();
      const id = current(s)!.id;
      propose(s, p, id, ["cinema", "pizza"], friday);
      expect(current(s)).toMatchObject({
        status: "selection",
        organizerId: p,
        activityIds: ["cinema", "pizza"],
        proposedAt: friday,
      });
      expect(() => propose(s, p, id, ["fort", "picnic"], friday)).toThrow();
      stateSchema.parse(s);
    },
  );
  it.each([2, 3, 4])("принимает %i карточки", (n) => {
    const s = prepared();
    propose(
      s,
      "father",
      current(s)!.id,
      activities.slice(0, n).map((a) => a.id),
      friday,
    );
    expect(current(s)!.activityIds).toHaveLength(n);
  });
  it.each(
    [
      [],
      ["pizza"],
      ["pizza", "pizza"],
      ["pizza", "missing"],
      activities.slice(0, 5).map((a) => a.id),
    ].map((ids) => ({ ids })),
  )("отклоняет неверную подборку $ids", ({ ids }) => {
    const s = prepared();
    expect(() => propose(s, "father", current(s)!.id, ids, friday)).toThrow();
  });
  it("проверяет активность при публикации, но сохраняет опубликованные варианты", () => {
    const s = prepared();
    const card = activities[0];
    card.active = false;
    try {
      expect(() =>
        propose(s, "father", current(s)!.id, ["pizza", "cinema"], friday),
      ).toThrow();
    } finally {
      card.active = true;
    }
    propose(s, "father", current(s)!.id, ["pizza", "cinema"], friday);
    card.active = false;
    try {
      choose(s, "daughter", current(s)!.id, "pizza", friday);
      expect(current(s)!.status).toBe("scheduled");
    } finally {
      card.active = true;
    }
  });
  it("дочь не публикует, родители не выбирают, выбор только из подборки", () => {
    const s = prepared();
    const id = current(s)!.id;
    expect(() =>
      propose(s, "daughter", id, ["pizza", "cinema"], friday),
    ).toThrow();
    propose(s, "mother", id, ["pizza", "cinema"], friday);
    expect(() => choose(s, "mother", id, "pizza", friday)).toThrow();
    expect(() => choose(s, "daughter", id, "fort", friday)).toThrow();
    choose(s, "daughter", id, "cinema", friday);
    expect(() => choose(s, "daughter", id, "cinema", friday)).toThrow();
    expect(() => choose(s, "daughter", id, "pizza", friday)).toThrow();
    expect(current(s)!.winnerActivityId).toBe("cinema");
  });
  it("дочь получает только карточки подборок и истории", () => {
    const s = prepared();
    expect(visibleActivities(s, "daughter", friday)).toEqual([]);
    propose(s, "father", current(s)!.id, ["pizza", "cinema"], friday);
    expect(visibleActivities(s, "daughter", friday).map((a) => a.id)).toEqual([
      "pizza",
      "cinema",
    ]);
    expect(visibleActivities(s, "father", friday)).toHaveLength(12);
    expect(publicState(s, "daughter", friday)).not.toHaveProperty("stars");
  });
});
describe("календарь", () => {
  it("в субботу назначает на сегодня с учётом часового пояса", () => {
    expect(nextSaturday(friday)).toBe("2026-12-05");
    expect(nextSaturday(saturday)).toBe("2026-12-05");
    expect(nextSaturday(sunday)).toBe("2026-12-12");
    const s = offered();
    choose(s, "daughter", current(s)!.id, "pizza", saturday);
    expect(current(s)!.scheduledDate).toBe("2026-12-05");
  });
  it.each(["preparation", "selection"])(
    "ожидание %s не имеет дедлайна",
    (status) => {
      const s = status === "preparation" ? prepared() : offered();
      const id = current(s)!.id;
      tick(s, "2027-01-03T10:00:00Z");
      expect(s.weeks).toHaveLength(1);
      expect(current(s)!.id).toBe(id);
      expect(current(s)!.status).toBe(status);
      expect(current(s)!.scheduledDate).toBeUndefined();
      expect(expectedDate(current(s)!, "2027-01-03T10:00:00Z")).toBe(
        "2027-01-09",
      );
    },
  );
  it("выбор после окончания субботы сохраняет подборку и назначается на следующую", () => {
    const s = offered();
    const id = current(s)!.id;
    choose(s, "daughter", id, "cinema", sunday);
    expect(current(s)).toMatchObject({
      id,
      activityIds: ["pizza", "cinema"],
      scheduledDate: "2026-12-12",
    });
  });
  it.each(["preparation", "selection", "scheduled"])(
    "ранний пропуск %s не даёт перевыбрать ту же субботу",
    (status) => {
      const s =
        status === "preparation"
          ? prepared()
          : status === "selection"
            ? offered()
            : scheduled();
      const id = current(s)!.id;
      skip(s, "father", id, friday);
      tick(s, friday);
      expect(s.weeks).toHaveLength(1);
      expect(current(s)!.closedSaturday).toBe("2026-12-05");
      tick(s, saturday);
      expect(s.weeks).toHaveLength(2);
      propose(s, "mother", current(s)!.id, ["pizza", "cinema"], saturday);
      choose(s, "daughter", current(s)!.id, "pizza", saturday);
      expect(current(s)!.scheduledDate).toBe("2026-12-12");
      expect(() => choose(s, "daughter", id, "pizza", saturday)).toThrow();
      stateSchema.parse(s);
    },
  );
  it("назначенное событие блокирует следующие недели и не переносится", () => {
    const s = scheduled();
    tick(s, "2027-01-03T10:00:00Z");
    expect(s.weeks).toHaveLength(1);
    expect(current(s)!.scheduledDate).toBe("2026-12-05");
  });
  it("проведение доступно только родителям с субботы, повтор не меняет дату", () => {
    const s = scheduled();
    const id = current(s)!.id;
    expect(() => complete(s, "father", id, friday)).toThrow();
    expect(() => complete(s, "daughter", id, saturday)).toThrow();
    expect(() => skip(s, "daughter", id, saturday)).toThrow();
    complete(s, "father", id, "2026-12-07T10:00:00Z");
    tick(s, "2026-12-07T10:00:00Z");
    complete(s, "mother", id, "2026-12-08T10:00:00Z");
    expect(s.weeks[0]).toMatchObject({
      scheduledDate: "2026-12-05",
      completedAt: "2026-12-07T10:00:00Z",
      completedBy: "father",
    });
    expect(current(s)!.notBeforeSaturday).toBe("2026-12-12");
    expect(() => skip(s, "father", id, sunday)).toThrow();
    stateSchema.parse(s);
  });
  it("после проведения сегодня новая подборка только на следующую субботу", () => {
    const s = scheduled();
    complete(s, "mother", current(s)!.id, saturday);
    tick(s, saturday);
    expect(current(s)!.notBeforeSaturday).toBe("2026-12-12");
  });
  it("повторное создание и повторный пропуск не изменяют историю", () => {
    const s = prepared();
    tick(s, friday);
    expect(s.weeks).toHaveLength(1);
    const id = current(s)!.id;
    skip(s, "mother", id, friday);
    tick(s, saturday);
    skip(s, "father", id, saturday);
    expect(s.weeks[0].skippedAt).toBe(friday);
    expect(() => complete(s, "father", id, saturday)).toThrow();
  });
});
