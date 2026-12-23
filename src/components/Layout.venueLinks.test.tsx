// T57.3, from its review: / and /book are one page, so its header links keep the day and sport being chosen there.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/AuthContext'
import { authState } from '../test/authState'
import { Layout } from './Layout'

vi.mock('../features/venue/api', async (importOriginal) => ({ ...(await importOriginal<object>()), fetchSocialLinks: vi.fn().mockResolvedValue([]) }))
vi.mock('../features/catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()), fetchVenueSettings: vi.fn().mockResolvedValue({ name: 'Rally Point' }),
}))

it.each([
  ['/?date=2030-01-07&sport=tennis', '/book?date=2030-01-07&sport=tennis', '/?date=2030-01-07&sport=tennis'],
  ['/book?date=2030-01-07', '/book?date=2030-01-07', '/?date=2030-01-07'],
  ['/book/checkout?court=A&date=2030-01-07', '/book', '/'],
])('on %s, Book goes to %s and the venue name to %s', async (path, book, home) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={authState('anon')}><MemoryRouter initialEntries={[path]}><Layout /></MemoryRouter></AuthContext.Provider>
    </QueryClientProvider>,
  )
  expect(screen.getByRole('link', { name: 'Book' })).toHaveAttribute('href', book)
  expect(await screen.findByRole('link', { name: 'Rally Point' })).toHaveAttribute('href', home)
})
