import { z } from "zod";

const envSchema = z.object({
  // Required for Supabase Storage (file uploads/downloads)
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .url("Invalid Supabase URL format"),

  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .min(1, "Supabase anon key is required"),
});

function validateEnv() {
  try {
    return envSchema.parse(process.env);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const missing = error.errors
        .map((e) => `${e.path.join(".")} - ${e.message}`)
        .join("\n");

      throw new Error(
        `Environment validation failed:\n${missing}\n\nPlease check your .env.local file.`,
      );
    }
    throw error;
  }
}

export const env = validateEnv();
