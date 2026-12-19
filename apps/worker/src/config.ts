import { z } from "zod";

const EnvSchema = z.object({
  APP_DATABASE_URL: z.string().min(1),
  MUSICBRAINZ_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  SPOTIFY_CLIENT_ID: z.string().optional(),
  SPOTIFY_CLIENT_SECRET: z.string().optional(),
  SPOTIFY_PATHFINDER_HASH: z.string().optional(),
  TIDAL_CLIENT_ID: z.string().optional(),
  TIDAL_CLIENT_SECRET: z.string().optional(),
  APPLE_MUSIC_ENABLED: z.coerce.boolean().optional().default(false),
  APPLE_MUSIC_DEVELOPER_TOKEN: z.string().optional(),
  MUSICA_API_BASE_URL: z.string().default("https://api-musica.mobulum.com"),
  GENAPIRE_BASE_URL: z.string().default("https://genapire.mobulum.com"),
  DISCOGS_TOKEN: z.string().optional(),
  MAX_PLAYLIST_TRACKS: z.coerce.number().int().positive().default(500),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(4),
  REPORT_TTL_DAYS: z.coerce.number().int().positive().default(30),
  CACHE_TTL_DAYS: z.coerce.number().int().positive().default(30),
  GENRE_CACHE_TTL_DAYS: z.coerce.number().int().positive().default(14),
});

export type WorkerConfig = z.infer<typeof EnvSchema>;

export const loadWorkerConfig = (env: NodeJS.ProcessEnv = process.env): WorkerConfig => EnvSchema.parse(env);
