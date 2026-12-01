import assert from "node:assert/strict";
import test from "node:test";
import { buildOrderWorkCategoryFilterOptions, getOrderWorkCategoryLabel, ORDER_WORK_CATEGORIES } from "../lib/order-work-category.ts";

test("gallery category choices share the defaults and configured labels without duplicates", () => {
  const options = buildOrderWorkCategoryFilterOptions([], [
    { code: "sports", label: "Configured Sports" }, { code: "custom_event", label: "Custom Event" },
  ]);
  assert.equal(options.length, ORDER_WORK_CATEGORIES.length + 1);
  assert.equal(getOrderWorkCategoryLabel("sports", options), "Configured Sports");
  assert.equal(getOrderWorkCategoryLabel("custom_event", options), "Custom Event");
  assert.equal(new Set(options.map(row => row.value)).size, options.length);
});

test("queue rows without saved labels retain historical custom categories", () => {
  const options = buildOrderWorkCategoryFilterOptions([
    { work_category: "legacy_event" }, { work_category: "saved_event", work_category_label: "Saved Event" },
    { work_category: null }, { work_category: "" }, { work_category: "invalid code" },
  ]);
  assert.equal(getOrderWorkCategoryLabel("legacy_event", options), "legacy_event");
  assert.equal(getOrderWorkCategoryLabel("saved_event", options), "Saved Event");
  assert.equal(options.length, ORDER_WORK_CATEGORIES.length + 2);
});

test("historical categories stay available even if they are no longer active choices for new orders", () => {
  const options = buildOrderWorkCategoryFilterOptions([{ work_category: "retired" }], [
    { code: "retired", label: "Retired Category", is_active: false },
  ]);
  assert.equal(getOrderWorkCategoryLabel("retired", options), "Retired Category");
});
