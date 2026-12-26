import app from './app';
import { env } from './config/env';

app.listen(env.port, () => {
  console.log(`Twiggy Genie API running at http://localhost:${env.port} (${env.nodeEnv})`);
});
