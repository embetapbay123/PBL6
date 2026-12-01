import { CatalogRepository } from "../../catalog-service/src/catalog/catalog.repository";
import type { EntityManager } from "typeorm";
import { hasProductPermission } from '../../catalog-service/src/catalog/catalog.service';

test('an Owner always manages the Store catalogue', () => {
  expect(hasProductPermission('OWNER', [])).toBe(true);
});

test('a Seller needs the product.store permission group', () => {
  expect(hasProductPermission('SELLER', ['product.store.*'])).toBe(true);
  expect(hasProductPermission('SELLER', ['product.store.write'])).toBe(true);
  // Revoking the group must deny access even while an old JWT is still valid.
  expect(hasProductPermission('SELLER', [])).toBe(false);
  expect(hasProductPermission('SELLER', ['inventory.store.*'])).toBe(false);
  // A role-less member of nothing can never manage products.
  expect(hasProductPermission(undefined, ['product.store.*'])).toBe(false);
});

test("public category counts are scoped to visible products of the requested store", async () => {
  const categories = [{ id: "category", name: "Thời trang", product_count: 7 }];
  const query = jest.fn().mockResolvedValue(categories);
  const repo = new CatalogRepository({ query } as unknown as EntityManager);
  await expect(repo.storeCategoryCounts("store-a")).resolves.toEqual(categories);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("p.store_id = $1 AND p.status = 'ACTIVE' AND p.moderation_status = 'VISIBLE'"), ["store-a"]);
});
