-- Migration 0054: Clean up duplicate & placeholder-seeded Tole Master rows, keeping unique official records
-- and updating Birendranagar Ward 10 Tol Bikas Sanstha records with attached approximate GPS & basis remarks.

-- 1. Remove placeholder & raw customer_master-dumped seed rows that lack manual enrichment,
--    leaving ONLY manually enriched/custom entries and the 32 unique canonical Ward 10 entries.
DELETE FROM public.tole_master
WHERE NOT (
  district = 'सुर्खेत'
  AND municipality = 'वीरेन्द्रनगर नगरपालिका'
  AND ward = '10'
  AND tole IN (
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
    'पशपतिनगर टोल बिकास संस्था',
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
  )
)
AND COALESCE(NULLIF(TRIM(chairperson), ''), '') = ''
AND COALESCE(NULLIF(TRIM(phone), ''), '') = ''
AND latitude IS NULL
AND longitude IS NULL
AND COALESCE(NULLIF(TRIM(landmark), ''), '') = ''
AND COALESCE(NULLIF(TRIM(remarks), ''), '') = '';

-- 2. Upsert the 32 unique official Birendranagar Ward 10 rows with approximate GPS & basis remarks
--    (preserves custom latitude/longitude/remarks if later edited in Tole Master).
WITH owners AS (
  SELECT DISTINCT owner_id FROM public.app_configuration
  UNION
  SELECT DISTINCT owner_id FROM public.customer_master
  UNION
  SELECT DISTINCT owner_id FROM public.tole_master
),
ward10(tole, chairperson, phone, latitude, longitude, remarks) AS (
  VALUES
    ('पन्चकोशी टोल बिकास संस्था', 'चन्द्र बहादुर बोगटी', '9848075002', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('बौद्धिक टोल बिकास संस्था', 'टिकाराम पौडेल', '9848280889', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('बुलबुले मिलडाँडा टोल बिकास संस्था', 'राम खत्री', '9848040465', 28.5814::double precision, 81.6194::double precision, 'Near Bulbule Lake (Wikipedia coordinates) - about 1 km'),
    ('एकता नगर टोल बिकास संस्था', 'सन्त बहादुर के सी', '9848218541', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('शिबनगर टोल बिकास संस्था', 'हस्त बहादुर गुरुङ', '9813185660', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('शितलनगर टोल बिकास संस्था', 'शान्ती पोखरेल', '9819580562', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('कृष्णनगर टोल बिकास संस्था', 'महेसराज कुमाल', '9848025726', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('शान्तीनगर टोल बिकास संस्था', 'शरदा खाण', '9864943099', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('चन्द्रनगर टोल बिकास संस्था', '', '', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('बुदबुदी टोल बिकास संस्था', 'शेर बहादुर थारु', '9865142298', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('बुलबुले टोल बिकास संस्था', 'हिकमत ब शाही; कमलापति जैसी', '9858031995; 9868227252', 28.5814::double precision, 81.6194::double precision, 'Near Bulbule Lake (Wikipedia coordinates) - about 1 km'),
    ('दिपनगर टोल बिकास संस्था', 'मंगल शर्मा', '9848076666', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('पशपतिनगर टोल बिकास संस्था', 'सुर्य खड्का', '9848048477', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('लालीगुरास टोल बिकास संस्था', 'पंसशा हमाल', '9848231807', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('काकेबिहार टोल बिकास संस्था', 'कृष्ण वली', '9858077739', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('तल्लोपदमपुर टोल बिकास संस्था', 'हरि बहादुर खत्री', '9848120971', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('बेलघारी टोल बिकास संस्था', 'जमाल बक्स', '9848105458', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('गणेशपुर टोल बिकास संस्था', 'दिपेन्द्र खड्का', '9868034802', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('गंगामाला टोल बिकास संस्था', 'गंगा बहादुर छन्तेल', '9847070358', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('देउती बज्यै टोल बिकास संस्था', 'जिवन के सी', '9858053355', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('नयाँगाउ टोल बिकास संस्था', 'सुधा चौधरी', '9819570471', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('एकिकृत घुस्रा टोल बिकास संस्था', 'चक बहादुर थापा', '9848397943', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('मनिकापुर टोल बिकास संस्था', 'कुल नारायण भट्टराई', '9848122700', 28.5517::double precision, 81.6339::double precision, 'Centre of Manikapur map area (topographic-map source) - about 2 km'),
    ('मनकामना मनिकापुर टोल बिकास संस्था', 'विष्णु कुमार बुढा', '9865541191', 28.5517::double precision, 81.6339::double precision, 'Centre of Manikapur map area (topographic-map source) - about 2 km'),
    ('रहरपुर टोल बिकास संस्था', 'मिन बहादुर बि सी', '', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('नयाँघुस्रा टोल बिकास संस्था', 'भागीराम थारु', '9848077682', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('श्रजनशिल टोल बिकास संस्था', 'सर्जन रावत', '9848117729', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('शान्तिबिकास टोल बिकास संस्था', 'सरस्वती सुनार', '9868371978', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('समाबेसी टोल बिकास संस्था', 'अमृता खड्का', '9848139241', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('सुन्दरटोल बिकास संस्था', 'डम्मर बहादुर बोहोरा', '9848049428', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('नमुना बामेखोला टोल बिकास संस्था', 'धन बहादुर घर्ति', '9866895712', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more'),
    ('सानोसुर्खेत टोल बिकास संस्था', 'सुरथ खड्का', '9848199710', 28.5670::double precision, 81.6270::double precision, 'Ward-level placeholder between Manikapur and Bulbule - 3 km or more')
)
INSERT INTO public.tole_master (owner_id, district, municipality, ward, tole, chairperson, phone, latitude, longitude, remarks, is_active)
SELECT
  o.owner_id,
  'सुर्खेत',
  'वीरेन्द्रनगर नगरपालिका',
  '10',
  w.tole,
  w.chairperson,
  w.phone,
  w.latitude,
  w.longitude,
  w.remarks,
  true
FROM owners o
CROSS JOIN ward10 w
ON CONFLICT (owner_id, district, municipality, ward, tole) DO UPDATE SET
  chairperson = COALESCE(NULLIF(public.tole_master.chairperson, ''), EXCLUDED.chairperson),
  phone = COALESCE(NULLIF(public.tole_master.phone, ''), EXCLUDED.phone),
  latitude = COALESCE(public.tole_master.latitude, EXCLUDED.latitude),
  longitude = COALESCE(public.tole_master.longitude, EXCLUDED.longitude),
  remarks = COALESCE(NULLIF(public.tole_master.remarks, ''), EXCLUDED.remarks),
  updated_at = now();

NOTIFY pgrst, 'reload schema';
