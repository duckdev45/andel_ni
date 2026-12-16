-- 0009_variant_price：規格層級售價與成本凍結。
-- product_variants.price 是實際售價；products.price 改存「起價」（上架規格的最低價，後台存檔時更新），給列表排序、商品卡、SEO 用。
ALTER TABLE product_variants ADD COLUMN price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0);
UPDATE product_variants
SET price = (SELECT price FROM products WHERE products.id = product_variants.product_id);

-- order_items.unit_cost：訂單出貨（或完成）時寫入當下該規格的加權平均成本，之後的進貨不再改變這筆訂單的淨利。
-- 已出貨、已完成的訂單用目前的平均成本補上（與記帳簿目前顯示的一致）；沒有進貨紀錄的維持 NULL，記帳簿照舊即時計算。
UPDATE order_items
SET unit_cost = (
  SELECT ROUND(SUM(pu.twd_cost) * 1.0 / SUM(pu.qty)) FROM purchases pu
  WHERE pu.variant_id = order_items.variant_id
)
WHERE unit_cost IS NULL
  AND order_id IN (SELECT id FROM orders WHERE status IN ('shipped', 'completed'));
