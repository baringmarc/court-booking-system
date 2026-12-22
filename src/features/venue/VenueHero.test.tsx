// T11.24: the address under the venue's name (T57.3 removed the quick facts that sat beside it).
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { VenueAddress } from './VenueInfo'

const MAPS = 'https://maps.app.goo.gl/E2eAyalaTriangle'

describe('VenueAddress', () => {
  it('with a valid Maps link: the address is a link opening a new tab', () => {
    render(<VenueAddress address="123 Rizal Ave, Makati City" mapsUrl={MAPS} />)
    const link = screen.getByRole('link', { name: /123 Rizal Ave, Makati City/ })
    expect(link).toHaveAttribute('href', MAPS)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveTextContent('(opens Google Maps in a new tab)')
  })

  it('with no link: plain text', () => {
    render(<VenueAddress address="123 Rizal Ave, Makati City" mapsUrl="" />)
    expect(screen.getByText('123 Rizal Ave, Makati City')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('with an invalid link: plain text', () => {
    render(<VenueAddress address="123 Rizal Ave" mapsUrl="https://maps.google.com.evil.test/x" />)
    expect(screen.getByText('123 Rizal Ave')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('a blank address renders nothing, even with a link', () => {
    const { container } = render(<VenueAddress address="   " mapsUrl={MAPS} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('keeps line breaks and never truncates a long address', () => {
    const long = 'Unit 4, Very Long Building Name Tower\nSome Street, Barangay Poblacion, Makati City 1210'
    render(<VenueAddress address={long} mapsUrl="" />)
    const el = screen.getByText((_, n) => n?.textContent === long && n.classList.contains('pre-line'))
    expect(el).toBeInTheDocument()
  })
})
