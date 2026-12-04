import type { LegacyState, LegacyVoting } from "../src/domain/legacy";
export const legacyVoting = (
  status: LegacyVoting["status"] = "open",
): LegacyVoting => ({
  id: "2026-12-05",
  weekDate: "2026-12-05",
  scheduledDate: "2026-12-05",
  status,
  activityIds: ["pizza", "cinema"],
  votes: { father: "pizza", daughter: "cinema" },
  awardedStars: { daughter: 1 },
  guaranteedParticipantIds: [],
  createdAt: "2026-12-01T10:00:00Z",
  ...(status !== "open"
    ? {
        winnerActivityId: "pizza",
        resolutionType: "majority" as const,
        resolvedAt: "2026-12-04T10:00:00Z",
        publishedAt: "2026-12-04T10:00:00Z",
      }
    : {}),
  ...(status === "completed" ? { completedAt: "2026-12-05T10:00:00Z" } : {}),
  ...(status === "skipped" ? { skippedAt: "2026-12-04T10:00:00Z" } : {}),
});
export const legacyState = (
  status: LegacyVoting["status"] = "open",
): LegacyState => ({
  schemaVersion: 1,
  revision: 12,
  currentVotingId: "2026-12-05",
  votings: [legacyVoting(status)],
  stars: {
    father: {},
    mother: {},
    daughter: { cinema: { count: 3, firstEarnedAt: "2026-12-01T10:00:00Z" } },
  },
  queue: [
    {
      activityId: "cinema",
      participantIds: ["daughter"],
      queuedAt: "2026-12-01T10:00:00Z",
    },
  ],
});
