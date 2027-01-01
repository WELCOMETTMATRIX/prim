import { z } from "zod";

export const worldSearchSchema = z.object({
  q: z.string().optional(), page: z.number().optional(), token: z.string().optional(),
  chart: z.string().optional(), quality: z.string().optional(),
  // TanStack parses numeric/boolean URL values before validation.
  stats: z.union([z.string(), z.number(), z.boolean()]).transform(String).optional(),
});