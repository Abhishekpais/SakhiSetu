import { createServer } from "node:http";
import next from "next";
import { attachIvrWebSocketServer } from "./src/integrations/frejun/ws-server";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

async function main() {
  await app.prepare();
  const server = createServer((req, res) => {
    void handle(req, res);
  });

  attachIvrWebSocketServer(server);

  server.listen(port, hostname, () => {
    console.log(`> SakhiSetu + IVR WebSocket ready on http://localhost:${port}`);
  });
}

void main();
