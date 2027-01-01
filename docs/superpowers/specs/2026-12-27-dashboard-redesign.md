# Dashboard redesign

**Why:** the first screen was five equal stat boxes, mostly dashes, under a large 3D scene. A
visitor could not tell what the system achieves without launching a run.

**What it does now**

- Leads with one sentence, "11 of every 100 attacks got through", over a 100-mark strip that
  updates each round. False alarms, F1, accuracy and privacy spent sit below it.
- Opens on the saved experiments (`GET /api/results`) and compares what each privacy budget costs.
  Launching a run switches to it; picking a saved run switches back.
- Steppers, a switch and segmented choices replace the dropdowns. The launch button shows progress.
- Dark by default, with a remembered light theme.

**Rules followed**

- Three brand colours in 60-30-10 proportions. Ink `#111314` and its greys are the page, green
  `#afd472` is the hero and attacks caught, red `#a62c37` is the New run panel, selection and
  attacks missed. Green is too faint on white, so caught marks are ink in the light theme. On dark
  panels missed marks use a lighter tint of the red.
- The hero is a Three.js scene of the result on screen: 100 dots for 100 attacks, dark ones stop at
  the shield and red ones get through. It can be paused, stands still for reduced motion, and stops
  drawing when scrolled out of view.
- Neofolia is for the headline and the product name only; it is hard to read small. The file goes in
  `frontend/public/fonts/neofolia.woff`, which git ignores. Manrope covers
  for it when it is missing.
- Body text is Manrope (SIL Open Font License), served by the site itself. It has a real ε and
  equal-width digits, so numbers hold still during training. Flow ids use Geist Mono.
- Every padding, margin and gap is 8px or a multiple of it.
- Motion only shows a state change, stays at 300 ms or less, and is reduced when the system asks.
- Every control works from the keyboard.

**Sources:** controls in `frontend/components/watermelon` are adapted from Watermelon UI (MIT).
GrayBlocks has no React version, so it only informed the neutral style. Motion follows Emil
Kowalski's design engineering skill; layout follows Impeccable.
