import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import pkg from '@prisma/client';
const prisma = new pkg.PrismaClient();
import { verifyJWT, verifyRole } from './middleware/auth.js';
import { checkIdleMachinery } from './services/idleService.js';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });

app.use(cors({ origin: process.env.ALLOWED_ORIGINS || '*' }));
app.use(express.json());

// Restrição de Protocolo: Transforma requisições de upgrade HTTP em WebSockets Seguros
server.on('upgrade', (request, socket, head) => {
  if (request.url === '/ws/monitor') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

// Desempenho de Ingestão + Painel de Monitoramento em Tempo Real
app.post('/api/telemetry', async (req, res) => {
  const { machineryId, payload } = req.body;
  const startTime = performance.now(); // Marca o início da gravação

  try {
    const [telemetry] = await prisma.$transaction([
      prisma.telemetry.create({ data: { machineryId, payload } }),
      prisma.machinery.update({
        where: { id: machineryId },
        data: { lastSeen: new Date(), status: 'OPERATIONAL' }
      })
    ]);

    const endTime = performance.now();
    const ingestionTime = `${(endTime - startTime).toFixed(2)}ms`; // Calcula o desempenho da ingestão

    // Prepara o pacote em tempo real para ser jogado via WebSockets
    const realTimePayload = JSON.stringify({
      type: 'TELEMETRY_UPDATE',
      machineryId,
      payload,
      ingestionTime
    });

    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(realTimePayload); // Despacha o sinal instantâneo para o Dashboard
      }
    });

    return res.status(201).json({ success: true, ingestionTime });
  } catch (error) {
    return res.status(500).json({ error: 'Falha crítica na ingestão de telemetria.' });
  }
});

app.post('/api/machinery', /* verifyJWT, verifyRole(['ADMIN', 'GERENTE']), */ async (req, res) => {
  const { name } = req.body;
  const machine = await prisma.machinery.create({ data: { name } });
  return res.status(201).json(machine);
});

// Vínculo de Produção
app.post('/api/machinery/bind', verifyJWT, verifyRole(['ADMIN', 'GERENTE']), async (req, res) => {
  const { orderNumber, machineryId } = req.body;
  const binding = await prisma.productionBinding.create({
    data: { orderNumber, machineryId }
  });
  return res.status(201).json(binding);
});

// Ativa a rotina do Alerta de Ociosidade para rodar a cada 1 minuto (60.000 ms)
setInterval(async () => {
  await checkIdleMachinery();
}, 60000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Mexeção das Utilidades iniciada do zero na porta ${PORT}!`);
});