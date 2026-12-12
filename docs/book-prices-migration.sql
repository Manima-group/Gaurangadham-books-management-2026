-- Book prices list: names in Telugu and Hindi script (run once in the Neon SQL Editor).
-- Additive only: two optional columns. Nothing existing is changed or removed.

ALTER TABLE book ADD COLUMN IF NOT EXISTS name_te text;
ALTER TABLE book ADD COLUMN IF NOT EXISTS name_hi text;

-- Suggested names for books that have no Telugu / Hindi edition, so every reader finds them.
-- (Books named "English / native", e.g. "Krishna / కృష్ణ", already show their native name.)
-- Only fills empty names; edit any of them later in Books & Prices → Edit details.
UPDATE book SET name_hi = 'बेसिक भगवद्गीता'               WHERE sku IN ('BSCBG-EN', 'BSCBG-TE') AND name_hi IS NULL;
UPDATE book SET name_hi = 'भगवद्गीता पॉकेट'               WHERE sku IN ('BGP-EN', 'BGP-TE')     AND name_hi IS NULL;
UPDATE book SET name_hi = 'महाभारत'                       WHERE sku IN ('M-E', 'M-T')           AND name_hi IS NULL;
UPDATE book SET name_hi = 'श्रीमद्भागवतम् प्रथम स्कंध'      WHERE sku IN ('SB1-EN', 'SB1-TE')     AND name_hi IS NULL;
UPDATE book SET name_te = 'చిన్న పుస్తకం', name_hi = 'छोटी पुस्तक'                 WHERE sku = 'SMALL'       AND name_te IS NULL AND name_hi IS NULL;
UPDATE book SET name_te = 'గోడ క్యాలెండర్ 2027', name_hi = 'दीवार कैलेंडर 2027'   WHERE sku = 'WALL-CAL-27' AND name_te IS NULL AND name_hi IS NULL;
