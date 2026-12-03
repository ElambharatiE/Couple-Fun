import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { RouteError } from './RouteError'

function renderThrowing(message: string) {
  const Boom = () => {
    throw new Error(message)
  }
  const router = createMemoryRouter([{ path: '/', element: <Boom />, errorElement: <RouteError /> }])
  return render(<RouterProvider router={router} />)
}

describe('RouteError', () => {
  it('shows a generic recovery screen for render errors', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    renderThrowing('kaboom')
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('explains a failed lazy chunk load as a new version', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    renderThrowing('Failed to fetch dynamically imported module: /assets/x.js')
    expect(screen.getByRole('alert')).toHaveTextContent('A new version of True Lover is available')
  })
})
