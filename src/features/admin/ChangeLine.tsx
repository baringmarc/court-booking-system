import { ArrowDown, ArrowUp } from 'lucide-react'
import { comparisonText, type Comparison } from './headline'

type Props = {
  c: Comparison
  format: (n: number) => string
  /** What it's compared with, in full ("yesterday by 4 PM"): the screen-reader words and the tooltip. */
  against: string
  /** A shorter label for the screen ("yesterday"). */
  shown?: string
  unit?: 'percent' | 'amount'
  /** Which way is good news: up (the default), down (refunds) or neither (fees). */
  polarity?: 'up-good' | 'down-good' | 'neutral'
  as?: 'p' | 'span'
}

type Tone = 'good' | 'bad' | 'neutral'

function toneOf(direction: Comparison['direction'], polarity: NonNullable<Props['polarity']>): Tone {
  if (polarity === 'neutral' || (direction !== 'up' && direction !== 'down')) return 'neutral'
  return (direction === 'up') === (polarity === 'up-good') ? 'good' : 'bad'
}

/**
 * T40.8: a change against an earlier figure, "↑ 8% vs yesterday", green for good news and red for bad (by `polarity`).
 * The arrow icon and the words carry the direction too, so colour is never the only signal; a screen reader hears
 * the full comparison ("Up 8% on yesterday by 4 PM").
 */
export function ChangeLine({ c, format, against, shown, unit, polarity = 'up-good', as: Tag = 'p' }: Props) {
  const { visual, text } = comparisonText(c, format, against, { shown, unit })
  const Icon = c.direction === 'up' ? ArrowUp : c.direction === 'down' ? ArrowDown : null
  return (
    <Tag
      className={`small change-line${Tag === 'span' ? ' block' : ''}`}
      data-direction={c.direction}
      data-tone={toneOf(c.direction, polarity)}
      title={shown !== undefined && shown !== against ? `Compared with ${against}` : undefined}
    >
      <span aria-hidden="true">
        {Icon && <Icon className="change-icon" size="1em" strokeWidth={2.5} aria-hidden="true" />}
        {visual}
      </span>
      <span className="sr-only">{text}</span>
    </Tag>
  )
}
