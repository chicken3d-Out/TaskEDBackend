import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import compression from 'compression';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  // Nest's own body parser is off so the size limit can differ per route (below).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);
  const isProd = config.get('NODE_ENV') === 'production';

  // Behind Render's proxy: take the real client address from X-Forwarded-For (private hops are skipped).
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })); // the API is read from another origin
  app.use(compression());

  // Only the signed Travel Authority (a Word file sent as base64) needs a big JSON body;
  // everything else gets a small limit so nobody can flood the server with huge requests.
  const bigJson = json({ limit: '12mb' });
  const smallJson = json({ limit: '256kb' });
  app.use((req: any, res: any, next: any) => (/^\/travel-authority(\/|$)/.test(req.path) ? bigJson : smallJson)(req, res, next));
  app.use(urlencoded({ limit: '256kb', extended: true }));

  // Allowed browser origins: the web app (FRONTEND_URL; several can be given,
  // separated by commas) plus the origins the Capacitor Android/iOS app sends
  // requests from. Requests with no Origin (server-to-server, curl) pass too.
  const webOrigins = config
    .get<string>('FRONTEND_URL', 'http://localhost:4200')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  // The Android app runs from https://localhost; plain http://localhost is only for local development.
  const appOrigins = ['https://localhost', 'capacitor://localhost', 'ionic://localhost', ...(isProd ? [] : ['http://localhost'])];
  app.enableCors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      const o = origin.replace(/\/+$/, '');
      cb(null, webOrigins.includes(o) || appOrigins.includes(o));
    },
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);
  console.log(`TaskEd backend listening on http://localhost:${port}`);
}
bootstrap();
