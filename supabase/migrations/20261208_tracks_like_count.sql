-- Phase 2: Denormalized like_count on public.tracks to eliminate per-clip HEAD count=exact waterfall
ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS like_count INTEGER NOT NULL DEFAULT 0;

-- Trigger function to keep tracks.like_count synchronized on INSERT / UPDATE / DELETE
CREATE OR REPLACE FUNCTION public.sync_track_like_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_track_id UUID;
BEGIN
  v_track_id := COALESCE(NEW.track_id, OLD.track_id);
  IF v_track_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  UPDATE public.tracks
  SET like_count = (
    SELECT COUNT(*)::INTEGER
    FROM public.track_reactions
    WHERE track_id = v_track_id AND reaction = 1
  )
  WHERE id = v_track_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.track_reactions') IS NOT NULL THEN
    UPDATE public.tracks t
    SET like_count = COALESCE(r.cnt, 0)
    FROM (
      SELECT track_id, COUNT(*)::INTEGER AS cnt
      FROM public.track_reactions
      WHERE reaction = 1
      GROUP BY track_id
    ) r
    WHERE t.id = r.track_id;

    DROP TRIGGER IF EXISTS trg_sync_track_like_count ON public.track_reactions;
    CREATE TRIGGER trg_sync_track_like_count
      AFTER INSERT OR UPDATE OR DELETE ON public.track_reactions
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_track_like_count();
  END IF;
END;
$$;
