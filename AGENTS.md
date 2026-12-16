# AndelNI 購物網站

規格：`docs/架構與規格.md`（與設計稿衝突時以規格為準）。

## 架構

- React Router v8（framework 模式、SSR）跑在 Cloudflare Worker（`workers/app.ts`）。
- `/api/*` 是 Hono（`workers/api/`）；其餘交給 React Router，loader 用 `dbFrom(context)` 取 D1（`app/lib/context.ts`）。
- D1 schema 在 `migrations/`（規格第 8 節）；商品讀取 `app/lib/db/products.server.ts`（loader 與 API 共用）。
- 已接 D1：首頁、商品頁、sitemap、`/api/products`、後台商品與庫存（讀 `app/lib/db/admin.server.ts`，寫 `workers/api/admin.ts`）。照片存 R2（binding `IMAGES`，網址 `imageUrl()`）。會員（註冊、登入、session 在 D1，`useUser()` 讀 root loader，`useAuth()` 呼叫 `/api/auth/*`；尚無 Email 驗證）。購物車（訪客 localStorage、會員 D1 `carts`，登入時合併；`app/lib/cart.tsx`）。下單與會員訂單（`/api/orders`、`app/lib/db/orders.server.ts`；逾時取消靠 Worker 排程）。綠界付款（`/api/payments/*`，規格 6.3；本機與 staging 用綠界測試特店）。後台訂單（列表、改狀態、取消／退回放回現貨庫存、包材費；`PATCH /api/admin/orders/:no`）、進貨（`purchases`）、記帳設定（`settings` 的 `ledger`）、分類與品牌（`/admin/catalog`；前台分類由 root loader 讀，`useCategories()`）；後台型別與損益公式在 `app/lib/admin.ts`。仍是假資料：收件資訊、超商門市選擇（`app/lib/mock/*`）；`app/lib/catalog.ts` 只剩型別、工具與種子資料來源。
- 環境：正式 `andelni`（main，andelni.com）、staging `andelni-staging`（dev，staging.andelni.com），見規格 11.2、11.4。照片網址依環境走 `img.andelni.com`／`img-staging.andelni.com`，本機走 `/img/`（`vite.config.ts`）。
- 後台存取保護：密碼＋Email 驗證碼（Resend，`workers/mail.ts`），在 Worker 層（`workers/auth/admin.ts`）；設定 `pnpm admin:setup`，規劃見 `docs/後台存取保護.md`。
- UI：Tailwind v4 + shadcn/ui（`app/components/ui`，直角）。色票、字體 token 在 `app/app.css`。

## 目錄

- `app/routes.ts`：路由表。`store-layout`（首頁、商品頁）、`plain-layout`（購物車、結帳、會員、政策）、`admin/layout`（後台）。
- 商品編號 `AN0014`（`code`，永不重用）、網址 `/products/an0014-<slug>`（`productPath()`）、規格層級 `sku`；見規格 5.1a。
- `app/components/store`：頁首、頁尾、商品卡、標題元件。其他區域元件放 `app/components/<區域>/`。

## 指令

- `pnpm dev`／`pnpm build`／`pnpm typecheck`／`pnpm lint`／`pnpm format`／`pnpm test`
- 本機資料庫：`pnpm db:migrate`、`pnpm db:seed`（第一次開發前跑）
- 部署：`pnpm deploy:staging`（dev）、`pnpm run deploy`（正式，main）
- 提交前：`pnpm lint && pnpm test && pnpm format:check && pnpm typecheck`

## 上線流程（agent 可全程代跑）

- 工具：`gh`（已登入，git 走 HTTPS＋`gh auth setup-git`）、`npx wrangler`（已登入）。`main` 有保護，只能經 PR、CI（`check`）通過才能 merge；不需 review。
- 一般：在 `dev` 開發 → push（staging 自動部署）→ PR `dev` → `main`。
- 緊急修正：從 `main` 開 `hotfix/xxx` → PR 回 `main`（規格 11.3）。
- **CI 通過後 agent 可自行 merge**（`gh pr merge --merge --delete-branch`）；merge 後 Workers Builds 自動部署正式站。
- 上線後：`npx wrangler deployments list --name andelni` 確認新部署、實測頁面；把 `main` 合回 `dev`；打 tag `vYYYY.MM.DD`（同日多次加 `.2`）。

## 慣例

- pnpm、Node 22（`mise.toml`）。prettier：無分號、單引號。eslint：perfectionist 排序 import / JSX props、jsx-a11y、react-hooks。
- 註解用繁體中文；路由 `meta` 標題格式「xxx｜AndelNI」。
