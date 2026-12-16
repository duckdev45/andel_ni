import { createContext, useContext, useMemo, useState } from 'react'
import { useRevalidator } from 'react-router'
import { toast } from 'sonner'

import {
  type AdminBrand,
  type AdminCategory,
  type AdminOrder,
  type AdminProduct,
  canTransition,
  type Currency,
  type LedgerSettings,
  LOW_STOCK_DEFAULT,
  type OrderStatus,
  type Purchase,
  withStock,
} from '~/lib/admin'

// 後台資料都在 D1：layout 的 loader 讀，/api/admin/* 寫。畫面先更新再送出，失敗就重新讀取。

export type SheetState =
  | { id: null | string; type: 'product' }
  | { id: string; type: 'order' }
  | { opt: null | string; pid: null | string; type: 'purchase' }
  /** 修正既有進貨，id 為 PO012 */
  | { id: string; type: 'purchase-edit' }

export type AdminData = {
  brands: AdminBrand[]
  categories: AdminCategory[]
  lowAt: null | number
  orders: AdminOrder[]
  products: AdminProduct[]
  purchases: Purchase[]
  settings: LedgerSettings
}

type Db = {
  brands: AdminBrand[]
  categories: AdminCategory[]
  lowAt: number
  orders: AdminOrder[]
  products: AdminProduct[]
  purchases: Purchase[]
  settings: LedgerSettings
}

const fromLoader = (data: AdminData): Db => ({
  ...data,
  lowAt: data.lowAt ?? LOW_STOCK_DEFAULT,
})

/** 呼叫後台 API；失敗時丟出伺服器的錯誤訊息 */
async function api<T = null>(path: string, method: string, body?: unknown) {
  const res = await fetch(`/api/admin${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok)
    throw new Error(
      (data as null | { error?: string })?.error ?? `儲存失敗（${res.status}）`
    )
  return data as T
}

/** 上傳一張已壓縮的照片，回傳 R2 物件鍵 */
export async function uploadImage(blob: Blob) {
  const res = await fetch('/api/admin/images', {
    method: 'PUT',
    headers: { 'Content-Type': blob.type },
    body: blob,
  })
  const data = (await res.json().catch(() => null)) as null | {
    error?: string
    key?: string
  }
  if (!res.ok || !data?.key)
    throw new Error(data?.error ?? `上傳失敗（${res.status}）`)
  return data.key
}

function useAdminState(data: AdminData) {
  const revalidator = useRevalidator()
  const [db, setDb] = useState(() => fromLoader(data))
  // loader 重新讀取後以資料庫為準
  const [synced, setSynced] = useState(data)
  if (synced !== data) {
    setSynced(data)
    setDb(fromLoader(data))
  }
  // sheet 關閉時保留最後內容，讓滑出動畫期間不會變空白
  const [sheet, setSheet] = useState<null | SheetState>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetSeq, setSheetSeq] = useState(0)

  return useMemo(() => {
    const fail = (e: unknown) => {
      toast(e instanceof Error ? e.message : '儲存失敗')
      void revalidator.revalidate()
    }
    const skuOf = (pid: string, opt: null | string) => {
      const p = db.products.find((x) => x.id === pid)
      return p?.variants
        ? p.variants.options.find((o) => o.label === opt)?.sku
        : p?.sku
    }
    const adjustStock = (pid: string, opt: null | string, delta: number) => {
      const sku = skuOf(pid, opt)
      if (!sku) return
      setDb((d) => ({
        ...d,
        products: d.products.map((p) =>
          p.id === pid ? withStock(p, opt, (n) => n + delta) : p
        ),
      }))
      api('/stock', 'POST', { sku, delta }).catch(fail)
    }

    return {
      ...db,
      sheet,
      sheetOpen,
      sheetSeq,
      openSheet(next: SheetState) {
        setSheet(next)
        setSheetOpen(true)
        setSheetSeq((n) => n + 1)
      },
      closeSheet() {
        setSheetOpen(false)
      },
      /** 依狀態流程轉換；不合法的轉換回傳 false。取消、退回放回的庫存在重新讀取後顯示 */
      setOrderStatus(id: string, to: OrderStatus, tracking?: string) {
        const o = db.orders.find((x) => x.id === id)
        if (!o || !canTransition(o.status, to)) return false
        api(`/orders/${id}`, 'PATCH', { status: to, tracking })
          .then(() => revalidator.revalidate())
          .catch(fail)
        setDb((d) => ({
          ...d,
          orders: d.orders.map((x) =>
            x.id === id
              ? { ...x, status: to, tracking: tracking ?? x.tracking }
              : x
          ),
        }))
        return true
      },
      setOrderPack(id: string, pack: number) {
        setDb((d) => ({
          ...d,
          orders: d.orders.map((x) => (x.id === id ? { ...x, pack } : x)),
        }))
      },
      /** 包材欄位離開時存檔 */
      saveOrderPack(id: string) {
        const pack = db.orders.find((x) => x.id === id)?.pack
        if (pack === undefined) return
        api(`/orders/${id}/pack`, 'PUT', {
          value: Math.max(0, Math.round(pack)),
        }).catch(fail)
      },
      toggleActive(pid: string) {
        const p = db.products.find((x) => x.id === pid)
        if (!p) return
        setDb((d) => ({
          ...d,
          products: d.products.map((x) =>
            x.id === pid ? { ...x, active: !x.active } : x
          ),
        }))
        api(`/products/${p.code}`, 'PATCH', { active: !p.active }).catch(fail)
      },
      /** 新增或更新商品；新商品可附首批進貨（記帳簿示範資料）。失敗時丟出錯誤 */
      async saveProduct(
        product: Omit<AdminProduct, 'code' | 'id'> & { id: null | string },
        firstPurchase?: Omit<Purchase, 'id' | 'opt' | 'pid' | 'qty'>
      ) {
        const { id, ...rest } = product
        const body = {
          ...rest,
          variants: rest.variants && {
            name: rest.variants.name,
            options: rest.variants.options.map(({ label, price, stock }) => ({
              label,
              price,
              stock,
            })),
          },
        }
        const code = db.products.find((p) => p.id === id)?.code
        // 新商品回傳編號與 ID
        const saved = await api<{ code: string; id?: string }>(
          code ? `/products/${code}` : '/products',
          code ? 'PUT' : 'POST',
          body
        )
        // 首批進貨：每個有庫存的規格各記一筆（庫存已在商品裡，不再加）
        if (firstPurchase && saved.id) {
          const lots = rest.variants
            ? rest.variants.options.map((o) => ({ opt: o.label, qty: o.stock }))
            : [{ opt: null, qty: rest.stock }]
          await Promise.all(
            lots
              .filter((l) => l.qty > 0)
              .map((l) =>
                api('/purchases', 'POST', {
                  ...firstPurchase,
                  ...l,
                  pid: saved.id,
                  toStock: false,
                })
              )
          ).catch(() => toast('商品已上架，但首批進貨沒記到，請到記帳簿補登'))
        }
        await revalidator.revalidate()
        return saved.code
      },
      adjustStock,
      addPurchase(rec: Omit<Purchase, 'id'>, toStock: boolean) {
        // 先用暫時編號顯示，存檔後重新讀取換成正式編號
        setDb((d) => ({
          ...d,
          purchases: [{ ...rec, id: nextPoId(d.purchases) }, ...d.purchases],
          products: toStock
            ? d.products.map((p) =>
                p.id === rec.pid ? withStock(p, rec.opt, (n) => n + rec.qty) : p
              )
            : d.products,
        }))
        api('/purchases', 'POST', { ...rec, toStock })
          .then(() => revalidator.revalidate())
          .catch(fail)
      },
      /** 修正進貨；toStock 時庫存跟著數量差額調整 */
      updatePurchase(rec: Purchase, toStock: boolean) {
        const old = db.purchases.find((p) => p.id === rec.id)
        if (!old) return
        const delta = rec.qty - old.qty
        setDb((d) => ({
          ...d,
          purchases: d.purchases.map((p) => (p.id === rec.id ? rec : p)),
          products:
            toStock && delta
              ? d.products.map((p) =>
                  p.id === rec.pid
                    ? withStock(p, rec.opt, (n) => Math.max(0, n + delta))
                    : p
                )
              : d.products,
        }))
        api(`/purchases/${rec.id}`, 'PUT', { ...rec, toStock })
          .then(() => revalidator.revalidate())
          .catch(fail)
      },
      /** 刪除進貨；toStock 時同時扣回庫存 */
      deletePurchase(id: string, toStock: boolean) {
        const old = db.purchases.find((p) => p.id === id)
        if (!old) return
        setDb((d) => ({
          ...d,
          purchases: d.purchases.filter((p) => p.id !== id),
          products: toStock
            ? d.products.map((p) =>
                p.id === old.pid
                  ? withStock(p, old.opt, (n) => Math.max(0, n - old.qty))
                  : p
              )
            : d.products,
        }))
        api(`/purchases/${id}?toStock=${toStock ? 1 : 0}`, 'DELETE')
          .then(() => revalidator.revalidate())
          .catch(fail)
      },
      updateSettings(fn: (s: LedgerSettings) => LedgerSettings) {
        setDb((d) => ({ ...d, settings: fn(d.settings) }))
      },
      /** 設定欄位離開時存檔 */
      saveSettings() {
        api('/settings/ledger', 'PUT', db.settings).catch(fail)
      },
      /** 品牌預設進貨幣別；新品牌用歐元 */
      brandCurrency(name: string): Currency {
        return db.brands.find((b) => b.name === name)?.currency ?? 'EUR'
      },
      /** 新增（slug 為 null 時用 input.slug）或更新分類；失敗時丟出錯誤 */
      async saveCategory(
        slug: null | string,
        input: Pick<AdminCategory, 'active' | 'comingSoon' | 'en' | 'name'> & {
          slug?: string
        }
      ) {
        await api(
          slug ? `/categories/${slug}` : '/categories',
          slug ? 'PUT' : 'POST',
          input
        )
        await revalidator.revalidate()
      },
      /** 上移（-1）或下移（+1） */
      moveCategory(slug: string, dir: -1 | 1) {
        const list = [...db.categories]
        const i = list.findIndex((c) => c.id === slug)
        const j = i + dir
        if (i < 0 || j < 0 || j >= list.length) return
        ;[list[i], list[j]] = [list[j], list[i]]
        setDb((d) => ({ ...d, categories: list }))
        api('/categories', 'PUT', { order: list.map((c) => c.id) }).catch(fail)
      },
      /** 新增（id 為 null）或更新品牌；失敗時丟出錯誤 */
      async saveBrand(
        id: null | number,
        input: Omit<AdminBrand, 'count' | 'id'>
      ) {
        await api(id ? `/brands/${id}` : '/brands', id ? 'PUT' : 'POST', input)
        await revalidator.revalidate()
      },
      async deleteBrand(id: number) {
        await api(`/brands/${id}`, 'DELETE')
        await revalidator.revalidate()
      },
      setLowAt(n: number) {
        const lowAt = Math.max(0, n)
        setDb((d) => ({ ...d, lowAt }))
        api('/settings/low-stock', 'PUT', { value: lowAt }).catch(fail)
      },
    }
  }, [db, revalidator, sheet, sheetOpen, sheetSeq])
}

const nextPoId = (ps: Purchase[]) =>
  'PO' +
  String(
    ps.reduce((a, p) => Math.max(a, parseInt(p.id.slice(2), 10) || 0), 0) + 1
  ).padStart(3, '0')

type AdminStore = ReturnType<typeof useAdminState>

const AdminContext = createContext<AdminStore | null>(null)

export function AdminProvider({
  children,
  data,
}: {
  children: React.ReactNode
  data: AdminData
}) {
  const store = useAdminState(data)
  return <AdminContext value={store}>{children}</AdminContext>
}

export function useAdmin() {
  const ctx = useContext(AdminContext)
  if (!ctx) throw new Error('useAdmin 必須在 AdminProvider 內使用')
  return ctx
}
