-- BK-00527 (30 Dec 2026, reported by the team): 0.4 credits came from an older package with no money left, so only 0.6 of a
-- credit (540 rupees) was taken from the new package. The whole session now comes from the new one: 1 credit, 900 rupees.
-- Every step depends on the record being exactly in that state; otherwise nothing changes.
WITH spent AS (
  SELECT u.id, u.booking_id, u.client_package_id
  FROM credit_use u JOIN booking b ON b.id = u.booking_id JOIN client_package p ON p.id = u.client_package_id
  WHERE b.number = 527 AND u.returned_at IS NULL AND u.credits_milli = 400 AND u.value_paise = 0 AND p.price_paise > 0 AND p.value_left_paise = 0
), paid AS (
  SELECT u.id, u.client_package_id, s.id AS spent_id, s.client_package_id AS spent_package_id, s.booking_id
  FROM credit_use u JOIN spent s ON s.booking_id = u.booking_id JOIN client_package p ON p.id = u.client_package_id
  WHERE u.returned_at IS NULL AND u.credits_milli = 600 AND u.value_paise = 54000 AND p.price_paise = 360000 AND p.credits_total_milli = 4000
    AND p.credits_left_milli >= 400 AND p.value_left_paise >= 36000
), new_package AS (
  UPDATE client_package p SET credits_left_milli = p.credits_left_milli - 400, value_left_paise = p.value_left_paise - 36000
  FROM paid WHERE p.id = paid.client_package_id RETURNING p.id
), old_package AS (
  UPDATE client_package p SET credits_left_milli = p.credits_left_milli + 400
  FROM paid WHERE p.id = paid.spent_package_id RETURNING p.id
), full_use AS (
  UPDATE credit_use u SET credits_milli = 1000, covered_paise = u.covered_paise + 40000, value_paise = 90000
  FROM paid WHERE u.id = paid.id RETURNING u.id
), dropped AS (
  DELETE FROM credit_use u USING paid WHERE u.id = paid.spent_id RETURNING u.id
)
INSERT INTO audit_log (action, entity, entity_id, details)
SELECT 'correct_credit', 'booking', booking_id, '{"reason": "0.4 credits came from a package with no money left", "creditsMilli": 1000, "valuePaise": 90000}'::jsonb FROM paid;
