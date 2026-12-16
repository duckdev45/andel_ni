// 後台商品表單的伺服器端檢查與 SKU 產生（純函式，方便測試）。

import type { CategoryId, ProductKind } from '../../app/lib/catalog.ts'

export const MAX_IMAGES = 8
const KINDS: ProductKind[] = ['現貨', '部分現貨', '代購', '客訂']
// R2 上傳的鍵（/api/admin/images 產生），或種子資料的站內路徑
const IMAGE_KEY = /^(products\/[0-9a-f-]{36}\.(webp|jpg)|\/[\w./-]+)$/

export type ProductInput = {
  name: string
  brand: string
  cat: CategoryId
  /** 單一規格的售價；多規格時是各規格的最低價（起價），由伺服器算 */
  price: number
  type: ProductKind
  active: boolean
  isNew: boolean
  description: string
  images: string[]
  /** 單一規格的庫存 */
  stock: number
  variants: null | {
    name: string
    options: { label: string; price: number; stock: number }[]
  }
}

/** 分類代碼：小寫英數，會出現在 SKU（GOY-SLG-AN0016），建立後不能改 */
export const CATEGORY_SLUG = /^[a-z][a-z0-9]{1,11}$/

const count = (v: unknown) =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1e7
const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max

export function parseProductInput(
  body: unknown
): { error: string } | { value: ProductInput } {
  const b = (body ?? {}) as Record<string, unknown>
  if (!text(b.name, 200)) return { error: '請輸入商品名稱' }
  if (!text(b.brand, 100)) return { error: '請輸入品牌' }
  // 分類是否存在、停用與否由路由查 D1
  if (typeof b.cat !== 'string' || !CATEGORY_SLUG.test(b.cat))
    return { error: '分類不正確' }
  const price = (v: unknown) => count(v) && v !== 0
  if (b.variants == null && !price(b.price)) return { error: '請輸入售價' }
  if (!KINDS.includes(b.type as ProductKind)) return { error: '類型不正確' }
  if (typeof b.description !== 'string' || b.description.length > 5000)
    return { error: '描述太長' }
  const images = b.images
  if (
    !Array.isArray(images) ||
    images.length > MAX_IMAGES ||
    !images.every((k) => typeof k === 'string' && IMAGE_KEY.test(k))
  )
    return { error: '照片不正確' }

  let variants: ProductInput['variants'] = null
  if (b.variants != null) {
    const v = b.variants as Record<string, unknown>
    const options = Array.isArray(v.options)
      ? (v.options as Record<string, unknown>[])
      : []
    if (!text(v.name, 50)) return { error: '請輸入規格名稱' }
    if (!options.length || options.length > 50)
      return { error: '至少需要一個選項' }
    if (!options.every((o) => text(o.label, 50) && count(o.stock)))
      return { error: '選項名稱或庫存不正確' }
    if (!options.every((o) => price(o.price)))
      return { error: '每個選項都要填售價' }
    const labels = options.map((o) => (o.label as string).trim())
    if (new Set(labels).size !== labels.length) return { error: '選項名稱重複' }
    variants = {
      name: (v.name as string).trim(),
      options: options.map((o, i) => ({
        label: labels[i],
        price: o.price as number,
        stock: o.stock as number,
      })),
    }
  } else if (!count(b.stock)) return { error: '庫存不正確' }

  return {
    value: {
      name: (b.name as string).trim(),
      brand: (b.brand as string).trim(),
      cat: b.cat as CategoryId,
      price: variants
        ? Math.min(...variants.options.map((o) => o.price))
        : (b.price as number),
      type: b.type as ProductKind,
      active: b.active === true,
      isNew: b.isNew === true,
      description: b.description,
      images: images as string[],
      stock: variants ? 0 : (b.stock as number),
      variants,
    },
  }
}

/**
 * 新 SKU：品牌縮寫-分類-商品編號，例：GOY-SLG-AN0016。
 * ponytail: 規格 5.1a 的「款式-顏色」中文無法自動縮寫，先用商品編號代替；要自訂 SKU 時再加欄位。
 */
export const skuPrefix = (brand: string, cat: CategoryId, code: string) =>
  [
    brand
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 3) || 'XXX',
    cat.toUpperCase(),
    code,
  ].join('-')

/** 依選項名稱沿用舊 SKU；新選項接在最大流水號後面（-01、-02…），刪掉的號碼不重用 */
export function assignSkus(
  prefix: string,
  labels: string[],
  existing: { label: null | string; sku: string }[]
) {
  const tail = new RegExp(
    `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`
  )
  let next =
    existing.reduce(
      (n, e) => Math.max(n, Number(tail.exec(e.sku)?.[1] ?? 0)),
      0
    ) + 1
  return labels.map(
    (label) =>
      existing.find((e) => e.label === label)?.sku ??
      `${prefix}-${String(next++).padStart(2, '0')}`
  )
}

// ── 進貨、記帳設定 ──────────────────────────────────

const CURRENCIES = ['EUR', 'GBP', 'JPY', 'USD', 'TWD'] as const
const PAYS = ['card', 'apple', 'atm', 'bnpl'] as const
const SHIPS = ['711', 'family', 'home'] as const
const between = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

export type PurchaseInput = {
  /** 商品 ID（p01） */
  pid: string
  /** 規格；單一規格商品為 null */
  opt: null | string
  date: string
  qty: number
  cur: (typeof CURRENCIES)[number]
  unit: number
  rate: number
  fx: number
  note: string
  /** 同時加進庫存 */
  toStock: boolean
}

export function parsePurchaseInput(
  body: unknown
): { error: string } | { value: PurchaseInput } {
  const b = (body ?? {}) as Record<string, unknown>
  if (typeof b.pid !== 'string' || !/^p\d{1,9}$/.test(b.pid))
    return { error: '請選擇商品' }
  if (b.opt !== null && !(typeof b.opt === 'string' && b.opt.length <= 50))
    return { error: '規格不正確' }
  if (typeof b.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.date))
    return { error: '日期不正確' }
  if (!Number.isInteger(b.qty) || !between(b.qty, 1, 1e5))
    return { error: '請輸入數量' }
  if (!CURRENCIES.includes(b.cur as PurchaseInput['cur']))
    return { error: '幣別不正確' }
  if (!between(b.unit, 0.01, 1e8)) return { error: '請輸入單價' }
  if (!between(b.rate, 0.0001, 1e4)) return { error: '請輸入匯率' }
  if (!between(b.fx, 0, 100)) return { error: '手續費不正確' }
  if (typeof b.note !== 'string' || b.note.length > 200)
    return { error: '備註最多 200 字' }
  return {
    value: {
      pid: b.pid,
      opt: b.opt as null | string,
      date: b.date,
      qty: b.qty as number,
      cur: b.cur as PurchaseInput['cur'],
      unit: b.unit as number,
      rate: b.rate as number,
      fx: b.fx as number,
      note: b.note.trim(),
      toStock: b.toStock === true,
    },
  }
}

/** 記帳設定：只留認得的欄位，數字都要在合理範圍內；不合法回 null */
export function parseLedgerSettings(body: unknown) {
  type Obj = Record<string, unknown>
  const b = (body ?? {}) as Obj
  const money = (v: unknown) => between(v, 0, 1e5)
  const pct = (v: unknown) => between(v, 0, 100)
  const pick = <K extends string>(
    keys: readonly K[],
    src: unknown,
    ok: (v: unknown) => boolean
  ) => {
    const o = (src ?? {}) as Obj
    return keys.every((k) => ok(o[k]))
      ? (Object.fromEntries(keys.map((k) => [k, o[k]])) as Record<K, number>)
      : null
  }
  const fees = (b.payFee ?? {}) as Record<string, Obj | undefined>
  const payFee = PAYS.every((k) => pct(fees[k]?.pct) && money(fees[k]?.fixed))
    ? Object.fromEntries(
        PAYS.map((k) => [k, { pct: fees[k]!.pct, fixed: fees[k]!.fixed }])
      )
    : null
  const shipCost = pick(SHIPS, b.shipCost, money)
  const rates = pick(CURRENCIES, b.rates, (v) => between(v, 0.0001, 1e4))
  if (!payFee || !shipCost || !rates || !money(b.pack) || !pct(b.cardFx))
    return null
  return { payFee, pack: b.pack, shipCost, cardFx: b.cardFx, rates }
}

// ── 分類、品牌 ──────────────────────────────────────

export type CategoryInput = {
  name: string
  en: string
  comingSoon: boolean
  active: boolean
}

export function parseCategoryInput(
  body: unknown
): { error: string } | { value: CategoryInput } {
  const b = (body ?? {}) as Record<string, unknown>
  if (!text(b.name, 20)) return { error: '請輸入分類名稱' }
  if (!text(b.en, 40)) return { error: '請輸入英文名稱' }
  return {
    value: {
      name: (b.name as string).trim(),
      en: (b.en as string).trim(),
      comingSoon: b.comingSoon === true,
      active: b.active !== false,
    },
  }
}

export type BrandInput = {
  name: string
  origin: string
  blurb: string
  currency: (typeof CURRENCIES)[number]
}

export function parseBrandInput(
  body: unknown
): { error: string } | { value: BrandInput } {
  const b = (body ?? {}) as Record<string, unknown>
  if (!text(b.name, 100)) return { error: '請輸入品牌名稱' }
  if (typeof b.origin !== 'string' || b.origin.length > 20)
    return { error: '產地最多 20 字' }
  if (typeof b.blurb !== 'string' || b.blurb.length > 300)
    return { error: '品牌介紹最多 300 字' }
  if (!CURRENCIES.includes(b.currency as BrandInput['currency']))
    return { error: '幣別不正確' }
  return {
    value: {
      name: (b.name as string).trim(),
      origin: b.origin.trim(),
      blurb: b.blurb.trim(),
      currency: b.currency as BrandInput['currency'],
    },
  }
}
