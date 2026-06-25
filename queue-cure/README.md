# Queue Cure '26 🏥

> A real-time clinic queue management system — replaces paper token slips with a live digital display.

---

## What does this app do?

Imagine a small clinic. Patients walk in and get a token number (like "A 001", "A 002"). They sit and wait until their number is called. This app makes that process digital:

- The **receptionist** uses one screen to add patients and call the next person.
- The **waiting room TV / patients' phones** show a live screen that updates automatically — no page refresh needed.

---

## How it works (simple version)

```
Receptionist adds a patient → Server saves them → All screens update instantly
Receptionist clicks "Call Next" → Server marks patient as "serving" → All screens update
```

The magic behind instant updates is **Socket.io** — it keeps an open connection between the server and all browsers, so when anything changes, everyone sees it immediately.

---

## Tech stack (what each piece does)

| Tool | What it is | Why we use it |
|------|-----------|---------------|
| **Node.js** | JavaScript that runs on your computer/server (not in a browser) | Powers the backend |
| **Express.js** | A web framework for Node.js | Handles the API routes (add patient, call next, etc.) |
| **Socket.io** | A real-time messaging library | Pushes live updates to all connected browsers |
| **MongoDB** | A database (like a spreadsheet that your code can read/write) | Stores the queue so it survives server restarts |
| **Mongoose** | A helper library for MongoDB | Makes it easier to define and work with data |
| **dotenv** | Reads your `.env` config file | Lets you configure settings without changing code |

> **No MongoDB?** No problem. The app automatically falls back to keeping everything in memory (data will be lost when the server restarts, but it works for demos).

---

## Folder structure explained

```
queue-cure-26/
├── server/
│   └── index.js          ← The entire backend: API + database + real-time
├── client/
│   └── public/
│       └── index.html    ← The entire frontend: receptionist + patient screens
├── .env.example          ← Template for your config (copy to .env)
├── package.json          ← Lists all dependencies and scripts
└── README.md             ← You are here
```

---

## Getting started (step by step)

### Step 1 — Make sure Node.js is installed

Open your terminal and type:
```bash
node --version
```
You should see something like `v18.x.x`. If you get an error, download Node.js from https://nodejs.org (get the LTS version).

### Step 2 — Download / unzip the project

Unzip `queue-cure-26.zip` somewhere on your computer. Then open your terminal and navigate into the folder:
```bash
cd queue-cure-26
```

### Step 3 — Install dependencies

```bash
npm install
```

This reads `package.json` and downloads all the libraries the app needs into a `node_modules/` folder. It only takes a minute.

### Step 4 — Set up your config

```bash
cp .env.example .env
```

Open the new `.env` file if you want to change settings (like the MongoDB URL). For a quick demo you don't need to change anything.

### Step 5 — Start the server

```bash
npm start
```

You should see:
```
✅ MongoDB connected        ← (or a warning if MongoDB isn't installed — that's fine)
🚀 Queue Cure '26 running at http://localhost:3000
```

### Step 6 — Open the app

Open two browser tabs:
- **Receptionist**: http://localhost:3000/receptionist
- **Patient display**: http://localhost:3000/patient

Try adding a patient in the receptionist tab — the patient display tab should update instantly!

---

## Dev mode (auto-restart when you edit files)

```bash
npm run dev
```

Uses `nodemon` to watch for file changes. Handy during development so you don't have to manually restart after every edit.

---

## API reference (for developers)

The server exposes a simple REST API. These are the "routes" — URLs the frontend calls to do things.

| Method | URL | What it does | Body (JSON) |
|--------|-----|-------------|-------------|
| GET | `/api/state` | Get the current queue state | — |
| POST | `/api/patients` | Add a new patient | `{ name, age, reason }` |
| POST | `/api/call-next` | Move the next waiting patient to "serving" | — |
| DELETE | `/api/patients/:token` | Remove a patient from the queue | — |
| PATCH | `/api/settings` | Change the avg. consultation time | `{ avgMinutes }` |
| POST | `/api/reset` | Clear the entire queue | — |

**Example** — add a patient using curl:
```bash
curl -X POST http://localhost:3000/api/patients \
  -H "Content-Type: application/json" \
  -d '{"name": "Ravi Kumar", "age": "34", "reason": "General"}'
```

---

## Real-time events (Socket.io)

Every time data changes, the server broadcasts a `state:update` event to **all connected clients**.

```js
// The server sends this after every change:
socket.emit('state:update', {
  current:    { token, tokenStr, name, reason },  // patient being served right now
  queue:      [ { token, tokenStr, name, position, estWait }, ... ],
  queueCount: 3,      // how many are waiting
  totalWait:  21,     // total minutes of estimated wait
  avgMinutes: 7       // average consultation time (set by receptionist)
});
```

The frontend listens for this event and re-renders both screens instantly.

---

## Common questions

**Q: What's a token?**  
A: A number assigned to each patient in order. Formatted as "A 001", "A 002", etc. Makes it easy to call patients without shouting names.

**Q: What happens if MongoDB isn't installed?**  
A: The app keeps everything in JavaScript variables (in-memory). It works fine but the queue resets every time you restart the server.

**Q: Can I use this on two different devices?**  
A: Yes! Open the patient display on a tablet or TV. Both devices need to be on the same WiFi network. Use your computer's local IP instead of `localhost` — e.g., `http://192.168.1.10:3000/patient`.

**Q: How do I find my local IP?**  
- **Mac**: `ipconfig getifaddr en0`
- **Windows**: `ipconfig` → look for "IPv4 Address"
- **Linux**: `hostname -I`

---

## Architecture diagram

```
Receptionist browser          Patient display browser
        │                              │
        │  POST /api/patients          │
        │  POST /api/call-next         │
        ▼                              │
   Express server  ──── Socket.io ────▶  (pushes state:update to everyone)
        │
        ▼
     MongoDB (or in-memory fallback)
```

---

## Edge cases the app handles

- **MongoDB offline** → switches to in-memory mode automatically
- **Double-clicking "Call Next"** → 800ms button lockout prevents duplicates
- **Empty queue** → both screens show a friendly "nothing here" message
- **Disconnected socket** → UI shows a red dot + auto-reconnects
- **XSS (malicious input)** → all user text is escaped before being inserted into the DOM

