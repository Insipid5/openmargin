import { z } from "zod";

/** A plain email address, lower-cased. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200, "That email address is too long.")
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter an email address, e.g. you@example.com");
