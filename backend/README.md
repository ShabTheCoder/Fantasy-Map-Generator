# Server-side generation

This branch adds a Node.js API that runs the existing Azgaar generation pipeline inside an isolated worker thread. The browser UI and SVG rendering remain client-side for now.

## Current scope

- Loads the current model pipeline through Vite's SSR module loader.
- Runs each generation in an isolated worker thread, so jobs do not share mutable grid, pack, or options globals.
- Allows one generation at a time on this personal instance.
- Accepts 1,000–20,000 grid points locally; the Render Blueprint caps generation at 10,000 until memory use has been measured.
- Holds the most recent result in memory. Results are lost when the service restarts.
- Does not yet switch the existing frontend's Generate action to the API; that is the next integration milestone.

## Local run

Use Node.js 24 or newer.

~~~sh
npm ci --include=dev
NETLIFY=true npm run build
API_TOKEN=choose-a-local-secret npm start
~~~

The web app is served from the same Node service. The generation API requires a bearer token when API_TOKEN is set. Production startup refuses to run without API_TOKEN.

## API

All paths except GET /api/health require Authorization: Bearer YOUR_API_TOKEN.

Create a world:

~~~sh
curl -X POST http://localhost:3000/api/generations \
  -H 'Authorization: Bearer YOUR_API_TOKEN' \
  -H 'Content-Type: application/json' \
  -d '{"seed":"my-world-01","width":1280,"height":800,"points":10000,"template":"continents"}'
~~~

The response is HTTP 202 with a job id. Poll the job:

~~~sh
curl http://localhost:3000/api/generations/JOB_ID \
  -H 'Authorization: Bearer YOUR_API_TOKEN'
~~~

Fetch the result when the job state is completed:

~~~sh
curl http://localhost:3000/api/generations/JOB_ID/result \
  -H 'Authorization: Bearer YOUR_API_TOKEN'
~~~

The result contains summary and world objects (grid, pack, and options). Typed arrays are encoded as tagged base64 values. The browser integration must revive those values before passing them to the existing renderers.

## Render notes

The root render.yaml defines a free web service in Singapore for an initial deployment check. Free instances have 512 MB RAM, spin down after inactivity, and use ephemeral local storage. The configured 10,000-point ceiling is a conservative experiment, not a guarantee that the free instance has enough memory for every generation. If a worker is terminated by memory pressure, lower MAX_GENERATION_POINTS or use a larger plan only after reviewing its cost.
