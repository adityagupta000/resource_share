import { z } from "zod";

const databaseSupportedEmail =
  /^[A-Za-z0-9._%'+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const conventionalEmail = z.string().email();

export const emailAddressSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(databaseSupportedEmail, "Invalid or unsupported email address")
  .refine(
    (email) => conventionalEmail.safeParse(email.replace(/%/g, "a")).success,
    "Invalid or unsupported email address",
  );

export function normalizeEmail(email: string): string {
  return emailAddressSchema.parse(email);
}
