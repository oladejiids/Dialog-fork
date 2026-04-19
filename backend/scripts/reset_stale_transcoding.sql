-- One-time maintenance: reset stale transcoding rows so on-demand playback can requeue transcode.
-- Default stale threshold: 60 minutes. Adjust interval only if your deployment uses a different threshold.
--
-- Usage example:
--   psql "$DATABASE_URL" -f backend/scripts/reset_stale_transcoding.sql

UPDATE videos
SET state = 'ready',
    updated_at = NOW()
WHERE state = 'transcoding'
  AND updated_at < NOW() - INTERVAL '60 minutes';
