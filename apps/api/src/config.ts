import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4100),
  HOST: z.string().default("0.0.0.0"),
  ADMIN_PORT: z.coerce.number().int().positive().default(4101),
  ADMIN_HOST: z.string().default("0.0.0.0"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_DATABASE_URL: z.string().min(1),
  MUSICBRAINZ_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  ORIGIN_SECRET: z.string().optional(),
  CORS_ORIGINS: z.string().default("https://musica2cd.mobulum.com,http://localhost:3000"),
  DISCOGS_TOKEN: z.string().optional(),
  MAX_PLAYLIST_TRACKS: z.coerce.number().int().positive().default(500),
  REPORT_CACHE_HOURS: z.coerce.number().int().positive().default(24),
  REPORT_TTL_DAYS: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_ENABLED: z
    .string()
    .optional()
    .transform(v => v !== "false"),
  RATE_LIMIT_ANALYZE_PER_MIN: z.coerce.number().int().positive().default(6),
  RATE_LIMIT_ANALYZE_PER_HOUR: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_LOOKUP_PER_MIN: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_LOOKUP_PER_HOUR: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_READ_PER_MIN: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_AUTOBAN_STRIKES: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_AUTOBAN_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_AUTOBAN_SECONDS: z.coerce.number().int().positive().default(900),
  RATE_LIMIT_ALLOWLIST_IPS: z.string().default(""),
});

export type ApiConfig = z.infer<typeof EnvSchema>;

export const loadApiConfig = (env: NodeJS.ProcessEnv = process.env): ApiConfig => EnvSchema.parse(env);
