# NetLab 3D

NetLab 3D is an interactive network laboratory for building and observing simulated network topologies. Arrange devices in a 3D workspace, configure links and network behavior, then watch packets move through the network in real time.

## Features

- Build topologies with routers, switches, hubs, firewalls, gateways, bridges, repeaters, modems, internet nodes, servers, desktops, laptops, phones, and printers.
- Configure wired or wireless links, point-to-point or multipoint connections, duplex mode, latency, and bandwidth.
- Simulate TCP and UDP traffic with routing choices (Dijkstra, DSDV, AODV, and DSR) and queue disciplines (DropTail, RED, and Fair Queuing).
- Observe packet movement, packet headers, routing information, link health, queue behavior, and network statistics.
- Inject failures and noise to explore retransmissions, collisions, congestion, packet drops, and route changes.
- Compare routing algorithms and inspect metrics such as delivery ratio, average delay, throughput, hops, and control overhead.
- Use built-in scenarios, undo/redo edits, and import or export topology JSON files.
- Sign in with Google to save and load topologies in Firebase.

## Live Site

[LIVE SITE](https://netlab3d.vatsal.live/)

## Getting started

### Requirements

- Node.js and npm
- A modern browser with WebGL support

### Install and run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Vite's development server is configured to listen on all network interfaces.

### Build and preview

```bash
npm run build
npm run preview
```

The production build is written to `dist/`.

## Firebase configuration

Firebase is used for Google sign-in and cloud-saved topologies. Local simulation and JSON import/export do not require a Firebase project.

1. Create a Firebase project and register a web app.
2. Enable Google as an Authentication provider.
3. Create a Cloud Firestore database.
4. Copy `.env.example` to `.env.local` and fill in the Firebase web app values:

   ```dotenv
   VITE_FIREBASE_API_KEY="your-api-key"
   VITE_FIREBASE_AUTH_DOMAIN="your-project.firebaseapp.com"
   VITE_FIREBASE_PROJECT_ID="your-project-id"
   VITE_FIREBASE_STORAGE_BUCKET="your-project.appspot.com"
   VITE_FIREBASE_MESSAGING_SENDER_ID="your-sender-id"
   VITE_FIREBASE_APP_ID="your-app-id"
   VITE_FIREBASE_MEASUREMENT_ID="your-measurement-id"
   ```

5. Apply the Firestore security rules in `firestore.rules` to your database. The rules restrict saved topology access to its owner and require a verified account for writes.
6. Restart the development server after changing environment variables.

The `VITE_` variables are included in browser code; they are configuration, not secrets. Keep access control in Firebase Authentication and Firestore security rules.

## Using the simulator

- Choose a scenario in **Topologies** to load a starter network.
- Use the **Devices** controls to add equipment. Start connection mode, then select two devices to create a link.
- Select a device or link to inspect and edit its properties.
- In the **Lab** controls, choose TCP or UDP, a routing algorithm, and a queue discipline. Start or stop the simulation, send traffic, or inject a failure.
- Open **Compare** to view routing algorithm metrics for the current network.
- Open **Packet Inspector** to inspect active packets and packet-log entries.
- Import or export a topology as JSON from **Topologies** or the lab controls.
- Use `Ctrl`/`Cmd` + `Z` to undo, `Ctrl` + `Y` or `Ctrl`/`Cmd` + `Shift` + `Z` to redo, `H` to collapse or show the controls, and `Esc` to cancel a pending connection or selection.

Built-in scenarios include **Office Network**, **Resilient Mesh & DMZ**, **Wireless Ad-Hoc (AODV/DSR)**, and **Bottleneck & Queue Lab**.

## Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server on port 3000. |
| `npm run build` | Bundle the app for production. |
| `npm run preview` | Serve the production build locally. |
| `npm run lint` | Run the TypeScript compiler without emitting files. |

## Project structure

```text
src/
  components/   Application controls, inspector, and topology modal
  lib/           Firebase authentication and topology persistence
  sim/           Network model, simulation engine, presets, and JSON I/O
  three/         Three.js scene, device models, and materials
  App.tsx        Application state and simulator orchestration
  main.tsx       React application entry point
```

The frontend is built with React, TypeScript, Vite, Tailwind CSS, and Three.js. Firebase Authentication and Cloud Firestore provide optional account and cloud-save functionality.

Made With Love ❤️ By Vatsal
