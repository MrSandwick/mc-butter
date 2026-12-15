/* 8x8 pixel textures, painted as [colour, x, y, width, height]. Drawn for this page. */
export type Texture = [string, number, number, number, number][]

const speckle = (colour: string, spots: [number, number][]): Texture =>
  spots.map(([x, y]) => [colour, x, y, 1, 1])

const dirt: Texture = [
  ['#8a5a33', 0, 0, 8, 8],
  ...speckle('#6f4526', [[1, 3], [5, 2], [3, 5], [6, 6], [0, 7], [4, 7], [7, 4]]),
  ...speckle('#a06d42', [[2, 4], [6, 3], [1, 6], [4, 3], [5, 5]]),
]
const grassTop: Texture = [
  ['#6faa3c', 0, 0, 8, 8],
  ...speckle('#82c04a', [[1, 1], [4, 0], [6, 2], [2, 4], [5, 5], [0, 6], [7, 7], [3, 7]]),
  ...speckle('#5c9431', [[3, 2], [0, 3], [6, 4], [4, 6], [1, 5], [7, 1]]),
]
const grassSide: Texture = [
  ...dirt,
  ['#6faa3c', 0, 0, 8, 2],
  ['#6faa3c', 0, 2, 1, 1], ['#6faa3c', 2, 2, 1, 2], ['#6faa3c', 3, 2, 1, 1],
  ['#6faa3c', 5, 2, 1, 1], ['#6faa3c', 7, 2, 1, 2],
]
const benchTop: Texture = [
  ['#c9975a', 0, 0, 8, 8],
  ['#6b431f', 0, 0, 8, 1], ['#6b431f', 0, 7, 8, 1], ['#6b431f', 0, 0, 1, 8], ['#6b431f', 7, 0, 1, 8],
  ['#8d5f2f', 2.9, 1, 0.4, 6], ['#8d5f2f', 4.9, 1, 0.4, 6],
  ['#8d5f2f', 1, 2.9, 6, 0.4], ['#8d5f2f', 1, 4.9, 6, 0.4],
]
const benchFrame: Texture = [
  ['#b9854a', 0, 0, 8, 8], ['#8d5f2f', 0, 3, 8, 0.5], ['#8d5f2f', 0, 6, 8, 0.5],
  ['#6b431f', 0, 0, 8, 1.4], ['#6b431f', 0, 1.4, 1, 6.6], ['#6b431f', 7, 1.4, 1, 6.6],
]
const benchSaw: Texture = [
  ...benchFrame,
  ['#d8d8d2', 2, 2.5, 4, 2], ['#4a2d12', 2, 4.5, 1, 2],
  ...speckle('#d8d8d2', [[3, 4.5], [5, 4.5]]),
]
const benchHammer: Texture = [...benchFrame, ['#9a9a94', 2, 2.5, 4, 1.6], ['#4a2d12', 3.5, 4, 1, 3]]

/** Top, left and right faces of the cube-shaped blocks. */
export const FACES = {
  grass: [grassTop, grassSide, grassSide],
  bench: [benchTop, benchSaw, benchHammer],
}
