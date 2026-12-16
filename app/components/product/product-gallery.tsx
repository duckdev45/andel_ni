import type { Product } from '~/lib/catalog'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'

import { cn } from '~/lib/utils'

const shotNo = (i: number) => String(i + 1).padStart(2, '0')

// 後台上傳的照片依排序排開，第一張是主圖（封面）
const shotName = (i: number) => (i === 0 ? '主圖' : `照片 ${shotNo(i)}`)

// 橫向捲動不顯示捲軸（手機靠滑動、桌機靠箭頭與縮圖）
const NO_SCROLLBAR = '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

const ARROW =
  'absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center border border-line bg-background/85 transition-opacity hover:bg-background disabled:pointer-events-none disabled:opacity-0'

export function ProductGallery({
  product: p,
  soldOut,
}: {
  product: Product
  soldOut: boolean
}) {
  const photos = p.images?.length ? p.images : [p.image]
  const many = photos.length > 1
  const [shot, setShot] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const thumbs = useRef<HTMLDivElement>(null)
  const alt =
    `${p.brand} ${p.name}` +
    (p.variants ? `，${p.variants.options.map((o) => o.label).join('、')}` : '')

  /** 大圖捲到第 i 張；目前張數由 onScroll 同步，滑動與點擊共用同一條路 */
  const goTo = (i: number) => {
    const el = track.current
    if (!el) return
    el.scrollTo({ behavior: 'smooth', left: i * el.clientWidth })
  }

  const onScroll = () => {
    const el = track.current
    if (!el) return
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i === shot) return
    setShot(i)
    // 縮圖列跟著捲，讓目前這張保持在可視範圍
    const row = thumbs.current
    const btn = row?.children[i] as HTMLElement | undefined
    if (row && btn)
      row.scrollTo({
        behavior: 'smooth',
        left: btn.offsetLeft - (row.clientWidth - btn.offsetWidth) / 2,
      })
  }

  return (
    <section
      className='flex min-w-0 flex-col gap-3 py-6 lg:border-r lg:border-border lg:pr-6'
      aria-label='商品照片'
    >
      <figure className='relative m-0 aspect-square overflow-hidden border border-line bg-tone-table'>
        <div
          className={cn(
            'flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain',
            NO_SCROLLBAR
          )}
          ref={track}
          onScroll={onScroll}
        >
          {photos.map((src, i) => (
            <img
              key={src}
              className='size-full shrink-0 snap-center object-cover'
              alt={i === 0 ? alt : `${alt}（${shotName(i)}）`}
              draggable={false}
              loading={i === 0 ? 'eager' : 'lazy'}
              src={src}
            />
          ))}
        </div>
        {many && (
          <>
            <button
              type='button'
              className={cn(ARROW, 'left-3')}
              aria-label='上一張'
              disabled={shot === 0}
              onClick={() => goTo(shot - 1)}
            >
              <ChevronLeft className='size-5' aria-hidden />
            </button>
            <button
              type='button'
              className={cn(ARROW, 'right-3')}
              aria-label='下一張'
              disabled={shot === photos.length - 1}
              onClick={() => goTo(shot + 1)}
            >
              <ChevronRight className='size-5' aria-hidden />
            </button>
          </>
        )}
        {soldOut && (
          <span className='pointer-events-none absolute inset-0 grid place-items-center bg-background/55'>
            <span className='border border-line bg-background px-4 py-2 text-base font-medium'>
              已售完
            </span>
          </span>
        )}
        <figcaption className='absolute inset-x-0 bottom-0 flex justify-between border-t border-line bg-background px-3.5 py-2.5 font-mono text-xs'>
          <span>
            FIG.{shotNo(shot)}
            {shot === 0 && ' — 主圖'}
          </span>
          <span>
            {shotNo(shot)} / {shotNo(photos.length - 1)}
          </span>
        </figcaption>
      </figure>

      {many && (
        <div
          className={cn(
            'flex snap-x gap-2 overflow-x-auto sm:gap-3',
            NO_SCROLLBAR
          )}
          ref={thumbs}
        >
          {photos.map((src, i) => {
            const on = i === shot
            return (
              <button
                key={src}
                type='button'
                className={cn(
                  // 一列固定露出 4 張，多的往右滑
                  'relative flex aspect-square w-[calc((100%-1.5rem)/4)] shrink-0 snap-start items-end overflow-hidden bg-tone-table p-1.5 text-left font-mono text-[11px] leading-tight text-caption sm:w-[calc((100%-2.25rem)/4)] sm:p-2',
                  on ? 'border-2 border-line' : 'border border-border'
                )}
                aria-label={shotName(i)}
                aria-pressed={on}
                onClick={() => goTo(i)}
              >
                <img
                  className='absolute inset-0 size-full object-cover'
                  alt=''
                  loading='lazy'
                  src={src}
                />
                <span className='relative bg-background/85 px-1'>
                  {shotNo(i)}
                  {i === 0 && ' 主圖'}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
