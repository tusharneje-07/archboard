import { z } from "zod";

export const skillVersionSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1).max(32),
  name: z.string().min(1).max(100),
  description: z.string().max(500),
  content: z.string().min(1),
  createdAt: z.number(),
  updatedAt: z.number(),
  publishedAt: z.number().nullable(),
  publisherName: z.string().optional(),
});

export type SkillVersion = z.infer<typeof skillVersionSchema>;

export type SkillDraft = {
  id: string | null;
  version: string;
  name: string;
  description: string;
  content: string;
};
