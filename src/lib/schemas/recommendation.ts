import { z } from "zod";

export const RecommendRequestSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, "Query is required")
    .max(300, "Query must be 300 characters or fewer"),
  experienceLevel: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  preferredCategories: z
    .array(z.string())
    .max(10, "At most 10 preferred categories are allowed")
    .optional(),
});

export type RecommendRequest = z.infer<typeof RecommendRequestSchema>;
