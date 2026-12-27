ALTER TABLE "OrderItem" ADD COLUMN "categoryName" TEXT;

UPDATE "OrderItem" i
SET "categoryName" = c."name"
FROM "MenuItem" m
JOIN "MenuCategory" c ON c."id" = m."categoryId"
WHERE i."menuItemId" = m."id";
