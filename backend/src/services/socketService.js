
let io;

function initializeSocket(server) {
  const { Server } = require("socket.io");

  io = new Server(server, {
    cors: {
      origin: "http://localhost:5173",
      methods: ["GET", "POST"],
    },
  });

  io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);

    socket.on("disconnect", () => {
      console.log("Client disconnected:", socket.id);
    });
  });

  return io;
}

function getIO() {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  return io;
}

function broadcastTelemetry(record) {
  if (!io) return;

  io.emit("telemetry:update", record);
}

function closeSocket() {
  return new Promise((resolve) => {
    if (!io) {
      resolve();
      return;
    }

    const socketServer = io;
    io = null;
    socketServer.close(resolve);
  });
}

module.exports = {
  initializeSocket,
  getIO,
  broadcastTelemetry,
  closeSocket,
};
