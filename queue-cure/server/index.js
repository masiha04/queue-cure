require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());

app.use(express.static(path.join(__dirname, '../client/public')));

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/queuecure';

mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ MongoDB connected'))
  .catch(() => console.log('⚠️ MongoDB not available — using in-memory state'));

const PatientSchema = new mongoose.Schema({
  token: { type: Number, required: true },
  tokenStr: { type: String, required: true },
  name: { type: String, required: true },
  age: { type: String, default: '—' },
  reason: { type: String, default: 'General' },
  status: {
    type: String,
    enum: ['waiting', 'serving', 'done'],
    default: 'waiting'
  },
  addedAt: { type: Date, default: Date.now }
});

const SettingsSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  value: mongoose.Schema.Types.Mixed
});

const Patient = mongoose.model('Patient', PatientSchema);
const Settings = mongoose.model('Settings', SettingsSchema);

let memState = {
  queue: [],
  current: null,
  nextToken: 1,
  avgMinutes: 7,
  history: []
};

function fmtToken(n) {
  return 'A ' + String(n).padStart(3, '0');
}

async function dbAvailable() {
  return mongoose.connection.readyState === 1;
}

async function getState() {
  if (!(await dbAvailable())) {
    return {
      queue: [...memState.queue],
      current: memState.current,
      avgMinutes: memState.avgMinutes,
      nextToken: memState.nextToken
    };
  }

  const [waiting, serving, setting] = await Promise.all([
    Patient.find({ status: 'waiting' }).sort({ token: 1 }),
    Patient.findOne({ status: 'serving' }),
    Settings.findOne({ key: 'avgMinutes' })
  ]);

  return {
    queue: waiting,
    current: serving,
    avgMinutes: setting ? setting.value : 7,
    nextToken: null
  };
}

async function broadcastState() {
  const state = await getState();
  const payload = buildPayload(state);
  io.emit('state:update', payload);
  return payload;
}

function buildPayload({ queue, current, avgMinutes }) {
  const waitingList = queue.map((p, i) => ({
    token: p.token,
    tokenStr: p.tokenStr || fmtToken(p.token),
    name: p.name,
    age: p.age,
    reason: p.reason,
    position: i + 1,
    estWait: (i + 1) * avgMinutes
  }));

  return {
    current: current
      ? {
          token: current.token,
          tokenStr: current.tokenStr || fmtToken(current.token),
          name: current.name,
          reason: current.reason
        }
      : null,
    queue: waitingList,
    queueCount: waitingList.length,
    totalWait: waitingList.length * avgMinutes,
    avgMinutes
  };
}

app.get('/api/state', async (req, res) => {
  try {
    const state = await getState();
    res.json(buildPayload(state));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/patients', async (req, res) => {
  try {
    const { name, age, reason } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Patient name is required'
      });
    }

    let tokenNum;

    if (await dbAvailable()) {
      const last = await Patient.findOne().sort({ token: -1 });

      tokenNum = last ? last.token + 1 : 1;

      await Patient.create({
        token: tokenNum,
        tokenStr: fmtToken(tokenNum),
        name: name.trim(),
        age: age || '—',
        reason: reason || 'General'
      });
    } else {
      tokenNum = memState.nextToken++;

      memState.queue.push({
        token: tokenNum,
        tokenStr: fmtToken(tokenNum),
        name: name.trim(),
        age: age || '—',
        reason: reason || 'General',
        status: 'waiting',
        addedAt: new Date()
      });
    }

    const payload = await broadcastState();

    res.json({
      success: true,
      token: tokenNum,
      tokenStr: fmtToken(tokenNum),
      state: payload
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/call-next', async (req, res) => {
  try {
    let next = null;

    if (await dbAvailable()) {
      await Patient.updateMany(
        { status: 'serving' },
        { status: 'done' }
      );

      next = await Patient.findOneAndUpdate(
        { status: 'waiting' },
        { status: 'serving' },
        { sort: { token: 1 }, new: true }
      );
    } else {
      if (memState.current) {
        memState.history.push({
          ...memState.current,
          status: 'done'
        });
      }

      memState.current =
        memState.queue.length > 0
          ? { ...memState.queue.shift(), status: 'serving' }
          : null;

      next = memState.current;
    }

    const payload = await broadcastState();

    res.json({
      success: true,
      called: next
        ? {
            token: next.token,
            tokenStr: next.tokenStr || fmtToken(next.token),
            name: next.name
          }
        : null,
      state: payload
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/patients/:token', async (req, res) => {
  try {
    const tokenNum = parseInt(req.params.token);

    if (await dbAvailable()) {
      await Patient.deleteOne({
        token: tokenNum,
        status: 'waiting'
      });
    } else {
      memState.queue = memState.queue.filter(
        p => p.token !== tokenNum
      );
    }

    const payload = await broadcastState();

    res.json({
      success: true,
      state: payload
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/api/settings', async (req, res) => {
  try {
    const { avgMinutes } = req.body;

    if (avgMinutes !== undefined) {
      const val = Math.max(
        1,
        Math.min(60, parseInt(avgMinutes))
      );

      if (await dbAvailable()) {
        await Settings.findOneAndUpdate(
          { key: 'avgMinutes' },
          { value: val },
          { upsert: true }
        );
      } else {
        memState.avgMinutes = val;
      }
    }

    const payload = await broadcastState();

    res.json({
      success: true,
      state: payload
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/reset', async (req, res) => {
  try {
    if (await dbAvailable()) {
      await Patient.deleteMany({});
    } else {
      memState.queue = [];
      memState.current = null;
      memState.nextToken = 1;
    }

    const payload = await broadcastState();

    res.json({
      success: true,
      state: payload
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(
    path.join(__dirname, '../client/public/index.html')
  );
});

io.on('connection', async socket => {
  console.log(`🔌 Client connected: ${socket.id}`);

  const state = await getState();

  socket.emit(
    'state:update',
    buildPayload(state)
  );

  socket.on('disconnect', () => {
    console.log(`❌ Client disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(
    `🚀 Queue Cure '26 running at http://localhost:${PORT}`
  );

  console.log(
    `   Receptionist → http://localhost:${PORT}/receptionist`
  );

  console.log(
    `   Patient display → http://localhost:${PORT}/patient`
  );
});