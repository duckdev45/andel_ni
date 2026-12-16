import type { Product } from '~/lib/catalog'

import { useState } from 'react'

import { cn } from '~/lib/utils'

const shotNo = (i: number) => String(i + 1).padStart(2, '0')

// 後台上傳的照片依排序排開，第一張是主圖（封面）
const shotName = (i: number) => (i === 0 ? '主圖' : `照片 ${shotNo(i)}`)

export function ProductGallery({
  product: p,
  soldOut,
}: {
  product: Product
  soldOut: boolean
}) {
  const photos = p.images?.length ? p.images : [p.image]
  const [shot, setShot] = useState(0)
  const alt =
    `${p.brand} ${p.name}` +
    (p.variants ? `，${p.variants.options.map((o) => o.label).join('、')}` : '')

  return (
    <section
      className='flex min-w-0 flex-col gap-3 py-6 lg:border-r lg:border-border lg:pr-6'
      aria-label='商品照片'
    >
      <figure className='relative m-0 aspect-square overflow-hidden border border-line bg-tone-table'>
        <img
          className='absolute inset-0 size-full object-cover'
          alt={shot === 0 ? alt : `${alt}（${shotName(shot)}）`}
          src={photos[shot]}
        />
        {soldOut && (
          <span className='absolute inset-0 grid place-items-center bg-background/55'>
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

      {photos.length > 1 && (
        <div className='grid grid-cols-4 gap-2 sm:gap-3'>
          {photos.map((src, i) => {
            const on = i === shot
            return (
              <button
                key={src}
                type='button'
                className={cn(
                  'relative flex aspect-square items-end overflow-hidden bg-tone-table p-1.5 text-left font-mono text-[11px] leading-tight text-caption sm:p-2',
                  on ? 'border-2 border-line' : 'border border-border'
                )}
                aria-label={shotName(i)}
                aria-pressed={on}
                onClick={() => setShot(i)}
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
