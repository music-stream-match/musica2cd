import pg from "pg";

export interface SqlExecutor {
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[] }>;
}

export interface ReplicationStatus {
  currentReplicationSequence: number | null;
  lastReplicationDate: string | null;
}

export const createMusicBrainzPool = (connectionString: string, max = 10): pg.Pool => {
  return new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    options: "-c default_transaction_read_only=on -c search_path=musicbrainz,public",
  });
};

export const getMusicBrainzReplicationStatus = async (db: SqlExecutor): Promise<ReplicationStatus> => {
  const res = await db.query<{
    current_replication_sequence: number | null;
    last_replication_date: Date | string | null;
  }>("SELECT current_replication_sequence, last_replication_date FROM musicbrainz.replication_control LIMIT 1");

  const row = res.rows[0];
  return {
    currentReplicationSequence: row?.current_replication_sequence ?? null,
    lastReplicationDate: row?.last_replication_date ? new Date(row.last_replication_date).toISOString() : null,
  };
};
