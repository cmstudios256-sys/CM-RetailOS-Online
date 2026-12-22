CREATE TEMP TABLE cm_seed_products ON COMMIT DROP AS
WITH known_seed_products(sku, name) AS (
    VALUES
        ('FTW-SNK-001', 'Classic Red Sneakers'),
        ('FTW-CNV-002', 'White Canvas Low-Tops'),
        ('FTW-OXF-003', 'Leather Oxford Dress Shoes'),
        ('ELC-HDP-004', 'Studio Wireless Headphones'),
        ('ELC-CAM-005', 'Instant Film Camera'),
        ('ELC-SPK-006', 'Bluetooth Speaker Mini'),
        ('ELC-EAR-007', 'True Wireless Earbuds'),
        ('ELC-CBL-008', 'USB-C Fast Charging Cable'),
        ('ELC-ADP-009', '20W USB-C Power Adapter'),
        ('ELC-PWR-010', '20000mAh Power Bank'),
        ('ACC-BTL-011', 'Everyday Water Bottle'),
        ('ACC-WCH-012', 'Minimalist Wristwatch'),
        ('ACC-SUN-013', 'Polarized Sunglasses'),
        ('ACC-BPK-014', 'Classic Canvas Backpack'),
        ('ACC-WLT-015', 'Genuine Leather Bi-fold Wallet'),
        ('GRO-COF-016', 'Medium Roast Coffee Beans 500g'),
        ('GRO-SUG-017', 'Pure Granulated Sugar 1kg'),
        ('GRO-RIC-018', 'Premium Long Grain Rice 2kg'),
        ('GRO-FLR-019', 'Fortified Maize Flour 2kg'),
        ('GRO-SLT-020', 'Refined Table Salt 1kg'),
        ('GRO-OIL-021', 'Pure Vegetable Cooking Oil 1L'),
        ('GRO-BAS-022', 'Basmati Rice 5kg'),
        ('GRO-BNS-023', 'Organic Brown Beans 1kg'),
        ('GRO-MLK-024', 'Full Cream Milk Powder 400g'),
        ('GRO-SOIL-025', 'Sunflower Cooking Oil 500ml'),
        ('GRO-TEA-026', 'Premium Black Tea 50 Bags'),
        ('GRO-PAS-027', 'Spaghetti Pasta 500g'),
        ('GRO-TOM-028', 'Canned Peeled Tomatoes 400g'),
        ('GRO-OAT-029', 'Rolled Oats 500g'),
        ('GRO-HON-030', 'Pure Natural Honey 500g'),
        ('SNK-BRD-031', 'Whole Wheat Sandwich Bread'),
        ('SNK-POT-032', 'Salted Potato Crisps 150g'),
        ('SNK-NUT-033', 'Roasted Salted Peanuts 250g'),
        ('SNK-SHT-034', 'Butter Shortbread Biscuits 200g'),
        ('SNK-POP-035', 'Sweet Buttered Popcorn 100g'),
        ('SNK-COF-036', 'Premium Ground Coffee 250g'),
        ('SNK-CKI-037', 'Chocolate Chip Cookies 200g'),
        ('BEV-COL-038', 'Cola Soda 500ml'),
        ('BEV-LEM-039', 'Lemon-Lime Soda 500ml'),
        ('BEV-ENG-040', 'Energy Drink Can 400ml'),
        ('BEV-WTR-041', 'Natural Mineral Water 500ml'),
        ('BEV-TON-042', 'Sparkling Tonic Water 330ml'),
        ('BEV-CHOC-043', 'Dark Chocolate Bar 100g'),
        ('BEV-JUC-044', 'Fresh Tropical Fruit Juice 500ml'),
        ('PER-SOP-045', 'Antibacterial Body Soap 100g'),
        ('PER-PST-046', 'Herbal Fluoride Toothpaste 120g'),
        ('PER-LOT-047', 'Nourishing Hair & Body Lotion 400ml'),
        ('HOU-DET-048', 'Bio Laundry Detergent Powder 1kg'),
        ('HOU-DSH-049', 'Lemon Antibacterial Dish Soap 500ml'),
        ('HOU-FLR-050', 'Multi-Surface Floor Cleaner 1L'),
        ('GRO-OIL-019', 'Pure Vegetable Cooking Oil 1L'),
        ('GRO-MAZ-020', 'Fortified Maize Flour 2kg'),
        ('GRO-BRD-021', 'Sliced Whole Wheat Bread 800g'),
        ('GRO-EGG-022', 'Fresh Farm Egg Tray (30 pcs)'),
        ('GRO-MLK-023', 'Full Cream Milk Powder 400g'),
        ('GRO-SLT-024', 'Iodized Table Salt 1kg'),
        ('GRO-TEA-025', 'Organic Black Tea Leaves 250g'),
        ('GRO-TOM-026', 'Tomato Puree & Paste 400g'),
        ('GRO-BEN-027', 'Dry Red Haricot Beans 1kg'),
        ('GRO-GNT-028', 'Roasted Groundnuts 500g'),
        ('GRO-HNY-029', 'Pure Blossom Honey 500g'),
        ('GRO-OAT-030', 'Rolled Oats Cereal 1kg'),
        ('BEV-WTR-031', 'Sparkling Mineral Water 500ml'),
        ('BEV-COL-032', 'Cola Carbonated Soft Drink 500ml'),
        ('BEV-ORN-033', 'Orange Citrus Soda 500ml'),
        ('BEV-PSN-034', 'Fresh Passion Fruit Juice 1L'),
        ('BEV-MNG-035', 'Mango Nectar Juice 500ml'),
        ('BEV-ENG-036', 'Premium Energy Drink 400ml'),
        ('BEV-MLK-037', 'Fresh Pasteurized Milk 500ml'),
        ('BEV-YGH-038', 'Strawberry Drinking Yoghurt 500ml'),
        ('SNK-POT-039', 'Salted Potato Crisps 120g'),
        ('SNK-CHK-040', 'Cheddar Cheese Crackers 150g'),
        ('SNK-CHB-041', 'Dark Chocolate Bar 100g'),
        ('SNK-CKI-042', 'Butter Shortbread Cookies 200g'),
        ('SNK-POP-043', 'Sweet Caramel Popcorn 100g'),
        ('PER-TPS-044', 'Herbal Toothpaste 100ml'),
        ('PER-TBR-045', 'Soft Bristle Toothbrush 2-Pack'),
        ('PER-SOP-046', 'Antibacterial Body Soap 150g'),
        ('PER-LTN-047', 'Nourishing Cocoa Body Lotion 400ml')
)
SELECT p.id, p.shop_id
FROM products p
WHERE p.shop_id IN (SELECT id FROM shops WHERE is_demo = TRUE)
   OR p.sku LIKE 'CM-DEMO-%'
   OR p.sku LIKE 'DEMO-%'
   OR EXISTS (
       SELECT 1 FROM known_seed_products seeded
       WHERE seeded.sku = p.sku AND seeded.name = p.name
   );

CREATE TEMP TABLE cm_seed_sales ON COMMIT DROP AS
SELECT s.id
FROM sales s
WHERE s.shop_id IN (SELECT id FROM shops WHERE is_demo = TRUE)
   OR s.id::text LIKE 'DEMO-%'
   OR EXISTS (
       SELECT 1
       FROM sale_items si
       JOIN cm_seed_products seeded ON seeded.id = si.product_id
       WHERE si.sale_id = s.id
   );

DELETE FROM stock_movements
WHERE shop_id IN (SELECT id FROM shops WHERE is_demo = TRUE)
   OR product_id IN (SELECT id FROM cm_seed_products)
   OR sale_id IN (SELECT id FROM cm_seed_sales);

DELETE FROM sale_items
WHERE sale_id IN (SELECT id FROM cm_seed_sales)
   OR product_id IN (SELECT id FROM cm_seed_products);

DELETE FROM sales
WHERE id IN (SELECT id FROM cm_seed_sales);

DELETE FROM products
WHERE id IN (SELECT id FROM cm_seed_products);

DELETE FROM shops WHERE is_demo = TRUE;
