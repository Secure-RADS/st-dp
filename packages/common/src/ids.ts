import { z } from "zod";

const algorithmIdSchema = z.uuid();

export function isAlgorithmId(value: string): boolean {
  return algorithmIdSchema.safeParse(value).success;
}
