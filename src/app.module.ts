import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { createHash } from 'crypto';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { SchoolsModule } from './schools/schools.module';
import { TicketsModule } from './tickets/tickets.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CalendarModule } from './calendar/calendar.module';
import { ForumModule } from './forum/forum.module';
import { WeatherModule } from './weather/weather.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import { StorageModule } from './storage/storage.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { SchoolPortalModule } from './school-portal/school-portal.module';
import { MyFilesModule } from './my-files/my-files.module';
import { PersonalEvent } from './calendar/personal-event.entity';
import { CalendarNote } from './calendar/calendar-note.entity';
import { HrProfile } from './hr-profile/hr-profile.entity';
import { HrProfileModule } from './hr-profile/hr-profile.module';
import { TeacherFile } from './teacher-files/teacher-file.entity';
import { TeacherFilesModule } from './teacher-files/teacher-files.module';
import { TravelAuthority } from './travel-authority/travel-authority.entity';
import { TravelAttachment } from './travel-authority/travel-attachment.entity';
import { TravelSignatory } from './travel-authority/travel-signatory.entity';
import { TravelAuthorityModule } from './travel-authority/travel-authority.module';
import { ServiceCreditsModule } from './service-credits/service-credits.module';
import { BugReportsModule } from './bug-reports/bug-reports.module';
import { BugReport } from './bug-reports/bug-report.entity';
import { LeaveApplication } from './service-credits/leave-application.entity';
import { LeaveCredit, LeaveCreditBatch, LeaveCreditLog, LeaveCreditRequest } from './service-credits/service-credit.entities';
import { PersonalFile } from './my-files/personal-file.entity';
import { User } from './users/user.entity';
import { School } from './schools/school.entity';
import { Ticket } from './tickets/ticket.entity';
import { TicketUpdate } from './tickets/ticket-update.entity';
import { TicketAttachment } from './tickets/ticket-attachment.entity';
import { Notification } from './notifications/notification.entity';
import { CalendarEvent } from './calendar/calendar-event.entity';
import { ForumQuestion } from './forum/forum-question.entity';
import { ForumReply } from './forum/forum-reply.entity';
import { ForumVote } from './forum/forum-vote.entity';
import { SchoolDocumentType } from './school-portal/school-document-type.entity';
import { SchoolFile } from './school-portal/school-file.entity';

import { HealthController } from './health.controller';
import { DbKeepAliveService } from './db-keepalive.service';

@Module({
  controllers: [HealthController],
  providers: [DbKeepAliveService],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // Request limits. Signed-in requests are counted per login session, others per address.
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 600 }],
      getTracker: (req: any) => {
        const h = String(req.headers?.authorization ?? '');
        return h.startsWith('Bearer ') ? 't:' + createHash('sha256').update(h).digest('hex').slice(0, 24) : 'ip:' + (req.ip ?? 'unknown');
      },
      skipIf: (ctx) => ctx.switchToHttp().getRequest().path === '/health',
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('DB_HOST', 'localhost'),
        port: parseInt(config.get('DB_PORT', '5432'), 10),
        username: config.get('DB_USERNAME', 'tasked'),
        password: config.get('DB_PASSWORD', 'change_me'),
        database: config.get('DB_DATABASE', 'tasked'),
        // On for Neon (any *.neon.tech host) or when DB_SSL is true / 1, in any case.
        ssl:
          /^(true|1)$/i.test(String(config.get('DB_SSL', '')).trim()) ||
          /neon\.tech$/i.test(String(config.get('DB_HOST', '')).trim())
            ? { rejectUnauthorized: !/^(true|1)$/i.test(String(config.get('DB_SSL_INSECURE', '')).trim()) }
            : false,
        // Serverless databases (Neon) sleep after a few idle minutes and need a
        // couple of seconds to wake. Wait for them instead of failing the request,
        // retry at start-up, and drop idle connections before the database does
        // so a request never lands on a dead socket.
        retryAttempts: 10,
        retryDelay: 3000,
        extra: {
          max: 10,
          connectionTimeoutMillis: 20000,
          idleTimeoutMillis: 30000,
          keepAlive: true,
        },
        entities: [
          User,
          School,
          Ticket,
          TicketUpdate,
          TicketAttachment,
          Notification,
          CalendarEvent,
          ForumQuestion,
          ForumReply,
          ForumVote,
          SchoolDocumentType,
          SchoolFile,
          PersonalEvent,
          PersonalFile,
          CalendarNote,
          HrProfile,
          TeacherFile,
          TravelAuthority,
          TravelSignatory,
          LeaveCredit,
          LeaveCreditLog,
          LeaveCreditRequest,
          LeaveCreditBatch,
          LeaveApplication,
          BugReport,
          TravelAttachment,
        ],
        // Never let TypeORM change the live database by itself: tables change only through
        // migrations. For a throw-away local database, set DB_SYNCHRONIZE=true (ignored in production).
        synchronize: config.get('NODE_ENV') !== 'production' && /^(true|1)$/i.test(String(config.get('DB_SYNCHRONIZE', '')).trim()),
      }),
    }),
    AuthModule,
    UsersModule,
    SchoolsModule,
    TicketsModule,
    NotificationsModule,
    CalendarModule,
    ForumModule,
    WeatherModule,
    ChatbotModule,
    StorageModule,
    DashboardModule,
    SchoolPortalModule,
    MyFilesModule,
    TravelAuthorityModule,
    ServiceCreditsModule,
    BugReportsModule,
    HrProfileModule,
    TeacherFilesModule,
  ],
})
export class AppModule {}
