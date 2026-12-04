import { z } from "zod";
const pid = z.enum(["father", "mother", "daughter"]);
const activityId = z.enum([
  "pizza",
  "cinema",
  "board-games",
  "ocean",
  "science",
  "workshop",
  "fort",
  "disco",
  "picnic",
  "treasure",
  "theatre",
  "expedition",
]);
const stamp = z.string().datetime();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const votes = z.partialRecord(pid, activityId);
export const legacySchema = z.object({
  schemaVersion: z.literal(1),
  revision: z.number().int().nonnegative(),
  currentVotingId: z.string().optional(),
  votings: z.array(
    z.object({
      id: z.string(),
      weekDate: day,
      scheduledDate: day,
      status: z.enum(["open", "scheduled", "completed", "skipped"]),
      activityIds: z.array(activityId),
      votes,
      winnerActivityId: activityId.optional(),
      resolutionType: z.enum(["majority", "lottery", "guaranteed"]).optional(),
      awardedStars: z.partialRecord(pid, z.number().int().min(0).max(2)),
      guaranteedParticipantIds: z.array(pid),
      createdAt: stamp,
      resolvedAt: stamp.optional(),
      publishedAt: stamp.optional(),
      completedAt: stamp.optional(),
      skippedAt: stamp.optional(),
    }),
  ),
  stars: z.record(
    pid,
    z.record(
      z.string(),
      z.object({ count: z.number().int().min(1).max(3), firstEarnedAt: stamp }),
    ),
  ),
  queue: z.array(
    z.object({ activityId, participantIds: z.array(pid), queuedAt: stamp }),
  ),
});

export type LegacyState = z.infer<typeof legacySchema>;
export type LegacyVoting = LegacyState["votings"][number];
