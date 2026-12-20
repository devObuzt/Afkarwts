import test from "node:test";
import assert from "node:assert/strict";

/**
 * 🔴 **عنوان شدوان بيتبع المفتاح.**
 *
 * بيئتين بعنوانين، وكل مفتاح بيشتغل على بيئته وبس: المفتاح الحقيقي
 * على عنوان التجربة بيرجّع **401 `unauthorized`** — انقاس فعلياً
 * 20.12.2026 على العنوانين. فلو العنوان ضلّ بمتغيّر لحاله، أول نسيان
 * بتبديله بيوقّف كل شحنات شدوان برسالة بتقرا «المفتاح غلط».
 */

const LIVE = "https://us-central1-shad1-prod.cloudfunctions.net/api/v1";
const TEST = "https://us-central1-shad1delivery-test.cloudfunctions.net/api/v1";

async function baseWith(key: string, override?: string) {
  const heldKey = process.env.SHAD1_API_KEY;
  const heldBase = process.env.SHAD1_BASE_URL;
  process.env.SHAD1_API_KEY = key;
  if (override === undefined) {
    delete process.env.SHAD1_BASE_URL;
  } else {
    process.env.SHAD1_BASE_URL = override;
  }
  try {
    const { shad1Base } = await import("@/app/lib/delivery/shad1");
    return shad1Base();
  } finally {
    if (heldKey === undefined) delete process.env.SHAD1_API_KEY;
    else process.env.SHAD1_API_KEY = heldKey;
    if (heldBase === undefined) delete process.env.SHAD1_BASE_URL;
    else process.env.SHAD1_BASE_URL = heldBase;
  }
}

test("مفتاح حقيقي ← العنوان الحقيقي", async () => {
  assert.equal(await baseWith("shad1_live_abc"), LIVE);
});

test("مفتاح تجريبي ← عنوان التجربة", async () => {
  assert.equal(await baseWith("shad1_test_abc"), TEST);
});

test("بلا مفتاح ← عنوان التجربة، مش الحقيقي", async () => {
  assert.equal(await baseWith(""), TEST);
});

test("والتجاوز الصريح بيغلب", async () => {
  assert.equal(await baseWith("shad1_live_abc", "https://example.test/v9"), "https://example.test/v9");
});

test("shad1KeyEnv بتقرا البادئة", async () => {
  const { shad1KeyEnv } = await import("@/app/lib/delivery/shad1");
  const held = process.env.SHAD1_API_KEY;
  try {
    process.env.SHAD1_API_KEY = "shad1_live_x";
    assert.equal(shad1KeyEnv(), "live");
    process.env.SHAD1_API_KEY = "shad1_test_x";
    assert.equal(shad1KeyEnv(), "test");
    delete process.env.SHAD1_API_KEY;
    assert.equal(shad1KeyEnv(), "missing");
  } finally {
    if (held === undefined) delete process.env.SHAD1_API_KEY;
    else process.env.SHAD1_API_KEY = held;
  }
});
