# PRISM verification hooks

- `data-testid="immersive-world"`: readiness, asset count, selection, exploration mode and search state.
- Development-only `window.__three`: renderer, scene and camera for scene audits.
- Development-only `window.__prismCamera.state()`, `.sim(seconds)` and `.key(code, held)`: deterministic movement checks.
- `?token=btc-bitcoin`: focus a real token using its provider identity.
- Keyboard: 1 fly, 2 walk, 3 tour, P pause/play, F in-world search, Escape home, WASD movement, Shift sprint.
- Fly mode: wheel and pinch zoom toward the pointer's ground intersection.

- No persistent HUD. Keyboard shortcuts remain available; F opens on-demand search and token terminals expose contracts and links.
- The initial camera frames the circuit and swarm base; selecting a token still focuses its chart.

- B focuses the swarm base; ?stats enables performance readout. P pauses visual animation.
- data-swarm-base and data-processed-jobs expose camera and worker state; data-paused exposes pause state.

- Development-only `window.__prismSim(seconds)` fast-forwards up to 600 seconds and returns pipeline totals including peer exchanges.
