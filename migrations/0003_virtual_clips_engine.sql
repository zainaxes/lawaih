-- Tafarrus Virtual Auto-Clipping Engine (Zero Physical Slicing, Zero App Bloat)
-- Stores lightweight metadata slices pointing to the original uploaded audio/video source.

CREATE TABLE IF NOT EXISTS public.clips (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (
    content_type IN ('quran', 'bayan', 'naat', 'nasheed', 'podcast', 'lecture', 'video', 'audio')
  ),
  media_mode TEXT NOT NULL DEFAULT 'audio' CHECK (media_mode IN ('audio', 'video')),
  title TEXT NOT NULL,
  part_number INTEGER NOT NULL CHECK (part_number >= 1),
  total_parts INTEGER NOT NULL CHECK (total_parts >= 1),
  start_sec DOUBLE PRECISION NOT NULL CHECK (start_sec >= 0),
  end_sec DOUBLE PRECISION NOT NULL CHECK (end_sec > start_sec),
  backdrop_type TEXT NOT NULL DEFAULT 'image' CHECK (backdrop_type IN ('video', 'image')),
  backdrop_id TEXT NOT NULL,
  random_key DOUBLE PRECISION NOT NULL CHECK (random_key >= 0 AND random_key < 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT clips_source_part_unique UNIQUE (source_id, part_number)
);

-- O(log N) indexed random pagination across [0, 1) without ORDER BY RANDOM()
CREATE INDEX IF NOT EXISTS idx_clips_random_key
  ON public.clips (random_key);

CREATE INDEX IF NOT EXISTS idx_clips_content_type_random_key
  ON public.clips (content_type, random_key);

CREATE INDEX IF NOT EXISTS idx_clips_source_id_part
  ON public.clips (source_id, part_number);

ALTER TABLE public.clips ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'clips' AND policyname = 'clips_public_read'
  ) THEN
    CREATE POLICY clips_public_read
      ON public.clips
      FOR SELECT
      USING (true);
  END IF;
END $$;
