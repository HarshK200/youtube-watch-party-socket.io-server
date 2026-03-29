import "dotenv/config";
import http from "http";
import SocketService from "./services/socket.js";

async function init() {
  // create socket server
  const socketService = new SocketService();

  // create http server
  const httpServer = http.createServer();
  const PORT = process.env.PORT ?? 8080;

  // attach http server to socket server and run on PORT
  socketService.io.attach(httpServer);
  httpServer.listen(PORT, () =>
    console.log(`Socket.io server running on PORT: ${PORT}`),
  );

  socketService.bindEventHandlers();
}

init();
