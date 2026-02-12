/**
 * Environment Variable Validation
 * Ensures all required environment variables are present and properly typed
 */

import { z } from "zod";

const envSchema = z.object({
  // Supabase Configuration (Required)
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .url("Invalid Supabase URL format")
    .describe("Supabase project URL"),

  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .min(1, "Supabase anon key is required")
    .describe("Supabase anonymous key for public access"),

  NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL: z
    .string()
    .url("Invalid redirect URL format")
    .describe("OAuth redirect URL for development"),

  // Optional: Error Tracking
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),

  // Optional: Analytics
  NEXT_PUBLIC_ANALYTICS_ID: z.string().optional(),
});

/**
 * Parse and validate environment variables
 * Throws error if validation fails
 */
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

/**
 * Export validated environment variables
 */
export const env = validateEnv();

/**
 * Client-side safe environment variables (prefixed with NEXT_PUBLIC_)
 */
export const publicEnv = {
  SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  DEV_REDIRECT_URL: env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL,
  SENTRY_DSN: env.NEXT_PUBLIC_SENTRY_DSN,
  ANALYTICS_ID: env.NEXT_PUBLIC_ANALYTICS_ID,
} as const;
