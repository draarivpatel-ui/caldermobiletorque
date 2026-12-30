# CalderMobileTorque

This browser tool balances hierarchical hanging mobiles and checks rotational clearance. It is for someone designing a kinetic sculpture who wants to adjust rods, fins, and drop wires and export the resulting plans.

Try it at aariv.xyz/caldermobiletorque/

## Open locally

Open `index.html` in a browser. To try the service worker, run `python3 -m http.server 8000` from this folder and open the local address it prints. No package install is needed.

## Tests

Run `npm test` with Node.js for the 9 tests and `npm run check` for a syntax check.

## What it does not do

It does not simulate air flow, material strength, or a physical build. Clearance uses simplified rotational envelopes and vertical intervals, so a clear result does not guarantee that real parts will not collide.

## How the maths works

`src/caldermobiletorque_engine.js` holds the statics. For each rod it places the pivot at `L * (rightMass + rodMass / 2) / totalMass`, balancing the attachment moments and the uniform rod's own weight. It then combines subtree masses and sweep radii, checks sibling envelopes against the requested clearance, and applies optional drop-wire or rod-arm adjustments.

## AI assistance

AI coding tools wrote most of the code and tests.
