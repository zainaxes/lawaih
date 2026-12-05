-- ============================================================================
-- Lawaih P6: Zero-Bloat Lyrics Pointer Index + Real Audio Duration Cleanup
-- Generated: 2026-12-05T08:22:41.457Z
-- Verified real durations included: 330
-- ============================================================================

BEGIN;

-- 1. Zero-Bloat Lyrics Index Table (~150 bytes/row — NEVER store JSON/LRC blobs in Postgres)
CREATE TABLE IF NOT EXISTS public.track_lyrics_index (
  track_id UUID PRIMARY KEY REFERENCES public.tracks(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('quran_api', 'lrclib', 'r2_whisper')),
  lyrics_url TEXT,
  is_rtl BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'generating', 'unavailable')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.track_lyrics_index ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'track_lyrics_index' AND policyname = 'Public read track_lyrics_index') THEN
    CREATE POLICY "Public read track_lyrics_index" ON public.track_lyrics_index FOR SELECT USING (true);
  END IF;
END $$;

-- 2. Safe Self-Healing Duration RPC (called by PATCH /api/tracks/:id/duration)
CREATE OR REPLACE FUNCTION public.heal_track_duration(p_track_id UUID, p_duration_sec INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current INTEGER;
BEGIN
  IF p_duration_sec IS NULL OR p_duration_sec < 1 OR p_duration_sec > 86400 THEN
    RETURN false;
  END IF;
  SELECT duration_sec INTO v_current FROM public.tracks WHERE id = p_track_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_current IS NULL OR v_current <= 0 OR v_current IN (260, 360, 420) OR ABS(v_current - p_duration_sec) > 2 THEN
    UPDATE public.tracks SET duration_sec = p_duration_sec WHERE id = p_track_id;
    RETURN true;
  END IF;
  RETURN false;
END;
$$;
GRANT EXECUTE ON FUNCTION public.heal_track_duration(UUID, INTEGER) TO anon, authenticated;

-- 3. One-time cleanup: NULL out mass-stamped fake seeded placeholder durations (260s, 360s, 420s)
UPDATE public.tracks
SET duration_sec = NULL
WHERE duration_sec IN (260, 360, 420);

-- 4. Backfill verified real integer durations probed via archive.org JSON & ffprobe headers
UPDATE public.tracks SET duration_sec = 3888 WHERE id = 'f071e079-4dd2-50a0-9e4a-d8e7d79e481c';
UPDATE public.tracks SET duration_sec = 3633 WHERE id = '9283bd71-e66c-5914-9073-53bde14c0f22';
UPDATE public.tracks SET duration_sec = 2072 WHERE id = 'be302ff5-0330-54de-a2d1-9299a2dc5e32';
UPDATE public.tracks SET duration_sec = 4510 WHERE id = '0af6be12-b02d-5caa-8410-9a405b2b606c';
UPDATE public.tracks SET duration_sec = 2571 WHERE id = '19ede37f-20b0-519a-bc26-816faf7166c6';
UPDATE public.tracks SET duration_sec = 1410 WHERE id = '6a9cc8a5-9b48-5f51-8c2e-653ad15b824c';
UPDATE public.tracks SET duration_sec = 2069 WHERE id = '3ab220c7-035d-5fb5-b164-35aa28dd989a';
UPDATE public.tracks SET duration_sec = 4637 WHERE id = 'de50fd1d-6b32-53da-b4ae-aa2283158ee0';
UPDATE public.tracks SET duration_sec = 308 WHERE id = 'ae0af867-ed6e-59f7-9f6e-10236b78d18d';
UPDATE public.tracks SET duration_sec = 1540 WHERE id = '3ef84536-829d-5c77-9cfd-12078fa85df3';
UPDATE public.tracks SET duration_sec = 1337 WHERE id = '0c5ffb92-065d-5ba9-901a-a6c217c76712';
UPDATE public.tracks SET duration_sec = 5990 WHERE id = '07933d62-ea44-5edc-b30b-2997f7850499';
UPDATE public.tracks SET duration_sec = 4606 WHERE id = '34075cca-f5d6-5922-ae02-1253b2cc43a6';
UPDATE public.tracks SET duration_sec = 303 WHERE id = '79fd6491-8c82-552a-ba62-ffd8ff27f8ad';
UPDATE public.tracks SET duration_sec = 1767 WHERE id = '61c5db32-f520-5009-a01e-0fe1e085ed92';
UPDATE public.tracks SET duration_sec = 635 WHERE id = '2babbc30-a49a-50ed-b16b-6c7811b5c808';
UPDATE public.tracks SET duration_sec = 2405 WHERE id = '45e9d655-479b-5cbb-b3a2-ce47f2a1a2be';
UPDATE public.tracks SET duration_sec = 1884 WHERE id = 'cc7ab3fe-1ff9-5a2c-874e-d923ba430773';
UPDATE public.tracks SET duration_sec = 728 WHERE id = '2058d4a1-724f-5f15-908d-df9d1ea01c60';
UPDATE public.tracks SET duration_sec = 1206 WHERE id = 'bb5ca1d8-e74c-52ff-a4d0-ac5c5eff5e9b';
UPDATE public.tracks SET duration_sec = 2340 WHERE id = '82a66ca9-9b44-59ae-9948-5b81e4a12755';
UPDATE public.tracks SET duration_sec = 845 WHERE id = '233747e2-2e4d-5057-9f9e-bc281917068d';
UPDATE public.tracks SET duration_sec = 1995 WHERE id = '47dde356-ff7b-5a7f-9d15-56c4d1f8b040';
UPDATE public.tracks SET duration_sec = 4693 WHERE id = '6cfd17bb-9821-5158-935f-3ca0588b9ccb';
UPDATE public.tracks SET duration_sec = 2094 WHERE id = '5ee1ada2-4f75-599d-8287-e32b21e4bba3';
UPDATE public.tracks SET duration_sec = 1678 WHERE id = '5743ba16-02f5-5a27-a904-0c0e1711a9b4';
UPDATE public.tracks SET duration_sec = 3090 WHERE id = 'e9ccab04-2ad5-5a96-96a0-2e042649f978';
UPDATE public.tracks SET duration_sec = 3676 WHERE id = '703fe1df-3142-5a2c-a569-0142d438fbf0';
UPDATE public.tracks SET duration_sec = 1671 WHERE id = '11a9a401-18b0-5fbd-9623-33992133ce3d';
UPDATE public.tracks SET duration_sec = 2008 WHERE id = '56627040-906e-55aa-b2e0-8c69fbe0305a';
UPDATE public.tracks SET duration_sec = 764 WHERE id = '9819a8e9-6db8-54c2-a7bd-c985c7a2870b';
UPDATE public.tracks SET duration_sec = 2492 WHERE id = 'b646059d-d33f-5baf-9986-f13622c4cfe4';
UPDATE public.tracks SET duration_sec = 1067 WHERE id = '3b33f4fa-84dd-588e-b8d5-6bf60a287521';
UPDATE public.tracks SET duration_sec = 4406 WHERE id = 'd097e4f2-937d-59c7-83de-8ab558bd19eb';
UPDATE public.tracks SET duration_sec = 1611 WHERE id = '24788f90-adda-5df5-a876-321ecffd7576';
UPDATE public.tracks SET duration_sec = 467 WHERE id = 'b71af847-2e23-53eb-91f4-b2ee8b15101d';
UPDATE public.tracks SET duration_sec = 4446 WHERE id = 'ae2cc0fc-a85a-5762-872a-890c06bb9cdf';
UPDATE public.tracks SET duration_sec = 2185 WHERE id = '1d836ff2-fa76-5bd8-880f-ee3bdbc375e2';
UPDATE public.tracks SET duration_sec = 2854 WHERE id = '45125092-bbca-5133-b1a8-ab35a8efbf18';
UPDATE public.tracks SET duration_sec = 3548 WHERE id = '1c837963-4d8d-5c92-9a8f-6f7befec49c3';
UPDATE public.tracks SET duration_sec = 1879 WHERE id = '9f97ae39-addc-5c28-8590-db0ea1a9925b';
UPDATE public.tracks SET duration_sec = 4360 WHERE id = 'dd6c784a-0c53-5977-a6a9-3e167a6bee82';
UPDATE public.tracks SET duration_sec = 2402 WHERE id = 'a942e140-2208-5faa-86a8-9d3e780e8413';
UPDATE public.tracks SET duration_sec = 735 WHERE id = 'e684b615-e327-5d85-a982-56c337540a05';
UPDATE public.tracks SET duration_sec = 689 WHERE id = '47980a8f-b1ae-59c8-8eb8-b3695ef8ac52';
UPDATE public.tracks SET duration_sec = 2383 WHERE id = '747c25e8-c7eb-5c07-a74e-0359ab223af9';
UPDATE public.tracks SET duration_sec = 1811 WHERE id = '9201ced2-4a64-53d4-b01c-a6d6dcfa4fd6';
UPDATE public.tracks SET duration_sec = 648 WHERE id = '192bfc24-933c-5a99-a021-9863a6ceb3a6';
UPDATE public.tracks SET duration_sec = 1807 WHERE id = '9b0229b2-2385-5e1b-8684-98c24597a6db';
UPDATE public.tracks SET duration_sec = 2297 WHERE id = '5b402d0d-9966-502f-a97f-7145bc8992ad';
UPDATE public.tracks SET duration_sec = 3783 WHERE id = 'eb1ea2b7-1426-532f-a3ba-432804cf3e0c';
UPDATE public.tracks SET duration_sec = 939 WHERE id = '671eed35-80f3-5b7d-a0d6-5e9ddcc62140';
UPDATE public.tracks SET duration_sec = 3725 WHERE id = '52dd266c-3dc8-569f-b689-d65c6446bb0a';
UPDATE public.tracks SET duration_sec = 1280 WHERE id = '72a7cb00-57c3-5c07-b603-e8f6ef98dfdf';
UPDATE public.tracks SET duration_sec = 2415 WHERE id = '3afd3cfa-0959-575c-a6cf-46fe0cef99d1';
UPDATE public.tracks SET duration_sec = 2777 WHERE id = '30d8c016-95b5-5f30-8cf1-615a9e20e5cd';
UPDATE public.tracks SET duration_sec = 2339 WHERE id = 'da2e84e2-c42b-5c54-9083-ebad883f90c0';
UPDATE public.tracks SET duration_sec = 4606 WHERE id = '8774cdae-4328-5dc6-8411-b6b2bcbb7252';
UPDATE public.tracks SET duration_sec = 1460 WHERE id = '52fcbbb6-dbad-57fb-9642-631d2f766c97';
UPDATE public.tracks SET duration_sec = 2510 WHERE id = '287f764a-faa3-57d3-be33-f64634de5eb4';
UPDATE public.tracks SET duration_sec = 381 WHERE id = '89a06287-ac4c-5301-807a-2b6974a76ee4';
UPDATE public.tracks SET duration_sec = 3732 WHERE id = 'ed512a54-b4f3-5ccc-8610-08c21d7dda29';
UPDATE public.tracks SET duration_sec = 1820 WHERE id = '6c6518c4-ffe7-5d7d-aff5-545681273203';
UPDATE public.tracks SET duration_sec = 2661 WHERE id = '0d290c14-bfb1-551d-a879-7526e01d53b5';
UPDATE public.tracks SET duration_sec = 1381 WHERE id = '3d13551f-63d9-5372-99bc-d10dda13c744';
UPDATE public.tracks SET duration_sec = 1610 WHERE id = '29cbeec0-988d-5bdd-9657-8b38b906cb70';
UPDATE public.tracks SET duration_sec = 4172 WHERE id = '659f97a3-9af3-5cce-9baa-4fac76917d3e';
UPDATE public.tracks SET duration_sec = 819 WHERE id = '44b46c0d-b8bd-5bff-8f8b-311df9b5c6d6';
UPDATE public.tracks SET duration_sec = 407 WHERE id = 'd3e8c105-fa88-5686-b91a-b865fa49e8fa';
UPDATE public.tracks SET duration_sec = 1060 WHERE id = '0db43268-177f-53d1-b17f-5a60bf0e77de';
UPDATE public.tracks SET duration_sec = 1910 WHERE id = '49711e09-2e1e-529b-a499-59e5a944bb1b';
UPDATE public.tracks SET duration_sec = 737 WHERE id = '2acb6193-a715-5768-9bf2-08a6ef749338';
UPDATE public.tracks SET duration_sec = 1692 WHERE id = 'b575df0c-f62f-5972-bbb0-6760bdfb43e6';
UPDATE public.tracks SET duration_sec = 2172 WHERE id = '373e3fbf-e6a8-5ade-a0e2-f2ed315dea2f';
UPDATE public.tracks SET duration_sec = 3199 WHERE id = '4e651d7f-4d95-52a1-a794-e9d78e7c6f46';
UPDATE public.tracks SET duration_sec = 3086 WHERE id = 'dc475117-c617-5e72-9b07-6485ae834034';
UPDATE public.tracks SET duration_sec = 1311 WHERE id = '0ee4ef67-377c-5d69-88e2-677520aaf538';
UPDATE public.tracks SET duration_sec = 4694 WHERE id = 'e7f8b340-d5db-5691-a8a0-53f27f5cbbbe';
UPDATE public.tracks SET duration_sec = 3455 WHERE id = '43fea59d-20c6-52b2-bfc3-54d32c53109c';
UPDATE public.tracks SET duration_sec = 1753 WHERE id = '448a1f40-c0dc-5e1b-b8dc-db43c2fde01a';
UPDATE public.tracks SET duration_sec = 710 WHERE id = 'af916daa-4bb1-501d-a2e7-49125e4ab299';
UPDATE public.tracks SET duration_sec = 1052 WHERE id = '5d12a0ee-179d-59fe-b473-7db4a549869b';
UPDATE public.tracks SET duration_sec = 2492 WHERE id = '2779f3a0-7838-505a-958b-4ac23e879965';
UPDATE public.tracks SET duration_sec = 2036 WHERE id = 'c35526bc-8bc7-5983-a935-22d483c026e2';
UPDATE public.tracks SET duration_sec = 4822 WHERE id = 'de0fb4f9-e819-57e3-8ac4-f2daa5f343a0';
UPDATE public.tracks SET duration_sec = 3811 WHERE id = '54137680-7f8d-5823-9efc-1aaa0d4940a3';
UPDATE public.tracks SET duration_sec = 1856 WHERE id = '75a23959-54a7-5896-8471-abd017b1b9f6';
UPDATE public.tracks SET duration_sec = 4976 WHERE id = 'f98395c2-6eca-56b0-a6b7-6f70bfb5c474';
UPDATE public.tracks SET duration_sec = 1139 WHERE id = '9258b88a-61de-5b35-8832-7fd4681fbf50';
UPDATE public.tracks SET duration_sec = 1625 WHERE id = 'fbb3b3ab-2037-577f-902d-6b84cda981fc';
UPDATE public.tracks SET duration_sec = 3200 WHERE id = '271c0251-42d9-5ba7-a748-4cecadf4a843';
UPDATE public.tracks SET duration_sec = 3503 WHERE id = 'ee8666fe-bbfc-5697-bd13-adda7510a214';
UPDATE public.tracks SET duration_sec = 1874 WHERE id = '76f3735c-81e8-534f-bbbb-705454d06722';
UPDATE public.tracks SET duration_sec = 2441 WHERE id = 'cebbfe86-7203-5579-958b-a455881cef4c';
UPDATE public.tracks SET duration_sec = 2492 WHERE id = 'fe0a6984-0f82-5cfe-8de3-d053bfd0c18b';
UPDATE public.tracks SET duration_sec = 3207 WHERE id = '664ad9b5-0365-5e39-a2b0-c0b861d1e4c3';
UPDATE public.tracks SET duration_sec = 565 WHERE id = '16fe87d9-385f-5b70-bb15-ec710e063be8';
UPDATE public.tracks SET duration_sec = 1237 WHERE id = '9f7c3640-8358-5527-92dd-0737d5b902ad';
UPDATE public.tracks SET duration_sec = 2757 WHERE id = 'ca93ff87-cc8e-55f2-86b7-738e8f17c877';
UPDATE public.tracks SET duration_sec = 655 WHERE id = '4984fb4b-63ae-505b-af53-e58f383fd6f0';
UPDATE public.tracks SET duration_sec = 4694 WHERE id = '80f6dafb-885b-56ff-8036-dd92831991f1';
UPDATE public.tracks SET duration_sec = 3090 WHERE id = '2a405e1f-bd78-55aa-8bc7-e769dc5cd3b2';
UPDATE public.tracks SET duration_sec = 3048 WHERE id = '1b1199e8-4a1a-56b6-9972-8eab19f724af';
UPDATE public.tracks SET duration_sec = 536 WHERE id = 'c60a8daa-af56-545e-b7cd-5ea0caad5240';
UPDATE public.tracks SET duration_sec = 3601 WHERE id = '8dba8785-d2bf-5831-9b02-6e07dc377489';
UPDATE public.tracks SET duration_sec = 659 WHERE id = 'fab4dafa-1e3a-5dfa-a523-b61a4816d5cd';
UPDATE public.tracks SET duration_sec = 1363 WHERE id = 'a291c357-f81b-534c-ac42-f032e40a92a5';
UPDATE public.tracks SET duration_sec = 3058 WHERE id = '325bb235-df5c-5659-a34e-12ac42971e92';
UPDATE public.tracks SET duration_sec = 1796 WHERE id = '2fe07ce9-06a3-5547-aa37-f0e75922bf94';
UPDATE public.tracks SET duration_sec = 1760 WHERE id = '36dc350b-a5e6-57c9-b453-be02c861af3e';
UPDATE public.tracks SET duration_sec = 3290 WHERE id = '6a7f8aa4-f4a2-5b73-ba2f-6e385dd04cba';
UPDATE public.tracks SET duration_sec = 3127 WHERE id = '2213f36e-cd56-5b55-8cbd-b55c196c5744';
UPDATE public.tracks SET duration_sec = 1926 WHERE id = '26209cc2-4310-57cb-88ea-80043c62ff74';
UPDATE public.tracks SET duration_sec = 1533 WHERE id = '7e83b00a-5247-5b18-ac85-9a2d53678020';
UPDATE public.tracks SET duration_sec = 1611 WHERE id = 'fd1273f0-1107-5e16-b344-270cea6e36e4';
UPDATE public.tracks SET duration_sec = 803 WHERE id = 'e81f22ca-f2c0-58e2-992f-e47601b1f9d7';
UPDATE public.tracks SET duration_sec = 478 WHERE id = 'afe52d4c-18c6-578e-af22-b873911e92a2';
UPDATE public.tracks SET duration_sec = 4455 WHERE id = '5e7893e6-22a0-5418-9a27-712122c1f4fe';
UPDATE public.tracks SET duration_sec = 4695 WHERE id = '539e91d1-a62f-5558-82e3-7a7fbe189aa6';
UPDATE public.tracks SET duration_sec = 2943 WHERE id = 'f0ad868c-5b67-580c-a12f-120c692cc715';
UPDATE public.tracks SET duration_sec = 4203 WHERE id = 'f7ad3093-bab1-5ef1-9338-ca02a7d36087';
UPDATE public.tracks SET duration_sec = 1386 WHERE id = '727ac5d1-4993-5b94-b065-5332a49cf19d';
UPDATE public.tracks SET duration_sec = 3186 WHERE id = '76d08007-c12e-5970-a4f5-405cc1f81733';
UPDATE public.tracks SET duration_sec = 3462 WHERE id = '6f422116-2ac8-5a3f-a4bd-94c515034f8d';
UPDATE public.tracks SET duration_sec = 2478 WHERE id = 'f24584f6-041a-5657-ab37-bc78137ed2fc';
UPDATE public.tracks SET duration_sec = 1941 WHERE id = '8507e63f-5175-59c6-a9c5-b999f108a838';
UPDATE public.tracks SET duration_sec = 2349 WHERE id = '83caf3ef-9c98-5cc4-82ca-239b5faa505c';
UPDATE public.tracks SET duration_sec = 1457 WHERE id = '5d20d0ce-ddc7-59a0-87c2-c9e01710f03b';
UPDATE public.tracks SET duration_sec = 1434 WHERE id = '2734a4fa-55a1-5742-81cf-83bf194041eb';
UPDATE public.tracks SET duration_sec = 594 WHERE id = 'f1fccb9f-db89-56b9-bc19-d795bc5389ba';
UPDATE public.tracks SET duration_sec = 1929 WHERE id = '028a5e5c-34f9-5e83-b458-4c79ad151679';
UPDATE public.tracks SET duration_sec = 2304 WHERE id = '063af817-a094-53da-baba-ee88905edb8f';
UPDATE public.tracks SET duration_sec = 243 WHERE id = 'df253177-9878-575c-b822-79590be7544a';
UPDATE public.tracks SET duration_sec = 1917 WHERE id = '0223d3b3-986d-5f31-9e85-0cbfc0a0798d';
UPDATE public.tracks SET duration_sec = 2115 WHERE id = '7b33ab4d-b069-5e83-9856-501778a59288';
UPDATE public.tracks SET duration_sec = 1659 WHERE id = '9e96aba3-6120-56c4-ac97-f3bdd414b004';
UPDATE public.tracks SET duration_sec = 1891 WHERE id = 'aaf522db-b14b-566e-8cfe-30c21c4bbac0';
UPDATE public.tracks SET duration_sec = 1028 WHERE id = '4959cef7-d80c-5b12-b793-f956c775206c';
UPDATE public.tracks SET duration_sec = 1093 WHERE id = '4e50ac09-e712-5396-9bbd-3a97a4ab0aab';
UPDATE public.tracks SET duration_sec = 1840 WHERE id = 'cd92d365-c449-531d-8bf5-ad022aa8c821';
UPDATE public.tracks SET duration_sec = 4603 WHERE id = 'fb4f9b26-e253-5028-b3f3-378bb4b47685';
UPDATE public.tracks SET duration_sec = 445 WHERE id = 'ddeabf48-d322-5561-996e-459061a0f815';
UPDATE public.tracks SET duration_sec = 1530 WHERE id = 'b1780cd1-04e8-53df-9a90-5e7ffbd3d482';
UPDATE public.tracks SET duration_sec = 421 WHERE id = '5028ed5a-0f27-55c5-8015-05d8039a3191';
UPDATE public.tracks SET duration_sec = 890 WHERE id = '7ad1ddfe-1f80-5e37-8cc7-0e27f05849a6';
UPDATE public.tracks SET duration_sec = 4296 WHERE id = '1ea7aef9-a378-5b24-811d-5d4b908bc490';
UPDATE public.tracks SET duration_sec = 1764 WHERE id = '0be7517f-e685-5607-8331-1e9244921751';
UPDATE public.tracks SET duration_sec = 3486 WHERE id = '6582708f-95f3-55df-9a66-b9c7f26c2112';
UPDATE public.tracks SET duration_sec = 1894 WHERE id = 'f47ad1db-c33c-5c24-9a5f-df58a275819b';
UPDATE public.tracks SET duration_sec = 3011 WHERE id = '23b47296-c248-52fe-9565-2e5af991ce45';
UPDATE public.tracks SET duration_sec = 2220 WHERE id = '2e3acae5-d6a3-57b3-863b-4496be6b65aa';
UPDATE public.tracks SET duration_sec = 2274 WHERE id = '428def10-4ae4-5562-ae41-568711355637';
UPDATE public.tracks SET duration_sec = 1465 WHERE id = '65708614-eddf-57ad-845d-0b79d6911a02';
UPDATE public.tracks SET duration_sec = 2106 WHERE id = 'b278bb0f-52cc-5195-8cf2-2d45aa286d8a';
UPDATE public.tracks SET duration_sec = 950 WHERE id = '6ac6dc6e-f1b9-52fc-971c-45de8a2480bb';
UPDATE public.tracks SET duration_sec = 4384 WHERE id = '367c3aa6-9e67-5911-ab42-5408d248ec28';
UPDATE public.tracks SET duration_sec = 1837 WHERE id = '003daa65-2401-545e-8d8e-4d3b416a0d4e';
UPDATE public.tracks SET duration_sec = 4753 WHERE id = '213ee248-ecfe-519e-a21e-70cfa4406bfd';
UPDATE public.tracks SET duration_sec = 3127 WHERE id = '79374555-19c4-5ebd-8d2c-5c1dbe2b941b';
UPDATE public.tracks SET duration_sec = 4625 WHERE id = 'e7c44265-810a-55e9-afc2-1fd17b6c6b1d';
UPDATE public.tracks SET duration_sec = 2922 WHERE id = 'd3cf75e6-6039-5179-8474-7e0f5e0f86e7';
UPDATE public.tracks SET duration_sec = 588 WHERE id = '9a245524-b5d4-5227-83e6-3722ea8271fa';
UPDATE public.tracks SET duration_sec = 1640 WHERE id = 'dd6ad4fe-aac8-5834-bf07-b0c41695bc2f';
UPDATE public.tracks SET duration_sec = 1700 WHERE id = 'e66fec28-9fac-5465-8cbf-dc615313e2e2';
UPDATE public.tracks SET duration_sec = 1786 WHERE id = '7687cf25-8f9f-56dc-93fe-d2e398a894e5';
UPDATE public.tracks SET duration_sec = 1606 WHERE id = '2f6f4a6d-2015-56b3-9d28-6f5388fb8408';
UPDATE public.tracks SET duration_sec = 3000 WHERE id = '78b3924a-233e-5cbe-a81f-74d0303997a2';
UPDATE public.tracks SET duration_sec = 350 WHERE id = '2650973a-c437-56a8-b2a2-aa3d4914ab27';
UPDATE public.tracks SET duration_sec = 4606 WHERE id = 'c2b5a734-e5a1-57a0-b920-e83867069378';
UPDATE public.tracks SET duration_sec = 772 WHERE id = 'a66013d4-deed-5285-b0af-5d816bb81dcc';
UPDATE public.tracks SET duration_sec = 2307 WHERE id = 'c030c138-a8af-562a-92ea-36ac6347c57c';
UPDATE public.tracks SET duration_sec = 2881 WHERE id = '02ffe42d-6141-5927-8191-2f2fb65e879b';
UPDATE public.tracks SET duration_sec = 5498 WHERE id = '51bfc737-370e-5aec-83cf-47be7c74aead';
UPDATE public.tracks SET duration_sec = 2159 WHERE id = '4ba98872-f464-557e-be9a-03ef1289c11d';
UPDATE public.tracks SET duration_sec = 2876 WHERE id = '8b3920bf-f1f0-58cb-8f3d-372f26d603aa';
UPDATE public.tracks SET duration_sec = 1364 WHERE id = '2c934841-e93c-5e14-9c55-c7c968b7d88a';
UPDATE public.tracks SET duration_sec = 3895 WHERE id = '0d642bf9-cc07-555c-b6ad-984b70e5f657';
UPDATE public.tracks SET duration_sec = 3533 WHERE id = '927fe78e-79e3-5593-96b5-868473c05899';
UPDATE public.tracks SET duration_sec = 1937 WHERE id = '387b764c-14e3-5adb-878f-2758de3a9f80';
UPDATE public.tracks SET duration_sec = 722 WHERE id = '8d743cab-668e-5cc2-beef-58b0133c67ad';
UPDATE public.tracks SET duration_sec = 522 WHERE id = 'e24cc66b-4189-5e79-9fd3-7332dcdf47bd';
UPDATE public.tracks SET duration_sec = 2147 WHERE id = 'c4767f19-2ac0-5580-aacf-77d1757996a0';
UPDATE public.tracks SET duration_sec = 2791 WHERE id = '28429e66-6e09-555f-bc50-0926938f16ab';
UPDATE public.tracks SET duration_sec = 6916 WHERE id = 'f277177a-80ba-5e24-b738-f73ce8e2ab14';
UPDATE public.tracks SET duration_sec = 3115 WHERE id = '962492ab-620d-5b25-94ac-1053ea2559f9';
UPDATE public.tracks SET duration_sec = 328 WHERE id = 'a34aa401-96ed-587b-bce2-e6d3b951f852';
UPDATE public.tracks SET duration_sec = 2386 WHERE id = '74aa4bd3-82f2-5da5-8577-04310024178c';
UPDATE public.tracks SET duration_sec = 1926 WHERE id = 'e3fecdbd-e559-5d2b-8e42-f2e38871d286';
UPDATE public.tracks SET duration_sec = 2312 WHERE id = 'd7c650d5-7992-5070-aac9-702391e30024';
UPDATE public.tracks SET duration_sec = 1707 WHERE id = '81d283ce-f7b9-51c5-ab4d-45f68f44111a';
UPDATE public.tracks SET duration_sec = 1805 WHERE id = '2b113426-ff94-5da0-b3db-8c85c6bae042';
UPDATE public.tracks SET duration_sec = 2531 WHERE id = 'c2c8dacb-b3ef-4fee-a0e4-8a74de3f5054';
UPDATE public.tracks SET duration_sec = 1730 WHERE id = '609859f1-4080-4476-b9a9-2ae67e4f747f';
UPDATE public.tracks SET duration_sec = 2356 WHERE id = 'c62b8003-bbb1-4adf-88cc-b1ea198c9d06';
UPDATE public.tracks SET duration_sec = 4420 WHERE id = 'ed77d1e6-75a5-45b9-9e8e-784ff2ff15e6';
UPDATE public.tracks SET duration_sec = 4225 WHERE id = 'caf3a36e-e93e-408e-a614-5846f5f9f995';
UPDATE public.tracks SET duration_sec = 5265 WHERE id = 'a6be8d0f-5acf-45f7-a423-fe24248a9a70';
UPDATE public.tracks SET duration_sec = 4038 WHERE id = '2a654ee6-6588-47eb-a96d-8ff1c12e587b';
UPDATE public.tracks SET duration_sec = 3447 WHERE id = '92ea85b1-f13d-49cf-903d-e68e0b281909';
UPDATE public.tracks SET duration_sec = 7928 WHERE id = 'f9aadc80-7f4b-4478-8789-849f0211a411';
UPDATE public.tracks SET duration_sec = 4880 WHERE id = '58664b85-9c91-4290-bb19-bd7fcd43e8b8';
UPDATE public.tracks SET duration_sec = 52 WHERE id = '9b8db1c6-1089-44d7-893c-c307ecebee3d';
UPDATE public.tracks SET duration_sec = 38 WHERE id = '6e33f31b-e685-431b-b725-65b79b64f489';
UPDATE public.tracks SET duration_sec = 28 WHERE id = '67501645-adc8-45f8-827d-d023a186e994';
UPDATE public.tracks SET duration_sec = 32 WHERE id = '695f73c4-4f5a-44f7-940e-4e3d126b8023';
UPDATE public.tracks SET duration_sec = 30 WHERE id = '49d8bd4a-9dea-40f9-8f6b-13214b1929f0';
UPDATE public.tracks SET duration_sec = 17 WHERE id = 'bd3d04c1-5ff5-4f17-a04a-b36484735b86';
UPDATE public.tracks SET duration_sec = 26 WHERE id = '8a5fd5d6-8505-4be7-877d-d9042fcf3dbe';
UPDATE public.tracks SET duration_sec = 28 WHERE id = '7a679d4c-ae78-4db7-850e-a23782739ad1';
UPDATE public.tracks SET duration_sec = 36 WHERE id = '94c0e0a4-70ee-47e5-9da1-0de2c7e697ea';
UPDATE public.tracks SET duration_sec = 18 WHERE id = '7c66a251-31bd-43fc-b8c9-2417c766ef99';
UPDATE public.tracks SET duration_sec = 32 WHERE id = '99677a09-49a1-492d-80c2-3ee70b5cc5c4';
UPDATE public.tracks SET duration_sec = 36 WHERE id = 'd60a4970-a558-498c-a7f7-cc11dc34bbca';
UPDATE public.tracks SET duration_sec = 40 WHERE id = '9aa7884e-e6cf-4784-b76c-a2ea61c528bd';
UPDATE public.tracks SET duration_sec = 45 WHERE id = 'a7fa431f-0e56-474e-95a7-64b83d72e194';
UPDATE public.tracks SET duration_sec = 22 WHERE id = '94eaca69-ab60-4dec-95a9-16c0f2204ac5';
UPDATE public.tracks SET duration_sec = 43 WHERE id = 'c20095e2-dff1-46c4-9450-c4968f4d15bc';
UPDATE public.tracks SET duration_sec = 51 WHERE id = '99fff5f4-f538-4ec9-b966-3d06fca5fc40';
UPDATE public.tracks SET duration_sec = 105 WHERE id = '11940565-568e-4ff8-9fbf-cf9e7b6f8d91';
UPDATE public.tracks SET duration_sec = 45 WHERE id = '531f80d2-14e2-435b-923a-033a4b83522d';
UPDATE public.tracks SET duration_sec = 35 WHERE id = 'fa37909a-f623-4f2f-bc5f-0b81c9548d36';
UPDATE public.tracks SET duration_sec = 80 WHERE id = 'd68e6bed-aad6-43b8-8d97-677cddaf1f46';
UPDATE public.tracks SET duration_sec = 43 WHERE id = '328ede56-0293-4485-8fe2-a049218da036';
UPDATE public.tracks SET duration_sec = 31 WHERE id = 'a707003f-ed0b-4d54-8846-99a8f7a7f4f3';
UPDATE public.tracks SET duration_sec = 50 WHERE id = '788f9a33-ef29-4a1f-87a0-dca3affc1f7e';
UPDATE public.tracks SET duration_sec = 86 WHERE id = '87d8a96c-ed01-4cba-a44a-afc104bfd943';
UPDATE public.tracks SET duration_sec = 81 WHERE id = '88f0528d-fed5-4006-a94e-cb5c1a342f4b';
UPDATE public.tracks SET duration_sec = 111 WHERE id = 'c6ec45fb-1073-4ae5-84e1-749040fa326b';
UPDATE public.tracks SET duration_sec = 88 WHERE id = '14049f85-b362-46da-8a23-3818e6e1d0ff';
UPDATE public.tracks SET duration_sec = 83 WHERE id = '5419d0ab-761e-401b-bf5a-c8796d7a208c';
UPDATE public.tracks SET duration_sec = 80 WHERE id = '06737fd1-7c19-4307-a0cd-d38d538251d3';
UPDATE public.tracks SET duration_sec = 185 WHERE id = 'e63edd74-ab4b-4e0a-b18d-f8891b64d30f';
UPDATE public.tracks SET duration_sec = 176 WHERE id = '1480ae68-407e-48e1-aa9b-b2869c76221a';
UPDATE public.tracks SET duration_sec = 163 WHERE id = '2e3392df-d2fc-497e-92bb-c357ac09ec32';
UPDATE public.tracks SET duration_sec = 218 WHERE id = '07bd49e3-1bbb-45d6-b58f-a639bc8baaa6';
UPDATE public.tracks SET duration_sec = 127 WHERE id = 'a7a863d2-24d8-445e-9355-3fe5091c8299';
UPDATE public.tracks SET duration_sec = 112 WHERE id = '774250c7-ad87-40b9-acde-048aae16ef5a';
UPDATE public.tracks SET duration_sec = 179 WHERE id = 'e9b6b16b-6ac1-4211-a010-0ceb228ba3e2';
UPDATE public.tracks SET duration_sec = 214 WHERE id = '5cc78ff6-6e7e-4330-9b2e-f742c63d2b97';
UPDATE public.tracks SET duration_sec = 252 WHERE id = 'ef825523-8be1-42dc-9b4b-efd7666e5974';
UPDATE public.tracks SET duration_sec = 270 WHERE id = 'a8f11b12-a455-4643-a33c-a7daa78f070b';
UPDATE public.tracks SET duration_sec = 327 WHERE id = '32ae6ffe-e59b-439d-8ded-cd0a701f9c48';
UPDATE public.tracks SET duration_sec = 193 WHERE id = 'dc65dd01-8623-45ba-b6c9-667478b8cc50';
UPDATE public.tracks SET duration_sec = 377 WHERE id = 'e3fbad02-026a-4861-a509-0cbf2b120f65';
UPDATE public.tracks SET duration_sec = 294 WHERE id = 'ecad57eb-b609-4f3c-9620-e9fc50eb9be4';
UPDATE public.tracks SET duration_sec = 367 WHERE id = 'ac432d9e-0a5b-43b2-957a-2949dc55bd54';
UPDATE public.tracks SET duration_sec = 305 WHERE id = '9afc99e9-6661-42ef-8f18-e361c607f12a';
UPDATE public.tracks SET duration_sec = 262 WHERE id = '49c701d3-3f4b-4cbc-9034-e1d86a97cba6';
UPDATE public.tracks SET duration_sec = 377 WHERE id = '3c0b17ce-5897-422d-9912-af15875742bd';
UPDATE public.tracks SET duration_sec = 310 WHERE id = '02b9ecd3-f744-472d-bf66-1f4e5a11a50d';
UPDATE public.tracks SET duration_sec = 358 WHERE id = '0eed8bc4-8ef5-4bdd-b3fa-475aa04ff620';
UPDATE public.tracks SET duration_sec = 354 WHERE id = '7c3e9433-f533-40d6-9f36-97dc41dbf5e5';
UPDATE public.tracks SET duration_sec = 314 WHERE id = 'd1fc7325-d0a5-424f-8421-4c10911677ab';
UPDATE public.tracks SET duration_sec = 234 WHERE id = '4e8284a5-5408-42bf-8044-3e03ec7b0ee8';
UPDATE public.tracks SET duration_sec = 205 WHERE id = 'ae9891d0-0967-4712-aae5-14da2c860fac';
UPDATE public.tracks SET duration_sec = 290 WHERE id = '32a4ae32-7d37-4319-ae94-623766c2ea3d';
UPDATE public.tracks SET duration_sec = 1073 WHERE id = 'b0fb5872-cc8a-4474-8068-1bf0c71c4050';
UPDATE public.tracks SET duration_sec = 968 WHERE id = 'c175cbb1-bdec-4bff-bc5c-ad018c9f8729';
UPDATE public.tracks SET duration_sec = 1550 WHERE id = '2e522517-3862-4533-83ad-61403a4c280c';
UPDATE public.tracks SET duration_sec = 1564 WHERE id = '6fe0e69d-134d-447d-a299-b2e93401cdba';
UPDATE public.tracks SET duration_sec = 1263 WHERE id = 'd1332775-64c9-43b8-91c0-9298a12cd2fe';
UPDATE public.tracks SET duration_sec = 964 WHERE id = '57d8bf38-30af-4545-8025-7d7a69c0c4b3';
UPDATE public.tracks SET duration_sec = 929 WHERE id = 'd61cdbac-ac84-47fa-b423-990709b02ac1';
UPDATE public.tracks SET duration_sec = 996 WHERE id = 'ac4564bf-66db-4640-a7df-674e02e28496';
UPDATE public.tracks SET duration_sec = 1099 WHERE id = '85216795-d5e4-4406-b790-67e9b5035fa1';
UPDATE public.tracks SET duration_sec = 1639 WHERE id = '4d510e29-88a8-48df-b650-12dd90f3976e';
UPDATE public.tracks SET duration_sec = 490 WHERE id = '9c8b5fe4-30a8-4524-aac5-21308fd79c5f';
UPDATE public.tracks SET duration_sec = 692 WHERE id = '79e51eeb-c67c-4338-88b8-7274b60dd6e4';
UPDATE public.tracks SET duration_sec = 1002 WHERE id = '8863ec04-261d-47f7-87a8-283b87613279';
UPDATE public.tracks SET duration_sec = 1231 WHERE id = 'ef232718-3c31-447c-8e15-55f119662499';
UPDATE public.tracks SET duration_sec = 1472 WHERE id = '009f9c75-4ee4-4f9a-bf66-598ac2eb2176';
UPDATE public.tracks SET duration_sec = 1813 WHERE id = 'fdc9904e-4e43-4cf5-a2e6-b228a235dd34';
UPDATE public.tracks SET duration_sec = 1752 WHERE id = 'b2f5b156-7098-41e7-88cf-a5717d26c4f7';
UPDATE public.tracks SET duration_sec = 1097 WHERE id = '7c0ca566-46a2-4c0d-929f-a159f2d8cb56';
UPDATE public.tracks SET duration_sec = 37 WHERE id = 'e762f9e7-8f86-48cf-b010-06f0b5526734';
UPDATE public.tracks SET duration_sec = 32 WHERE id = '2f4cee37-a262-4829-8466-7aeb4371056e';
UPDATE public.tracks SET duration_sec = 1720 WHERE id = '9c5890ed-354c-46b3-8201-fd4667e4bd0c';
UPDATE public.tracks SET duration_sec = 95 WHERE id = '184e1259-f633-4530-9831-ea03186df626';
UPDATE public.tracks SET duration_sec = 45 WHERE id = 'f7098434-752e-4646-9264-7fd54d437548';
UPDATE public.tracks SET duration_sec = 22 WHERE id = '4758668a-5fa1-41cd-88cb-4e6c1257ee75';
UPDATE public.tracks SET duration_sec = 40 WHERE id = 'b86bd906-ffff-4d18-90a4-83f3c7016f50';
UPDATE public.tracks SET duration_sec = 31 WHERE id = 'a2a6307d-e4c1-4f6d-a369-42868fe3322e';
UPDATE public.tracks SET duration_sec = 33 WHERE id = 'a33883c8-f9f9-41da-b002-d54d41545486';
UPDATE public.tracks SET duration_sec = 58 WHERE id = '00bf8759-f722-4e0d-9f15-7bf6719ca15f';
UPDATE public.tracks SET duration_sec = 25 WHERE id = '0a528e49-57ef-473b-aedc-6868d05efbbe';
UPDATE public.tracks SET duration_sec = 58 WHERE id = 'bb6e164b-f569-462f-9cc2-af34dc33e400';
UPDATE public.tracks SET duration_sec = 51 WHERE id = '2aed8c85-550e-4841-b7db-2a09bda9aed9';
UPDATE public.tracks SET duration_sec = 60 WHERE id = 'f326fdf2-dd31-4fd1-9f41-ffc65d6c50fc';
UPDATE public.tracks SET duration_sec = 17 WHERE id = '020677d9-2af6-4aa3-896c-ce1ddd3cad33';
UPDATE public.tracks SET duration_sec = 1535 WHERE id = '4ecefab2-97b3-4778-9275-3e9ee94b0aa6';
UPDATE public.tracks SET duration_sec = 1844 WHERE id = '78ba220b-81b8-47a6-9bca-6a44acb53c98';
UPDATE public.tracks SET duration_sec = 1768 WHERE id = '46f3166c-3e43-4717-b7fb-4c222e16da72';
UPDATE public.tracks SET duration_sec = 1876 WHERE id = '46d2e3e2-2410-40fd-b5b1-c7ed73ec7eb0';
UPDATE public.tracks SET duration_sec = 1386 WHERE id = '527901fa-bed3-4fdd-9318-72f1e0de8a2f';
UPDATE public.tracks SET duration_sec = 2131 WHERE id = 'b918b4be-7ceb-481d-aa64-e7f83a938e57';
UPDATE public.tracks SET duration_sec = 2160 WHERE id = '93913680-8949-4300-8950-79b52db90306';
UPDATE public.tracks SET duration_sec = 969 WHERE id = 'd0273001-4b04-4f1d-a125-84c34f14f015';
UPDATE public.tracks SET duration_sec = 2590 WHERE id = 'ccabcf4b-50fe-4fe6-8b76-1e88481e5a89';
UPDATE public.tracks SET duration_sec = 1226 WHERE id = '1ded9980-b420-4995-82f5-d1509e0da83c';
UPDATE public.tracks SET duration_sec = 1193 WHERE id = '3a2540d9-1464-4c6c-9a0b-e70065039ba1';
UPDATE public.tracks SET duration_sec = 2557 WHERE id = '74bf4b14-a551-4f0e-9754-3d413ad18b68';
UPDATE public.tracks SET duration_sec = 30 WHERE id = '6b42416f-ab81-4d21-bf24-dbb73ea7efdd';
UPDATE public.tracks SET duration_sec = 40 WHERE id = '3d5fc57d-edbf-4552-927c-ccbf37986a9c';
UPDATE public.tracks SET duration_sec = 31 WHERE id = '03a8220a-d644-479a-801e-1042197bbd61';
UPDATE public.tracks SET duration_sec = 42 WHERE id = 'b118001e-5e11-4b3f-9c5c-3b999bf9dad2';
UPDATE public.tracks SET duration_sec = 21 WHERE id = '8ae6beb1-0486-4e2b-bac7-8190b12c545c';
UPDATE public.tracks SET duration_sec = 37 WHERE id = 'ef94c56d-3fa7-469f-bf4e-540cc5400a2a';
UPDATE public.tracks SET duration_sec = 47 WHERE id = '58c52298-2870-42ac-8926-b49463e4d7a4';
UPDATE public.tracks SET duration_sec = 44 WHERE id = '4ffef9d1-8326-4975-a9a5-b0247522ec5b';
UPDATE public.tracks SET duration_sec = 48 WHERE id = '9e0d794c-6f14-4277-8554-db7069b76e81';
UPDATE public.tracks SET duration_sec = 389 WHERE id = 'f585c136-ddaa-42f3-a197-a42f31d43f3e';
UPDATE public.tracks SET duration_sec = 693 WHERE id = '84df34e0-63d6-4155-8699-bc09faa656a3';
UPDATE public.tracks SET duration_sec = 646 WHERE id = 'a4d147f4-d625-4ec9-9595-c9bd27b7b595';
UPDATE public.tracks SET duration_sec = 638 WHERE id = '56c19caf-97b7-499d-b91c-ef66cadb17ef';
UPDATE public.tracks SET duration_sec = 730 WHERE id = '3e50311b-b107-4dfd-949d-aedfa50fbe8f';
UPDATE public.tracks SET duration_sec = 452 WHERE id = 'd7c00e2c-9deb-420d-b0ac-8f4a36e0c0b9';
UPDATE public.tracks SET duration_sec = 1323 WHERE id = '4f33f696-27a5-4ea6-b453-b021e56cd8f0';
UPDATE public.tracks SET duration_sec = 980 WHERE id = 'd02dbdf2-b455-414e-a25b-5a03d1929d1b';
UPDATE public.tracks SET duration_sec = 1460 WHERE id = '9c351bac-80b0-43cc-b8d1-bda06ddca3cc';
UPDATE public.tracks SET duration_sec = 1346 WHERE id = 'e302c1fe-51bd-4f02-80de-8f4e34d2b018';
UPDATE public.tracks SET duration_sec = 1392 WHERE id = 'd0d631ed-f6dc-4b48-a60a-ce1a46b3780d';
UPDATE public.tracks SET duration_sec = 1124 WHERE id = '90a26886-21a0-4686-8883-dcd8e5c38e7e';
UPDATE public.tracks SET duration_sec = 1777 WHERE id = 'a0ce20f8-9894-4f95-9f00-64a4951687bf';
UPDATE public.tracks SET duration_sec = 1804 WHERE id = 'd4456122-5bb8-4d29-a6c9-b612ff9cf7bc';
UPDATE public.tracks SET duration_sec = 2335 WHERE id = 'df647d4d-d4f3-4bd0-acf0-352c15138ed8';
UPDATE public.tracks SET duration_sec = 408 WHERE id = '98398891-62cc-4805-85c5-155516c5be8f';
UPDATE public.tracks SET duration_sec = 850 WHERE id = '8b899f52-c57a-4a2c-85f3-3e84c0c2a4da';
UPDATE public.tracks SET duration_sec = 1035 WHERE id = '3362a733-0994-404e-87cc-2a230d8d578b';
UPDATE public.tracks SET duration_sec = 1118 WHERE id = '452ee224-add4-49b2-90bc-3886d403ec7f';
UPDATE public.tracks SET duration_sec = 2174 WHERE id = 'f1bf685e-85cf-467e-90b1-38482da144fe';

COMMIT;
