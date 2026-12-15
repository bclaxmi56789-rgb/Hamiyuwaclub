-- Migration 0055: Convert existing legacy People Master / Tole Master / Receipt / Attendance toles
-- into the 32 official Birendranagar-10 Tol Bikas Sanstha names (normalizing Municipality to
-- 'वीरेन्द्रनगर नगरपालिका', District to 'सुर्खेत', and Ward to '10' safely without card/receipt collisions).

CREATE OR REPLACE FUNCTION public.resolve_ward10_tole(raw_tole text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  cleaned text := trim(coalesce(raw_tole, ''));
  norm text;
  nep_norm text;
BEGIN
  IF cleaned = '' THEN
    RETURN NULL;
  END IF;

  norm := lower(regexp_replace(cleaned, '\s+', ' ', 'g'));

  CASE norm
    WHEN 'budbudi' THEN RETURN 'बुदबुदी टोल बिकास संस्था';
    WHEN 'ekatanagar' THEN RETURN 'एकता नगर टोल बिकास संस्था';
    WHEN 'ekta nagar' THEN RETURN 'एकता नगर टोल बिकास संस्था';
    WHEN 'shantinagar' THEN RETURN 'शान्तीनगर टोल बिकास संस्था';
    WHEN 'chandranagar' THEN RETURN 'चन्द्रनगर टोल बिकास संस्था';
    WHEN 'bulbule tol' THEN RETURN 'बुलबुले टोल बिकास संस्था';
    WHEN 'bulbule tole' THEN RETURN 'बुलबुले टोल बिकास संस्था';
    WHEN 'bulbule' THEN RETURN 'बुलबुले टोल बिकास संस्था';
    WHEN 'mildada' THEN RETURN 'बुलबुले मिलडाँडा टोल बिकास संस्था';
    WHEN 'shiba nagar tole' THEN RETURN 'शिबनगर टोल बिकास संस्था';
    WHEN 'shiba nagar' THEN RETURN 'शिबनगर टोल बिकास संस्था';
    WHEN 'shibanagar' THEN RETURN 'शिबनगर टोल बिकास संस्था';
    WHEN 'shiva nagar tole' THEN RETURN 'शिबनगर टोल बिकास संस्था';
    WHEN 'shivanagar' THEN RETURN 'शिबनगर टोल बिकास संस्था';
    WHEN 'krishnanagar' THEN RETURN 'कृष्णनगर टोल बिकास संस्था';
    WHEN 'panchakoshi' THEN RETURN 'पन्चकोशी टोल बिकास संस्था';
    WHEN 'buspark' THEN RETURN 'पन्चकोशी टोल बिकास संस्था';
    WHEN 'bus park' THEN RETURN 'पन्चकोशी टोल बिकास संस्था';
    WHEN 'baudhik tole' THEN RETURN 'बौद्धिक टोल बिकास संस्था';
    WHEN 'baudhik tol' THEN RETURN 'बौद्धिक टोल बिकास संस्था';
    WHEN 'deep nagar' THEN RETURN 'दिपनगर टोल बिकास संस्था';
    WHEN 'deepnagar' THEN RETURN 'दिपनगर टोल बिकास संस्था';
    WHEN 'airport chowk' THEN RETURN 'दिपनगर टोल बिकास संस्था';
    WHEN 'khajura' THEN RETURN 'दिपनगर टोल बिकास संस्था';
    WHEN 'sitalnagar' THEN RETURN 'शितलनगर टोल बिकास संस्था';
    WHEN 'pashupatinagar' THEN RETURN 'पशुपतिनगर टोल बिकास संस्था';
    WHEN 'belghari' THEN RETURN 'बेलघारी टोल बिकास संस्था';
    WHEN 'padampur' THEN RETURN 'तल्लोपदमपुर टोल बिकास संस्था';
    WHEN 'tallo padampur' THEN RETURN 'तल्लोपदमपुर टोल बिकास संस्था';
    WHEN 'tallopadampur' THEN RETURN 'तल्लोपदमपुर टोल बिकास संस्था';
    WHEN 'ghusra' THEN RETURN 'एकिकृत घुस्रा टोल बिकास संस्था';
    WHEN 'gusura' THEN RETURN 'एकिकृत घुस्रा टोल बिकास संस्था';
    WHEN 'manakapur' THEN RETURN 'मनिकापुर टोल बिकास संस्था';
    WHEN 'manikapur' THEN RETURN 'मनिकापुर टोल बिकास संस्था';
    ELSE
      NULL;
  END CASE;

  nep_norm := regexp_replace(cleaned, '\s+', ' ', 'g');
  nep_norm := regexp_replace(nep_norm, 'विकास', 'बिकास', 'g');
  nep_norm := regexp_replace(nep_norm, 'सस्था$', 'संस्था');
  IF nep_norm IN ('पशपतिनगर टोल बिकास संस्था') THEN
    RETURN 'पशुपतिनगर टोल बिकास संस्था';
  END IF;
  IF nep_norm IN (
    'पन्चकोषी टोल बिकास संस्था',
    'पञ्चकोशी टोल बिकास संस्था',
    'पञ्चकोषी टोल बिकास संस्था'
  ) THEN
    RETURN 'पन्चकोशी टोल बिकास संस्था';
  END IF;

  IF nep_norm IN (
    'पन्चकोशी टोल बिकास संस्था',
    'बौद्धिक टोल बिकास संस्था',
    'बुलबुले मिलडाँडा टोल बिकास संस्था',
    'एकता नगर टोल बिकास संस्था',
    'शिबनगर टोल बिकास संस्था',
    'शितलनगर टोल बिकास संस्था',
    'कृष्णनगर टोल बिकास संस्था',
    'शान्तीनगर टोल बिकास संस्था',
    'चन्द्रनगर टोल बिकास संस्था',
    'बुदबुदी टोल बिकास संस्था',
    'बुलबुले टोल बिकास संस्था',
    'दिपनगर टोल बिकास संस्था',
    'पशुपतिनगर टोल बिकास संस्था',
    'लालीगुरास टोल बिकास संस्था',
    'काकेबिहार टोल बिकास संस्था',
    'तल्लोपदमपुर टोल बिकास संस्था',
    'बेलघारी टोल बिकास संस्था',
    'गणेशपुर टोल बिकास संस्था',
    'गंगामाला टोल बिकास संस्था',
    'देउती बज्यै टोल बिकास संस्था',
    'नयाँगाउ टोल बिकास संस्था',
    'एकिकृत घुस्रा टोल बिकास संस्था',
    'मनिकापुर टोल बिकास संस्था',
    'मनकामना मनिकापुर टोल बिकास संस्था',
    'रहरपुर टोल बिकास संस्था',
    'नयाँघुस्रा टोल बिकास संस्था',
    'श्रजनशिल टोल बिकास संस्था',
    'शान्तिबिकास टोल बिकास संस्था',
    'समाबेसी टोल बिकास संस्था',
    'सुन्दरटोल बिकास संस्था',
    'नमुना बामेखोला टोल बिकास संस्था',
    'सानोसुर्खेत टोल बिकास संस्था'
  ) THEN
    RETURN nep_norm;
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public._convert_legacy_toles_for_owner(uid uuid, dry_run boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec RECORD;
  target_tole text;
  next_ward text;
  has_receipts boolean;
  card_exists boolean;
  claimed_cards text[] := ARRAY[]::text[];
  customers_updated integer := 0;
  moved_to_ward10 integer := 0;
  kept_card_collision integer := 0;
  kept_has_receipts integer := 0;
  receipts_updated integer := 0;
  toles_cleaned integer := 0;
  attendance_updated integer := 0;
  breakdown jsonb;
  prev_row RECORD;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Owner ID required';
  END IF;

  -- Preload cards already assigned to Ward 10 for collision detection
  SELECT COALESCE(array_agg(card), ARRAY[]::text[])
  INTO claimed_cards
  FROM public.customer_master
  WHERE owner_id = uid AND ward = '10' AND coalesce(trim(card), '') <> '';

  -- 1. Collect per-legacy summary before mutations so dry-run and apply match
  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb)
  INTO breakdown
  FROM (
    SELECT
      c.from_tole AS "fromTole",
      c.to_tole AS "toTole",
      COUNT(*)::int AS "customerCount"
    FROM (
      SELECT
        trim(tole) AS from_tole,
        public.resolve_ward10_tole(tole) AS to_tole,
        ward,
        municipality,
        district
      FROM public.customer_master
      WHERE owner_id = uid AND public.resolve_ward10_tole(tole) IS NOT NULL
    ) c
    WHERE c.from_tole <> c.to_tole
       OR coalesce(trim(c.ward), '') <> '10'
       OR coalesce(trim(c.municipality), '') <> 'वीरेन्द्रनगर नगरपालिका'
       OR coalesce(trim(c.district), '') <> 'सुर्खेत'
    GROUP BY c.from_tole, c.to_tole
    ORDER BY c.from_tole
  ) s;

  -- 2. Inspect and convert customer_master rows safely
  FOR rec IN
    SELECT id, ward, card, trim(tole) AS from_tole, coalesce(trim(municipality), '') AS from_muni, coalesce(trim(district), '') AS from_dist
    FROM public.customer_master
    WHERE owner_id = uid AND public.resolve_ward10_tole(tole) IS NOT NULL
    ORDER BY CASE WHEN ward = '10' THEN 0 ELSE 1 END, card, id
  LOOP
    target_tole := public.resolve_ward10_tole(rec.from_tole);
    next_ward := rec.ward;

    IF rec.ward <> '10' THEN
      SELECT EXISTS (
        SELECT 1 FROM public.ward_receipts r
        WHERE r.owner_id = uid AND r.ward = rec.ward AND r.card = rec.card
      ) OR EXISTS (
        SELECT 1 FROM public.receipt_month_payments m
        WHERE m.owner_id = uid AND m.ward = rec.ward AND m.card = rec.card
      ) INTO has_receipts;

      card_exists := coalesce(trim(rec.card), '') <> '' AND (rec.card = ANY(claimed_cards));

      IF has_receipts THEN
        next_ward := rec.ward;
        IF rec.from_tole <> target_tole OR rec.from_muni <> 'वीरेन्द्रनगर नगरपालिका' OR rec.from_dist <> 'सुर्खेत' THEN
          kept_has_receipts := kept_has_receipts + 1;
        END IF;
      ELSIF card_exists THEN
        next_ward := rec.ward;
        IF rec.from_tole <> target_tole OR rec.from_muni <> 'वीरेन्द्रनगर नगरपालिका' OR rec.from_dist <> 'सुर्खेत' THEN
          kept_card_collision := kept_card_collision + 1;
        END IF;
      ELSE
        next_ward := '10';
        IF coalesce(trim(rec.card), '') <> '' THEN
          claimed_cards := array_append(claimed_cards, rec.card);
        END IF;
        moved_to_ward10 := moved_to_ward10 + 1;
      END IF;
    END IF;

    IF rec.from_tole <> target_tole
       OR rec.ward <> next_ward
       OR rec.from_muni <> 'वीरेन्द्रनगर नगरपालिका'
       OR rec.from_dist <> 'सुर्खेत' THEN
      customers_updated := customers_updated + 1;
      IF NOT dry_run THEN
        UPDATE public.customer_master
        SET tole = target_tole,
            ward = next_ward,
            municipality = 'वीरेन्द्रनगर नगरपालिका',
            district = 'सुर्खेत'
        WHERE id = rec.id;

        IF next_ward <> rec.ward AND coalesce(trim(rec.card), '') <> '' THEN
          UPDATE public.trip_log
          SET ward = next_ward
          WHERE owner_id = uid AND ward = rec.ward AND card = rec.card;

          UPDATE public.customer_master
          SET ghardhani_ref = next_ward || ':' || rec.card
          WHERE owner_id = uid AND ghardhani_ref = rec.ward || ':' || rec.card;
        END IF;
      END IF;
    END IF;
  END LOOP;

  -- 3. Update ward_receipts.payload->>'tole' cleanly (preserves issued ward, no, ref & month links)
  IF dry_run THEN
    SELECT COUNT(*)::int INTO receipts_updated
    FROM public.ward_receipts
    WHERE owner_id = uid
      AND public.resolve_ward10_tole(payload->>'tole') IS NOT NULL
      AND trim(coalesce(payload->>'tole', '')) <> public.resolve_ward10_tole(payload->>'tole');
  ELSE
    WITH upd_rcpt AS (
      UPDATE public.ward_receipts
      SET payload = jsonb_set(
        payload,
        '{tole}',
        to_jsonb(public.resolve_ward10_tole(payload->>'tole'))
      )
      WHERE owner_id = uid
        AND public.resolve_ward10_tole(payload->>'tole') IS NOT NULL
        AND trim(coalesce(payload->>'tole', '')) <> public.resolve_ward10_tole(payload->>'tole')
      RETURNING id
    )
    SELECT COUNT(*)::int INTO receipts_updated FROM upd_rcpt;
  END IF;

  -- 4. Update attendance_logs.tole_visited if table exists
  IF to_regclass('public.attendance_logs') IS NOT NULL THEN
    IF dry_run THEN
      SELECT COUNT(*)::int INTO attendance_updated
      FROM public.attendance_logs
      WHERE owner_id = uid
        AND public.resolve_ward10_tole(tole_visited) IS NOT NULL
        AND trim(coalesce(tole_visited, '')) <> public.resolve_ward10_tole(tole_visited);
    ELSE
      WITH upd_att AS (
        UPDATE public.attendance_logs
        SET tole_visited = public.resolve_ward10_tole(tole_visited)
        WHERE owner_id = uid
          AND public.resolve_ward10_tole(tole_visited) IS NOT NULL
          AND trim(coalesce(tole_visited, '')) <> public.resolve_ward10_tole(tole_visited)
        RETURNING id
      )
      SELECT COUNT(*)::int INTO attendance_updated FROM upd_att;
    END IF;
  END IF;

  -- 5. Clean & merge legacy / spelling-variant tole_master rows into canonical Ward 10 rows
  IF to_regclass('public.tole_master') IS NOT NULL THEN
    SELECT COUNT(*)::int INTO toles_cleaned
    FROM public.tole_master
    WHERE owner_id = uid
      AND public.resolve_ward10_tole(tole) IS NOT NULL
      AND (
        trim(tole) <> public.resolve_ward10_tole(tole)
        OR trim(ward) <> '10'
        OR trim(municipality) <> 'वीरेन्द्रनगर नगरपालिका'
        OR trim(district) <> 'सुर्खेत'
      );

    IF NOT dry_run AND toles_cleaned > 0 THEN
      FOR prev_row IN
        SELECT *
        FROM public.tole_master
        WHERE owner_id = uid
          AND public.resolve_ward10_tole(tole) IS NOT NULL
          AND (
            trim(tole) <> public.resolve_ward10_tole(tole)
            OR trim(ward) <> '10'
            OR trim(municipality) <> 'वीरेन्द्रनगर नगरपालिका'
            OR trim(district) <> 'सुर्खेत'
          )
      LOOP
        target_tole := public.resolve_ward10_tole(prev_row.tole);
        INSERT INTO public.tole_master (
          owner_id, district, municipality, ward, tole,
          chairperson, phone, latitude, longitude, landmark, remarks, is_active, updated_at
        )
        VALUES (
          uid, 'सुर्खेत', 'वीरेन्द्रनगर नगरपालिका', '10', target_tole,
          coalesce(prev_row.chairperson, ''), coalesce(prev_row.phone, ''),
          prev_row.latitude, prev_row.longitude,
          coalesce(prev_row.landmark, ''), coalesce(prev_row.remarks, ''),
          true, now()
        )
        ON CONFLICT (owner_id, district, municipality, ward, tole) DO UPDATE SET
          chairperson = COALESCE(NULLIF(public.tole_master.chairperson, ''), EXCLUDED.chairperson),
          phone = COALESCE(NULLIF(public.tole_master.phone, ''), EXCLUDED.phone),
          latitude = COALESCE(public.tole_master.latitude, EXCLUDED.latitude),
          longitude = COALESCE(public.tole_master.longitude, EXCLUDED.longitude),
          landmark = COALESCE(NULLIF(public.tole_master.landmark, ''), EXCLUDED.landmark),
          remarks = COALESCE(NULLIF(public.tole_master.remarks, ''), EXCLUDED.remarks),
          updated_at = now();

        DELETE FROM public.tole_master WHERE id = prev_row.id;
      END LOOP;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'dryRun', dry_run,
    'customersUpdated', customers_updated,
    'movedToWard10', moved_to_ward10,
    'keptCardCollisions', kept_card_collision,
    'keptHasReceipts', kept_has_receipts,
    'receiptsUpdated', receipts_updated,
    'toleMasterCleaned', toles_cleaned,
    'attendanceUpdated', attendance_updated,
    'totalPendingChanges', customers_updated + receipts_updated + toles_cleaned + attendance_updated,
    'breakdown', breakdown
  );
END;
$$;

REVOKE ALL ON FUNCTION public._convert_legacy_toles_for_owner(uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.preview_legacy_tole_conversion()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  RETURN public._convert_legacy_toles_for_owner(uid, true);
END;
$$;

REVOKE ALL ON FUNCTION public.preview_legacy_tole_conversion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_legacy_tole_conversion() TO authenticated;

CREATE OR REPLACE FUNCTION public.convert_legacy_toles_to_ward10()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  RETURN public._convert_legacy_toles_for_owner(uid, false);
END;
$$;

REVOKE ALL ON FUNCTION public.convert_legacy_toles_to_ward10() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_legacy_toles_to_ward10() TO authenticated;

-- Generic atomic rename across customer_master, ward_receipts.payload, attendance_logs, and tole_master
CREATE OR REPLACE FUNCTION public.rename_tole_everywhere(
  from_toles text[],
  to_tole text,
  filter_ward text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  clean_target text := trim(coalesce(to_tole, ''));
  clean_sources text[];
  c_count integer := 0;
  r_count integer := 0;
  a_count integer := 0;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF clean_target = '' THEN RAISE EXCEPTION 'Target tole is required'; END IF;

  SELECT COALESCE(array_agg(DISTINCT trim(x)), ARRAY[]::text[])
  INTO clean_sources
  FROM unnest(coalesce(from_toles, ARRAY[]::text[])) AS x
  WHERE trim(coalesce(x, '')) <> '';

  IF array_length(clean_sources, 1) IS NULL THEN
    RETURN jsonb_build_object('customersUpdated', 0, 'receiptsUpdated', 0, 'attendanceUpdated', 0);
  END IF;

  WITH upd_c AS (
    UPDATE public.customer_master
    SET tole = clean_target
    WHERE owner_id = uid
      AND tole = ANY(clean_sources)
      AND (filter_ward IS NULL OR ward = filter_ward)
      AND tole IS DISTINCT FROM clean_target
    RETURNING id
  )
  SELECT COUNT(*)::int INTO c_count FROM upd_c;

  WITH upd_r AS (
    UPDATE public.ward_receipts
    SET payload = jsonb_set(payload, '{tole}', to_jsonb(clean_target))
    WHERE owner_id = uid
      AND (payload->>'tole') = ANY(clean_sources)
      AND (filter_ward IS NULL OR ward = filter_ward)
      AND (payload->>'tole') IS DISTINCT FROM clean_target
    RETURNING id
  )
  SELECT COUNT(*)::int INTO r_count FROM upd_r;

  IF to_regclass('public.attendance_logs') IS NOT NULL THEN
    WITH upd_a AS (
      UPDATE public.attendance_logs
      SET tole_visited = clean_target
      WHERE owner_id = uid
        AND tole_visited = ANY(clean_sources)
        AND tole_visited IS DISTINCT FROM clean_target
      RETURNING id
    )
    SELECT COUNT(*)::int INTO a_count FROM upd_a;
  END IF;

  RETURN jsonb_build_object(
    'customersUpdated', c_count,
    'receiptsUpdated', r_count,
    'attendanceUpdated', a_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rename_tole_everywhere(text[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_tole_everywhere(text[], text, text) TO authenticated;

-- Immediately normalize any existing पशपतिनगर typo in tole_master & run one-time conversion for all existing owners
DO $$
DECLARE
  owner_rec RECORD;
BEGIN
  IF to_regclass('public.tole_master') IS NOT NULL THEN
    INSERT INTO public.tole_master (
      owner_id, district, municipality, ward, tole,
      chairperson, phone, latitude, longitude, remarks, is_active, updated_at
    )
    SELECT
      owner_id, 'सुर्खेत', 'वीरेन्द्रनगर नगरपालिका', '10', 'पशुपतिनगर टोल बिकास संस्था',
      'सुर्य खड्का', '9848048477', 28.5670::double precision, 81.6270::double precision,
      'Ward-level placeholder between Manikapur and Bulbule - 3 km or more', true, now()
    FROM (SELECT DISTINCT owner_id FROM public.tole_master) o
    ON CONFLICT (owner_id, district, municipality, ward, tole) DO UPDATE SET
      chairperson = COALESCE(NULLIF(public.tole_master.chairperson, ''), EXCLUDED.chairperson),
      phone = COALESCE(NULLIF(public.tole_master.phone, ''), EXCLUDED.phone),
      latitude = COALESCE(public.tole_master.latitude, EXCLUDED.latitude),
      longitude = COALESCE(public.tole_master.longitude, EXCLUDED.longitude),
      remarks = COALESCE(NULLIF(public.tole_master.remarks, ''), EXCLUDED.remarks),
      updated_at = now();
  END IF;

  FOR owner_rec IN
    SELECT DISTINCT owner_id FROM public.customer_master
    UNION
    SELECT DISTINCT owner_id FROM public.tole_master
  LOOP
    PERFORM public._convert_legacy_toles_for_owner(owner_rec.owner_id, false);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
