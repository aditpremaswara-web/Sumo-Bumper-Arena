const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const CENTER_X = 450;
const CENTER_Y = 270;
const INITIAL_RING_RADIUS = 235;
const MIN_RING_RADIUS = 75;
const PLAYER_RADIUS = 24;

const rooms = {};

function generateRoomCode() {
    let code;
    do {
        code = Math.floor(1000 + Math.random() * 9000).toString();
    } while (rooms[code]);
    return code;
}

function startRound(room) {
    const ids = Object.keys(room.players);
    ids.forEach((id, index) => {
        const p = room.players[id];
        const isBlue = index === 0;
        p.team = isBlue ? 'BLUE' : 'RED';
        p.x = isBlue ? CENTER_X - 110 : CENTER_X + 110;
        p.y = CENTER_Y;
        p.vx = 0;
        p.vy = 0;
        p.inputs = { up: false, down: false, left: false, right: false };
        p.lastDashAt = 0;
        p.eliminated = false;
    });

    room.game = {
        status: 'PLAYING',
        ringRadius: INITIAL_RING_RADIUS,
        roundEnding: false
    };

    io.to(room.code).emit('roundStarted', {
        players: room.players,
        ringRadius: room.game.ringRadius,
        round: room.currentRound + 1,
        scores: room.scores
    });
}

function finishRound(room, winnerTeam, reasonText) {
    if (!room.game || room.game.roundEnding) return;
    room.game.roundEnding = true;
    room.game.status = 'ROUND_OVER';

    if (winnerTeam === 'BLUE' || winnerTeam === 'RED') {
        room.scores[winnerTeam] += 1;
    }

    const roundNum = room.currentRound + 1;
    const isMatchOver = room.scores.BLUE >= 2 || room.scores.RED >= 2 || roundNum >= 3;

    const list = Object.values(room.players);
    const blueP = list.find((p) => p.team === 'BLUE');
    const redP = list.find((p) => p.team === 'RED');

    if (isMatchOver) {
        room.game.status = 'MATCH_OVER';
        const champion = room.scores.BLUE > room.scores.RED ? blueP : redP;

        list.forEach((p) => { p.ready = false; });
        room.currentRound = 0;

        io.to(room.code).emit('matchEnded', {
            championName: champion ? champion.nickname : 'SERI',
            championTeam: room.scores.BLUE > room.scores.RED ? 'BLUE' : 'RED',
            scores: { ...room.scores },
            reasonText
        });
        room.scores = { BLUE: 0, RED: 0 };
    } else {
        io.to(room.code).emit('roundEnded', {
            roundNumber: roundNum,
            winnerName: winnerTeam === 'BLUE' ? blueP?.nickname : redP?.nickname,
            winnerTeam,
            scores: { ...room.scores },
            reasonText
        });

        setTimeout(() => {
            if (!rooms[room.code]) return;
            room.currentRound += 1;
            startRound(room);
        }, 3500);
    }
}

io.on('connection', (socket) => {
    socket.on('createRoom', (rawName) => {
        const nickname = (rawName || '').trim().slice(0, 16) || 'Pemain 1';
        const code = generateRoomCode();
        rooms[code] = {
            code,
            currentRound: 0,
            scores: { BLUE: 0, RED: 0 },
            players: {
                [socket.id]: {
                    id: socket.id,
                    nickname,
                    team: 'BLUE',
                    ready: false,
                    x: CENTER_X - 110,
                    y: CENTER_Y,
                    vx: 0,
                    vy: 0,
                    inputs: { up: false, down: false, left: false, right: false },
                    lastDashAt: 0
                }
            }
        };
        socket.join(code);
        socket.data.roomCode = code;
        io.to(code).emit('roomUpdated', rooms[code]);
    });

    socket.on('joinRoom', ({ nickname: rawName, roomCode }) => {
        const nickname = (rawName || '').trim().slice(0, 16) || 'Pemain 2';
        const code = (roomCode || '').trim();
        const room = rooms[code];

        if (!room) {
            socket.emit('errorMsg', 'Kode room 4 digit tidak ditemukan!');
            return;
        }
        if (Object.keys(room.players).length >= 2) {
            socket.emit('errorMsg', 'Room sudah penuh (maksimal 1vs1)!');
            return;
        }

        room.players[socket.id] = {
            id: socket.id,
            nickname,
            team: 'RED',
            ready: false,
            x: CENTER_X + 110,
            y: CENTER_Y,
            vx: 0,
            vy: 0,
            inputs: { up: false, down: false, left: false, right: false },
            lastDashAt: 0
        };
        socket.join(code);
        socket.data.roomCode = code;
        io.to(code).emit('roomUpdated', room);
    });

    socket.on('toggleReady', () => {
        const room = rooms[socket.data.roomCode];
        if (!room || !room.players[socket.id]) return;

        room.players[socket.id].ready = !room.players[socket.id].ready;
        io.to(room.code).emit('roomUpdated', room);

        const list = Object.values(room.players);
        if (list.length === 2 && list.every((p) => p.ready)) {
            room.scores = { BLUE: 0, RED: 0 };
            room.currentRound = 0;
            startRound(room);
        }
    });

    socket.on('playerInput', (inputs) => {
        const room = rooms[socket.data.roomCode];
        if (!room || !room.game || room.game.status !== 'PLAYING') return;
        const p = room.players[socket.id];
        if (p) p.inputs = inputs;
    });

    socket.on('playerDash', ({ dirX, dirY }) => {
        const room = rooms[socket.data.roomCode];
        if (!room || !room.game || room.game.status !== 'PLAYING') return;
        const p = room.players[socket.id];
        if (!p) return;

        const now = Date.now();
        if (now - p.lastDashAt < 2500) return;

        const len = Math.hypot(dirX, dirY);
        if (len === 0) return;

        p.lastDashAt = now;
        p.vx += (dirX / len) * 11.5;
        p.vy += (dirY / len) * 11.5;
        io.to(room.code).emit('dashTriggered', { id: socket.id, lastDashAt: now });
    });

    socket.on('backToRoom', () => {
        const room = rooms[socket.data.roomCode];
        if (!room) return;
        room.game = null;
        io.to(room.code).emit('roomUpdated', room);
    });

    socket.on('disconnect', () => {
        const room = rooms[socket.data.roomCode];
        if (!room) return;
        const leaver = room.players[socket.id];
        delete room.players[socket.id];

        const rem = Object.values(room.players);
        if (rem.length === 0) {
            delete rooms[room.code];
        } else {
            if (room.game && room.game.status === 'PLAYING') {
                room.scores[rem[0].team] = 2;
                finishRound(room, rem[0].team, `${leaver?.nickname || 'Lawan'} keluar dari pertandingan`);
            }
            io.to(room.code).emit('roomUpdated', room);
        }
    });
});

setInterval(() => {
    Object.values(rooms).forEach((room) => {
        if (!room.game || room.game.status !== 'PLAYING' || room.game.roundEnding) return;

        const players = Object.values(room.players);
        if (players.length < 2) return;

        if (room.game.ringRadius > MIN_RING_RADIUS) {
            room.game.ringRadius = Math.max(MIN_RING_RADIUS, room.game.ringRadius - 0.18);
        }

        players.forEach((p) => {
            const accel = 0.55;
            let ax = 0;
            let ay = 0;
            if (p.inputs.up) ay -= accel;
            if (p.inputs.down) ay += accel;
            if (p.inputs.left) ax -= accel;
            if (p.inputs.right) ax += accel;

            p.vx = (p.vx + ax) * 0.92;
            p.vy = (p.vy + ay) * 0.92;
            p.x += p.vx;
            p.y += p.vy;
        });

        const [p1, p2] = players;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy);
        const minDist = PLAYER_RADIUS * 2;

        if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;

            const overlap = (minDist - dist) / 2;
            p1.x -= nx * overlap;
            p1.y -= ny * overlap;
            p2.x += nx * overlap;
            p2.y += ny * overlap;

            const rvx = p2.vx - p1.vx;
            const rvy = p2.vy - p1.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal < 0) {
                const restitution = 1.45;
                const impulse = -(1 + restitution) * velAlongNormal / 2;
                p1.vx -= impulse * nx;
                p1.vy -= impulse * ny;
                p2.vx += impulse * nx;
                p2.vy += impulse * ny;
            }
        }

        const p1Out = Math.hypot(p1.x - CENTER_X, p1.y - CENTER_Y) > room.game.ringRadius;
        const p2Out = Math.hypot(p2.x - CENTER_X, p2.y - CENTER_Y) > room.game.ringRadius;

        if (p1Out && p2Out) {
            finishRound(room, 'BLUE', 'Kedua bumper terjatuh bersamaan!');
        } else if (p1Out) {
            finishRound(room, p2.team, `${p2.nickname} mendorong ${p1.nickname} keluar arena!`);
        } else if (p2Out) {
            finishRound(room, p1.team, `${p1.nickname} mendorong ${p2.nickname} keluar arena!`);
        } else {
            io.to(room.code).emit('stateUpdate', {
                players: {
                    [p1.id]: { x: p1.x, y: p1.y, vx: p1.vx, vy: p1.vy },
                    [p2.id]: { x: p2.x, y: p2.y, vx: p2.vx, vy: p2.vy }
                },
                ringRadius: room.game.ringRadius
            });
        }
    });
}, 1000 / 60);

const PORT = 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Sumo Bumper Arena 1vs1 aktif di port ${PORT}`);
});
