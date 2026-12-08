const socket = io();

const toast = document.getElementById('toast');
const lobbySection = document.getElementById('lobbySection');
const roomSection = document.getElementById('roomSection');
const arenaSection = document.getElementById('arenaSection');

const nicknameInput = document.getElementById('nicknameInput');
const resultOverlay = document.getElementById('resultOverlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySub = document.getElementById('overlaySub');
const backBtn = document.getElementById('backBtn');

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

let state = {
    active: false,
    players: {},
    ringRadius: 235,
    myLastDashAt: 0,
    inputs: { up: false, down: false, left: false, right: false }
};

document.getElementById('createBtn').addEventListener('click', () => {
    socket.emit('createRoom', nicknameInput.value);
});

document.getElementById('joinBtn').addEventListener('click', () => {
    socket.emit('joinRoom', {
        nickname: nicknameInput.value,
        roomCode: document.getElementById('joinCodeInput').value
    });
});

document.getElementById('readyBtn').addEventListener('click', () => socket.emit('toggleReady'));
backBtn.addEventListener('click', () => socket.emit('backToRoom'));

socket.on('errorMsg', (msg) => { toast.textContent = `⚠️ ${msg}`; });

socket.on('roomUpdated', (room) => {
    toast.textContent = '';
    state.active = false;
    lobbySection.classList.add('hidden');
    arenaSection.classList.add('hidden');
    resultOverlay.classList.add('hidden');
    roomSection.classList.remove('hidden');

    document.getElementById('roomCodeText').textContent = room.code;
    const listEl = document.getElementById('playersList');
    listEl.innerHTML = Object.values(room.players).map((p) => {
        const color = p.team === 'BLUE' ? '#38bdf8' : '#f43f5e';
        const status = p.ready ? '✅ SIAP' : '⏳ Menunggu';
        return `<div style="padding:8px; border-bottom:1px solid #334155;">
            <strong style="color:${color};">[${p.team}]</strong> <strong>${p.nickname}</strong> — ${status}
        </div>`;
    }).join('');
});

socket.on('roundStarted', ({ players, ringRadius, round, scores }) => {
    roomSection.classList.add('hidden');
    arenaSection.classList.remove('hidden');
    resultOverlay.classList.add('hidden');
    backBtn.classList.add('hidden');

    state.active = true;
    state.players = players;
    state.ringRadius = ringRadius;
    state.myLastDashAt = 0;

    document.getElementById('hudRound').textContent = round;
    document.getElementById('hudBlue').textContent = scores.BLUE;
    document.getElementById('hudRed').textContent = scores.RED;
    requestAnimationFrame(renderLoop);
});

socket.on('stateUpdate', ({ players, ringRadius }) => {
    state.ringRadius = ringRadius;
    Object.keys(players).forEach((id) => {
        if (state.players[id]) {
            state.players[id].x = players[id].x;
            state.players[id].y = players[id].y;
            state.players[id].vx = players[id].vx;
            state.players[id].vy = players[id].vy;
        }
    });
});

socket.on('dashTriggered', ({ id, lastDashAt }) => {
    if (id === socket.id) state.myLastDashAt = lastDashAt;
});

socket.on('roundEnded', ({ roundNumber, winnerName, scores, reasonText }) => {
    state.active = false;
    document.getElementById('hudBlue').textContent = scores.BLUE;
    document.getElementById('hudRed').textContent = scores.RED;

    overlayTitle.textContent = `RONDE ${roundNumber} SELESAI!`;
    overlaySub.innerHTML = `<strong>${winnerName}</strong> menang! (${reasonText})<br>Ronde berikutnya dimulai dalam 3,5 detik...`;
    backBtn.classList.add('hidden');
    resultOverlay.classList.remove('hidden');
});

socket.on('matchEnded', ({ championName, scores, reasonText }) => {
    state.active = false;
    document.getElementById('hudBlue').textContent = scores.BLUE;
    document.getElementById('hudRed').textContent = scores.RED;

    overlayTitle.textContent = `🏆 JUARA ARENA: ${championName.toUpperCase()}!`;
    overlaySub.innerHTML = `Skor Akhir BO3: <strong>Biru ${scores.BLUE} - ${scores.RED} Merah</strong><br>${reasonText}`;
    backBtn.classList.remove('hidden');
    resultOverlay.classList.remove('hidden');
});

function handleKey(e, isDown) {
    const k = e.key.toLowerCase();
    let changed = false;
    if (k === 'w' || k === 'arrowup') { state.inputs.up = isDown; changed = true; }
    if (k === 's' || k === 'arrowdown') { state.inputs.down = isDown; changed = true; }
    if (k === 'a' || k === 'arrowleft') { state.inputs.left = isDown; changed = true; }
    if (k === 'd' || k === 'arrowright') { state.inputs.right = isDown; changed = true; }

    if (changed && state.active) {
        socket.emit('playerInput', state.inputs);
    }

    if (isDown && e.code === 'Space' && state.active) {
        e.preventDefault();
        let dirX = (state.inputs.right ? 1 : 0) - (state.inputs.left ? 1 : 0);
        let dirY = (state.inputs.down ? 1 : 0) - (state.inputs.up ? 1 : 0);
        if (dirX === 0 && dirY === 0) dirX = 1;
        socket.emit('playerDash', { dirX, dirY });
    }
}

window.addEventListener('keydown', (e) => handleKey(e, true));
window.addEventListener('keyup', (e) => handleKey(e, false));

function renderLoop() {
    if (!state.active) return;

    const elapsed = Date.now() - state.myLastDashAt;
    const bar = document.getElementById('hudDashBar');
    const txt = document.getElementById('hudDashText');
    if (elapsed >= 2500) {
        bar.style.width = '100%';
        bar.style.background = '#38bdf8';
        txt.textContent = 'SIAP';
    } else {
        bar.style.width = `${(elapsed / 2500) * 100}%`;
        bar.style.background = '#facc15';
        txt.textContent = `${((2500 - elapsed) / 1000).toFixed(1)}d`;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.beginPath();
    ctx.arc(450, 270, state.ringRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = state.ringRadius < 120 ? '#ef4444' : '#facc15';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(450, 270, state.ringRadius * 0.45, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#334155';
    ctx.stroke();
    ctx.restore();

    Object.values(state.players).forEach((p) => {
        const isBlue = p.team === 'BLUE';
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 24, 0, Math.PI * 2);
        ctx.fillStyle = isBlue ? '#2563eb' : '#e11d48';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = isBlue ? '#93c5fd' : '#fda4af';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 13px Segoe UI';
        ctx.textAlign = 'center';
        ctx.fillText(p.nickname, p.x, p.y - 32);
        ctx.restore();
    });

    requestAnimationFrame(renderLoop);
}
