export const CHAIN = ['punchR', 'punchL', 'kick', 'uppercut', 'slam'] as const
export type Strike = typeof CHAIN[number]

/** Reach is measured from the player's centre line to the striking
 * surface of the glove or shoe. Height is measured from the feet.
 * The travel controller and the suit use the same contact in metres. */
export const STRIKES = {
  punchR:   { time: .28, damage: 8,  reach: .966, height: 1.28, surfaceY:  .038 },
  punchL:   { time: .31, damage: 8,  reach: .988, height: 1.25, surfaceY:  .053 },
  kick:     { time: .38, damage: 12, reach: .946, height: 1.13, surfaceY: -.011 },
  uppercut: { time: .37, damage: 13, reach: .657, height: 1.24, surfaceY: -.069 },
  slam:     { time: .51, damage: 18, reach: .652, height:  .83, surfaceY:  .154 },
}
