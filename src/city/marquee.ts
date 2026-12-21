export const PLACARD=40 // The tower's original lettering is outside the atlas.
export const RATE=.059, STEP=3, STAGGER=.11, FADE_IN=.927, FADE_OUT=.995

/** A deck has eight posters. Odd starting slots advance by three and
 * even ones move back by three. On every beat these are four disjoint
 * swaps, so no screen has to wait with its neighbour's poster showing.
 * The odd starter identifies the pair. Interleave the two deck formats.
 * Keep these expressions paired with signRadiance in display.ts. */
export function slidePhase(scene:number,beat:number,stride:number) {
  const lead=scene+Math.floor(beat)*stride+Math.min(stride,0)
  const pair=(Math.floor(lead*.5)+1)&3
  return beat+STAGGER*(2*pair+(scene<8?1:0))
}
