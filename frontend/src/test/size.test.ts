import { describe, expect, it } from 'vitest'
import { fileSize } from '../pages/size'

describe('fileSize', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [1536, '1.5 KB'],
    [1024 * 1024 - 1, '1.0 MB'],
    [200 * 1024 * 1024, '200.0 MB'],
    [3 * 1024 ** 3, '3.0 GB'],
  ])('prints %i bytes as %s', (bytes, text) => {
    expect(fileSize(bytes)).toBe(text)
  })
})
