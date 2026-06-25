


const socket = io();

socket.on('connect', function () {
  var dots = document.querySelectorAll('.live-dot, .conn-dot');
  dots.forEach(function (dot) {
    dot.style.background = '#1D9E75';
    dot.classList.add('connected');
    dot.classList.remove('disconnected');
  });
  document.getElementById('p-status-text').textContent = 'Connected — updates automatically';
});

socket.on('disconnect', function () {
  var dots = document.querySelectorAll('.live-dot, .conn-dot');
  dots.forEach(function (dot) {
    dot.style.background = '#A32D2D';
    dot.classList.remove('connected');
    dot.classList.add('disconnected');
  });
  document.getElementById('p-status-text').textContent = 'Reconnecting...';
});

socket.on('state:update', function (state) {
  applyState(state);
});



function navigate(page) {
  document.getElementById('home').style.display = 'none';

  var allPages = document.querySelectorAll('.page');
  allPages.forEach(function (p) {
    p.classList.remove('visible');
  });

  if (page === 'home') {
    document.getElementById('home').style.display = 'flex';
    history.pushState({}, '', '/');
  } else {
    document.getElementById('page-' + page).classList.add('visible');
    history.pushState({}, '', '/' + page);
  }
}

function autoRoute() {
  var path = window.location.pathname;

  if (path.includes('receptionist')) {
    navigate('receptionist');
  } else if (path.includes('patient')) {
    navigate('patient');
  } else {
    document.getElementById('home').style.display = 'flex';
  }
}

window.addEventListener('popstate', autoRoute);



async function api(method, path, body) {
  var response = await fetch('/api' + path, {
    method: method,
    headers: {
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });

  return response.json();
}




async function addPatient() {
  var name   = document.getElementById('inp-name').value.trim();
  var age    = document.getElementById('inp-age').value.trim();
  var reason = document.getElementById('inp-reason').value;

  if (!name) {
    document.getElementById('inp-name').focus();
    showToast('Please enter patient name');
    return;
  }

  var addBtn = document.querySelector('.btn-green');
  addBtn.disabled = true;
  addBtn.textContent = 'Adding...';

  try {
    var data = await api('POST', '/patients', { name: name, age: age, reason: reason });

    if (data.success) {
      document.getElementById('inp-name').value = '';
      document.getElementById('inp-age').value = '';
      showToast('Token ' + data.tokenStr + ' assigned to ' + name);
      applyState(data.state);
    } else {
      showToast(data.error || 'Could not add patient');
    }
  } catch (err) {
    console.error('addPatient failed:', err);
    showToast('Something went wrong — please try again');
  } finally {
    addBtn.disabled = false;
    addBtn.textContent = '+ Add & Assign Token';
  }
}


async function callNext() {
  var btn = document.getElementById('call-next-btn');
  btn.disabled = true;

  try {
    var data = await api('POST', '/call-next');

    if (data.success && data.called) {
      lastCalledAt = Date.now();
      showToast('Calling ' + data.called.tokenStr + ' — ' + data.called.name);
      startLastCalledTimer();
    } else {
      showToast('No patients in queue');
    }

    applyState(data.state);
  } catch (err) {
    console.error('callNext failed:', err);
    showToast('Something went wrong — please try again');
  } finally {
    setTimeout(function () {
      btn.disabled = false;
    }, 800);
  }
}


async function removePatient(token) {
  var confirmed = confirm('Remove this patient from the queue?');
  if (!confirmed) return;

  try {
    var data = await api('DELETE', '/patients/' + token);
    applyState(data.state);
  } catch (err) {
    console.error('removePatient failed:', err);
    showToast('Something went wrong — please try again');
  }
}


async function updateAvg(val) {
  document.getElementById('avg-display').textContent = val + ' min';

  try {
    var data = await api('PATCH', '/settings', { avgMinutes: parseInt(val) });
    applyState(data.state);
  } catch (err) {
    console.error('updateAvg failed:', err);
  }
}


async function resetQueue() {
  var confirmed = confirm('Reset the entire queue? This cannot be undone.');
  if (!confirmed) return;

  try {
    var data = await api('POST', '/reset');
    applyState(data.state);
    showToast('Queue reset');
  } catch (err) {
    console.error('resetQueue failed:', err);
    showToast('Something went wrong — please try again');
  }
}



function applyState(state) {
  if (!state) return;

  avgMinutes = state.avgMinutes || 7;

  renderReceptionist(state);
  renderPatient(state);
}

function renderReceptionist(state) {
  document.getElementById('r-serving').textContent = state.current ? state.current.tokenStr : '—';
  document.getElementById('r-count').textContent = state.queueCount;
  document.getElementById('r-wait').textContent = state.totalWait > 0 ? '~' + state.totalWait + 'm' : '0m';

  document.getElementById('avg-slider').value = state.avgMinutes;
  document.getElementById('avg-display').textContent = state.avgMinutes + ' min';

  var list = document.getElementById('r-queue-list');

  if (!state.queue || state.queue.length === 0) {
    list.innerHTML = '<div class="empty-msg">No patients in queue.</div>';
    return;
  }

  list.innerHTML = state.queue.map(function (patient) {
    return (
      '<div class="queue-item">' +
        '<div class="token-pill">' + patient.tokenStr + '</div>' +
        '<div class="queue-info">' +
          '<div class="queue-name">' + esc(patient.name) + ', ' + esc(patient.age) + '</div>' +
          '<div class="queue-meta">' + esc(patient.reason) + ' · ~' + patient.estWait + ' min wait</div>' +
        '</div>' +
        '<button class="remove-btn" onclick="removePatient(' + patient.token + ')" title="Remove patient">✕</button>' +
      '</div>'
    );
  }).join('');
}

function renderPatient(state) {
  document.getElementById('p-token').textContent = state.current ? state.current.tokenStr : '—';

  var nameRow = document.getElementById('p-name-row');
  if (state.current) {
    nameRow.innerHTML = '<div class="hero-name">' + esc(state.current.name) + ' · ' + esc(state.current.reason || '') + '</div>';
  } else {
    nameRow.innerHTML = '<div class="hero-empty">Waiting to start…</div>';
  }

  document.getElementById('p-ahead').textContent = state.queueCount;
  document.getElementById('p-wait').textContent = state.totalWait > 0 ? '~' + state.totalWait + ' min' : '0 min';

  var list = document.getElementById('p-queue-list');

  if (!state.queue || state.queue.length === 0) {
    list.innerHTML = '<div class="empty-msg">No patients waiting.</div>';
    return;
  }

  list.innerHTML = state.queue.map(function (patient) {
    return (
      '<div class="waiting-item">' +
        '<span class="w-token">' + patient.tokenStr + '</span>' +
        '<span class="w-name">' + esc(patient.name) + '</span>' +
        '<span class="w-wait">~' + patient.estWait + ' min</span>' +
      '</div>'
    );
  }).join('');
}




var lastCalledAt = null;
var lastCalledInterval = null;
var avgMinutes = 7;

function startLastCalledTimer() {
  if (lastCalledInterval) {
    clearInterval(lastCalledInterval);
  }

  lastCalledInterval = setInterval(function () {
    if (!lastCalledAt) return;

    var secondsAgo = Math.round((Date.now() - lastCalledAt) / 1000);

    var el = document.getElementById('last-called-info');
    if (el) {
      el.textContent = 'Last called ' + secondsAgo + 's ago';
    }
  }, 1000);
}


function showToast(msg) {
  var toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');

  setTimeout(function () {
    toast.classList.remove('show');
  }, 2800);
}


function esc(s) {
  return String(s || '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;');
}



document.addEventListener('DOMContentLoaded', function () {
  document.getElementById('inp-name').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      addPatient();
    }
  });

  autoRoute();
});
