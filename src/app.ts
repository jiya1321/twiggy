import fs from 'fs';
import path from 'path';
import express, { Express, NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { env } from './config/env';
import healthRoutes from './routes/health.routes';
import restaurantRoutes from './routes/restaurant.routes';
import dishRoutes from './routes/dish.routes';
import evalRoutes from './routes/eval.routes';
import accountRoutes from './routes/account.routes';
import meRoutes from './routes/me.routes';
import cartRoutes from './routes/cart.routes';
import orderRoutes from './routes/order.routes';
import mcpRoutes from './routes/mcp.routes';
import genieRoutes from './routes/genie.routes';
import weatherRoutes from './routes/weather.routes';
import groupOrderRoutes from './routes/groupOrder.routes';

const app: Express = express();

// Enable Cross-Origin Resource Sharing so a frontend or MCP client can call this API
app.use(
  cors({
    origin: env.corsOrigin,
    exposedHeaders: ['Mcp-Session-Id'],
  })
);

// Parse incoming JSON request bodies
app.use(express.json());

// Resolve built frontend directory reliably whether running from src/ or dist/
const frontendDistDir = path.resolve(__dirname, '../frontend/dist');
const frontendIndexPath = path.join(frontendDistDir, 'index.html');
const hasFrontendBuild = (): boolean => fs.existsSync(frontendIndexPath);

// Root route: serve the full web app to browsers, and JSON health-check to API clients
app.get('/', (req: Request, res: Response) => {
  const acceptsHtml = req.headers.accept?.includes('text/html') ?? false;
  if (acceptsHtml && hasFrontendBuild()) {
    res.sendFile(frontendIndexPath);
    return;
  }

  res.status(200).json({
    status: 'ok',
    message: 'Twiggy Genie API is running',
    service: 'Twiggy Genie Backend',
  });
});

// Serve static frontend assets (JS/CSS) when built
if (hasFrontendBuild()) {
  app.use(express.static(frontendDistDir, { index: false }));
}

// Routes
app.use('/api/health', healthRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/dishes', dishRoutes);
app.use('/api/eval', evalRoutes);
app.use('/api/auth', accountRoutes);
app.use('/api/me', meRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/mcp', mcpRoutes);
app.use('/api/genie', genieRoutes);
app.use('/api/weather', weatherRoutes);
app.use('/api/groups', groupOrderRoutes);

// SPA fallback for browser navigation outside /api and /mcp
app.use((req: Request, res: Response, next: NextFunction) => {
  const isApiOrMcp =
    req.path === '/api' ||
    req.path.startsWith('/api/') ||
    req.path === '/mcp' ||
    req.path.startsWith('/mcp/');

  if (
    req.method === 'GET' &&
    !isApiOrMcp &&
    (req.headers.accept?.includes('text/html') ?? false) &&
    hasFrontendBuild()
  ) {
    res.sendFile(frontendIndexPath);
    return;
  }

  next();
});

// Handle unknown routes with JSON 404
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: 'Route not found',
    message: `No route matches ${req.method} ${req.originalUrl}.`,
  });
});

// Return JSON errors for malformed JSON request bodies
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      error: 'Invalid JSON',
      message: 'Request body must be valid JSON.',
    });
    return;
  }

  next(err);
});

export default app;
