import { createApp } from './src/app.ts';
import { connectDatabase } from './src/config/db.ts';
import { config } from './src/config/env.ts';

async function bootstrap() {
  console.log('🔄 [NexusAI Backend] Bootstrapping enterprise backend service...');
  
  // Connect database if MONGODB_URI is provided
  await connectDatabase();

  const app = createApp();

  app.listen(config.PORT, '0.0.0.0', () => {
    console.log(`🚀 [NexusAI Backend] Running on http://0.0.0.0:${config.PORT} in ${config.NODE_ENV} mode.`);
    console.log(`   Health Endpoint: http://localhost:${config.PORT}/api/v1/health`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal initialization error:', err);
  process.exit(1);
});
