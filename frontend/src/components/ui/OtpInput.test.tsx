import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import OtpInput from './OtpInput'

const Harness = ({ onComplete }: { onComplete?: (v: string) => void }) => {
  const [v, setV] = useState('')
  return (
    <>
      <OtpInput value={v} onChange={setV} onComplete={onComplete} />
      <output data-testid="val">{v}</output>
    </>
  )
}

const val = () => screen.getByTestId('val').textContent

it('advances box to box and reports completion', async () => {
  const onComplete = vi.fn()
  render(<Harness onComplete={onComplete} />)
  const boxes = screen.getAllByRole('textbox')
  for (let i = 0; i < 6; i++) await userEvent.type(boxes[i], String(i + 1))
  expect(val()).toBe('123456')
  expect(onComplete).toHaveBeenCalledWith('123456')
})

it('ignores non-digits', async () => {
  render(<Harness />)
  const boxes = screen.getAllByRole('textbox')
  await userEvent.type(boxes[0], 'a')
  expect(val()).toBe('')
})

it('backspace clears the current box, then steps back', async () => {
  render(<Harness />)
  const boxes = screen.getAllByRole('textbox')
  await userEvent.type(boxes[0], '1')
  await userEvent.type(boxes[1], '2')
  expect(val()).toBe('12')
  // Focus is on box 2 (empty); first Backspace steps back and clears box 1.
  await userEvent.keyboard('{Backspace}')
  expect(val()).toBe('1')
  await userEvent.keyboard('{Backspace}')
  expect(val()).toBe('')
})

it('distributes a pasted code across the boxes', async () => {
  const onComplete = vi.fn()
  render(<Harness onComplete={onComplete} />)
  const user = userEvent.setup()
  await user.click(screen.getAllByRole('textbox')[0])
  await user.paste('987613')
  expect(val()).toBe('987613')
  expect(onComplete).toHaveBeenCalledWith('987613')
})

it('spreads a full code autofilled into one box (authenticator fill)', async () => {
  const onComplete = vi.fn()
  render(<Harness onComplete={onComplete} />)
  // Autofill arrives as a single change event carrying the whole code.
  fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: '424242' } })
  expect(val()).toBe('424242')
  expect(onComplete).toHaveBeenCalledWith('424242')
})
